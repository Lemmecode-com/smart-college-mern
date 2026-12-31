/**
 * registration-fee-rule-side-effects.test.js
 *
 * Verifies that RegistrationFeeRule records are disabled ONLY when a course
 * goes inactive or changes department, and that read/neutral-update paths
 * leave rules untouched.
 *
 * Tests that FAIL on the old code and PASS after the fix are marked [REGRESSION].
 */

const request = require("supertest");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser, createDepartment, createCourse } = require("../helpers/factories");
const app = require("../../app");
const AuthSession = require("../../src/models/authSession.model");
const RegistrationFeeRule = require("../../src/models/registrationFeeRule.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");
const { encryptRazorpayKey, encrypt } = require("../../src/utils/encryption.util");

// ─── helpers ────────────────────────────────────────────────────────────────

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

/** Seed one enabled rule for a course and return it. */
const seedRule = (collegeId, deptId, courseId) =>
  RegistrationFeeRule.create({
    college_id: collegeId,
    department_id: deptId,
    course_id: courseId,
    category: "GEN",
    amount: 500,
    currency: "INR",
    enabled: true,
  });

/** Seed a payment gateway so rule creation doesn't fail. */
const seedGateway = (collegeId) =>
  CollegePaymentConfig.create({
    collegeId,
    gatewayCode: "razorpay",
    isActive: true,
    configuration: { currency: "INR", enabled: true, testMode: true },
    credentials: {
      keyId: "rzp_test_x",
      keySecret: encryptRazorpayKey("rzp_sec_x"),
      webhookSecret: encrypt("rzp_wh_x"),
    },
  });

// ─── suite ──────────────────────────────────────────────────────────────────

