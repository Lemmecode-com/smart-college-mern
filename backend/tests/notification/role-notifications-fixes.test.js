const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
} = require("../helpers/factories");
const app = require("../../app");
const Notification = require("../../src/models/notification.model");

const PW = "Test@123";

const login = async (user) => {
  const agent = request.agent(app);
  await agent
    .post("/api/auth/login")
    .send({ email: user.email, password: PW })
    .expect(200);
  return agent;
};

describe("Role-based Notification Visibility & Safety Fixes", () => {
  let collegeA;
  let collegeB;
  let adminA;
  let principalA;
  let accountantA;
  let teacherA;
  let deptB;

  let adminAgent;
  let principalAgent;
  let accountantAgent;
  let teacherAgent;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();

    collegeA = await createCollege({
      code: "NFIXA",
      name: "Notification Fix College A",
      email: "nfixa@test.com",
    });
    collegeB = await createCollege({
      code: "NFIXB",
      name: "Notification Fix College B",
      email: "nfixb@test.com",
    });

    adminA = await createUser({
      email: "admin.nfix@test.com",
      password: PW,
      role: "COLLEGE_ADMIN",
      college_id: collegeA._id,
      isActive: true,
    });

    principalA = await createUser({
      email: "principal.nfix@test.com",
      password: PW,
      role: "PRINCIPAL",
      college_id: collegeA._id,
      isActive: true,
    });

    accountantA = await createUser({
      email: "accountant.nfix@test.com",
      password: PW,
      role: "ACCOUNTANT",
      college_id: collegeA._id,
      isActive: true,
    });

    teacherA = await createUser({
      email: "teacher.nfix@test.com",
      password: PW,
      role: "TEACHER",
      college_id: collegeA._id,
      isActive: true,
    });

    deptB = await createDepartment({
      college_id: collegeB._id,
      name: "Mechanical Engineering",
      code: "MECH",
      createdBy: adminA._id,
    });

    adminAgent = await login(adminA);
    principalAgent = await login(principalA);
    accountantAgent = await login(accountantA);
    teacherAgent = await login(teacherA);
  });

  it("ACCOUNTANT receives SYSTEM FEE urgent alerts and COLLEGE_ADMIN ALL notices, without seeing STUDENTS-only notices", async () => {
    const systemFeeAlert = await Notification.create({
      college_id: collegeA._id,
      createdByRole: "SYSTEM",
      createdBy: null,
      title: "URGENT: Registration Payment Amount Mismatch",
      message: "Manual Finance reconciliation is required.",
      type: "FEE",
      priority: "URGENT",
      target: "INDIVIDUAL",
      target_users: [accountantA._id],
    });

    const allRes = await adminAgent
      .post("/api/notifications/admin/create")
      .send({
        title: "College Annual Day",
        message: "Open to all staff and students.",
        type: "EVENT",
        target: "ALL",
      })
      .expect(201);
    const allId = allRes.body.data.notification._id;

    const studentRes = await adminAgent
      .post("/api/notifications/admin/create")
      .send({
        title: "Student Library Notice",
        message: "Only for students.",
        type: "GENERAL",
        target: "STUDENTS",
      })
      .expect(201);
    const studentOnlyId = studentRes.body.data.notification._id;

    const countRes = await accountantAgent
      .get("/api/notifications/count/admin")
      .expect(200);
    expect(countRes.body.data.total).toBe(2);

    const bellRes = await accountantAgent
      .get("/api/notifications/unread/bell")
      .expect(200);
    const bellIds = (bellRes.body.data || []).map((n) => n._id);
    expect(bellIds).toContain(systemFeeAlert._id.toString());
    expect(bellIds).toContain(allId);
    expect(bellIds).not.toContain(studentOnlyId);

    const listRes = await accountantAgent
      .get("/api/notifications/admin/read")
      .expect(200);
    const listIds = (listRes.body.data.myNotifications || []).map((n) => n._id);
    expect(listIds).toContain(systemFeeAlert._id.toString());
    expect(listIds).toContain(allId);
    expect(listIds).not.toContain(studentOnlyId);

    await accountantAgent
      .get(`/api/notifications/${systemFeeAlert._id}`)
      .expect(200);
    await accountantAgent
      .get(`/api/notifications/${studentOnlyId}`)
      .expect(404);
  });

  it("PRINCIPAL receives COLLEGE_ADMIN ALL announcements in bell, count, list, and detail view", async () => {
    const allRes = await adminAgent
      .post("/api/notifications/admin/create")
      .send({
        title: "College Closed Tomorrow",
        message: "Public holiday.",
        type: "GENERAL",
        target: "ALL",
      })
      .expect(201);
    const allId = allRes.body.data.notification._id;

    const countRes = await principalAgent
      .get("/api/notifications/count/admin")
      .expect(200);
    expect(countRes.body.data.total).toBe(1);

    const bellRes = await principalAgent
      .get("/api/notifications/unread/bell")
      .expect(200);
    expect((bellRes.body.data || []).map((n) => n._id)).toContain(allId);

    const listRes = await principalAgent
      .get("/api/notifications/admin/read")
      .expect(200);
    expect(
      (listRes.body.data.myNotifications || []).map((n) => n._id),
    ).toContain(allId);

    await principalAgent.get(`/api/notifications/${allId}`).expect(200);
  });

  it("updateNotification and deleteNotification return 403 cleanly on SYSTEM notifications (createdBy: null)", async () => {
    const systemNotif = await Notification.create({
      college_id: collegeA._id,
      createdByRole: "SYSTEM",
      createdBy: null,
      title: "System Alert",
      message: "System generated alert.",
      type: "FEE",
      target: "INDIVIDUAL",
      target_users: [adminA._id],
    });

    await adminAgent
      .put(`/api/notifications/edit-note/${systemNotif._id}`)
      .send({ title: "Tampered" })
      .expect(403);

    await adminAgent
      .delete(`/api/notifications/delete-note/${systemNotif._id}`)
      .expect(403);
  });

  it("createTeacherNotification rejects target_department from another college", async () => {
    await teacherAgent
      .post("/api/notifications/teacher/create")
      .send({
        title: "Cross-college notice",
        message: "Should fail.",
        target: "DEPARTMENT",
        target_department: deptB._id.toString(),
      })
      .expect(403);
  });
});
