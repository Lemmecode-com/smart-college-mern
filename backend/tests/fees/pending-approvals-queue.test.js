const request = require("supertest");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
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
} = require("../helpers/factories");
const app = require("../../app");

const AuthSession = require("../../src/models/authSession.model");
const Student = require("../../src/models/student.model");
const RegistrationPayment = require("../../src/models/registrationPayment.model");
const {
  ROLE,
  STUDENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  WAIVER_STATUS,
} = require("../../src/utils/constants");

const issueAuthCookie = async ({ user, collegeId }) => {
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
    { expiresIn: "15m" },
  );
  return `token=${token}`;
};

describe("Pending Approvals Queue Pagination, READY Filtering & Summary (#613)", () => {
  let collegeA;
  let collegeB;
  let deptA1;
  let deptA2;
  let deptB1;
  let courseA1;
  let courseA2;
  let courseB1;
  let cookieAdminA;
  let cookieAdminB;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();

    collegeA = await createCollege({
      name: "Queue College A",
      code: "QCOLA",
      email: "qcola@test.edu",
      setupCompleted: true,
    });
    collegeB = await createCollege({
      name: "Queue College B",
      code: "QCOLB",
      email: "qcolb@test.edu",
      setupCompleted: true,
    });

    const adminA = await createUser({
      name: "Admin A",
      email: "admina@qcola.edu",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    const adminB = await createUser({
      name: "Admin B",
      email: "adminb@qcolb.edu",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });

    deptA1 = await createDepartment({
      college_id: collegeA._id,
      name: "Computer Science",
      code: "CSA",
    });
    deptA2 = await createDepartment({
      college_id: collegeA._id,
      name: "Mechanical",
      code: "MEA",
    });
    deptB1 = await createDepartment({
      college_id: collegeB._id,
      name: "Civil",
      code: "CVB",
    });

    courseA1 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA1._id,
      name: "B.Tech CS",
      code: "BTCSA",
      durationSemesters: 8,
      maxStudents: 1000,
    });
    courseA2 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA2._id,
      name: "B.Tech ME",
      code: "BTMEA",
      durationSemesters: 8,
      maxStudents: 1000,
    });
    courseB1 = await createCourse({
      college_id: collegeB._id,
      department_id: deptB1._id,
      name: "B.Tech Civil",
      code: "BTCVB",
      durationSemesters: 8,
      maxStudents: 1000,
    });

    cookieAdminA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookieAdminB = await issueAuthCookie({ user: adminB, collegeId: collegeB._id });
  });

  const buildStudentPayload = ({
    college,
    dept,
    course,
    index,
    status = STUDENT_STATUS.PENDING,
    registrationFeeStatus = STUDENT_REGISTRATION_FEE_STATUS.PAID,
    disputeHold = false,
    admissionYear = 2026,
    createdAt = new Date(Date.now() - index * 1000),
  }) => ({
    fullName: `Applicant ${index}`,
    email: `app.${college.code.toLowerCase()}.${index}@test.com`,
    college_id: college._id,
    department_id: dept._id,
    course_id: course._id,
    gender: "Male",
    dateOfBirth: new Date("2004-01-01"),
    mobileNumber: "9876543210",
    addressLine: "123 Main St",
    city: "Pune",
    state: "MH",
    pincode: "411001",
    category: "GEN",
    admissionYear,
    currentSemester: 1,
    status,
    registrationFeeStatus,
    disputeHold,
    createdAt,
  });

  it("excludes fee-blocked PENDING records from queue=READY before pagination and computes accurate pagination.total", async () => {
    // 5 READY students
    const readyDocs = await Student.insertMany(
      Array.from({ length: 5 }, (_, idx) =>
        buildStudentPayload({
          college: collegeA,
          dept: deptA1,
          course: courseA1,
          index: idx + 1,
          status: STUDENT_STATUS.PENDING,
          registrationFeeStatus:
            idx % 2 === 0
              ? STUDENT_REGISTRATION_FEE_STATUS.PAID
              : STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED,
          createdAt: new Date(Date.now() - (idx + 10) * 1000),
        }),
      ),
    );

    // 4 fee-blocked PENDING students (newer createdAt so they'd appear first without server-side filtering)
    const blockedDispute = await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 101,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.DISPUTE_HOLD,
        disputeHold: true,
        createdAt: new Date(Date.now() + 5000),
      }),
    );
    const blockedRefunded = await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 102,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.REFUNDED,
        disputeHold: false,
        createdAt: new Date(Date.now() + 4000),
      }),
    );
    const blockedPaymentUnsettled = await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 103,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID, // stale student field, payment is DISPUTED
        disputeHold: false,
        createdAt: new Date(Date.now() + 3000),
      }),
    );
    const blockedWaiverPending = await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 104,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID, // stale student field, waiver is PENDING_APPROVAL
        disputeHold: false,
        createdAt: new Date(Date.now() + 2000),
      }),
    );

    await RegistrationPayment.insertMany([
      {
        college_id: collegeA._id,
        student_id: blockedPaymentUnsettled._id,
        feeConfigSnapshot: { amount: 500 },
        amount: 500,
        status: REGISTRATION_PAYMENT_STATUS.DISPUTED,
      },
      {
        college_id: collegeA._id,
        student_id: blockedWaiverPending._id,
        feeConfigSnapshot: { amount: 500 },
        amount: 500,
        status: REGISTRATION_PAYMENT_STATUS.PAID,
        waiver: { status: WAIVER_STATUS.PENDING_APPROVAL },
      },
    ]);

    const page1Res = await request(app)
      .get("/api/students/registered?queue=READY&page=1&limit=3")
      .set("Cookie", cookieAdminA)
      .expect(200);

    expect(page1Res.body.pagination.total).toBe(5);
    expect(page1Res.body.pagination.pages).toBe(2);
    expect(page1Res.body.pagination.hasMore).toBe(true);
    expect(page1Res.body.data).toHaveLength(3);

    const page2Res = await request(app)
      .get("/api/students/registered?queue=READY&page=2&limit=3")
      .set("Cookie", cookieAdminA)
      .expect(200);

    expect(page2Res.body.pagination.total).toBe(5);
    expect(page2Res.body.pagination.hasMore).toBe(false);
    expect(page2Res.body.data).toHaveLength(2);

    const returnedIds = [...page1Res.body.data, ...page2Res.body.data].map(
      (s) => String(s._id),
    );
    expect(returnedIds).toHaveLength(5);
    for (const r of readyDocs) {
      expect(returnedIds).toContain(String(r._id));
    }
    expect(returnedIds).not.toContain(String(blockedDispute._id));
    expect(returnedIds).not.toContain(String(blockedRefunded._id));
    expect(returnedIds).not.toContain(String(blockedPaymentUnsettled._id));
    expect(returnedIds).not.toContain(String(blockedWaiverPending._id));
  });

  it("computes accurate queue counts and stats beyond 200 and 500 records and enforces tenant isolation", async () => {
    // 520 READY students across two departments/courses/years in College A
    const readyBatch = Array.from({ length: 520 }, (_, idx) =>
      buildStudentPayload({
        college: collegeA,
        dept: idx % 2 === 0 ? deptA1 : deptA2,
        course: idx % 2 === 0 ? courseA1 : courseA2,
        index: idx + 1,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
        admissionYear: idx % 2 === 0 ? 2026 : 2025,
      }),
    );
    // 15 AWAITING_PAYMENT (3 of which have WAIVER_PENDING)
    const awaitingBatch = Array.from({ length: 15 }, (_, idx) =>
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 1000 + idx,
        status: STUDENT_STATUS.PENDING_PAYMENT,
        registrationFeeStatus:
          idx < 3
            ? STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING
            : STUDENT_REGISTRATION_FEE_STATUS.PENDING,
      }),
    );
    // 4 DISPUTE_HOLD students
    const disputeBatch = Array.from({ length: 4 }, (_, idx) =>
      buildStudentPayload({
        college: collegeA,
        dept: deptA2,
        course: courseA2,
        index: 2000 + idx,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.DISPUTE_HOLD,
        disputeHold: true,
      }),
    );

    await Student.insertMany(readyBatch);
    const insertedAwaiting = await Student.insertMany(awaitingBatch);
    await Student.insertMany(disputeBatch);

    await RegistrationPayment.insertMany(
      insertedAwaiting.slice(0, 3).map((s) => ({
        college_id: collegeA._id,
        student_id: s._id,
        feeConfigSnapshot: { amount: 500 },
        amount: 500,
        status: REGISTRATION_PAYMENT_STATUS.INITIATED,
        waiver: { status: WAIVER_STATUS.PENDING_APPROVAL },
      })),
    );

    // College B records must remain strictly isolated
    await Student.insertMany([
      buildStudentPayload({
        college: collegeB,
        dept: deptB1,
        course: courseB1,
        index: 9001,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
      }),
      buildStudentPayload({
        college: collegeB,
        dept: deptB1,
        course: courseB1,
        index: 9002,
        status: STUDENT_STATUS.PENDING_PAYMENT,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PENDING,
      }),
    ]);

    const summaryResA = await request(app)
      .get("/api/students/registered-summary")
      .set("Cookie", cookieAdminA)
      .expect(200);

    const { counts, stats } = summaryResA.body.data;
    expect(counts.READY).toBe(520);
    expect(counts.AWAITING_PAYMENT).toBe(15);
    expect(counts.WAIVER_PENDING).toBe(3);
    expect(counts.DISPUTE_HOLD).toBe(4);
    expect(stats.total).toBe(539);
    expect(stats.byDepartment["Computer Science"]).toBe(260 + 15);
    expect(stats.byDepartment["Mechanical"]).toBe(260 + 4);
    expect(stats.byCourse["B.Tech CS"]).toBe(260 + 15);
    expect(stats.byCourse["B.Tech ME"]).toBe(260 + 4);
    expect(stats.byDepartment["Civil"]).toBeUndefined();

    const readyPage52Res = await request(app)
      .get("/api/students/registered?queue=READY&page=52&limit=10")
      .set("Cookie", cookieAdminA)
      .expect(200);
    expect(readyPage52Res.body.pagination.total).toBe(520);
    expect(readyPage52Res.body.pagination.pages).toBe(52);
    expect(readyPage52Res.body.data).toHaveLength(10);

    // Search by department name works server-side
    const searchRes = await request(app)
      .get("/api/students/registered?queue=READY&search=Mechanical&page=1&limit=10")
      .set("Cookie", cookieAdminA)
      .expect(200);
    expect(searchRes.body.pagination.total).toBe(260);
    expect(searchRes.body.data).toHaveLength(10);

    // College B sees only its own summary
    const summaryResB = await request(app)
      .get("/api/students/registered-summary")
      .set("Cookie", cookieAdminB)
      .expect(200);
    expect(summaryResB.body.data.counts.READY).toBe(1);
    expect(summaryResB.body.data.counts.AWAITING_PAYMENT).toBe(1);
    expect(summaryResB.body.data.stats.total).toBe(2);
  });

  it("preserves backward compatibility for callers omitting queue parameter", async () => {
    await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 1,
        status: STUDENT_STATUS.PENDING,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PAID,
      }),
    );
    await Student.create(
      buildStudentPayload({
        college: collegeA,
        dept: deptA1,
        course: courseA1,
        index: 2,
        status: STUDENT_STATUS.PENDING_PAYMENT,
        registrationFeeStatus: STUDENT_REGISTRATION_FEE_STATUS.PENDING,
      }),
    );

    const defaultRes = await request(app)
      .get("/api/students/registered")
      .set("Cookie", cookieAdminA)
      .expect(200);
    expect(defaultRes.body.pagination.total).toBe(1);
    expect(defaultRes.body.data[0].status).toBe(STUDENT_STATUS.PENDING);

    const allRes = await request(app)
      .get("/api/students/registered?status=ALL")
      .set("Cookie", cookieAdminA)
      .expect(200);
    expect(allRes.body.pagination.total).toBe(2);

    const pendingPayRes = await request(app)
      .get("/api/students/registered?status=PENDING_PAYMENT")
      .set("Cookie", cookieAdminA)
      .expect(200);
    expect(pendingPayRes.body.pagination.total).toBe(1);
    expect(pendingPayRes.body.data[0].status).toBe(STUDENT_STATUS.PENDING_PAYMENT);
  });
});
