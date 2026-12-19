const request = require("supertest");
const ExcelJS = require("exceljs");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const GeneralSettings = require("../../src/models/generalSettings.model");
const permService = require("../../src/services/permission.service");
const { ROLE } = require("../../src/utils/constants");
const normalizePhone = require("../../src/utils/normalizePhone");
const { buildBackfillOperations } = require("../../scripts/backfillEnquiryPhoneNormalized");
const { generateFormToken } = require("../../src/services/enquirySubmission.service");
const { enquirySubmitLimiter } = require("../../src/middlewares/rateLimit.middleware");
const app = require("../../app");

const createConfig = async (college, overrides = {}) => {
  const fields = overrides.fields || [
    {
      key: "fullName",
      source: "LIBRARY",
      type: "text",
      label: "Full Name",
      required: true,
      enabled: true,
      order: 0,
    },
    {
      key: "email",
      source: "LIBRARY",
      type: "email",
      label: "Email",
      required: false,
      enabled: true,
      order: 1,
    },
    {
      key: "phone",
      source: "LIBRARY",
      type: "phone",
      label: "Phone",
      required: false,
      enabled: true,
      order: 2,
    },
  ];

  return EnquiryFormConfig.create({
    college_id: college._id,
    collegeCode: college.code.toLowerCase(),
    isEnabled: true,
    isPublished: true,
    publishedAt: new Date(),
    version: 1,
    title: `${college.name} Enquiry`,
    fields,
    duplicatePolicy: overrides.duplicatePolicy || {
      enabled: true,
      windowDays: 7,
      matchOn: ["email", "phone"],
    },
    spamProtection: { honeypotEnabled: true, captchaEnabled: false },
  });
};

describe("normalizePhone unit tests", () => {
  it("normalizes common Indian and formatted variants to the same 10-digit value", () => {
    expect(normalizePhone("+91 98765 43210")).toBe("9876543210");
    expect(normalizePhone("09876543210")).toBe("9876543210");
    expect(normalizePhone("98765-43210")).toBe("9876543210");
    expect(normalizePhone("9876543210")).toBe("9876543210");
    expect(normalizePhone("  +91 (98765) 43210 ")).toBe("9876543210");
  });

  it("handles 7-to-9 digit valid phones and multi-zero trunk prefixes", () => {
    expect(normalizePhone("00919876543210")).toBe("9876543210");
    expect(normalizePhone("26123456")).toBe("26123456");
    expect(normalizePhone("261-2345")).toBe("2612345");
  });

  it("returns empty string for empty, non-string, or too-short/invalid inputs", () => {
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("   ")).toBe("");
    expect(normalizePhone(null)).toBe("");
    expect(normalizePhone(undefined)).toBe("");
    expect(normalizePhone({})).toBe("");
    expect(normalizePhone("abc")).toBe("");
    expect(normalizePhone("0000000000")).toBe("");
    expect(normalizePhone("12345")).toBe("");
  });
});

describe("backfillEnquiryPhoneNormalized script helper", () => {
  it("builds idempotent operations only when phoneNormalized differs", () => {
    const ops = buildBackfillOperations([
      { _id: "1", phone: "+91 98765 43210", phoneNormalized: "" },
      { _id: "2", phone: "09876543210", phoneNormalized: "9876543210" },
      { _id: "3", phone: "", phoneNormalized: "" },
      { _id: "4", phone: "98765-43210" },
    ]);
    expect(ops).toHaveLength(2);
    expect(ops[0].updateOne.filter).toEqual({ _id: "1" });
    expect(ops[0].updateOne.update).toEqual({ $set: { phoneNormalized: "9876543210" } });
    expect(ops[1].updateOne.filter).toEqual({ _id: "4" });
    expect(ops[1].updateOne.update).toEqual({ $set: { phoneNormalized: "9876543210" } });
  });
});

