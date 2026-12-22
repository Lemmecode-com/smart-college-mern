const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const Student = require("../../src/models/student.model");
const User = require("../../src/models/user.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const {
  generateFormToken,
} = require("../../src/services/enquirySubmission.service");
const { enquirySubmitLimiter } = require("../../src/middlewares/rateLimit.middleware");
const app = require("../../app");

describe("Enquiry No Admission / Student Side-Effects (#615 Step 9B)", () => {
  let college, dept, course, adminUser, officerUser;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    for (const ip of ["127.0.0.1", "::1", "unknown"]) {
      enquirySubmitLimiter.resetKey(`ip:${ip}:college:noadm`);
    }

    college = await createCollege({ name: "NoAdm College", code: "NOADM", email: "noadm@test.com" });
    adminUser = await createUser({
      email: "admin.noadm@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: college._id,
    });
    officerUser = await createUser({
      email: "officer.noadm@test.com",
      password: "Test@123",
      role: ROLE.ADMISSION_OFFICER,
      college_id: college._id,
    });
    await permService.initializeDefaultPermissions();
    dept = await createDepartment({ college_id: college._id, name: "IT" });
    course = await createCourse({
      college_id: college._id,
      department_id: dept._id,
      name: "BSc IT",
    });

    await createStudent({
      college_id: college._id,
      department_id: dept._id,
      course_id: course._id,
      email: "existing.student@test.com",
    });

    await EnquiryFormConfig.create({
      college_id: college._id,
      collegeCode: "noadm",
      isEnabled: true,
      isPublished: true,
      publishedAt: new Date(),
      version: 1,
      title: "Admission Enquiry",
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", required: true, enabled: true, order: 0 },
        { key: "email", source: "LIBRARY", type: "email", label: "Email", required: true, enabled: true, order: 1 },
        { key: "phone", source: "LIBRARY", type: "phone", label: "Phone", required: true, enabled: true, order: 2 },
        { key: "department", source: "LIBRARY", type: "department", label: "Department", required: true, enabled: true, order: 3 },
        { key: "course", source: "LIBRARY", type: "course", label: "Course", required: true, enabled: true, order: 4 },
      ],
    });
  });

  it("public submission creates no Student and no User documents", async () => {
    const initialStudentCount = await Student.countDocuments({});
    const initialUserCount = await User.countDocuments({});

    const res = await request(app)
      .post("/api/public/enquiry/NOADM/submit")
      .send({
        formToken: generateFormToken("noadm", Date.now() - 5000),
        fullName: "Prospective Applicant",
        email: "applicant.new@test.com",
        phone: "9876543210",
        department: dept._id.toString(),
        course: course._id.toString(),
      })
      .expect(201);

    expect(res.body.data.enquiryNumber).toMatch(/^ENQ-\d{6}-\d{4}$/);
    expect(await Student.countDocuments({})).toBe(initialStudentCount);
    expect(await User.countDocuments({})).toBe(initialUserCount);

    const saved = await CollegeEnquiry.findOne({
      college_id: college._id,
      enquiryNumber: res.body.data.enquiryNumber,
    }).lean();
    expect(saved.status).toBe("NEW");
    expect(saved.convertedStudentId).toBeNull();
  });

  it("CRM status API rejects CONVERTED for both COLLEGE_ADMIN and ADMISSION_OFFICER", async () => {
    const enq = await CollegeEnquiry.create({
      college_id: college._id,
      enquiryNumber: "ENQ-202612-0099",
      status: "CONTACTED",
      fullName: "Prospect Two",
      email: "two@test.com",
      source: { channel: "NOVAA_LINK" },
    });

    const initialStudentCount = await Student.countDocuments({});

    for (const email of ["admin.noadm@test.com", "officer.noadm@test.com"]) {
      const agent = request.agent(app);
      await agent.post("/api/auth/login").send({ email, password: "Test@123" }).expect(200);

      const res = await agent
        .patch(`/api/enquiries/${enq._id}/status`)
        .send({ status: "CONVERTED" })
        .expect(400);
      expect(res.body.error.code).toBe("ENQUIRY_STATUS_NOT_ALLOWED");
    }

    const fresh = await CollegeEnquiry.findById(enq._id).lean();
    expect(fresh.status).toBe("CONTACTED");
    expect(fresh.convertedStudentId).toBeNull();
    expect(await Student.countDocuments({})).toBe(initialStudentCount);
  });
});
