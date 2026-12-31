const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const AuditLog = require("../../src/models/auditLog.model");
const auditLogService = require("../../src/services/auditLog.service");
const app = require("../../app");

const waitForAudits = async (query, expectedCount = 1, timeoutMs = 3000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const audits = await AuditLog.find(query).lean();
    if (audits.length >= expectedCount) {
      return audits;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  return AuditLog.find(query).lean();
};

describe("Enquiry Config — audit logging", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });

  let college, adminUser, agent;

  beforeEach(async () => {
    await clearTestDb();
    college = await createCollege({ code: "AUD", email: "aud@test.com" });
    adminUser = await createUser({
      email: "admin@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: college._id,
    });
    await permService.initializeDefaultPermissions();
    agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: "admin@test.com", password: "Test@123" })
      .expect(200);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("creates ENQUIRY_CONFIG_UPDATED audit on config update", async () => {
    const res = await agent
      .put("/api/enquiries/config")
      .send({ title: "Updated Title" });
    expect(res.status).toBe(200);

    const audits = await waitForAudits({
      collegeId: college._id,
      action: "ENQUIRY_CONFIG_UPDATED",
      resourceType: "EnquiryFormConfig",
    });

    expect(audits.length).toBe(1);
    expect(audits[0].userId.toString()).toBe(adminUser._id.toString());
    expect(audits[0].oldValues.settings.title).toBe("Enquiry Form");
    expect(audits[0].newValues.settings.title).toBe("Updated Title");
  });

  it("creates ENQUIRY_FORM_PUBLISHED audit on publish", async () => {
    await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
        { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
      ],
    });

    const res = await agent.post("/api/enquiries/config/publish");
    expect(res.status).toBe(200);

    const audits = await waitForAudits({
      collegeId: college._id,
      action: "ENQUIRY_FORM_PUBLISHED",
      resourceType: "EnquiryFormConfig",
    });

    expect(audits.length).toBe(1);
    expect(audits[0].userId.toString()).toBe(adminUser._id.toString());
    expect(audits[0].newValues.version).toBe(2);
    expect(audits[0].newValues.publishedAt).toBeDefined();
  });

  it("creates ENQUIRY_FORM_UNPUBLISHED audit on unpublish", async () => {
    await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
        { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
      ],
    });
    await agent.post("/api/enquiries/config/publish");

    const res = await agent.post("/api/enquiries/config/unpublish");
    expect(res.status).toBe(200);

    const audits = await waitForAudits({
      collegeId: college._id,
      action: "ENQUIRY_FORM_UNPUBLISHED",
      resourceType: "EnquiryFormConfig",
    });

    expect(audits.length).toBe(1);
    expect(audits[0].userId.toString()).toBe(adminUser._id.toString());
    expect(audits[0].newValues.isPublished).toBe(false);
  });

  it("audit is fire-and-forget: failed audit does not break request", async () => {
    jest
      .spyOn(auditLogService, "logEnquiryConfigUpdated")
      .mockRejectedValueOnce(new Error("Simulated audit failure"));

    const res = await agent
      .put("/api/enquiries/config")
      .send({ title: "Still Works" });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe("Still Works");
  });
});
