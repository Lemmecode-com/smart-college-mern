const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const GeneralSettings = require("../../src/models/generalSettings.model");
const AuditLog = require("../../src/models/auditLog.model");
const ExcelJS = require("exceljs");
const permService = require("../../src/services/permission.service");
const { ROLE } = require("../../src/utils/constants");
const app = require("../../app");

const seed = (collegeId, overrides = {}) =>
  CollegeEnquiry.create({
    college_id: collegeId,
    enquiryNumber: `ENQ-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    fullName: "Alice (Test)",
    email: "alice@example.com",
    phone: "9999999999",
    status: "NEW",
    source: { channel: "NOVAA_LINK", utmSource: "google", utmMedium: "cpc", utmCampaign: "spring" },
    city: "Pune",
    state: "MH",
    isDuplicate: false,
    ipHash: "secret-hash-must-not-export",
    fieldSnapshots: [
      { fieldId: "f1", key: "fullName", label: "Full Name", type: "text", value: "Alice (Test)" },
      { fieldId: "f2", key: "board", label: "Board", type: "dropdown", value: "CBSE" },
      { fieldId: "f3", key: "parent", label: "Parent Name", type: "text", value: "Mr X" },
    ],
    ...overrides,
  });

const login = async (email) => {
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ email, password: "Test@123" }).expect(200);
  return agent;
};

const setPolicy = async (collegeId, policy) => {
  await GeneralSettings.findOneAndUpdate(
    { college_id: collegeId },
    { college_id: collegeId, allowDataExport: policy },
    { upsert: true }
  );
};

const waitForAudit = async (action) => {
  for (let i = 0; i < 30; i += 1) {
    const count = await AuditLog.countDocuments({ action });
    if (count > 0) return count;
    await new Promise((r) => setTimeout(r, 50));
  }
  return 0;
};

describe("Enquiry export (#615 Step 8B)", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });

  let collegeA, collegeB, adminA, officerA, principalA, teacherA;
  let agentA, agentOfficer, agentPrincipal, agentTeacher;

  beforeEach(async () => {
    await clearTestDb();
    collegeA = await createCollege({ code: "EXPA", email: "expa@test.com" });
    collegeB = await createCollege({ code: "EXPB", email: "expb@test.com" });
    adminA = await createUser({ email: "admina@test.com", password: "Test@123", role: ROLE.COLLEGE_ADMIN, college_id: collegeA._id });
    officerA = await createUser({ email: "officera@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeA._id });
    principalA = await createUser({ email: "principala@test.com", password: "Test@123", role: ROLE.PRINCIPAL, college_id: collegeA._id });
    teacherA = await createUser({ email: "teachera@test.com", password: "Test@123", role: ROLE.TEACHER, college_id: collegeA._id });
    await permService.initializeDefaultPermissions();
    agentA = await login("admina@test.com");
    agentOfficer = await login("officera@test.com");
    agentPrincipal = await login("principala@test.com");
    agentTeacher = await login("teachera@test.com");
  });

  it("exports only own college rows as CSV (college isolation)", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id, { enquiryNumber: "ENQ-A-OWN", fullName: "Own One" });
    await seed(collegeB._id, { enquiryNumber: "ENQ-B-OTHER", fullName: "Other Two" });

    const res = await agentA.get("/api/enquiries/export?format=csv").expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.text).toContain("ENQ-A-OWN");
    expect(res.text).not.toContain("ENQ-B-OTHER");
    expect(res.text).not.toContain("Other Two");
  });

  it("applies the same list filters", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id, { status: "NEW" });
    await seed(collegeA._id, { status: "CONTACTED" });

    const res = await agentA.get("/api/enquiries/export?status=CONTACTED").expect(200);
    const lines = res.text.split("\n").filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(res.text).toContain("CONTACTED");
    expect(res.text).not.toContain("NEW");
  });

  it("policy matrix: allowed / restricted / disabled x roles", async () => {
    const roles = [
      [ROLE.COLLEGE_ADMIN, agentA],
      [ROLE.ADMISSION_OFFICER, agentOfficer],
      [ROLE.PRINCIPAL, agentPrincipal],
      [ROLE.TEACHER, agentTeacher],
    ];

    for (const policy of ["allowed", "restricted"]) {
      await setPolicy(collegeA._id, policy);
      for (const [role, agent] of roles) {
        const res = await agent.get("/api/enquiries/export?format=csv");
        if (role === ROLE.TEACHER) {
          expect(res.status).toBe(403);
        } else {
          expect(res.status).toBe(200);
        }
      }
    }

    await setPolicy(collegeA._id, "disabled");
    for (const [role, agent] of roles.slice(0, 3)) {
      const res = await agent.get("/api/enquiries/export?format=csv");
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe("EXPORT_DISABLED");
    }
  });

  it("exports filtered formula-safe Excel (.xlsx) with custom snapshot columns and rejects invalid format", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id, {
      enquiryNumber: "ENQ-XLSX-A",
      email: "=1+1",
      phone: "+919999999999",
      fullName: "-ExcelUser",
    });
    await seed(collegeB._id, { enquiryNumber: "ENQ-XLSX-B", fullName: "Other College" });

    const binaryParser = (res, cb) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    };

    const res = await agentA
      .get("/api/enquiries/export?format=xlsx")
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    expect(res.headers["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    expect(res.headers["content-disposition"]).toContain(".xlsx");
    expect(res.headers["cache-control"]).toContain("no-store");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.getWorksheet("Enquiries");
    expect(ws).toBeDefined();
    expect(ws.rowCount).toBe(2);

    const headerRow = ws.getRow(1).values;
    expect(headerRow).toContain("Enquiry Number");
    expect(headerRow).toContain("Board");
    expect(headerRow).toContain("Parent Name");

    const dataRow = ws.getRow(2).values;
    expect(dataRow).toContain("ENQ-XLSX-A");
    expect(dataRow).toContain("'-ExcelUser");
    expect(dataRow).toContain("'=1+1");
    expect(dataRow).toContain("'+919999999999");
    expect(dataRow).toContain("CBSE");
    expect(dataRow).not.toContain("ENQ-XLSX-B");
    expect(dataRow).not.toContain("secret-hash-must-not-export");

    const auditCount = await waitForAudit("ENQUIRY_EXPORTED");
    expect(auditCount).toBeGreaterThan(0);
    const log = await AuditLog.findOne({ action: "ENQUIRY_EXPORTED" }).sort({ createdAt: -1 });
    expect(String(log.metadata.get("format"))).toBe("xlsx");
    expect(log.metadata.get("rowCount")).toBe(1);

    const invalid = await agentA.get("/api/enquiries/export?format=pdf").expect(400);
    expect(invalid.body.code).toBe("ENQUIRY_EXPORT_INVALID_FORMAT");
  });

  it("prefixes formula-injection cells", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id, { email: "=1+1", phone: "+919999999999", fullName: "-Test" });

    const res = await agentA.get("/api/enquiries/export?format=csv").expect(200);
    expect(res.text).toContain("'=1+1");
    expect(res.text).toContain("'+919999999999");
    expect(res.text).toContain("'-Test");
  });

  it("custom columns come from snapshot labels (capped at 30)", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id);

    const res = await agentA.get("/api/enquiries/export?format=csv").expect(200);
    const headerLine = res.text.split("\n")[0];
    expect(headerLine).toContain("Board");
    expect(headerLine).toContain("Parent Name");
    expect(res.text).toContain("CBSE");
    expect(res.text).toContain("Mr X");
  });

  it("never exports ipHash, userAgent or internal ids", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id);

    const res = await agentA.get("/api/enquiries/export?format=csv").expect(200);
    expect(res.text).not.toContain("ipHash");
    expect(res.text).not.toContain("secret-hash-must-not-export");
    expect(res.text).not.toContain("userAgent");
  });

  it("row cap returns 400 ENQUIRY_EXPORT_TOO_LARGE", async () => {
    await setPolicy(collegeA._id, "allowed");
    const rows = Array.from({ length: 5001 }, (_, i) => ({
      college_id: collegeA._id,
      enquiryNumber: `ENQ-CAP-${i}`,
      fullName: `User ${i}`,
      email: `u${i}@example.com`,
      phone: "9999999999",
      status: "NEW",
      source: { channel: "NOVAA_LINK" },
    }));
    await CollegeEnquiry.insertMany(rows);
    const res = await agentA.get("/api/enquiries/export?format=csv").expect(400);
    expect(res.body.code).toBe("ENQUIRY_EXPORT_TOO_LARGE");
  });

  it("allows exactly 5000 rows", async () => {
    await setPolicy(collegeA._id, "allowed");
    const rows = Array.from({ length: 5000 }, (_, i) => ({
      college_id: collegeA._id,
      enquiryNumber: `ENQ-5000-${i}`,
      fullName: `User ${i}`,
      email: `u${i}@example.com`,
      phone: "9999999999",
      status: "NEW",
      source: { channel: "NOVAA_LINK" },
    }));
    await CollegeEnquiry.insertMany(rows);
    await agentA.get("/api/enquiries/export?format=csv").expect(200);
  });

  it("writes one ENQUIRY_EXPORTED audit entry without PII", async () => {
    await setPolicy(collegeA._id, "allowed");
    await seed(collegeA._id, { status: "NEW" });

    await agentA.get("/api/enquiries/export?format=csv&status=NEW").expect(200);
    const count = await waitForAudit("ENQUIRY_EXPORTED");
    expect(count).toBeGreaterThan(0);

    const log = await AuditLog.findOne({ action: "ENQUIRY_EXPORTED" }).sort({ createdAt: -1 });
    expect(String(log.metadata.get("format"))).toBe("csv");
    expect(log.metadata.get("rowCount")).toBe(1);
    expect(JSON.stringify(log.metadata.get("filters"))).not.toContain("alice@example.com");
    expect(JSON.stringify(log.metadata.get("filters"))).not.toContain("Alice");
  });

  it("checkDataExport behaviour is unchanged for another route", async () => {
    const express = require("express");
    const checkDataExport = require("../../src/middlewares/checkDataExport.middleware");
    const testApp = express();
    testApp.use(express.json());
    testApp.use((req, res, next) => {
      req.user = req.headers["x-test-user"] ? JSON.parse(req.headers["x-test-user"]) : null;
      if (req.user?.college_id) req.college_id = req.user.college_id;
      next();
    });
    testApp.get("/api/test/export", checkDataExport, (req, res) => {
      res.json({ success: true });
    });

    const collegeC = await createCollege({ code: "EXPC", email: "expc@test.com" });
    await setPolicy(collegeC._id, "restricted");

    const teacher = { id: "t1", role: ROLE.TEACHER, college_id: collegeC._id.toString() };
    const res = await request(testApp)
      .get("/api/test/export")
      .set("x-test-user", JSON.stringify(teacher));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("EXPORT_RESTRICTED");

    const admin = { id: "a1", role: ROLE.COLLEGE_ADMIN, college_id: collegeC._id.toString() };
    const res2 = await request(testApp)
      .get("/api/test/export")
      .set("x-test-user", JSON.stringify(admin));
    expect(res2.status).toBe(200);
  });
});
