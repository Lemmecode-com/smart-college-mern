const request = require("supertest");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const app = require("../../app");

const FeeStructure = require("../../src/models/feeStructure.model");
const Student = require("../../src/models/student.model");
const StudentFee = require("../../src/models/studentFee.model");

describe("BULK APPROVE STUDENTS — POST /api/students/bulk-approve", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
  });

  const setupContext = async ({ collegeCode = "BLK" } = {}) => {
    const college = await createCollege({
      code: collegeCode,
      name: `${collegeCode} College`,
    });

    const admin = await createUser({
      email: `admin.${collegeCode.toLowerCase()}@test.com`,
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    const department = await createDepartment({
      college_id: college._id,
      name: "Computer Science and Engineering",
      code: "CSE",
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "B.Tech CSE",
      code: "CSE",
      durationSemesters: 8,
      maxStudents: 120,
      createdBy: admin._id,
    });

    const feeStructure = await FeeStructure.create({
      college_id: college._id,
      course_id: course._id,
      category: "GEN",
      academicYear: "2026-2027",
      totalFee: 100000,
      installments: [
        {
          name: "Admission",
          amount: 50000,
          dueDate: new Date("2026-07-15"),
          order: 1,
        },
        {
          name: "Mid-term",
          amount: 30000,
          dueDate: new Date("2026-12-15"),
          order: 2,
        },
        {
          name: "Final",
          amount: 20000,
          dueDate: new Date("2027-04-15"),
          order: 3,
        },
      ],
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: admin.email, password: "Test@123" })
      .expect(200);

    return { college, admin, department, course, feeStructure, agent };
  };

  it("bulk approves PENDING students and creates StudentFee with academicYear and installment order", async () => {
    const { college, department, course, agent } = await setupContext({
      collegeCode: "BLK1",
    });

    const student1 = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Tanmay Bhatt",
      email: "tanmay@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    const student2 = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Mithlesh",
      email: "mithlesh@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    const res = await agent
      .post("/api/students/bulk-approve")
      .send({ studentIds: [student1._id, student2._id] })
      .expect(200);

    expect(res.body.failed).toEqual([]);
    expect(res.body.approved).toHaveLength(2);

    const updated1 = await Student.findById(student1._id);
    const updated2 = await Student.findById(student2._id);
    expect(updated1.status).toBe("APPROVED");
    expect(updated2.status).toBe("APPROVED");
    expect(updated1.enrollmentNumber).not.toBe(updated2.enrollmentNumber);

    const fee1 = await StudentFee.findOne({ student_id: student1._id });
    const fee2 = await StudentFee.findOne({ student_id: student2._id });
    expect(fee1).toBeTruthy();
    expect(fee2).toBeTruthy();
    expect(fee1.academicYear).toBe("2026-2027");
    expect(fee2.academicYear).toBe("2026-2027");
    expect(fee1.installments.map((inst) => inst.order)).toEqual([1, 2, 3]);
    expect(fee2.installments.map((inst) => inst.order)).toEqual([1, 2, 3]);
  });

  it("reuses existing course-scoped StudentFee and still creates fee for a different course", async () => {
    const { college, admin, department, course, feeStructure, agent } =
      await setupContext({ collegeCode: "BLK2" });

    const secondCourse = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "B.Tech IT",
      code: "IT",
      durationSemesters: 8,
      maxStudents: 120,
      createdBy: admin._id,
    });

    await FeeStructure.create({
      college_id: college._id,
      course_id: secondCourse._id,
      category: "GEN",
      academicYear: "2026-2027",
      totalFee: 90000,
      installments: [
        {
          name: "Term 1",
          amount: 90000,
          dueDate: new Date("2026-07-15"),
          order: 1,
        },
      ],
    });

    const studentSameCourseFee = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Existing Same Course Fee",
      email: "samecourse@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    await StudentFee.create({
      student_id: studentSameCourseFee._id,
      college_id: college._id,
      course_id: course._id,
      academicYear: "2026-2027",
      feeStructure_id: feeStructure._id,
      totalFee: 100000,
      paidAmount: 25000,
      installments: [
        {
          name: "Prepaid",
          amount: 100000,
          dueDate: new Date("2026-07-15"),
          order: 1,
          status: "PENDING",
        },
      ],
    });

    const studentDifferentCourseFee = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: secondCourse._id,
      fullName: "Existing Other Course Fee",
      email: "othercourse@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    await StudentFee.create({
      student_id: studentDifferentCourseFee._id,
      college_id: college._id,
      course_id: course._id,
      academicYear: "2026-2027",
      feeStructure_id: feeStructure._id,
      totalFee: 100000,
      paidAmount: 0,
      installments: [
        {
          name: "Old Course Installment",
          amount: 100000,
          dueDate: new Date("2026-07-15"),
          order: 1,
          status: "PENDING",
        },
      ],
    });

    const res = await agent
      .post("/api/students/bulk-approve")
      .send({
        studentIds: [
          studentSameCourseFee._id,
          studentDifferentCourseFee._id,
        ],
      })
      .expect(200);

    expect(res.body.failed).toEqual([]);
    expect(res.body.approved).toHaveLength(2);

    const sameCourseFees = await StudentFee.find({
      student_id: studentSameCourseFee._id,
      course_id: course._id,
    });
    expect(sameCourseFees).toHaveLength(1);
    expect(sameCourseFees[0].paidAmount).toBe(25000);

    const secondCourseFee = await StudentFee.findOne({
      student_id: studentDifferentCourseFee._id,
      course_id: secondCourse._id,
    });
    expect(secondCourseFee).toBeTruthy();
    expect(secondCourseFee.totalFee).toBe(90000);
  });

  it("includes fullName in failed results when approval throws or fee structure is missing", async () => {
    const { college, admin, department, course, agent } = await setupContext({
      collegeCode: "BLK3",
    });

    const courseWithoutFee = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "B.Tech AI",
      code: "AI",
      durationSemesters: 8,
      maxStudents: 120,
      createdBy: admin._id,
    });

    const missingFeeStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: courseWithoutFee._id,
      fullName: "Tanmay Bhatt",
      email: "missingfee@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    const runtimeErrorStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Mithlesh",
      email: "runtimeerr@test.com",
      status: "PENDING",
      admissionYear: 2026,
      currentAcademicYear: "2026-2027",
      currentSemester: 1,
    });

    jest
      .spyOn(StudentFee, "create")
      .mockRejectedValueOnce(new Error("Simulated StudentFee write failure"));

    const res = await agent
      .post("/api/students/bulk-approve")
      .send({
        studentIds: [missingFeeStudent._id, runtimeErrorStudent._id],
      })
      .expect(200);

    expect(res.body.approved).toEqual([]);
    expect(res.body.failed).toHaveLength(2);
    expect(res.body.failed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          studentId: String(missingFeeStudent._id),
          fullName: "Tanmay Bhatt",
          reason: expect.stringContaining("No fee structure"),
        }),
        expect.objectContaining({
          studentId: String(runtimeErrorStudent._id),
          fullName: "Mithlesh",
          reason: "Simulated StudentFee write failure",
        }),
      ]),
    );

    const stillPending1 = await Student.findById(missingFeeStudent._id);
    const stillPending2 = await Student.findById(runtimeErrorStudent._id);
    expect(stillPending1.status).toBe("PENDING");
    expect(stillPending2.status).toBe("PENDING");
  });
});