describe("Enquiry duplicate handling Phase 1 integration", () => {
  let college;
  let adminAgent;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    for (const ip of ["127.0.0.1", "::1", "unknown"]) {
      enquirySubmitLimiter.resetKey(`ip:${ip}:college:dupt`);
    }
    college = await createCollege({ code: "DUPT", email: "dupt@test.com" });
    await createUser({
      email: "admin.dupt@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: college._id,
    });
    await permService.initializeDefaultPermissions();
    await GeneralSettings.findOneAndUpdate(
      { college_id: college._id },
      { college_id: college._id, allowDataExport: "allowed" },
      { upsert: true }
    );
    adminAgent = request.agent(app);
    await adminAgent
      .post("/api/auth/login")
      .send({ email: "admin.dupt@test.com", password: "Test@123" })
      .expect(200);
  });

  const submitPublic = (payload) =>
    request(app)
      .post("/api/public/enquiry/DUPT/submit")
      .send({
        formToken: generateFormToken("dupt", Date.now() - 5000),
        ...payload,
      });

  it("detects formatted phone variants as duplicates, preserves display phone, and keeps public response identical", async () => {
    await createConfig(college);

    const firstRes = await submitPublic({
      fullName: "Aarav One",
      email: "aarav1@example.com",
      phone: "+91 98765 43210",
    }).expect(201);

    const secondRes = await submitPublic({
      fullName: "Aarav Two",
      email: "aarav2@example.com",
      phone: "09876543210",
    }).expect(201);

    const thirdRes = await submitPublic({
      fullName: "Aarav Three",
      email: "aarav3@example.com",
      phone: "98765-43210",
    }).expect(201);

    // Non-duplicate phone
    const fourthRes = await submitPublic({
      fullName: "Diff Phone",
      email: "diff@example.com",
      phone: "9123456789",
    }).expect(201);

    // Public response structure & message must be identical (no leak)
    expect(Object.keys(firstRes.body.data).sort()).toEqual(["enquiryNumber", "message"]);
    expect(Object.keys(secondRes.body.data).sort()).toEqual(["enquiryNumber", "message"]);
    expect(secondRes.body.data.message).toBe(firstRes.body.data.message);

    const d1 = await CollegeEnquiry.findOne({ enquiryNumber: firstRes.body.data.enquiryNumber }).lean();
    const d2 = await CollegeEnquiry.findOne({ enquiryNumber: secondRes.body.data.enquiryNumber }).lean();
    const d3 = await CollegeEnquiry.findOne({ enquiryNumber: thirdRes.body.data.enquiryNumber }).lean();
    const d4 = await CollegeEnquiry.findOne({ enquiryNumber: fourthRes.body.data.enquiryNumber }).lean();

    expect(d1.phone).toBe("+91 98765 43210");
    expect(d1.phoneNormalized).toBe("9876543210");
    expect(d1.isDuplicate).toBe(false);
    expect(d1.duplicateMatchedOn).toEqual([]);

    expect(d2.phone).toBe("09876543210");
    expect(d2.phoneNormalized).toBe("9876543210");
    expect(d2.isDuplicate).toBe(true);
    expect(String(d2.duplicateOfId)).toBe(String(d1._id));
    expect(d2.duplicateMatchedOn).toEqual(["phone"]);

    expect(d3.phone).toBe("98765-43210");
    expect(d3.isDuplicate).toBe(true);
    expect(String(d3.duplicateOfId)).toBe(String(d1._id));
    expect(d3.duplicateMatchedOn).toEqual(["phone"]);

    expect(d4.isDuplicate).toBe(false);
    expect(d4.duplicateOfId).toBeNull();
  });

  it("ignores INVALID enquiries when checking duplicates and never matches empty phone/email", async () => {
    await createConfig(college);

    const spamRes = await submitPublic({
      fullName: "Spam Bot",
      email: "student@example.com",
      phone: "9876543210",
    }).expect(201);

    const spamDoc = await CollegeEnquiry.findOne({
      enquiryNumber: spamRes.body.data.enquiryNumber,
    });
    await adminAgent
      .patch(`/api/enquiries/${spamDoc._id}/status`)
      .send({ status: "INVALID" })
      .expect(200);

    // Real student submitting with same email/phone must NOT be flagged against INVALID
    const realRes = await submitPublic({
      fullName: "Real Student",
      email: "student@example.com",
      phone: "09876543210",
    }).expect(201);
    const realDoc = await CollegeEnquiry.findOne({
      enquiryNumber: realRes.body.data.enquiryNumber,
    }).lean();
    expect(realDoc.isDuplicate).toBe(false);

    // Empty email and empty phone never match across two submissions
    const empty1 = await submitPublic({ fullName: "Only Name One" }).expect(201);
    const empty2 = await submitPublic({ fullName: "Only Name Two" }).expect(201);
    const emptyDoc2 = await CollegeEnquiry.findOne({
      enquiryNumber: empty2.body.data.enquiryNumber,
    }).lean();
    expect(empty1.body.data.enquiryNumber).not.toBe(empty2.body.data.enquiryNumber);
    expect(emptyDoc2.isDuplicate).toBe(false);
  });

  it("respects matchOn restricted to email only or phone only and saves combined duplicateMatchedOn", async () => {
    // 1. matchOn: ["email"] ignores phone match
    const cfg = await createConfig(college, {
      duplicatePolicy: { enabled: true, windowDays: 7, matchOn: ["email"] },
    });

    const e1 = await submitPublic({
      fullName: "User One",
      email: "User.One+tag@Gmail.com",
      phone: "9876543210",
    }).expect(201);

    // Same phone, different email -> not duplicate when matchOn = ["email"]
    const diffEmailSamePhone = await submitPublic({
      fullName: "User Two",
      email: "other@example.com",
      phone: "+91 98765 43210",
    }).expect(201);
    const docDiffEmail = await CollegeEnquiry.findOne({
      enquiryNumber: diffEmailSamePhone.body.data.enquiryNumber,
    }).lean();
    expect(docDiffEmail.isDuplicate).toBe(false);

    // Same dotted email with different casing -> duplicate via normalizeEmail
    const sameDottedEmail = await submitPublic({
      fullName: "User One Cased",
      email: "user.one+tag@gmail.com",
      phone: "9111111111",
    }).expect(201);
    const docSameEmail = await CollegeEnquiry.findOne({
      enquiryNumber: sameDottedEmail.body.data.enquiryNumber,
    }).lean();
    expect(docSameEmail.isDuplicate).toBe(true);
    expect(docSameEmail.duplicateMatchedOn).toEqual(["email"]);

    // 2. matchOn: ["phone"] ignores email match
    cfg.duplicatePolicy.matchOn = ["phone"];
    await cfg.save();

    const sameEmailDiffPhone = await submitPublic({
      fullName: "Same Email Diff Phone",
      email: "user.one+tag@gmail.com",
      phone: "9222222222",
    }).expect(201);
    const docPhoneOnly = await CollegeEnquiry.findOne({
      enquiryNumber: sameEmailDiffPhone.body.data.enquiryNumber,
    }).lean();
    expect(docPhoneOnly.isDuplicate).toBe(false);

    // 3. matchOn: ["email", "phone"] when both match original
    cfg.duplicatePolicy.matchOn = ["email", "phone"];
    await cfg.save();

    const bothRes = await submitPublic({
      fullName: "Both Match",
      email: "USER.ONE+TAG@GMAIL.COM",
      phone: "09876543210",
    }).expect(201);
    const docBoth = await CollegeEnquiry.findOne({
      enquiryNumber: bothRes.body.data.enquiryNumber,
    }).lean();
    expect(docBoth.isDuplicate).toBe(true);
    expect(String(docBoth.duplicateOfId)).toBe(
      String((await CollegeEnquiry.findOne({ enquiryNumber: e1.body.data.enquiryNumber }))._id)
    );
    expect(docBoth.duplicateMatchedOn).toEqual(["email", "phone"]);
  });

  it("returns enriched duplicate metadata in list, detail, stats, and CSV/XLSX exports", async () => {
    await createConfig(college);

    const orig = await submitPublic({
      fullName: "Original Candidate",
      email: "orig@example.com",
      phone: "9876543210",
    }).expect(201);

    const dup = await submitPublic({
      fullName: "Dup Candidate",
      email: "ORIG@EXAMPLE.COM",
      phone: "+91 98765 43210",
    }).expect(201);

    const origNum = orig.body.data.enquiryNumber;
    const dupNum = dup.body.data.enquiryNumber;
    const dupDoc = await CollegeEnquiry.findOne({ enquiryNumber: dupNum }).lean();

    // Stats: duplicateCount + uniqueCount + unchanged byStatus
    const statsRes = await adminAgent.get("/api/enquiries/stats").expect(200);
    expect(statsRes.body.data).toMatchObject({
      total: 2,
      duplicateCount: 1,
      uniqueCount: 1,
      byStatus: expect.objectContaining({ NEW: 2 }),
      counts: expect.objectContaining({ NEW: 2 }),
    });

    // List: batch enriched duplicateOfEnquiryNumber & duplicateMatchedOn
    const listRes = await adminAgent.get("/api/enquiries?sort=-createdAt").expect(200);
    const byNum = new Map(listRes.body.data.map((item) => [item.enquiryNumber, item]));
    expect(byNum.get(dupNum).duplicateOfEnquiryNumber).toBe(origNum);
    expect(byNum.get(dupNum).duplicateMatchedOn).toEqual(["email", "phone"]);
    expect(byNum.get(origNum).duplicateOfEnquiryNumber).toBeNull();
    expect(byNum.get(origNum).duplicateMatchedOn).toEqual([]);

    // Detail: duplicateOf summary object + duplicateMatchedOn
    const detailRes = await adminAgent.get(`/api/enquiries/${dupDoc._id}`).expect(200);
    expect(detailRes.body.data.duplicateMatchedOn).toEqual(["email", "phone"]);
    expect(detailRes.body.data.duplicateOf).toMatchObject({
      enquiryNumber: origNum,
      fullName: "Original Candidate",
      status: "NEW",
    });
    expect(detailRes.body.data.duplicateOf.createdAt).toBeTruthy();

    // CSV Export includes Duplicate Of (enquiryNumber, not ObjectId) and Match Reason
    const csvRes = await adminAgent.get("/api/enquiries/export?format=csv").expect(200);
    const csvHeader = csvRes.text.split("\n")[0];
    expect(csvHeader).toContain("Duplicate Of");
    expect(csvHeader).toContain("Match Reason");
    expect(csvRes.text).toContain(origNum);
    expect(csvRes.text).toContain("Email & Phone");
    expect(csvRes.text).not.toContain(String(dupDoc.duplicateOfId));

    // XLSX Export includes Duplicate Of and Match Reason
    const binaryParser = (res, cb) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    };
    const xlsxRes = await adminAgent
      .get("/api/enquiries/export?format=xlsx")
      .buffer(true)
      .parse(binaryParser)
      .expect(200);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const ws = wb.getWorksheet("Enquiries");
    const headers = ws.getRow(1).values;
    expect(headers).toContain("Duplicate Of");
    expect(headers).toContain("Match Reason");
    const allCellTexts = [ws.getRow(2).values, ws.getRow(3).values].flat().map(String);
    expect(allCellTexts).toContain("Email & Phone");

    // Search q matches formatted phone via phoneNormalized
    const qPhoneRes = await adminAgent.get("/api/enquiries?q=9876543210").expect(200);
    expect(qPhoneRes.body.data.map((e) => e.enquiryNumber)).toContain(dupNum);

    // Same-day dateFrom & dateTo include enquiries from local 00:00:00.000
    const now = new Date();
    const localMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 30, 0, 0);
    await CollegeEnquiry.updateOne({ _id: dupDoc._id }, { $set: { createdAt: localMidnight } });
    const y = localMidnight.getFullYear();
    const m = String(localMidnight.getMonth() + 1).padStart(2, "0");
    const d = String(localMidnight.getDate()).padStart(2, "0");
    const dayStr = `${y}-${m}-${d}`;
    const sameDayRes = await adminAgent
      .get(`/api/enquiries?dateFrom=${dayStr}&dateTo=${dayStr}`)
      .expect(200);
    expect(sameDayRes.body.data.map((e) => e.enquiryNumber)).toContain(dupNum);
  });
});
