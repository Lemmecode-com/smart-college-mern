const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const Permission = require("../../src/models/permission.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

describe("Enquiry Config — role matrix", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });
  beforeEach(async () => { await clearTestDb(); });

  let college, adminUser, aoUser, principalUser, teacherUser, studentUser;
  let agentAdmin, agentAO, agentPrincipal, agentTeacher, agentStudent;

  beforeEach(async () => {
    college = await createCollege({ code: "ROLE", email: "role@test.com" });
    
    adminUser = await createUser({ email: "admin@test.com", password: "Test@123", role: ROLE.COLLEGE_ADMIN, college_id: college._id });
    aoUser = await createUser({ email: "ao@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: college._id });
    principalUser = await createUser({ email: "principal@test.com", password: "Test@123", role: ROLE.PRINCIPAL, college_id: college._id });
    teacherUser = await createUser({ email: "teacher@test.com", password: "Test@123", role: ROLE.TEACHER, college_id: college._id });
    studentUser = await createUser({ email: "student@test.com", password: "Test@123", role: ROLE.STUDENT, college_id: college._id });
    
    await permService.initializeDefaultPermissions();

    // Login all users using agents
    agentAdmin = request.agent(app);
    await agentAdmin.post("/api/auth/login").send({ email: "admin@test.com", password: "Test@123" }).expect(200);
    
    agentAO = request.agent(app);
    await agentAO.post("/api/auth/login").send({ email: "ao@test.com", password: "Test@123" }).expect(200);
    
    agentPrincipal = request.agent(app);
    await agentPrincipal.post("/api/auth/login").send({ email: "principal@test.com", password: "Test@123" }).expect(200);
    
    agentTeacher = request.agent(app);
    await agentTeacher.post("/api/auth/login").send({ email: "teacher@test.com", password: "Test@123" }).expect(200);
    
    agentStudent = request.agent(app);
    await agentStudent.post("/api/auth/login").send({ email: "student@test.com", password: "Test@123" }).expect(200);
  });

  const testReadAccess = async (agent, shouldPass = true) => {
    const res = await agent.get("/api/enquiries/config");
    if (shouldPass) {
      expect(res.status).toBe(200);
      expect(res.body.data).toBeDefined();
    } else {
      expect([401, 403]).toContain(res.status);
    }
  };

  const testPreviewAccess = async (agent, shouldPass = true) => {
    const res = await agent.get("/api/enquiries/config/preview");
    if (shouldPass) {
      expect(res.status).toBe(200);
    } else {
      expect([401, 403]).toContain(res.status);
    }
  };

  const testWriteAccess = async (agent, shouldPass = true) => {
    const res = await agent.put("/api/enquiries/config").send({ title: "Updated" });
    if (shouldPass) {
      expect(res.status).toBe(200);
    } else {
      expect([401, 403]).toContain(res.status);
    }
  };

  const testPublishAccess = async (agent, shouldPass = true) => {
    const res = await agent.post("/api/enquiries/config/publish");
    if (shouldPass) {
      expect(res.status).toBe(200);
    } else {
      expect([401, 403]).toContain(res.status);
    }
  };

  const testUnpublishAccess = async (agent, shouldPass = true) => {
    const res = await agent.post("/api/enquiries/config/unpublish");
    if (shouldPass) {
      expect(res.status).toBe(200);
    } else {
      expect([401, 403]).toContain(res.status);
    }
  };

  it("COLLEGE_ADMIN: full access (read, preview, write, publish, unpublish)", async () => {
    await testReadAccess(agentAdmin, true);
    await testPreviewAccess(agentAdmin, true);
    await testWriteAccess(agentAdmin, true);
    await testPublishAccess(agentAdmin, true);
    await testUnpublishAccess(agentAdmin, true);
  });

  it("ADMISSION_OFFICER: read-only (403 on write/publish/unpublish)", async () => {
    await testReadAccess(agentAO, true);
    await testPreviewAccess(agentAO, true);
    await testWriteAccess(agentAO, false);
    await testPublishAccess(agentAO, false);
    await testUnpublishAccess(agentAO, false);
  });

  it("PRINCIPAL: read-only (403 on write/publish/unpublish)", async () => {
    await testReadAccess(agentPrincipal, true);
    await testPreviewAccess(agentPrincipal, true);
    await testWriteAccess(agentPrincipal, false);
    await testPublishAccess(agentPrincipal, false);
    await testUnpublishAccess(agentPrincipal, false);
  });

  it("TEACHER: rejected (403)", async () => {
    await testReadAccess(agentTeacher, false);
    await testPreviewAccess(agentTeacher, false);
    await testWriteAccess(agentTeacher, false);
  });

  it("STUDENT: rejected (403)", async () => {
    await testReadAccess(agentStudent, false);
    await testPreviewAccess(agentStudent, false);
    await testWriteAccess(agentStudent, false);
  });

  it("unauthenticated: rejected (401)", async () => {
    const res = await request(app).get("/api/enquiries/config");
    expect(res.status).toBe(401);
  });
});
