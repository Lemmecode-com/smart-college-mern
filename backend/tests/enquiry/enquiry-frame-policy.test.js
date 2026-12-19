const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const GeneralSettings = require("../../src/models/generalSettings.model");
const app = require("../../app");

describe("Enquiry frame-policy endpoint (#615 Step 9A)", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });

  let college, adminUser, agent;

  beforeEach(async () => {
    await clearTestDb();
    college = await createCollege({ code: "EMBEDA", email: "embeda@test.com" });
    adminUser = await createUser({
      email: "admin@test.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
    });
    agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email: "admin@test.com", password: "Test@123" }).expect(200);
  });

  const setConfig = async (domains = [], { isEnabled = true, isPublished = true } = {}) => {
    await EnquiryFormConfig.findOneAndUpdate(
      { college_id: college._id },
      {
        college_id: college._id,
        collegeCode: college.code,
        isEnabled,
        isPublished,
        version: 1,
        title: "Test Form",
        fields: [],
        allowedEmbedDomains: domains,
        notifications: {
          notifyStaffOnNew: true,
          staffEmails: [],
          sendProspectAck: false,
          ackSubject: "",
          ackMessage: "",
        },
        duplicatePolicy: { enabled: true, windowDays: 7, matchOn: ["email", "phone"] },
        spamProtection: { honeypotEnabled: true, captchaEnabled: false },
      },
      { upsert: true, new: true }
    );
  };

  it("returns frame-ancestors 'self' + normalised allowed domains when published and domains exist", async () => {
    await setConfig(["https://site-a.edu", "https://site-b.org:8443"]);

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe(
      "frame-ancestors 'self' https://site-a.edu https://site-b.org:8443"
    );
    expect(res.headers["x-frame-options"]).toBeUndefined();
    expect(res.headers["cache-control"]).toContain("no-store");
    expect(res.text).toBe("");
  });

  it("normalises domains: lowercases, strips path/query/hash, keeps port", async () => {
    await setConfig(["HTTPS://SITE-A.EDU/path?query#hash", "https://site-b.org:8443/"]);

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe(
      "frame-ancestors 'self' https://site-a.edu https://site-b.org:8443"
    );
  });

  it("returns 'none' with 204 when form is not published", async () => {
    await setConfig(["https://allowed.edu"], { isPublished: false });

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
    expect(res.headers["x-frame-options"]).toBeUndefined();
  });

  it("returns 'none' with 204 when form is disabled", async () => {
    await setConfig(["https://allowed.edu"], { isEnabled: false });

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  });

  it("returns 'none' with 204 when allowedEmbedDomains is empty", async () => {
    await setConfig([]);

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  });

  it("returns 'none' with 204 for unknown college (no existence leak)", async () => {
    const res = await request(app)
      .get("/api/public/enquiry/unknown/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  });

  it("returns 'none' with 204 for inactive college", async () => {
    await createCollege({ code: "INACTIVE", email: "inactive@test.com", isActive: false });
    await setConfig(["https://allowed.edu"]);

    const res = await request(app)
      .get("/api/public/enquiry/inactive/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  });

  it("does not leak domains in response body", async () => {
    await setConfig(["https://secret.edu"]);

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.text).toBe("");
    expect(JSON.stringify(res.body)).toBe("{}");
  });

  it("another college's domains never appear", async () => {
    await setConfig(["https://college-a.edu"]);
    const collegeB = await createCollege({ code: "EMBEDB", email: "embedb@test.com" });
    await EnquiryFormConfig.findOneAndUpdate(
      { college_id: collegeB._id },
      {
        college_id: collegeB._id,
        collegeCode: collegeB.code,
        isEnabled: true,
        isPublished: true,
        version: 1,
        title: "Test Form",
        fields: [],
        allowedEmbedDomains: ["https://college-b.edu"],
      },
      { upsert: true }
    );

    const res = await request(app)
      .get("/api/public/enquiry/embeda/frame-policy")
      .expect(204);

    expect(res.headers["content-security-policy"]).not.toContain("college-b.edu");
    expect(res.headers["content-security-policy"]).toContain("college-a.edu");
  });

  it("existing route /health-check still has X-Frame-Options DENY and frame-ancestors 'none'", async () => {
    const res = await request(app).get("/health-check").expect(200);

    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });

  it("existing route /api/auth/me still has X-Frame-Options DENY and frame-ancestors 'none'", async () => {
    const res = await agent.get("/api/auth/me").expect(200);

    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});