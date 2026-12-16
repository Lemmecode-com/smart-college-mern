const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

describe("Enquiry Config — field validation", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });

  let college, agent;

  beforeEach(async () => {
    await clearTestDb();
    college = await createCollege({ code: "VAL", email: "val@test.com" });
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

  it("rejects duplicate keys within config", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name 2", enabled: true },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("DUPLICATE_FIELD_KEY");
  });

  it("rejects unknown library key", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "notALibraryKey", source: "LIBRARY", type: "text", label: "Test", enabled: true },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_LIBRARY_KEY");
  });

  it("rejects dropdown without options", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      fields: [{ source: "CUSTOM", type: "dropdown", label: "Choose", enabled: true }],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/requires at least one option/i);
  });

  it("rejects more than 30 fields", async () => {
    const fields = Array.from({ length: 31 }, (_, i) => ({
      source: "CUSTOM",
      type: "text",
      label: `Field ${i}`,
      enabled: true,
    }));
    const res = await agent.put("/api/enquiries/config").send({ fields });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("TOO_MANY_FIELDS");
  });

  it("rejects keys starting with $ in validation", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        {
          source: "CUSTOM",
          type: "text",
          label: "Test",
          enabled: true,
          validation: { $bad: true },
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_KEY");
  });

  it("rejects keys containing . in nested objects", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        {
          source: "CUSTOM",
          type: "text",
          label: "Test",
          enabled: true,
          validation: { "bad.key": true },
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_KEY");
  });

  it("strips HTML tags from text fields and server-generates custom keys", async () => {
    const res = await agent.put("/api/enquiries/config").send({
      title: "<b>Welcome</b> Enquiry",
      fields: [
        {
          key: "client_attempted_key",
          source: "CUSTOM",
          type: "text",
          label: "<script>alert(1)</script>Clean Label",
          placeholder: "<i>Type here</i>",
          enabled: true,
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe("Welcome Enquiry");
    expect(res.body.data.fields[0].label).toBe("alert(1)Clean Label");
    expect(res.body.data.fields[0].placeholder).toBe("Type here");
    expect(res.body.data.fields[0].key).not.toBe("client_attempted_key");
    expect(res.body.data.fields[0].key).toMatch(/^alert_1_clean_label_[a-f0-9]{4}$/);
  });

  it("ignores client-supplied fieldId that does not exist and generates server UUID", async () => {
    await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
      ],
    });

    const getRes = await agent.get("/api/enquiries/config");
    const existingFieldId = getRes.body.data.fields[0].fieldId;

    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        {
          fieldId: "non-existent-id",
          key: "fullName",
          source: "LIBRARY",
          type: "text",
          label: "Full Name",
          enabled: true,
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.fields[0].fieldId).not.toBe("non-existent-id");
    expect(res.body.data.fields[0].fieldId).not.toBe(existingFieldId);
    expect(res.body.data.fields[0].fieldId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
  });

  it("existing fieldId/key/source immutable", async () => {
    const put1 = await agent.put("/api/enquiries/config").send({
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", enabled: true },
      ],
    });
    expect(put1.status).toBe(200);

    const fieldId = put1.body.data.fields[0].fieldId;

    const res = await agent.put("/api/enquiries/config").send({
      fields: [
        {
          fieldId,
          key: "differentKey",
          source: "LIBRARY",
          type: "text",
          label: "Full Name",
          enabled: true,
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("FIELD_KEY_IMMUTABLE");

    const res2 = await agent.put("/api/enquiries/config").send({
      fields: [
        {
          fieldId,
          key: "fullName",
          source: "CUSTOM",
          type: "text",
          label: "Full Name",
          enabled: true,
        },
      ],
    });
    expect(res2.status).toBe(400);
    expect(res2.body.error.code).toBe("FIELD_SOURCE_IMMUTABLE");
  });
});
