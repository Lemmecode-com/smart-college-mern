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
const RegistrationPayment = require("../../src/models/registrationPayment.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");

const emailService = require("../../src/services/email.service");
const collegeRazorpayService = require("../../src/services/collegeRazorpay.service");
const collegeStripeService = require("../../src/services/collegeStripe.service");
const {
  encryptRazorpayKey,
  encryptStripeKey,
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

describe("Registration Fee P1 Safeguards (Partial Refund, Waiver Block, Gateway Guard, Processing Lock, Accountant Maker)", () => {
  let collegeA;
  let deptA;
  let courseA;
  let adminA;
  let accountantA;
  let principalA;
  let cookieAdminA;
  let cookieAccountantA;
  let cookiePrincipalA;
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

    sendRegEmailSpy = jest
      .spyOn(emailService, "sendRegistrationSuccessEmail")
      .mockResolvedValue(true);
    jest.spyOn(emailService, "sendPaymentReceiptEmail").mockResolvedValue(true);

    collegeA = await createCollege({
      name: "P1 Test College",
      code: "P1TEST",
      email: "p1test@college.edu",
      setupCompleted: true,
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      },
    });

    deptA = await createDepartment({
      college_id: collegeA._id,
      name: "Computer Science",
      code: "CS",
      sanctionedStudentIntake: 120,
    });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech CS",
      code: "BTCS",
      durationSemesters: 8,
      maxStudents: 60,
    });

    adminA = await createUser({
      name: "Admin P1",
      email: "admin.p1@college.edu",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    accountantA = await createUser({
      name: "Accountant P1",
      email: "acc.p1@college.edu",
      role: ROLE.ACCOUNTANT,
      college_id: collegeA._id,
    });
    principalA = await createUser({
      name: "Principal P1",
      email: "prin.p1@college.edu",
      role: ROLE.PRINCIPAL,
      college_id: collegeA._id,
    });

    cookieAdminA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookieAccountantA = await issueAuthCookie({ user: accountantA, collegeId: collegeA._id });
    cookiePrincipalA = await issueAuthCookie({ user: principalA, collegeId: collegeA._id });

    await CollegePaymentConfig.create([
      {
        collegeId: collegeA._id,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_p1",
          keySecret: encryptRazorpayKey("rzp_sec_p1"),
          webhookSecret: encrypt("rzp_wh_p1"),
        },
      },
      {
        collegeId: collegeA._id,
        gatewayCode: "stripe",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "pk_test_p1",
          keySecret: encryptStripeKey("sk_test_p1"),
          webhookSecret: encryptStripeKey("whsec_p1"),
        },
      },
    ]);

    jest.spyOn(collegeRazorpayService, "getRazorpayInstance").mockResolvedValue({
      orders: {
        create: jest.fn(async (opts) => ({
          id: `order_p1_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          amount: opts.amount,
          currency: opts.currency,
          status: "created",
        })),
        fetch: jest.fn(async (id) => ({ id, status: "created", amount_paid: 0 })),
        fetchPayments: jest.fn(async () => ({ items: [] })),
      },
    });
    jest.spyOn(collegeRazorpayService, "getCollegeRazorpayConfig").mockResolvedValue({
      config: { collegeId: collegeA._id, credentials: { keyId: "rzp_test_p1" } },
      keyId: "rzp_test_p1",
      keySecret: "rzp_sec_p1",
      webhookSecret: "rzp_wh_p1",
    });

    jest.spyOn(collegeStripeService, "getStripeInstance").mockResolvedValue({
      checkout: {
        sessions: {
          create: jest.fn(async (opts) => ({
            id: `cs_p1_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
            url: "https://checkout.stripe.test/p1",
            expires_at: Math.floor(Date.now() / 1000) + 1800,
            metadata: opts.metadata,
          })),
          retrieve: jest.fn(async (id) => ({ id, payment_status: "unpaid", status: "open" })),
          expire: jest.fn(async (id) => ({ id, status: "expired" })),
        },
      },
    });
  });

  const registerApplicant = async (tag) => {
    const res = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send({
        fullName: `Student ${tag}`,
        email: `p1.${tag}.${Date.now()}@student.com`,
        password: "StrongPass@123",
        mobileNumber: "9876543210",
        gender: "Female",
        dateOfBirth: "2004-05-05",
        addressLine: "100 Main Road",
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

  it("blocks approval, bulk approval, checkout, and manual MARK_PAID/MARK_FAILED for PARTIALLY_REFUNDED while allowing staff receipt", async () => {
    const { studentId, paymentId, token } = await registerApplicant("partrefund");

    await Student.updateOne(
      { _id: studentId },
      { $set: { status: STUDENT_STATUS.PENDING, registrationFeeStatus: "PARTIALLY_REFUNDED" } },
    );
    await RegistrationPayment.updateOne(
      { _id: paymentId },
      {
        $set: {
          status: "PARTIALLY_REFUNDED",
          paidAmount: 500,
          refundedAmount: 200,
          netAmount: 300,
          receiptNumber: "RCPT-REG-PR001",
        },
      },
    );

    const approveRes = await request(app)
      .put(`/api/students/${studentId}/approve`)
      .set("Cookie", cookieAdminA)
      .send({});
    expect(approveRes.status).toBe(409);
    expect(approveRes.body.error.code).toBe("REGISTRATION_FEE_DISPUTED");

    const bulkRes = await request(app)
      .post("/api/students/bulk-approve")
      .set("Cookie", cookieAdminA)
      .send({ studentIds: [studentId] });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.approved).toHaveLength(0);
    expect(bulkRes.body.failed).toHaveLength(1);
    expect(bulkRes.body.failed[0].reason).toMatch(/disputed, charged back, or refunded/i);

    const checkoutRes = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    expect(checkoutRes.status).toBe(409);
    expect(checkoutRes.body.error.code).toBe("PAYMENT_STATE_LOCKED");

    const markFailedRes = await request(app)
      .post(`/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`)
      .set("Cookie", cookieAccountantA)
      .send({ action: "MARK_FAILED", notes: "Attempt mark failed on partial refund" });
    expect(markFailedRes.status).toBe(409);
    expect(markFailedRes.body.error.code).toBe("PAYMENT_STATE_LOCKED");

    const markPaidRes = await request(app)
      .post(`/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`)
      .set("Cookie", cookieAccountantA)
      .send({ action: "MARK_PAID", notes: "Attempt mark paid on partial refund" });
    expect(markPaidRes.status).toBe(409);
    expect(markPaidRes.body.error.code).toBe("PAYMENT_STATE_LOCKED");

    const receiptRes = await request(app)
      .get(`/api/admin/payments/registration-receipt/${paymentId}`)
      .set("Cookie", cookieAccountantA);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.headers["content-type"]).toContain("application/pdf");
  });

  it("blocks checkout while waiver is PENDING_APPROVAL, blocks waivers on REJECTED/DELETED students, and sends courseName on approval", async () => {
    const { studentId, paymentId, token } = await registerApplicant("waiverlock");

    // Accountant (Maker) lists eligible applicants and submits waiver request
    const eligRes = await request(app)
      .get("/api/admin/payments/registration-waiver-eligible")
      .set("Cookie", cookieAccountantA);
    expect(eligRes.status).toBe(200);
    expect(eligRes.body.data.applicants.some((a) => String(a.studentId) === String(studentId))).toBe(true);

    const waiverReqRes = await request(app)
      .post(`/api/students/${studentId}/registration-waiver/request`)
      .set("Cookie", cookieAccountantA)
      .send({
        reasonCategory: "ECONOMIC_HARDSHIP",
        reasonDetails: "Verified BPL family scholarship documentation",
      });
    expect(waiverReqRes.status).toBe(200);

    // Online checkout blocked while waiver is pending review
    const blockedCheckout = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    expect(blockedCheckout.status).toBe(409);
    expect(blockedCheckout.body.error.code).toBe("WAIVER_PENDING_REVIEW");

    // Principal approves -> email includes actual courseName
    const approveRes = await request(app)
      .put(`/api/students/${studentId}/registration-waiver/review`)
      .set("Cookie", cookiePrincipalA)
      .send({ decision: "APPROVE", reviewRemarks: "Approved by Principal" });
    expect(approveRes.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendRegEmailSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        courseName: courseA.name,
      }),
    );

    // Waiver request on REJECTED/DELETED student is rejected with 409 INVALID_STUDENT_STATE
    const { studentId: rejStudentId } = await registerApplicant("rejwaiver");
    await Student.updateOne({ _id: rejStudentId }, { $set: { status: STUDENT_STATUS.REJECTED } });
    const rejWaiverRes = await request(app)
      .post(`/api/students/${rejStudentId}/registration-waiver/request`)
      .set("Cookie", cookieAccountantA)
      .send({
        reasonCategory: "OTHER",
        reasonDetails: "Should not allow waiver on rejected student",
      });
    expect(rejWaiverRes.status).toBe(409);
    expect(rejWaiverRes.body.error.code).toBe("INVALID_STUDENT_STATE");
  });

  it("prevents disabling or deleting the last active gateway while registrationFeeConfig is enabled", async () => {
    // Disabling Stripe while Razorpay is still active succeeds
    const disableStripe = await request(app)
      .patch("/api/admin/stripe/config/status")
      .set("Cookie", cookieAdminA)
      .send({ isActive: false });
    expect(disableStripe.status).toBe(200);

    // Now disabling or deleting Razorpay (last active gateway) MUST fail with 409
    const disableLastRzp = await request(app)
      .patch("/api/admin/razorpay/config/status")
      .set("Cookie", cookieAdminA)
      .send({ isActive: false });
    expect(disableLastRzp.status).toBe(409);
    expect(disableLastRzp.body.error.code).toBe("REGISTRATION_FEE_REQUIRES_GATEWAY");

    const deleteLastRzp = await request(app)
      .delete("/api/admin/razorpay/config")
      .set("Cookie", cookieAdminA);
    expect(deleteLastRzp.status).toBe(409);
    expect(deleteLastRzp.body.error.code).toBe("REGISTRATION_FEE_REQUIRES_GATEWAY");

    // Once fee collection is disabled, disabling Razorpay succeeds
    await College.updateOne(
      { _id: collegeA._id },
      { $set: { "registrationFeeConfig.enabled": false } },
    );
    const disableAfterOff = await request(app)
      .patch("/api/admin/razorpay/config/status")
      .set("Cookie", cookieAdminA)
      .send({ isActive: false });
    expect(disableAfterOff.status).toBe(200);
  });

  it("prevents permanent PROCESSING lock-out when activeAttemptExpiresAt is null, blocks bogus mark-client-state PROCESSING, and cancels prior attempt on gateway switch", async () => {
    const { paymentId, token } = await registerApplicant("proclock");

    // Bogus mark-client-state PROCESSING with no active order/session must fail
    const bogusProc = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/mark-client-state`)
      .send({ token, targetState: "PROCESSING", gateway: "RAZORPAY" });
    expect(bogusProc.status).toBe(409);
    expect(bogusProc.body.error.code).toBe("INVALID_STATE");

    // Stale PROCESSING with null activeAttemptExpiresAt older than 15m should NOT lock checkout forever
    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);
    await RegistrationPayment.collection.updateOne(
      { _id: new (require("mongoose").Types.ObjectId)(paymentId) },
      {
        $set: {
          status: "PROCESSING",
          activeAttemptExpiresAt: null,
          checkoutLockExpiresAt: null,
          updatedAt: twentyMinsAgo,
        },
      },
    );

    const stripeCheckout = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "stripe", token });
    expect(stripeCheckout.status).toBe(200);
    const stripeSessionId = stripeCheckout.body.data.sessionId;
    expect(stripeSessionId).toBeTruthy();

    // Switching from Stripe to Razorpay marks the prior Stripe INITIATED attempt CANCELLED
    const rzpCheckout = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    expect(rzpCheckout.status).toBe(200);

    const updatedDoc = await RegistrationPayment.findById(paymentId).lean();
    const oldStripeAttempt = updatedDoc.attempts.find((a) => a.sessionId === stripeSessionId);
    expect(oldStripeAttempt.status).toBe("CANCELLED");
  });
});
