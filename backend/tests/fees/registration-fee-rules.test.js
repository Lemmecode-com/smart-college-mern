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
const College = require("../../src/models/college.model");
const Department = require("../../src/models/department.model");
const Course = require("../../src/models/course.model");
const Student = require("../../src/models/student.model");
const RegistrationPayment = require("../../src/models/registrationPayment.model");
const RegistrationFeeRule = require("../../src/models/registrationFeeRule.model");
const AuditLog = require("../../src/models/auditLog.model");
const SecurityAudit = require("../../src/models/securityAudit.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");

const emailService = require("../../src/services/email.service");
const {
  resolveRegistrationFee,
} = require("../../src/services/registrationPayment.service");
const { encryptRazorpayKey, encrypt } = require("../../src/utils/encryption.util");
const {
  STUDENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  ROLE,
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

describe("Department / Course / Category Registration Fee Rules (#608)", () => {
  let collegeA;
  let collegeB;
  let deptA1;
  let deptA2;
  let deptB1;
  let courseA1;
  let courseA2;
  let courseB1;
  let adminA;
  let accountantA;
  let principalA;
  let officerA;
  let adminB;
  let cookieAdminA;
  let cookieAccountantA;
  let cookiePrincipalA;
  let cookieOfficerA;
  let cookieAdminB;
  let sendRegEmailSpy;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();
    jest.clearAllMocks();

    sendRegEmailSpy = jest
      .spyOn(emailService, "sendRegistrationSuccessEmail")
      .mockResolvedValue(true);

    collegeA = await createCollege({
      name: "Alpha Engineering",
      code: "RULEA",
      email: "rulea@test.edu",
      setupCompleted: true,
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      },
    });
    collegeB = await createCollege({
      name: "Beta Science",
      code: "RULEB",
      email: "ruleb@test.edu",
      setupCompleted: true,
      registrationFeeConfig: {
        enabled: true,
        amount: 900,
        currency: "INR",
      },
    });

    deptA1 = await createDepartment({
      college_id: collegeA._id,
      name: "Computer Science",
      code: "CSE",
    });
    deptA2 = await createDepartment({
      college_id: collegeA._id,
      name: "Mechanical",
      code: "MECH",
    });
    deptB1 = await createDepartment({
      college_id: collegeB._id,
      name: "Biotech",
      code: "BIO",
    });

    courseA1 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA1._id,
      name: "B.Tech CSE",
      code: "BTCSE",
      durationSemesters: 8,
      maxStudents: 60,
    });
    courseA2 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA2._id,
      name: "B.Tech Mech",
      code: "BTME",
      durationSemesters: 8,
      maxStudents: 60,
    });
    courseB1 = await createCourse({
      college_id: collegeB._id,
      department_id: deptB1._id,
      name: "B.Sc Bio",
      code: "BSBIO",
      durationSemesters: 6,
      maxStudents: 60,
    });

    adminA = await createUser({
      name: "Admin A",
      email: "ruleadmina@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    accountantA = await createUser({
      name: "Accountant A",
      email: "ruleacca@test.com",
      role: ROLE.ACCOUNTANT,
      college_id: collegeA._id,
    });
    principalA = await createUser({
      name: "Principal A",
      email: "ruleprina@test.com",
      role: ROLE.PRINCIPAL,
      college_id: collegeA._id,
    });
    officerA = await createUser({
      name: "Officer A",
      email: "ruleoffa@test.com",
      role: ROLE.ADMISSION_OFFICER,
      college_id: collegeA._id,
    });
    adminB = await createUser({
      name: "Admin B",
      email: "ruleadminb@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });

    cookieAdminA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookieAccountantA = await issueAuthCookie({ user: accountantA, collegeId: collegeA._id });
    cookiePrincipalA = await issueAuthCookie({ user: principalA, collegeId: collegeA._id });
    cookieOfficerA = await issueAuthCookie({ user: officerA, collegeId: collegeA._id });
    cookieAdminB = await issueAuthCookie({ user: adminB, collegeId: collegeB._id });

    await CollegePaymentConfig.create([
      {
        collegeId: collegeA._id,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_a",
          keySecret: encryptRazorpayKey("rzp_sec_a"),
          webhookSecret: encrypt("rzp_wh_a"),
        },
      },
      {
        collegeId: collegeB._id,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_b",
          keySecret: encryptRazorpayKey("rzp_sec_b"),
          webhookSecret: encrypt("rzp_wh_b"),
        },
      },
    ]);
  });

  const buildRegPayload = (overrides = {}) => ({
    fullName: "Priya Deshmukh",
    email: `priya.${Date.now()}.${Math.floor(Math.random() * 1000)}@student.com`,
    password: "StrongPass@123",
    mobileNumber: "9876543210",
    gender: "Female",
    dateOfBirth: "2004-05-10",
    addressLine: "15 FC Road, Shivajinagar",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411004",
    department_id: deptA1._id.toString(),
    course_id: courseA1._id.toString(),
    admissionYear: new Date().getFullYear(),
    currentSemester: 1,
    category: "GEN",
    ...overrides,
  });

  describe("1) resolveRegistrationFee priority, null semantics & isolation", () => {
    it("matches all 6 priority tiers cleanly and ignores cross-college or disabled rules", async () => {
      // College with no rules behaves identically to flat default
      const noRulesRes = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(noRulesRes.enabled).toBe(true);
      expect(noRulesRes.amount).toBe(500);
      expect(noRulesRes.source).toBe("DEFAULT");
      expect(noRulesRes.ruleId).toBeNull();

      // Seed rules bottom-up and verify priority progression:
      // 5) category only: SC = 100
      const rCat = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        category: "SC",
        amount: 100,
        currency: "INR",
      });
      // Also a rule in collegeB for courseB1 that must NEVER affect collegeA
      await RegistrationFeeRule.create({
        college_id: collegeB._id,
        department_id: deptB1._id,
        course_id: courseB1._id,
        category: "SC",
        amount: 50,
        currency: "INR",
      });

      let res = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(res.amount).toBe(100);
      expect(res.source).toBe("RULE");
      expect(String(res.ruleId)).toBe(String(rCat._id));

      // GEN still falls back to default 500
      const genFallback = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "GEN",
      });
      expect(genFallback.amount).toBe(500);
      expect(genFallback.source).toBe("DEFAULT");

      // 4) department (all categories, category=null): deptA1 = 700
      const rDeptAll = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        category: null,
        amount: 700,
        currency: "INR",
      });
      res = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(res.amount).toBe(700);
      expect(String(res.ruleId)).toBe(String(rDeptAll._id));

      // 3) department + category: deptA1 + SC = 250
      const rDeptCat = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        category: "SC",
        amount: 250,
        currency: "INR",
      });
      res = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(res.amount).toBe(250);
      expect(String(res.ruleId)).toBe(String(rDeptCat._id));

      // 2) course (all categories): courseA1 = 800
      const rCourseAll = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        course_id: courseA1._id,
        category: null,
        amount: 800,
        currency: "INR",
      });
      res = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(res.amount).toBe(800);
      expect(String(res.ruleId)).toBe(String(rCourseAll._id));

      // 1) course + category: courseA1 + SC = 0
      const rCourseCat = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        course_id: courseA1._id,
        category: "SC",
        amount: 0,
        currency: "INR",
      });
      res = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(res.enabled).toBe(true);
      expect(res.amount).toBe(0);
      expect(res.source).toBe("RULE");
      expect(String(res.ruleId)).toBe(String(rCourseCat._id));

      // Passing collegeB courseId to collegeA resolution must never resolve collegeB's 50 rule
      const crossCollegeRes = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptB1._id,
        courseId: courseB1._id,
        category: "SC",
      });
      expect(crossCollegeRes.amount).toBe(100); // collegeA SC-only rule

      // Disabled college disables regardless of rules
      const disabledCollege = {
        ...collegeA.toObject(),
        registrationFeeConfig: {
          ...collegeA.registrationFeeConfig,
          enabled: false,
        },
      };
      const disabledRes = await resolveRegistrationFee({
        college: disabledCollege,
        departmentId: deptA1._id,
        courseId: courseA1._id,
        category: "SC",
      });
      expect(disabledRes.enabled).toBe(false);
      expect(disabledRes.amount).toBe(0);
      expect(disabledRes.source).toBe("DISABLED");
    });

    it("ignores rules whose course or department was deleted/deactivated and flags them in GET", async () => {
      const rule = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA2._id,
        course_id: courseA2._id,
        category: "GEN",
        amount: 1200,
        currency: "INR",
      });

      await Course.deleteOne({ _id: courseA2._id });

      const resolved = await resolveRegistrationFee({
        college: collegeA,
        departmentId: deptA2._id,
        courseId: courseA2._id,
        category: "GEN",
      });
      expect(resolved.amount).toBe(500);
      expect(resolved.source).toBe("DEFAULT");

      const getRes = await request(app)
        .get("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA);
      expect(getRes.status).toBe(200);
      const found = getRes.body.data.rules.find((r) => String(r._id) === String(rule._id));
      expect(found.isOrphaned).toBe(true);
      expect(found.effectiveEnabled).toBe(false);
    });
  });

  describe("2) Admin CRUD API roles, validation, tenant isolation & audit logs", () => {
    it("allows COLLEGE_ADMIN write, restricts non-admin staff to read-only GET, and enforces tenant isolation", async () => {
      // Non-admin write blocked
      for (const ck of [cookieAccountantA, cookiePrincipalA, cookieOfficerA]) {
        const postForbidden = await request(app)
          .post("/api/college/registration-fee-rules")
          .set("Cookie", ck)
          .send({ department_id: deptA1._id, category: "GEN", amount: 650 });
        expect(postForbidden.status).toBe(403);

        const bulkForbidden = await request(app)
          .put("/api/college/registration-fee-rules/bulk")
          .set("Cookie", ck)
          .send({ rules: [{ department_id: deptA1._id, category: "GEN", amount: 650 }] });
        expect(bulkForbidden.status).toBe(403);

        const getAllowed = await request(app)
          .get("/api/college/registration-fee-rules")
          .set("Cookie", ck);
        expect(getAllowed.status).toBe(200);
      }

      // Create valid rule
      const createRes = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({
          department_id: deptA1._id.toString(),
          course_id: courseA1._id.toString(),
          category: "OBC",
          amount: 450,
          currency: "INR",
        });
      expect(createRes.status).toBe(201);
      const ruleId = createRes.body.data.rule._id;

      // Duplicate combination rejected with 409
      const dupRes = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({
          department_id: deptA1._id.toString(),
          course_id: courseA1._id.toString(),
          category: "OBC",
          amount: 400,
        });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error.code).toBe("DUPLICATE_FEE_RULE");

      // Null-category duplicate rejected with 409
      const null1 = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({ department_id: deptA1._id.toString(), category: null, amount: 600 });
      expect(null1.status).toBe(201);
      const null2 = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({ department_id: deptA1._id.toString(), category: null, amount: 700 });
      expect(null2.status).toBe(409);

      // College B admin cannot modify or delete College A rule
      const crossUpdate = await request(app)
        .put(`/api/college/registration-fee-rules/${ruleId}`)
        .set("Cookie", cookieAdminB)
        .send({ amount: 999 });
      expect(crossUpdate.status).toBe(404);

      const crossDelete = await request(app)
        .delete(`/api/college/registration-fee-rules/${ruleId}`)
        .set("Cookie", cookieAdminB);
      expect(crossDelete.status).toBe(404);

      // College A admin update & delete succeed and write AuditLog + SecurityAudit
      const updRes = await request(app)
        .put(`/api/college/registration-fee-rules/${ruleId}`)
        .set("Cookie", cookieAdminA)
        .send({ amount: 350.555 });
      expect(updRes.status).toBe(200);
      expect(updRes.body.data.rule.amount).toBe(350.56);

      const delRes = await request(app)
        .delete(`/api/college/registration-fee-rules/${ruleId}`)
        .set("Cookie", cookieAdminA);
      expect(delRes.status).toBe(200);

      const auditActions = await AuditLog.find({
        collegeId: collegeA._id,
        resourceType: "RegistrationFeeRule",
      }).lean();
      expect(auditActions.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          "REGISTRATION_FEE_RULE_CREATED",
          "REGISTRATION_FEE_RULE_UPDATED",
          "REGISTRATION_FEE_RULE_DELETED",
        ]),
      );

      const secAudits = await SecurityAudit.find({
        collegeId: collegeA._id,
        "metadata.resourceType": "RegistrationFeeRule",
      }).lean();
      expect(secAudits.length).toBeGreaterThanOrEqual(3);
    });

    it("rejects course-department mismatch, invalid amount/currency, no-gateway rules, and fails bulk atomically", async () => {
      // Course belongs to deptA2, passed with deptA1 -> 400 COURSE_DEPARTMENT_MISMATCH
      const mismatchRes = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({
          department_id: deptA1._id.toString(),
          course_id: courseA2._id.toString(),
          category: "GEN",
          amount: 500,
        });
      expect(mismatchRes.status).toBe(400);
      expect(mismatchRes.body.error.code).toBe("COURSE_DEPARTMENT_MISMATCH");

      // Invalid amount (> 1,000,000) & currency mismatch
      const badAmount = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({ category: "GEN", amount: 1500000 });
      expect(badAmount.status).toBe(400);

      const badCurr = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({ category: "GEN", amount: 500, currency: "USD" });
      expect(badCurr.status).toBe(400);
      expect(badCurr.body.error.code).toBe("CURRENCY_MISMATCH");

      // Bulk all-or-nothing: 1 valid + 1 invalid writes 0 rules
      const bulkBad = await request(app)
        .put("/api/college/registration-fee-rules/bulk")
        .set("Cookie", cookieAdminA)
        .send({
          rules: [
            { department_id: deptA1._id.toString(), category: "GEN", amount: 400 },
            { department_id: deptA1._id.toString(), category: "OBC", amount: -10 },
          ],
        });
      expect(bulkBad.status).toBe(400);
      expect(bulkBad.body.errors).toHaveLength(1);
      const countAfter = await RegistrationFeeRule.countDocuments({ college_id: collegeA._id });
      expect(countAfter).toBe(0);

      // Creating paid rule (>0) without active gateway fails
      await CollegePaymentConfig.deleteMany({ collegeId: collegeA._id });
      const noGw = await request(app)
        .post("/api/college/registration-fee-rules")
        .set("Cookie", cookieAdminA)
        .send({ category: "EWS", amount: 300 });
      expect(noGw.status).toBe(400);
      expect(noGw.body.error.code).toBe("PAYMENT_GATEWAY_NOT_CONFIGURED");
    });
  });

  describe("3) Public quote endpoint & registerStudent integration", () => {
    it("supports partial/full quote queries, rejects invalid ids/category, and leaks no internal fields", async () => {
      await RegistrationFeeRule.create([
        { college_id: collegeA._id, category: "SC", amount: 150, currency: "INR" },
        { college_id: collegeA._id, department_id: deptA1._id, category: null, amount: 750, currency: "INR" },
        { college_id: collegeA._id, department_id: deptA1._id, course_id: courseA1._id, category: "SC", amount: 0, currency: "INR" },
      ]);

      // Invalid IDs return 400
      const badDept = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?department_id=not-an-id`,
      );
      expect(badDept.status).toBe(400);

      const badCourse = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?course_id=bad`,
      );
      expect(badCourse.status).toBe(400);

      const badCat = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?category=INVALID`,
      );
      expect(badCat.status).toBe(400);

      // Category only
      const qCat = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?category=SC`,
      );
      expect(qCat.status).toBe(200);
      expect(qCat.body).toEqual({
        required: true,
        amount: 150,
        currency: "INR",
        source: "RULE",
      });
      expect(Object.keys(qCat.body).sort()).toEqual(["amount", "currency", "required", "source"]);

      // Department + Category (deptA1 has all-categories=750, which outranks category-only SC=150)
      const qDeptCat = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?department_id=${deptA1._id}&category=SC`,
      );
      expect(qDeptCat.status).toBe(200);
      expect(qDeptCat.body.amount).toBe(750);

      // Course + Category -> amount = 0 -> required: false
      const qZero = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?department_id=${deptA1._id}&course_id=${courseA1._id}&category=SC`,
      );
      expect(qZero.status).toBe(200);
      expect(qZero.body).toEqual({
        required: false,
        amount: 0,
        currency: "INR",
        source: "RULE",
      });
    });

    it("snapshots rule fee, ignores client amount, enforces 409 FEE_CHANGED, handles amount=0 & keeps draft resume snapshot", async () => {
      const rulePaid = await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        course_id: courseA1._id,
        category: "OBC",
        amount: 350,
        currency: "INR",
      });
      await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        course_id: courseA1._id,
        category: "ST",
        amount: 0,
        currency: "INR",
      });

      // 1) Wrong expectedFeeAmount -> 409 FEE_CHANGED without creating student
      const changedRes = await request(app)
        .post(`/api/students/register/${collegeA.code}`)
        .send(buildRegPayload({ category: "OBC", expectedFeeAmount: 500, amount: 1 }));
      expect(changedRes.status).toBe(409);
      expect(changedRes.body.error.code).toBe("FEE_CHANGED");
      expect(changedRes.body.data.amount).toBe(350);
      expect(await Student.countDocuments({ college_id: collegeA._id })).toBe(0);

      // 2) Correct expectedFeeAmount, malicious client `amount: 1` ignored
      const obcEmail = `obc.${Date.now()}@student.com`;
      const okRes = await request(app)
        .post(`/api/students/register/${collegeA.code}`)
        .send(buildRegPayload({ email: obcEmail, category: "OBC", expectedFeeAmount: 350, amount: 1 }));
      expect(okRes.status).toBe(201);
      expect(okRes.body.data.requiresPayment).toBe(true);
      expect(okRes.body.data.registrationPayment.amount).toBe(350);
      expect(okRes.body.data.registrationPayment.feeConfigSnapshot).toEqual(
        expect.objectContaining({
          amount: 350,
          source: "RULE",
          ruleId: String(rulePaid._id),
          category: "OBC",
        }),
      );

      // 3) Admin changes rule amount to 999 -> resuming PENDING_PAYMENT draft triggers email-link flow & keeps original 350 snapshot
      await RegistrationFeeRule.updateOne({ _id: rulePaid._id }, { $set: { amount: 999 } });
      const resumeRes = await request(app)
        .post(`/api/students/register/${collegeA.code}`)
        .send(buildRegPayload({ email: obcEmail, category: "OBC" }));
      expect(resumeRes.status).toBe(200);
      expect(resumeRes.body.data).toBeNull();
      expect(resumeRes.body.message).toMatch(/emailed a link/i);

      const persistedPayment = await RegistrationPayment.findById(
        okRes.body.data.registrationPayment._id,
      );
      expect(persistedPayment.amount).toBe(350);
      expect(persistedPayment.feeConfigSnapshot.amount).toBe(350);

      // 4) amount = 0 rule -> Student PENDING, registrationFeeStatus NOT_REQUIRED, no RegistrationPayment, sends email
      const stEmail = `st.${Date.now()}@student.com`;
      const zeroRes = await request(app)
        .post(`/api/students/register/${collegeA.code}`)
        .send(buildRegPayload({ email: stEmail, category: "ST", expectedFeeAmount: 0 }));
      expect(zeroRes.status).toBe(201);
      expect(zeroRes.body.data.requiresPayment).toBe(false);
      expect(zeroRes.body.data.student.status).toBe(STUDENT_STATUS.PENDING);
      expect(zeroRes.body.data.student.registrationFeeStatus).toBe(
        STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED,
      );
      expect(zeroRes.body.data.registrationPayment).toBeUndefined();
      expect(
        await RegistrationPayment.countDocuments({
          college_id: collegeA._id,
          student_id: zeroRes.body.data.student._id,
        }),
      ).toBe(0);
      // Email dispatch runs in an unawaited background task after HTTP response
      for (let attempt = 0; attempt < 20 && sendRegEmailSpy.mock.calls.length === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(sendRegEmailSpy).toHaveBeenCalledTimes(1);
    });

    it("enableRuleOverrides master toggle pauses rules non-destructively in favor of College Default", async () => {
      await RegistrationFeeRule.create({
        college_id: collegeA._id,
        department_id: deptA1._id,
        course_id: courseA1._id,
        category: "OBC",
        amount: 350,
        currency: "INR",
      });

      // Pause overrides via settings endpoint
      const pauseRes = await request(app)
        .put("/api/college/registration-fee-settings")
        .set("Cookie", cookieAdminA)
        .send({ enableRuleOverrides: false });
      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.data.enableRuleOverrides).toBe(false);

      // Quote ignores rule and returns college default (500)
      const pausedQuoteRes = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?department_id=${deptA1._id}&course_id=${courseA1._id}&category=OBC`,
      );
      expect(pausedQuoteRes.status).toBe(200);
      expect(pausedQuoteRes.body.amount).toBe(500);
      expect(pausedQuoteRes.body.source).toBe("DEFAULT");

      // Existing rule stays intact in DB
      expect(
        await RegistrationFeeRule.countDocuments({ college_id: collegeA._id, enabled: true }),
      ).toBe(1);

      // Re-enable overrides restores rule priority immediately
      const resumeOverridesRes = await request(app)
        .put("/api/college/registration-fee-settings")
        .set("Cookie", cookieAdminA)
        .send({ enableRuleOverrides: true });
      expect(resumeOverridesRes.status).toBe(200);
      expect(resumeOverridesRes.body.data.enableRuleOverrides).toBe(true);

      const activeQuoteRes = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}/quote?department_id=${deptA1._id}&course_id=${courseA1._id}&category=OBC`,
      );
      expect(activeQuoteRes.status).toBe(200);
      expect(activeQuoteRes.body.amount).toBe(350);
      expect(activeQuoteRes.body.source).toBe("RULE");

      // Public policy reports hasCustomRules=true when overrides active, false when paused
      const activeDeptPolicyRes = await request(app).get(
        `/api/public/departments/${collegeA.code}`,
      );
      expect(activeDeptPolicyRes.status).toBe(200);
      expect(activeDeptPolicyRes.body.registrationFee.hasCustomRules).toBe(true);

      await request(app)
        .put("/api/college/registration-fee-settings")
        .set("Cookie", cookieAdminA)
        .send({ enableRuleOverrides: false });

      const pausedPublicPolicyRes = await request(app).get(
        `/api/public/registration-fee/${collegeA.code}`,
      );
      expect(pausedPublicPolicyRes.status).toBe(200);
      expect(pausedPublicPolicyRes.body.registrationFee.hasCustomRules).toBe(false);
    });
  });
});
