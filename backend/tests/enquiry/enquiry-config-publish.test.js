const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

describe("Enquiry Config — embed domains & publish rules", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });

  let college, agent;

  beforeEach(async () => {
    await clearTestDb();
    college = await createCollege({ code: "PUB", email: "pub@test.com" });
    await createUser({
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

  describe("allowedEmbedDomains", () => {
    it("accepts valid https origin", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://example.com", "https://sub.example.com:8080"] });
      expect(res.status).toBe(200);
      expect(res.body.data.allowedEmbedDomains).toContain("https://example.com");
      expect(res.body.data.allowedEmbedDomains).toContain("https://sub.example.com:8080");
    });

    it("normalizes to lowercase origin", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["HTTPS://Example.COM"] });
      expect(res.status).toBe(200);
      expect(res.body.data.allowedEmbedDomains).toEqual(["https://example.com"]);
    });

    it("dedupes domains", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://example.com", "https://example.com/"] });
      expect(res.status).toBe(200);
      expect(res.body.data.allowedEmbedDomains.length).toBe(1);
    });

    it("rejects domains with path", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://example.com/path"] });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/must not contain a path/i);
    });

    it("rejects domains with query", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://example.com?foo=bar"] });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/query parameters/i);
    });

    it("rejects domains with fragment", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://example.com#section"] });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/fragment/i);
    });

    it("rejects wildcards", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["https://*.example.com"] });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/Wildcards/i);
    });

    it("rejects http (non-localhost)", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["http://example.com"] });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/must use HTTPS/i);
    });

    it("allows http://localhost in non-production", async () => {
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: ["http://localhost:3000"] });
      expect(res.status).toBe(200);
      expect(res.body.data.allowedEmbedDomains).toEqual(["http://localhost:3000"]);
    });

    it("enforces max 10 domains", async () => {
      const domains = Array.from({ length: 11 }, (_, i) => `https://site${i}.com`);
      const res = await agent
        .put("/api/enquiries/config")
        .send({ allowedEmbedDomains: domains });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("TOO_MANY_EMBED_DOMAINS");
    });
  });

  describe("publish rules", () => {
    it("fails when no enabled fields", async () => {
      await agent.put("/api/enquiries/config").send({
        fields: [{ key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: false }],
      });

      const res = await agent.post("/api/enquiries/config/publish");
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("ENQUIRY_CONFIG_INVALID");
      expect(res.body.error.data.reason).toBe("NO_ENABLED_FIELDS");
    });

    it("fails when no email or phone enabled", async () => {
      await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "message", source: "LIBRARY", type: "textarea", label: "Message", enabled: true },
        ],
      });

      const res = await agent.post("/api/enquiries/config/publish");
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("ENQUIRY_CONFIG_INVALID");
      expect(res.body.error.data.reason).toBe("NO_EMAIL_OR_PHONE");
    });

    it("fails when enabled dropdown has no options", async () => {
      const badPut = await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
          { source: "CUSTOM", type: "dropdown", label: "Choose", enabled: true, options: [] },
        ],
      });
      expect(badPut.status).toBe(400);
    });

    it("publish succeeds with valid config and bumps version", async () => {
      await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
        ],
      });

      const res = await agent.post("/api/enquiries/config/publish");
      expect(res.status).toBe(200);
      expect(res.body.data.isPublished).toBe(true);
      expect(res.body.data.publishedAt).toBeDefined();
      expect(res.body.data.version).toBe(2);
    });

    it("unpublish works", async () => {
      await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
        ],
      });
      await agent.post("/api/enquiries/config/publish");

      const res = await agent.post("/api/enquiries/config/unpublish");
      expect(res.status).toBe(200);
      expect(res.body.data.isPublished).toBe(false);
    });

    it("preview returns draft when unpublished", async () => {
      await agent.put("/api/enquiries/config").send({
        title: "Draft Title",
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
        ],
      });

      const previewRes = await agent.get("/api/enquiries/config/preview");
      expect(previewRes.status).toBe(200);
      expect(previewRes.body.data.title).toBe("Draft Title");
      expect(previewRes.body.data.isPublished).toBe(false);
    });

    it("removing a field from published config succeeds without changing version", async () => {
      await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
          { key: "phone", source: "LIBRARY", type: "phone", label: "Phone", enabled: true },
        ],
      });
      await agent.post("/api/enquiries/config/publish");

      const res = await agent.put("/api/enquiries/config").send({
        fields: [
          { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
          { key: "email", source: "LIBRARY", type: "email", label: "Email", enabled: true },
        ],
      });
      expect(res.status).toBe(200);
      expect(res.body.data.fields.length).toBe(2);
      expect(res.body.data.isPublished).toBe(true);
      expect(res.body.data.version).toBe(2);
    });
  });
});
