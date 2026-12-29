const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const StudentFee = require("../../src/models/studentFee.model");
const reportsService = require("../../src/services/reports.service");
const app = require("../../app");

const PW = "Test@123";

const login = async (email) => {
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
  return agent;
};

describe("Payment Reports — Date Range Filter, Expected Fee & Trends", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("computes totalExpectedFee, totalCollected, totalPending, and pendingStudentsCount accurately across date ranges for Admin, Principal, and Accountant", async () => {
    const college = await createCollege({
      code: `PRPT${Date.now()}`,
      email: `prpt.${Date.now()}@test.com`,
    });

    const admin = await createUser({
      email: `admin.prpt.${Date.now()}@test.com`,
      password: PW,
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });
    const principal = await createUser({
      email: `principal.prpt.${Date.now()}@test.com`,
      password: PW,
      role: "PRINCIPAL",
      college_id: college._id,
      isActive: true,
    });
    const accountant = await createUser({
      email: `accountant.prpt.${Date.now()}@test.com`,
      password: PW,
      role: "ACCOUNTANT",
      college_id: college._id,
      isActive: true,
    });

    const department = await createDepartment({
      college_id: college._id,
      createdBy: admin._id,
    });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: admin._id,
    });
    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Aarav Kulkarni",
      status: "ENROLLED",
    });

    await StudentFee.create({
      college_id: college._id,
      student_id: student._id,
      course_id: course._id,
      totalFee: 50360,
      paidAmount: 19120,
      paymentStatus: "PARTIAL",
      installments: [
        {
          name: "Admission",
          amount: 19120,
          status: "PAID",
          paidAt: new Date("2026-12-19T09:30:00Z"),
          dueDate: new Date("2026-12-27T00:00:00Z"),
        },
        {
          name: "Installment 1",
          amount: 10413,
          status: "PENDING",
          dueDate: new Date("2027-01-27T00:00:00Z"),
        },
        {
          name: "Installment 2",
          amount: 10413,
          status: "PENDING",
          dueDate: new Date("2027-02-27T00:00:00Z"),
        },
        {
          name: "Installment 3",
          amount: 10414,
          status: "PENDING",
          dueDate: new Date("2027-03-27T00:00:00Z"),
        },
      ],
    });

    const [adminAgent, principalAgent, accountantAgent] = await Promise.all([
      login(admin.email),
      login(principal.email),
      login(accountant.email),
    ]);

    // 1 Dec 2026 - 31 Jan 2027 should cover Admission (PAID 19120) + Installment 1 (PENDING 10413)
    for (const agent of [adminAgent, principalAgent, accountantAgent]) {
      const res = await agent
        .get("/api/reports/payments/filtered?startDate=2026-12-01&endDate=2027-01-31")
        .expect(200);
      expect(res.body.data.totalExpectedFee).toBe(29533);
      expect(res.body.data.totalCollected).toBe(19120);
      expect(res.body.data.totalPending).toBe(10413);
      expect(res.body.data.pendingStudentsCount).toBe(1);
    }

    // 1 Dec 2026 - 31 Dec 2027 should cover full 50360 expected fee
    const fullYearRes = await accountantAgent
      .get("/api/reports/payments/filtered?startDate=2026-12-01&endDate=2027-12-31")
      .expect(200);
    expect(fullYearRes.body.data.totalExpectedFee).toBe(50360);
    expect(fullYearRes.body.data.totalCollected).toBe(19120);
    expect(fullYearRes.body.data.totalPending).toBe(31240);
    expect(fullYearRes.body.data.pendingStudentsCount).toBe(1);
    expect(fullYearRes.body.data.collectionRate).toBe(38);
  });

  it("groups payment trends in Asia/Kolkata calendar time (Jan 1 00:30 IST goes to Jan, not Dec)", async () => {
    const college = await createCollege({
      code: `TRND${Date.now()}`,
      email: `trnd.${Date.now()}@test.com`,
    });
    const admin = await createUser({
      email: `admin.trnd.${Date.now()}@test.com`,
      password: PW,
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });
    const department = await createDepartment({
      college_id: college._id,
      createdBy: admin._id,
    });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: admin._id,
    });
    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Sneha Joshi",
      status: "ENROLLED",
    });

    await StudentFee.create({
      college_id: college._id,
      student_id: student._id,
      course_id: course._id,
      totalFee: 15000,
      paidAmount: 15000,
      paymentStatus: "PAID",
      installments: [
        {
          name: "Term 1",
          amount: 15000,
          status: "PAID",
          paidAt: new Date("2026-12-31T19:00:00.000Z"), // 2027-01-01 00:30 IST
          dueDate: new Date("2027-01-05T00:00:00Z"),
        },
      ],
    });

    const trends2026 = await reportsService.paymentTrendsByMonth(college._id.toString(), 2026);
    expect(trends2026.trends.find((t) => t.month === 12).totalCollected).toBe(0);

    const trends2027 = await reportsService.paymentTrendsByMonth(college._id.toString(), 2027);
    expect(trends2027.trends.find((t) => t.month === 1).totalCollected).toBe(15000);
    expect(trends2027.trends.find((t) => t.month === 1).transactionCount).toBe(1);
  });
});
