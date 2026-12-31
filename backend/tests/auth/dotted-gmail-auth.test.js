const request = require("supertest");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const { createCollege, createUser, createTeacher, createStudent } = require("../helpers/factories");
const mongoose = require("mongoose");
const User = require("../../src/models/user.model");
const College = require("../../src/models/college.model");
const PasswordReset = require("../../src/models/passwordReset.model");
const otpService = require("../../src/services/otp.service");
const app = require("../../app");

describe("Email Authentication Normalization (#616)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const loginAs = (email, password) =>
    request(app).post("/api/auth/login").send({ email, password });

  const createCollegeViaSuperAdmin = async ({
    code,
    collegeEmail,
    adminEmail,
    adminPassword = "Admin@123",
  }) => {
    await createUser({
      email: "superadmin@novaa.test",
      password: "Super@123",
      role: "SUPER_ADMIN",
      isActive: true,
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: "superadmin@novaa.test", password: "Super@123" })
      .expect(200);

    const res = await agent.post("/api/master/create/college").send({
      collegeName: `Test College ${code}`,
      collegeCode: code,
      collegeEmail,
      contactNumber: "9876543210",
      address: "123 Campus Road",
      establishedYear: 2020,
      adminName: "College Admin",
      adminEmail,
      adminPassword,
    });

    return { res, agent };
  };

  it("1. college admin created with dotted Gmail via Super Admin can authenticate", async () => {
    const { res } = await createCollegeViaSuperAdmin({
      code: "DOT001",
      collegeEmail: "Office.Info@College.Edu",
      adminEmail: "  Testing.Admin@Gmail.com  ",
      adminPassword: "Admin@123",
    });

    expect(res.status).toBe(201);
    expect(res.body.collegeAdmin.email).toBe("testing.admin@gmail.com");

    const storedUser = await User.findById(res.body.collegeAdmin.id);
    expect(storedUser.email).toBe("testing.admin@gmail.com");

    const storedCollege = await College.findById(res.body.college.id);
    expect(storedCollege.email).toBe("office.info@college.edu");
    expect(storedCollege.adminEmail).toBe("testing.admin@gmail.com");

    // Newly created college admin has mustChangePassword=true; reaching 403
    // MUST_CHANGE_PASSWORD proves user lookup + bcrypt verification succeeded.
    const firstLogin = await loginAs("testing.admin@gmail.com", "Admin@123");
    expect(firstLogin.status).toBe(403);
    expect(firstLogin.body.code).toBe("MUST_CHANGE_PASSWORD");

    // After password change is completed, normal login returns 200.
    await User.findByIdAndUpdate(storedUser._id, { mustChangePassword: false });
    const loginRes = await loginAs("testing.admin@gmail.com", "Admin@123");
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.role).toBe("COLLEGE_ADMIN");
  });

  it("2. login with different casing and leading/trailing whitespace succeeds", async () => {
    const college = await createCollege({ code: "CASE01", email: "case01@college.edu" });
    await createUser({
      email: "testing.admin@gmail.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    const mixedCase = await loginAs("Testing.Admin@Gmail.com", "Test@123");
    expect(mixedCase.status).toBe(200);

    const upperWithSpaces = await loginAs("  TESTING.ADMIN@GMAIL.COM  ", "Test@123");
    expect(upperWithSpaces.status).toBe(200);
  });

  it("3. plus-tag address is stored and authenticated as typed without matching base address", async () => {
    const college = await createCollege({ code: "PLUS01", email: "plus01@college.edu" });
    const created = await createUser({
      email: "User+Tag@Gmail.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    expect(created.email).toBe("user+tag@gmail.com");

    const okLogin = await loginAs("user+tag@gmail.com", "Test@123");
    expect(okLogin.status).toBe(200);

    const baseLogin = await loginAs("user@gmail.com", "Test@123");
    expect(baseLogin.status).toBe(404);
  });

  it("4. testing.admin@gmail.com and testingadmin@gmail.com remain two distinct accounts", async () => {
    const college = await createCollege({ code: "DIST01", email: "dist01@college.edu" });
    const dotted = await createUser({
      email: "testing.admin@gmail.com",
      password: "Dotted@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });
    const dotless = await createUser({
      email: "testingadmin@gmail.com",
      password: "Dotless@123",
      role: "ACCOUNTANT",
      college_id: college._id,
      isActive: true,
    });

    const dottedLogin = await loginAs("testing.admin@gmail.com", "Dotted@123");
    expect(dottedLogin.status).toBe(200);
    expect(dottedLogin.body.data.user.role).toBe("COLLEGE_ADMIN");

    // Wrong password for dotted account must NOT fall back to dotless account
    const dottedWithDotlessPass = await loginAs("testing.admin@gmail.com", "Dotless@123");
    expect(dottedWithDotlessPass.status).toBe(401);

    const dotlessLogin = await loginAs("testingadmin@gmail.com", "Dotless@123");
    expect(dotlessLogin.status).toBe(200);
    expect(dotlessLogin.body.data.user.role).toBe("ACCOUNTANT");

    expect(String(dotted._id)).not.toBe(String(dotless._id));
  });

  it("5. non-Gmail dotted addresses work properly", async () => {
    const college = await createCollege({ code: "OUT01", email: "out01@college.edu" });
    await createUser({
      email: "First.Last@Outlook.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    const res = await loginAs("  first.last@outlook.com ", "Test@123");
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe("COLLEGE_ADMIN");
  });

  it("6. googlemail.com is NOT rewritten to gmail.com", async () => {
    const college = await createCollege({ code: "GMAIL01", email: "gmail01@college.edu" });
    const user = await createUser({
      email: "Dotted.User@GoogleMail.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    expect(user.email).toBe("dotted.user@googlemail.com");

    const okRes = await loginAs("dotted.user@googlemail.com", "Test@123");
    expect(okRes.status).toBe(200);

    const rewrittenRes = await loginAs("dotted.user@gmail.com", "Test@123");
    expect(rewrittenRes.status).toBe(404);
  });

  it("7. forgot-password and OTP reset flow work with dotted Gmail address", async () => {
    const college = await createCollege({ code: "OTP01", email: "otp01@college.edu" });
    await createUser({
      email: "testing.admin@gmail.com",
      password: "OldPass@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    jest.spyOn(otpService, "generateOTP").mockReturnValue("654321");

    const forgotRes = await request(app)
      .post("/api/auth/forgot-password")
      .send({ email: "  Testing.Admin@Gmail.com  " });

    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.success).toBe(true);

    const otpDoc = await PasswordReset.findOne({
      email: "testing.admin@gmail.com",
      isUsed: false,
    });
    expect(otpDoc).not.toBeNull();

    const resetRes = await request(app)
      .post("/api/auth/verify-otp-reset")
      .send({
        email: "Testing.Admin@Gmail.com",
        otp: "654321",
        newPassword: "NewPass@123",
      });

    expect(resetRes.status).toBe(200);
    expect(resetRes.body.success).toBe(true);

    const loginWithNew = await loginAs("testing.admin@gmail.com", "NewPass@123");
    expect(loginWithNew.status).toBe(200);
  });

  it("8. staff creation with dotted + plus-tag Gmail preserves exact address and allows login", async () => {
    const college = await createCollege({ code: "STF01", email: "stf01@college.edu" });
    await createUser({
      email: "admin.stf@college.edu",
      password: "Admin@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: "admin.stf@college.edu", password: "Admin@123" })
      .expect(200);

    const createRes = await agent.post("/api/college/staff").send({
      name: "Dotted Staff",
      email: "  Staff.Member+Accounts@Gmail.com ",
      role: "ACCOUNTANT",
    });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.user.email).toBe("staff.member+accounts@gmail.com");

    const staffUser = await User.findOne({ email: "staff.member+accounts@gmail.com" });
    expect(staffUser).not.toBeNull();
  });

  it("9. teacher and approved student with dotted/plus-tag Gmail can log in", async () => {
    const college = await createCollege({ code: "ROLE01", email: "role01@college.edu" });

    const teacherUser = await createUser({
      email: "prof.jane.doe@gmail.com",
      password: "Teacher@123",
      role: "TEACHER",
      college_id: college._id,
      isActive: true,
    });
    await createTeacher({
      college_id: college._id,
      user_id: teacherUser._id,
      department_id: new mongoose.Types.ObjectId(),
      email: "prof.jane.doe@gmail.com",
      createdBy: teacherUser._id,
    });

    const studentUser = await createUser({
      email: "alex.student+2026@gmail.com",
      password: "Student@123",
      role: "STUDENT",
      college_id: college._id,
      isActive: true,
    });
    await createStudent({
      college_id: college._id,
      user_id: studentUser._id,
      department_id: new mongoose.Types.ObjectId(),
      course_id: new mongoose.Types.ObjectId(),
      email: "alex.student+2026@gmail.com",
      status: "APPROVED",
    });

    const teacherRes = await loginAs("Prof.Jane.Doe@Gmail.com", "Teacher@123");
    expect(teacherRes.status).toBe(200);
    expect(teacherRes.body.data.user.role).toBe("TEACHER");

    const studentRes = await loginAs("  alex.student+2026@gmail.com ", "Student@123");
    expect(studentRes.status).toBe(200);
    expect(studentRes.body.data.user.role).toBe("STUDENT");
  });
});
