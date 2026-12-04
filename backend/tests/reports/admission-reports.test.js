const request = require("supertest");
const app = require("../../app");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const reportsService = require("../../src/services/reports.service");

describe("Admission Reports Accuracy & Course-Wise Enrolled Coverage (#600)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  async function seedMultiCollegeAdmissionScenario() {
    const collegeA = await createCollege({
      code: "ALPHACOL",
      email: "alpha@college.test",
      name: "Alpha Engineering College",
    });
    const collegeB = await createCollege({
      code: "BETACOL",
      email: "beta@college.test",
      name: "Beta Management College",
    });

    const deptA = await createDepartment({
      college_id: collegeA._id,
      name: "Computer Engineering",
      code: "COMP",
    });
    const deptB = await createDepartment({
      college_id: collegeB._id,
      name: "Computer Applications",
      code: "CA",
    });

    const courseA1 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech Computer Science",
      code: "CS101",
    });
    const courseA2 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech Artificial Intelligence",
      code: "AI201",
    });
    const courseB1 = await createCourse({
      college_id: collegeB._id,
      department_id: deptB._id,
      name: "Master of Computer Applications",
      code: "MCA301",
    });

    const adminPassword = "Password@123";
    const adminA = await createUser({
      role: "COLLEGE_ADMIN",
      college_id: collegeA._id,
      email: "admin.alpha@test.com",
      password: adminPassword,
      name: "Alpha Admin",
    });

    const superPassword = "SuperPassword@123";
    const superAdmin = await createUser({
      role: "SUPER_ADMIN",
      email: "super.reports@test.com",
      password: superPassword,
      name: "Super Reports Admin",
    });

    // College A:
    // - Course A1 (CS101): 1 APPROVED, 1 ENROLLED, 1 OFFER_MADE, 1 SEAT_CONFIRMED => 4 active admitted
    // - Course A2 (AI201): 1 APPROVED, 1 ENROLLED => 2 active admitted
    // - Total active admitted = 6, PENDING = 2, REJECTED = 2 => totalApplications = 10
    // - Historical / Inactive: 2 ALUMNI, 2 DEACTIVATED, 1 DELETED => total = 15
    await Promise.all([
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "APPROVED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "ENROLLED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "OFFER_MADE" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "SEAT_CONFIRMED" }),

      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "APPROVED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "ENROLLED" }),

      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "PENDING" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "PENDING" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "REJECTED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "REJECTED" }),

      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "ALUMNI" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "ALUMNI" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "DEACTIVATED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA2._id, status: "DEACTIVATED" }),
      createStudent({ college_id: collegeA._id, department_id: deptA._id, course_id: courseA1._id, status: "DELETED" }),
    ]);

    // College B:
    // - Course B1 (MCA301): 2 APPROVED, 2 ENROLLED => 4 active admitted
    // - PENDING = 3, REJECTED = 3 => totalApplications = 10
    // - Historical / Inactive: 2 ALUMNI, 2 DEACTIVATED, 1 DELETED => total = 15
    await Promise.all([
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "APPROVED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "APPROVED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "ENROLLED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "ENROLLED" }),

      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "PENDING" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "PENDING" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "PENDING" }),

      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "REJECTED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "REJECTED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "REJECTED" }),

      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "ALUMNI" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "ALUMNI" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "DEACTIVATED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "DEACTIVATED" }),
      createStudent({ college_id: collegeB._id, department_id: deptB._id, course_id: courseB1._id, status: "DELETED" }),
    ]);

    return {
      collegeA,
      collegeB,
      courseA1,
      courseA2,
      courseB1,
      adminA: { email: adminA.email, password: adminPassword },
      superAdmin: { email: superAdmin.email, password: superPassword },
    };
  }

  test("college-admin-summary and /dashboard/all reconcile totalApplications and rates excluding historical/inactive students", async () => {
    const { adminA } = await seedMultiCollegeAdmissionScenario();

    const agent = request.agent(app);
    await agent.post("/api/auth/login").send(adminA).expect(200);

    const summaryRes = await agent
      .get("/api/reports/admissions/college-admin-summary")
      .expect(200);

    expect(summaryRes.body.total).toBe(15);
    expect(summaryRes.body.totalApplications).toBe(10);
    expect(summaryRes.body.approved).toBe(6);
    expect(summaryRes.body.pending).toBe(2);
    expect(summaryRes.body.rejected).toBe(2);
    expect(summaryRes.body.approved + summaryRes.body.pending + summaryRes.body.rejected).toBe(
      summaryRes.body.totalApplications
    );
    expect(Number(summaryRes.body.approvedPercentage)).toBe(60);
    expect(Number(summaryRes.body.pendingPercentage)).toBe(20);
    expect(Number(summaryRes.body.rejectedPercentage)).toBe(20);

    const dashboardRes = await agent.get("/api/reports/dashboard/all").expect(200);
    expect(dashboardRes.body.success).toBe(true);

    const adm = dashboardRes.body.data.admissionSummary;
    expect(adm.total).toBe(15);
    expect(adm.totalApplications).toBe(10);
    expect(adm.approved).toBe(6);
    expect(adm.pending).toBe(2);
    expect(adm.rejected).toBe(2);
    expect(Number(adm.approvedPercentage)).toBe(60);
    expect(Number(adm.pendingPercentage)).toBe(20);
    expect(Number(adm.rejectedPercentage)).toBe(20);
    expect(adm.pieChartData).toEqual([
      { name: "Approved", value: 6, percentage: 60, color: "#28a745" },
      { name: "Pending", value: 2, percentage: 20, color: "#ffc107" },
      { name: "Rejected", value: 2, percentage: 20, color: "#dc3545" },
    ]);
  });

  test("course-wise admissions casts JWT college_id to ObjectId and includes ENROLLED, OFFER_MADE, SEAT_CONFIRMED, and APPROVED", async () => {
    const { adminA, courseA1, courseA2, courseB1 } = await seedMultiCollegeAdmissionScenario();

    const agent = request.agent(app);
    await agent.post("/api/auth/login").send(adminA).expect(200);

    const courseWiseRes = await agent
      .get("/api/reports/admissions/course-wise")
      .expect(200);

    expect(Array.isArray(courseWiseRes.body)).toBe(true);
    expect(courseWiseRes.body).toHaveLength(2);

    // Sorted descending by totalStudents: CS101 (4) then AI201 (2); College B excluded
    expect(courseWiseRes.body[0]).toEqual({
      courseId: String(courseA1._id),
      courseName: "B.Tech Computer Science",
      courseCode: "CS101",
      totalStudents: 4,
    });
    expect(courseWiseRes.body[1]).toEqual({
      courseId: String(courseA2._id),
      courseName: "B.Tech Artificial Intelligence",
      courseCode: "AI201",
      totalStudents: 2,
    });
    expect(courseWiseRes.body.find((c) => c.courseId === String(courseB1._id))).toBeUndefined();

    const courseSum = courseWiseRes.body.reduce((sum, item) => sum + item.totalStudents, 0);
    expect(courseSum).toBe(6);
  });

  test("super-summary and courseWiseAdmissionsAll aggregate accurately across all colleges", async () => {
    const { superAdmin } = await seedMultiCollegeAdmissionScenario();

    const superAgent = request.agent(app);
    await superAgent.post("/api/auth/login").send(superAdmin).expect(200);

    const superRes = await superAgent
      .get("/api/reports/admissions/super-summary")
      .expect(200);

    expect(superRes.body.totalStudents).toBe(30);
    expect(superRes.body.totalApplications).toBe(20);
    expect(superRes.body.approved).toBe(10);
    expect(superRes.body.pending).toBe(5);
    expect(superRes.body.rejected).toBe(5);
    expect(superRes.body.approved + superRes.body.pending + superRes.body.rejected).toBe(
      superRes.body.totalApplications
    );
    expect(Number(superRes.body.approvedPercentage)).toBe(50);
    expect(Number(superRes.body.pendingPercentage)).toBe(25);
    expect(Number(superRes.body.rejectedPercentage)).toBe(25);

    const allCourses = await reportsService.courseWiseAdmissionsAll();
    expect(Array.isArray(allCourses)).toBe(true);
    expect(allCourses).toHaveLength(3);
    const totalActiveAcrossAllCourses = allCourses.reduce(
      (sum, row) => sum + row.totalStudents,
      0
    );
    expect(totalActiveAcrossAllCourses).toBe(superRes.body.approved);
  });
});