describe("RegistrationFeeRule side-effects on course/department mutations", () => {
  let collegeA, collegeB;
  let deptA1, deptA2, deptB1;
  let courseA1, courseA2, courseB1;
  let adminA, adminB;
  let cookieA, cookieB;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();

    collegeA = await createCollege({
      name: "Alpha College",
      code: "RFRA",
      email: "rfra@test.edu",
      setupCompleted: true,
      registrationFeeConfig: { enabled: true, amount: 500, currency: "INR" },
    });
    collegeB = await createCollege({
      name: "Beta College",
      code: "RFRB",
      email: "rfrb@test.edu",
      setupCompleted: true,
      registrationFeeConfig: { enabled: true, amount: 900, currency: "INR" },
    });

    deptA1 = await createDepartment({ college_id: collegeA._id, name: "CS", code: "CS", sanctionedStudentIntake: 120 });
    deptA2 = await createDepartment({ college_id: collegeA._id, name: "Mech", code: "ME", sanctionedStudentIntake: 120 });
    deptB1 = await createDepartment({ college_id: collegeB._id, name: "Bio", code: "BIO" });

    courseA1 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA1._id,
      name: "B.Tech CSE",
      code: "BTCSE",
      status: "ACTIVE",
      isActive: true,
    });
    courseA2 = await createCourse({
      college_id: collegeA._id,
      department_id: deptA2._id,
      name: "B.Tech Mech",
      code: "BTME",
      status: "ACTIVE",
      isActive: true,
    });
    courseB1 = await createCourse({
      college_id: collegeB._id,
      department_id: deptB1._id,
      name: "B.Sc Bio",
      code: "BSBIO",
      status: "ACTIVE",
      isActive: true,
    });

    adminA = await createUser({ email: "rfradmina@test.com", role: "COLLEGE_ADMIN", college_id: collegeA._id });
    adminB = await createUser({ email: "rfradminb@test.com", role: "COLLEGE_ADMIN", college_id: collegeB._id });

    cookieA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookieB = await issueAuthCookie({ user: adminB, collegeId: collegeB._id });

    await seedGateway(collegeA._id);
    await seedGateway(collegeB._id);
  });

  // ── [REGRESSION] GET course must not touch rules ─────────────────────────

  it("[REGRESSION] GET /api/courses/:id leaves rules enabled", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    const res = await request(app)
      .get(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .expect(200);

    expect(res.body.success).toBe(true);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });

  // ── [REGRESSION] PUT name/credits/maxStudents leaves rules enabled ────────

  it("[REGRESSION] PUT name-only update leaves rules enabled", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ name: "B.Tech CSE (Hons)" })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });

  it("PUT credits-only update leaves rules enabled", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ credits: 130 })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });

  it("PUT maxStudents-only update leaves rules enabled", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ maxStudents: 55 })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });

  // ── Same department_id in body is not a change ───────────────────────────

  it("PUT with the same department_id leaves rules enabled", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ department_id: deptA1._id.toString() })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });

  // ── Deactivation disables rules ───────────────────────────────────────────

  it("PUT that deactivates the course disables its rules", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ status: "INACTIVE" })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(false);
  });

  // ── Department change disables rules ─────────────────────────────────────

  it("PUT that changes department_id disables its rules", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ department_id: deptA2._id.toString() })
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(false);
  });

  // ── Course delete disables rules ─────────────────────────────────────────

  it("course delete disables its rules", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .delete(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .expect(200);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(false);
  });

  // ── Department deactivation via PUT disables its rules ───────────────────

  it("department deactivation through PUT /api/departments/:id disables its rules", async () => {
    // Seed a department-level rule (no course_id)
    const deptRule = await RegistrationFeeRule.create({
      college_id: collegeA._id,
      department_id: deptA1._id,
      course_id: null,
      category: "SC",
      amount: 200,
      currency: "INR",
      enabled: true,
    });

    // Deactivate all courses in deptA1 first so the department can go inactive
    await request(app)
      .put(`/api/courses/${courseA1._id}/deactivate`)
      .set("Cookie", cookieA)
      .expect(200);

    await request(app)
      .put(`/api/departments/${deptA1._id}`)
      .set("Cookie", cookieA)
      .send({ status: "INACTIVE" })
      .expect(200);

    const after = await RegistrationFeeRule.findById(deptRule._id);
    expect(after.enabled).toBe(false);
  });

  // ── Rules of other courses are never touched ─────────────────────────────

  it("rules of other courses in the same college are never touched", async () => {
    const ruleA1 = await seedRule(collegeA._id, deptA1._id, courseA1._id);
    const ruleA2 = await seedRule(collegeA._id, deptA2._id, courseA2._id);

    // Deactivate only courseA1
    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ status: "INACTIVE" })
      .expect(200);

    const afterA1 = await RegistrationFeeRule.findById(ruleA1._id);
    const afterA2 = await RegistrationFeeRule.findById(ruleA2._id);

    expect(afterA1.enabled).toBe(false); // correctly disabled
    expect(afterA2.enabled).toBe(true);  // untouched
  });

  // ── Rules of other colleges are never touched ────────────────────────────

  it("rules of other colleges are never touched", async () => {
    const ruleA = await seedRule(collegeA._id, deptA1._id, courseA1._id);
    const ruleB = await seedRule(collegeB._id, deptB1._id, courseB1._id);

    // Deactivate courseA1 in collegeA
    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ status: "INACTIVE" })
      .expect(200);

    const afterA = await RegistrationFeeRule.findById(ruleA._id);
    const afterB = await RegistrationFeeRule.findById(ruleB._id);

    expect(afterA.enabled).toBe(false); // correctly disabled
    expect(afterB.enabled).toBe(true);  // other college untouched
  });

  // ── Failed update leaves rules unchanged ─────────────────────────────────

  it("a failed course update (invalid maxStudents) leaves rules unchanged", async () => {
    const rule = await seedRule(collegeA._id, deptA1._id, courseA1._id);

    await request(app)
      .put(`/api/courses/${courseA1._id}`)
      .set("Cookie", cookieA)
      .send({ maxStudents: -5 }) // invalid — triggers 400 before any DB write
      .expect(400);

    const after = await RegistrationFeeRule.findById(rule._id);
    expect(after.enabled).toBe(true);
  });
});
