const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

describe("Enquiry Config — tenant isolation & defaults", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });

  let collegeA, collegeB, agentA, agentB;

  beforeEach(async () => {
    await clearTestDb();
    collegeA = await createCollege({ code: "COLA", email: "cola@test.com" });
    collegeB = await createCollege({ code: "COLB", email: "colb@test.com" });
    await createUser({
      email: "admina@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    await createUser({
      email: "adminb@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });
    await permService.initializeDefaultPermissions();

    agentA = request.agent(app);
    await agentA
      .post("/api/auth/login")
      .send({ email: "admina@test.com", password: "Test@123" })
      .expect(200);

    agentB = request.agent(app);
    await agentB
      .post("/api/auth/login")
      .send({ email: "adminb@test.com", password: "Test@123" })
      .expect(200);
  });

  it("College A cannot read College B's config", async () => {
    await agentB.get("/api/enquiries/config").expect(200);
    const res = await agentA.get("/api/enquiries/config").expect(200);
    expect(res.body.data.college_id).toBe(collegeA._id.toString());
  });

  it("College A cannot modify College B's config", async () => {
    await agentB.get("/api/enquiries/config").expect(200);
    const res = await agentA
      .put("/api/enquiries/config")
      .send({ title: "Hacked Title" })
      .expect(200);
    expect(res.body.data.title).toBe("Hacked Title");
    expect(res.body.data.college_id).toBe(collegeA._id.toString());

    const resB = await agentB.get("/api/enquiries/config").expect(200);
    expect(resB.body.data.title).toBe("Enquiry Form");
  });

  it("body college_id/collegeCode is ignored or rejected (tenant isolation)", async () => {
    const res = await agentA
      .put("/api/enquiries/config")
      .send({
        title: "Test",
        collegeCode: "COLB",
      })
      .expect(200);
    expect(res.body.data.college_id).toBe(collegeA._id.toString());
    expect(res.body.data.collegeCode).toBe("cola");
    expect(res.body.data.title).toBe("Test");

    const tamperRes = await agentA
      .put("/api/enquiries/config")
      .send({
        title: "Tamper",
        college_id: collegeB._id.toString(),
      });
    expect(tamperRes.status).toBe(403);
    expect(tamperRes.body.error.code).toBe("COLLEGE_ISOLATION_VIOLATION");
  });

  it("default config created once even with concurrent first calls", async () => {
    const promises = Array(5)
      .fill(null)
      .map(() => agentA.get("/api/enquiries/config"));
    const responses = await Promise.all(promises);
    responses.forEach((r) => expect(r.status).toBe(200));
    const first = responses[0].body.data;
    responses.forEach((r) => {
      expect(r.body.data.version).toBe(first.version);
      expect(r.body.data.fields.length).toBe(first.fields.length);
    });
    const count = await EnquiryFormConfig.countDocuments({ college_id: collegeA._id });
    expect(count).toBe(1);
  });
});
