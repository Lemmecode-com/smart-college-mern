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
const Student = require("../../src/models/student.model");
const Notification = require("../../src/models/notification.model");
const RegistrationPayment = require("../../src/models/registrationPayment.model");
const RegistrationFeeRule = require("../../src/models/registrationFeeRule.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");

const emailService = require("../../src/services/email.service");
const collegeRazorpayService = require("../../src/services/collegeRazorpay.service");
const {
  resolveRegistrationFee,
  processRegistrationRefund,
} = require("../../src/services/registrationPayment.service");
const {
  reconcilePendingRegistrationPayments,
} = require("../../src/cron/registrationPaymentReconciliation.cron");
const {
  encryptRazorpayKey,
  encrypt,
} = require("../../src/utils/encryption.util");
const { STUDENT_STATUS, ROLE } = require("../../src/utils/constants");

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

describe("Registration Fee P2 Safeguards (Lifecycle, Currency Drift, Reconciliation Probe, Cron, Inactive College)", () => {
  let collegeA;
  let deptA;
  let courseA;
  let adminA;
  let accountantA;
  let cookieAdminA;
  let cookieAccountantA;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.restoreAllMocks();

    jest.spyOn(emailService, "sendRegistrationSuccessEmail").mockResolvedValue(true);
    jest.spyOn(emailService, "sendAdmissionRejectionEmail").mockResolvedValue(true);
    jest.spyOn(emailService, "sendPaymentReceiptEmail").mockResolvedValue(true);

    collegeA = await createCollege({
      name: "P2 Test College",
      code: "P2TEST",
      email: "p2test@college.edu",
      setupCompleted: true,
      isActive: true,
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
        enableRuleOverrides: true,
      },
    });

    deptA = await createDepartment({
      college_id: collegeA._id,
      name: "Electronics",
      code: "ECE",
      sanctionedStudentIntake: 120,
    });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech ECE",
      code: "BTECE",
      durationSemesters: 8,
      maxStudents: 60,
    });

    adminA = await createUser({
      name: "Admin P2",
      email: "admin.p2@college.edu",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    accountantA = await createUser({
      name: "Accountant P2",
      email: "acc.p2@college.edu",
      role: ROLE.ACCOUNTANT,
      college_id: collegeA._id,
    });

    cookieAdminA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookieAccountantA = await issueAuthCookie({ user: accountantA, collegeId: collegeA._id });

    await CollegePaymentConfig.create({
      collegeId: collegeA._id,
      gatewayCode: "razorpay",
      isActive: true,
      configuration: { currency: "INR", enabled: true, testMode: true },
      credentials: {
        keyId: "rzp_test_p2",
        keySecret: encryptRazorpayKey("rzp_sec_p2"),
        webhookSecret: encrypt("rzp_wh_p2"),
      },
    });
  });

  const registerApplicant = async (tag) => {
    const res = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send({
        fullName: `Student ${tag}`,
        email: `p2.${tag}.${Date.now()}@student.com`,
        password: "StrongPass@123",
        mobileNumber: "9876543210",
        gender: "Male",
        dateOfBirth: "2004-04-04",
        addressLine: "123 College Road",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411001",
        department_id: deptA._id.toString(),
        course_id: courseA._id.toString(),
        admissionYear: new Date().getFullYear(),
        currentSemester: 1,
        category: "GEN",
      });
    expect(res.status).toBe(201);
    return {
      studentId: res.body.data.student._id,
      paymentId: res.body.data.registrationPayment._id,
      token: res.body.data.paymentToken,
    };
  };

  it("allows rejecting PENDING_PAYMENT applicants with college code in notification actionUrl and caps bulkApproveStudents at 200", async () => {
    const { studentId } = await registerApplicant("rej-pending-pay");

    const rejRes = await request(app)
      .put(`/api/students/${studentId}/reject`)
      .set("Cookie", cookieAdminA)
      .send({ reason: "Incomplete eligibility", allowReapply: true });
    expect(rejRes.status).toBe(200);

    const updatedStudent = await Student.findById(studentId).lean();
    expect(updatedStudent.status).toBe(STUDENT_STATUS.REJECTED);

    const notif = await Notification.findOne({ college_id: collegeA._id })
      .sort({ createdAt: -1 })
      .lean();
    expect(notif.actionUrl).toBe(`/register/${collegeA.code}`);

    const tooManyIds = Array.from({ length: 201 }, () => studentId);
    const bulkCapRes = await request(app)
      .post("/api/students/bulk-approve")
      .set("Cookie", cookieAdminA)
      .send({ studentIds: tooManyIds });
    expect(bulkCapRes.status).toBe(400);
    expect(bulkCapRes.body.error.code).toBe("BATCH_LIMIT_EXCEEDED");
  });

  it("blocks checkout on REQUIRES_ACTION and surfaces PROBE_GATEWAY credential errors", async () => {
    const { paymentId, token } = await registerApplicant("probe-err");

    await RegistrationPayment.updateOne(
      { _id: paymentId },
      {
        $set: {
          paymentGateway: "RAZORPAY",
          activeOrderId: "order_bad_1",
          attempts: [
            {
              attemptId: "att_bad_1",
              gateway: "RAZORPAY",
              orderId: "order_bad_1",
              amount: 500,
              status: "INITIATED",
              initiatedAt: new Date(),
            },
          ],
        },
      },
    );

    jest.spyOn(collegeRazorpayService, "getRazorpayInstance").mockResolvedValue({
      orders: {
        fetch: jest.fn().mockRejectedValue(new Error("Razorpay auth failed")),
      },
    });

    const probeRes = await request(app)
      .post(`/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`)
      .set("Cookie", cookieAccountantA)
      .send({ action: "PROBE_GATEWAY" });
    expect(probeRes.status).toBe(502);
    expect(probeRes.body.error.code).toBe("GATEWAY_PROBE_FAILED");

    await RegistrationPayment.updateOne(
      { _id: paymentId },
      { $set: { reconciliationStatus: "REQUIRES_ACTION" } },
    );
    const blockedCheckout = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    expect(blockedCheckout.status).toBe(409);
    expect(blockedCheckout.body.error.code).toBe("PAYMENT_REQUIRES_RECONCILIATION");
  });

  it("pauses mismatched rules on currency switch, skips wrong-currency rules in resolveRegistrationFee, and adds report currency breakdown", async () => {
    const ruleRes = await request(app)
      .post("/api/college/registration-fee-rules")
      .set("Cookie", cookieAdminA)
      .send({ category: "SC", amount: 250, currency: "INR", enabled: true });
    expect(ruleRes.status).toBe(201);

    // Switch college currency to USD -> INR rule is paused automatically
    const switchRes = await request(app)
      .put("/api/college/registration-fee-settings")
      .set("Cookie", cookieAdminA)
      .send({
        enabled: true,
        amount: 25,
        currency: "USD",
        allowManualFeeWaiver: true,
        enableRuleOverrides: true,
      });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.data.disabledRulesCount).toBe(1);

    const ruleAfter = await RegistrationFeeRule.findById(ruleRes.body.data.rule._id).lean();
    expect(ruleAfter.enabled).toBe(false);

    // Even if an INR rule were somehow re-enabled directly in DB, resolveRegistrationFee skips currency mismatch
    await RegistrationFeeRule.updateOne({ _id: ruleAfter._id }, { $set: { enabled: true } });
    const updatedCollege = await College.findById(collegeA._id);
    const resolved = await resolveRegistrationFee({
      college: updatedCollege,
      category: "SC",
    });
    expect(resolved.currency).toBe("USD");
    expect(resolved.amount).toBe(25);
    expect(resolved.source).toBe("DEFAULT");

    const { paymentId } = await registerApplicant("report-curr");
    await RegistrationPayment.updateOne(
      { _id: paymentId },
      {
        $set: {
          status: "PARTIALLY_REFUNDED",
          currency: "USD",
          paidAmount: 25,
          refundedAmount: 10,
          netAmount: 15,
        },
      },
    );
    const repRes = await request(app)
      .get("/api/admin/payments/registration-report")
      .set("Cookie", cookieAccountantA);
    expect(repRes.status).toBe(200);
    expect(repRes.body.data.summary.partiallyRefundedCount).toBe(1);
    expect(repRes.body.data.summary.currencyBreakdown.USD.netCollected).toBe(15);
  });

  it("cron expires old abandoned INITIATED records, ignores empty-attempt/REQUIRES_ACTION records, and public endpoints block inactive colleges", async () => {
    const { paymentId: expiredId } = await registerApplicant("cron-exp");
    const { paymentId: reqActionId } = await registerApplicant("cron-reqact");

    const oldDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await RegistrationPayment.collection.updateOne(
      { _id: new (require("mongoose").Types.ObjectId)(expiredId) },
      {
        $set: {
          status: "INITIATED",
          paymentTokenExpiresAt: oldDate,
          activeAttemptExpiresAt: oldDate,
          updatedAt: oldDate,
        },
      },
    );

    await RegistrationPayment.collection.updateOne(
      { _id: new (require("mongoose").Types.ObjectId)(reqActionId) },
      {
        $set: {
          status: "PROCESSING",
          reconciliationStatus: "REQUIRES_ACTION",
          updatedAt: oldDate,
          attempts: [
            {
              attemptId: "att_ra_1",
              gateway: "RAZORPAY",
              orderId: "order_ra_1",
              amount: 500,
              status: "PROCESSING",
              initiatedAt: oldDate,
            },
          ],
        },
      },
    );

    const fetchSpy = jest.fn();
    jest.spyOn(collegeRazorpayService, "getRazorpayInstance").mockResolvedValue({
      orders: { fetch: fetchSpy, fetchPayments: jest.fn() },
    });

    const summary = await reconcilePendingRegistrationPayments({
      olderThanMs: 15 * 60 * 1000,
      escalationThresholdMs: 60 * 60 * 1000,
    });
    expect(summary.checked).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    const expiredDoc = await RegistrationPayment.findById(expiredId).lean();
    expect(expiredDoc.status).toBe("EXPIRED");

    // processRegistrationRefund skips WAIVED / 0-amount refunds
    const { paymentId: waivedPayId } = await registerApplicant("refund-guard");
    await RegistrationPayment.updateOne(
      { _id: waivedPayId },
      { $set: { status: "WAIVED" } },
    );
    const waivedRes = await processRegistrationRefund({
      paymentId: waivedPayId,
      collegeId: collegeA._id,
      refundId: "rf_skip_1",
      gateway: "RAZORPAY",
      refundAmount: 500,
    });
    expect(waivedRes.status).toBe("WAIVED");

    // Inactive college blocks public routes & registration
    await College.updateOne({ _id: collegeA._id }, { $set: { isActive: false } });
    const quoteRes = await request(app).get(`/api/public/registration-fee/${collegeA.code}/quote`);
    expect(quoteRes.status).toBe(403);
    expect(quoteRes.body.code).toBe("COLLEGE_INACTIVE");

    const regClosedRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send({ email: "closed@student.com" });
    expect(regClosedRes.status).toBe(403);
    expect(regClosedRes.body.error.code).toBe("COLLEGE_INACTIVE");
  });
});
