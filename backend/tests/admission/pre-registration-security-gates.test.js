const request = require("supertest");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createStudent,
  createDepartment,
  createCourse,
} = require("../helpers/factories");
const app = require("../../app");

const AuthSession = require("../../src/models/authSession.model");
const Student = require("../../src/models/student.model");
const User = require("../../src/models/user.model");
const FeeStructure = require("../../src/models/feeStructure.model");
const StudentFee = require("../../src/models/studentFee.model");
const CollegeEmailConfig = require("../../src/models/collegeEmailConfig.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");

const issueStudentSessionCookie = async ({ user, collegeId }) => {
  const sessionId = crypto.randomUUID();
  await AuthSession.create({
    sessionId,
    user_id: user._id,
    college_id: collegeId,
    role: user.role,
    refreshTokenHash: `hash-${sessionId}`,
    isActive: true,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  const token = jwt.sign(
    {
      id: user._id.toString(),
      role: user.role,
      college_id: collegeId ? collegeId.toString() : null,
      tokenVersion: user.tokenVersion || 0,
      sessionId,
    },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }
  );

  return `token=${token}`;
};

describe("Pre-Registration Security, Upload & Setup Gates (#605, #606, #607)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  describe("#605 — studentMiddleware & mock payment route hardening", () => {
    it("rejects PENDING student with 403 STUDENT_NOT_APPROVED across Razorpay, Stripe, Dashboard, and Mock routes", async () => {
      const college = await createCollege({ code: "GATE605A", setupCompleted: true });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      const user = await createUser({
        email: "pending.gate@test.com",
        password: "Test@123",
        role: "STUDENT",
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: dept._id,
        course_id: course._id,
        email: "pending.gate@test.com",
        status: "PENDING",
      });

      const cookie = await issueStudentSessionCookie({ user, collegeId: college._id });

      const routes = [
        { method: "post", url: "/api/razorpay/create-order", body: { installmentName: "Inst 1" } },
        { method: "post", url: "/api/razorpay/verify-payment", body: {} },
        { method: "post", url: "/api/razorpay/payment-failed", body: {} },
        { method: "post", url: "/api/stripe/create-checkout-session", body: { installmentName: "Inst 1" } },
        { method: "post", url: "/api/stripe/confirm-payment", body: { sessionId: "cs_test" } },
        { method: "get", url: "/api/dashboard/student" },
        { method: "post", url: "/api/student/payments/mock-success", body: { installmentName: "Inst 1" } },
      ];

      for (const route of routes) {
        const reqBuilder = request(app)[route.method](route.url).set("Cookie", cookie);
        if (route.body) reqBuilder.send(route.body);
        const res = await reqBuilder;
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("STUDENT_NOT_APPROVED");
      }
    });

    it("rejects non-STUDENT roles on /api/student/payments/mock-success with 403 FORBIDDEN_ROLE", async () => {
      const college = await createCollege({ code: "GATE605B", setupCompleted: true });
      const admin = await createUser({
        email: "admin.mock@test.com",
        password: "Test@123",
        role: "COLLEGE_ADMIN",
        college_id: college._id,
        isActive: true,
      });

      const cookie = await issueStudentSessionCookie({ user: admin, collegeId: college._id });

      const res = await request(app)
        .post("/api/student/payments/mock-success")
        .set("Cookie", cookie)
        .send({ installmentName: "Inst 1" });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN_ROLE");
    });

    it("blocks /api/student/payments/mock-success in production and processes APPROVED student in test env", async () => {
      const college = await createCollege({ code: "GATE605C", setupCompleted: true });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      const user = await createUser({
        email: "approved.mock@test.com",
        password: "Test@123",
        role: "STUDENT",
        college_id: college._id,
        isActive: true,
      });

      const student = await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: dept._id,
        course_id: course._id,
        email: "approved.mock@test.com",
        status: "APPROVED",
      });

      const feeStructure = await FeeStructure.create({
        college_id: college._id,
        course_id: course._id,
        category: "GEN",
        totalFee: 10000,
        installments: [
          { name: "Inst 1", amount: 10000, dueDate: new Date(Date.now() + 86400000), order: 1 },
        ],
      });

      await StudentFee.create({
        student_id: student._id,
        college_id: college._id,
        course_id: course._id,
        academicYear: student.currentAcademicYear,
        feeStructure_id: feeStructure._id,
        totalFee: 10000,
        paidAmount: 0,
        installments: [
          { name: "Inst 1", amount: 10000, dueDate: new Date(Date.now() + 86400000), order: 1, status: "PENDING" },
        ],
      });

      const cookie = await issueStudentSessionCookie({ user, collegeId: college._id });

      // Block in production
      const origEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = "production";
      try {
        const prodRes = await request(app)
          .post("/api/student/payments/mock-success")
          .set("Cookie", cookie)
          .send({ installmentName: "Inst 1" });
        expect(prodRes.status).toBe(403);
        expect(prodRes.body.error.code).toBe("MOCK_PAYMENT_DISABLED");
      } finally {
        process.env.NODE_ENV = origEnv;
      }

      // Allowed in test/dev with req.college_id populated via collegeMiddleware
      const okRes = await request(app)
        .post("/api/student/payments/mock-success")
        .set("Cookie", cookie)
        .send({ installmentName: "Inst 1" });

      expect(okRes.status).toBe(200);
      expect(okRes.body.paidAmount).toBe(10000);

      const updatedFee = await StudentFee.findOne({ student_id: student._id });
      expect(updatedFee.paymentStatus).toBe("PAID");
    });
  });

  describe("#606 — Pre-upload setup gate, zero orphan GridFS files & public courses gate", () => {
    const getGridFsFileCount = async () => {
      return mongoose.connection.db.collection("fs.files").countDocuments();
    };

    it("rejects file uploads BEFORE persisting to GridFS when setupCompleted is false", async () => {
      const college = await createCollege({ code: "ORPHAN1", setupCompleted: false });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      const res = await request(app)
        .post(`/api/students/register/${college.code}`)
        .attach("sscMarksheet", Buffer.from("%PDF-1.4 dummy"), {
          filename: "marksheet.pdf",
          contentType: "application/pdf",
        })
        .field("fullName", "Orphan Test")
        .field("email", "orphan1@test.com")
        .field("password", "Pass@123456")
        .field("mobileNumber", "9876543210")
        .field("gender", "Male")
        .field("dateOfBirth", "2005-01-01")
        .field("addressLine", "123 Main St")
        .field("city", "Pune")
        .field("state", "Maharashtra")
        .field("pincode", "411001")
        .field("department_id", dept._id.toString())
        .field("course_id", course._id.toString())
        .field("admissionYear", 2026)
        .field("currentSemester", 1)
        .field("category", "GEN");

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("COLLEGE_SETUP_INCOMPLETE");
      expect(await getGridFsFileCount()).toBe(0);
    });

    it("rejects duplicate email registration BEFORE persisting uploaded files to GridFS", async () => {
      const college = await createCollege({ code: "ORPHAN2", setupCompleted: true });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      await createUser({
        email: "dup.file@test.com",
        password: "Test@123",
        role: "STUDENT",
        college_id: college._id,
      });

      const res = await request(app)
        .post(`/api/students/register/${college.code}`)
        .attach("sscMarksheet", Buffer.from("%PDF-1.4 dummy"), {
          filename: "marksheet.pdf",
          contentType: "application/pdf",
        })
        .field("fullName", "Dup File Test")
        .field("email", "dup.file@test.com")
        .field("password", "Pass@123456")
        .field("mobileNumber", "9876543210")
        .field("gender", "Female")
        .field("dateOfBirth", "2005-01-01")
        .field("addressLine", "123 Main St")
        .field("city", "Pune")
        .field("state", "Maharashtra")
        .field("pincode", "411001")
        .field("department_id", dept._id.toString())
        .field("course_id", course._id.toString())
        .field("admissionYear", 2026)
        .field("currentSemester", 1)
        .field("category", "GEN");

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("DUPLICATE_EMAIL");
      expect(await getGridFsFileCount()).toBe(0);
    });

    it("cleans up uploaded GridFS files and User if Student creation fails after upload", async () => {
      const college = await createCollege({ code: "ORPHAN3", setupCompleted: true });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      const createSpy = jest
        .spyOn(Student, "create")
        .mockRejectedValueOnce(new Error("Simulated DB failure"));

      try {
        const res = await request(app)
          .post(`/api/students/register/${college.code}`)
          .attach("sscMarksheet", Buffer.from("%PDF-1.4 dummy"), {
            filename: "marksheet.pdf",
            contentType: "application/pdf",
          })
          .field("fullName", "Rollback Test")
          .field("email", "rollback.file@test.com")
          .field("password", "Pass@123456")
          .field("mobileNumber", "9876543210")
          .field("gender", "Male")
          .field("dateOfBirth", "2005-01-01")
          .field("addressLine", "123 Main St")
          .field("city", "Pune")
          .field("state", "Maharashtra")
          .field("pincode", "411001")
          .field("department_id", dept._id.toString())
          .field("course_id", course._id.toString())
          .field("admissionYear", 2026)
          .field("currentSemester", 1)
          .field("category", "GEN");

        expect(res.status).toBe(500);
        expect(await getGridFsFileCount()).toBe(0);
        expect(await User.findOne({ email: "rollback.file@test.com" })).toBeNull();
      } finally {
        createSpy.mockRestore();
      }
    });

    it("blocks public courses list when setupCompleted is false while keeping /public/departments notice payload intact", async () => {
      const college = await createCollege({ code: "PUBGATE1", setupCompleted: false });
      const dept = await createDepartment({ college_id: college._id });
      await createCourse({ college_id: college._id, department_id: dept._id });

      const deptRes = await request(app).get(`/api/public/departments/${college.code}`);
      expect(deptRes.status).toBe(200);
      expect(deptRes.body.setupCompleted).toBe(false);
      expect(deptRes.body.departments).toEqual([]);

      const courseRes = await request(app).get(
        `/api/public/courses/${college.code}/department/${dept._id}`
      );
      expect(courseRes.status).toBe(403);
      expect(courseRes.body.code).toBe("COLLEGE_SETUP_INCOMPLETE");
      expect(courseRes.body.setupCompleted).toBe(false);

      await college.updateOne({ setupCompleted: true });

      const openCourseRes = await request(app).get(
        `/api/public/courses/${college.code}/department/${dept._id}`
      );
      expect(openCourseRes.status).toBe(200);
      expect(Array.isArray(openCourseRes.body)).toBe(true);
      expect(openCourseRes.body.length).toBe(1);
    });
  });

  describe("#607 — setup-status & setup-complete payment gateway readiness", () => {
    it("surfaces paymentGatewayConfigured in setup-status and returns warning/conditional enforcement on setup-complete", async () => {
      const college = await createCollege({ code: "PAYGATE1", setupCompleted: false });
      const admin = await createUser({
        email: "admin.paygate@test.com",
        password: "Test@123",
        role: "COLLEGE_ADMIN",
        college_id: college._id,
        isActive: true,
      });

      const dept = await createDepartment({ college_id: college._id, createdBy: admin._id });
      const course = await createCourse({
        college_id: college._id,
        department_id: dept._id,
        createdBy: admin._id,
      });
      await FeeStructure.create({
        college_id: college._id,
        course_id: course._id,
        category: "GEN",
        academicYear: "2026-2027",
        totalFee: 40000,
        installments: [{ name: "Sem 1", amount: 40000, dueDate: new Date("2026-08-01"), order: 1 }],
      });
      await CollegeEmailConfig.create({
        collegeId: college._id,
        smtp: { host: "smtp.test.com", port: 587, secure: false },
        credentials: { user: "noreply@paygate1.test.com", pass: "encrypted" },
        fromEmail: "noreply@paygate1.test.com",
        fromName: "PayGate College",
        isActive: true,
        verifiedBy: admin._id,
      });

      const agent = request.agent(app);
      await agent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

      // 1. No gateway yet
      const statusBefore = await agent.get("/api/college/setup-status").expect(200);
      expect(statusBefore.body.data.paymentGatewayConfigured).toBe(false);
      expect(statusBefore.body.data.activePaymentGateways).toEqual([]);
      expect(statusBefore.body.data.steps.paymentGateway).toBe(false);

      // 2. Reject when caller explicitly requires payment gateway
      const strictRes = await agent
        .post("/api/college/setup-complete")
        .send({ requirePaymentGateway: true })
        .expect(400);
      expect(strictRes.body.error.code).toBe("PAYMENT_GATEWAY_NOT_CONFIGURED");

      // 3. Default setup-complete still succeeds for offline colleges with warning
      const offlineComplete = await agent.post("/api/college/setup-complete").send({}).expect(200);
      expect(offlineComplete.body.paymentGatewayConfigured).toBe(false);
      expect(offlineComplete.body.warning).toContain("No online payment gateway");

      // 4. Configure active Razorpay gateway
      await CollegePaymentConfig.create({
        collegeId: college._id,
        gatewayCode: "razorpay",
        credentials: { keyId: "enc_key", keySecret: "enc_secret" },
        isActive: true,
      });

      const statusAfter = await agent.get("/api/college/setup-status").expect(200);
      expect(statusAfter.body.data.paymentGatewayConfigured).toBe(true);
      expect(statusAfter.body.data.activePaymentGateways).toEqual(["razorpay"]);
      expect(statusAfter.body.data.steps.paymentGateway).toBe(true);
    });
  });

  describe("setup-status staff count uses STAFF_ROLES and isActive filter", () => {
    const loginAsCollegeAdmin = async (college, adminEmail) => {
      const admin = await createUser({
        email: adminEmail,
        password: "Test@123",
        role: "COLLEGE_ADMIN",
        college_id: college._id,
        isActive: true,
      });
      const agent = request.agent(app);
      await agent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);
      return agent;
    };

    it("only COLLEGE_ADMIN -> staffAdded 0 and steps.staff false", async () => {
      const college = await createCollege({ code: "STAFF0", setupCompleted: false, email: "staff0@test.com" });
      const agent = await loginAsCollegeAdmin(college, "admin.staff0@test.com");

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(0);
      expect(res.body.data.steps.staff).toBe(false);
    });

    it("one active TEACHER -> staffAdded 1 and steps.staff true", async () => {
      const college = await createCollege({ code: "STAFF1", setupCompleted: false, email: "staff1@test.com" });
      const agent = await loginAsCollegeAdmin(college, "admin.staff1@test.com");
      await createUser({
        email: "teacher1@test.com",
        password: "Test@123",
        role: "TEACHER",
        college_id: college._id,
        isActive: true,
      });

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(1);
      expect(res.body.data.steps.staff).toBe(true);
    });

    it("only inactive TEACHER -> staffAdded 0 and steps.staff false", async () => {
      const college = await createCollege({ code: "STAFF2", setupCompleted: false, email: "staff2@test.com" });
      const agent = await loginAsCollegeAdmin(college, "admin.staff2@test.com");
      await createUser({
        email: "teacher.inactive@test.com",
        password: "Test@123",
        role: "TEACHER",
        college_id: college._id,
        isActive: false,
      });

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(0);
      expect(res.body.data.steps.staff).toBe(false);
    });

    it("user without isActive field (legacy) is counted", async () => {
      const college = await createCollege({ code: "STAFF3", setupCompleted: false, email: "staff3@test.com" });
      const agent = await loginAsCollegeAdmin(college, "admin.staff3@test.com");
      // Create user directly to bypass factory default isActive: true
      const User = require("../../src/models/user.model");
      await User.create({
        name: "Legacy Teacher",
        email: "legacy.teacher@test.com",
        password: "Test@123",
        role: "TEACHER",
        college_id: college._id,
        // isActive field omitted - should be treated as active
        tokenVersion: 0,
      });

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(1);
      expect(res.body.data.steps.staff).toBe(true);
    });

    it("STUDENT and PARENT_GUARDIAN are not counted", async () => {
      const college = await createCollege({ code: "STAFF4", setupCompleted: false, email: "staff4@test.com" });
      const agent = await loginAsCollegeAdmin(college, "admin.staff4@test.com");
      await createUser({
        email: "student.staff4@test.com",
        password: "Test@123",
        role: "STUDENT",
        college_id: college._id,
        isActive: true,
      });
      await createUser({
        email: "parent.staff4@test.com",
        password: "Test@123",
        role: "PARENT_GUARDIAN",
        college_id: college._id,
        isActive: true,
      });

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(0);
      expect(res.body.data.steps.staff).toBe(false);
    });

    it("staff of another college are not counted", async () => {
      const college1 = await createCollege({ code: "STAFF5A", setupCompleted: false, email: "staff5a@test.com" });
      const college2 = await createCollege({ code: "STAFF5B", setupCompleted: false, email: "staff5b@test.com" });

      const agent = await loginAsCollegeAdmin(college1, "admin.staff5a@test.com");
      await createUser({
        email: "teacher.college2@test.com",
        password: "Test@123",
        role: "TEACHER",
        college_id: college2._id,
        isActive: true,
      });

      const res = await agent.get("/api/college/setup-status").expect(200);
      expect(res.body.data.staffAdded).toBe(0);
      expect(res.body.data.steps.staff).toBe(false);
    });
  });
});
