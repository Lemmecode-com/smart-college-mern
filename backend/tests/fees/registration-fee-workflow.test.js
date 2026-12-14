const mongoose = require("mongoose");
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
const User = require("../../src/models/user.model");
const FeeStructure = require("../../src/models/feeStructure.model");
const StudentFee = require("../../src/models/studentFee.model");
const RegistrationPayment = require("../../src/models/registrationPayment.model");
const SecurityAudit = require("../../src/models/securityAudit.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");

const emailService = require("../../src/services/email.service");
const collegeRazorpayService = require("../../src/services/collegeRazorpay.service");
const collegeStripeService = require("../../src/services/collegeStripe.service");
const {
  reconcilePendingRegistrationPayments,
} = require("../../src/cron/registrationPaymentReconciliation.cron");
const {
  handleRazorpayWebhook,
} = require("../../src/webhooks/razorpay.webhook");
const { handleStripeWebhook } = require("../../src/webhooks/stripe.webhook");
const {
  encryptRazorpayKey,
  encryptStripeKey,
  encrypt,
} = require("../../src/utils/encryption.util");
const { STUDENT_STATUS, ROLE } = require("../../src/utils/constants");
const { REGISTRATION_RESUME_LINK_MESSAGE } = require("../../src/utils/registrationResume.utils");

const RZP_KEY_SECRET = "test_rzp_secret_608";
const RZP_WEBHOOK_SECRET = "test_rzp_whsec_608";
const STRIPE_WEBHOOK_SECRET = "whsec_test_stripe_608";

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

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status: jest.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload) => {
      res.body = payload;
      return res;
    }),
    send: jest.fn((payload) => {
      res.body = payload;
      return res;
    }),
  };
  return res;
};

describe("Issue #608 — Registration Fee Collection & Governance Safeguards", () => {
  let collegeA;
  let collegeB;
  let deptA;
  let courseA;
  let deptB;
  let courseB;
  let adminA;
  let adminA2;
  let principalA;
  let accountantA;
  let officerA;
  let adminB;
  let cookieAdminA;
  let cookieAdminA2;
  let cookiePrincipalA;
  let cookieAccountantA;
  let cookieOfficerA;
  let cookieAdminB;
  let sendRegEmailSpy;
  let sendReceiptEmailSpy;
  let mockRzpOrdersCreate;
  let mockRzpOrdersFetch;
  let mockRzpOrdersFetchPayments;
  let mockStripeSessionsCreate;
  let mockStripeSessionsRetrieve;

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
    sendReceiptEmailSpy = jest
      .spyOn(emailService, "sendPaymentReceiptEmail")
      .mockResolvedValue(true);

    collegeA = await createCollege({
      name: "Nova Alpha College",
      code: "ALPHA01",
      email: "alpha@college.edu",
      setupCompleted: true,
    });
    collegeB = await createCollege({
      name: "Nova Beta College",
      code: "BETA01",
      email: "beta@college.edu",
      setupCompleted: true,
    });

    deptA = await createDepartment({
      college_id: collegeA._id,
      name: "Computer Science",
      code: "CS",
    });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech CS",
      code: "BTCS",
      durationSemesters: 8,
      maxStudents: 60,
    });
    deptB = await createDepartment({
      college_id: collegeB._id,
      name: "Mechanical",
      code: "ME",
    });
    courseB = await createCourse({
      college_id: collegeB._id,
      department_id: deptB._id,
      name: "B.Tech ME",
      code: "BTME",
      durationSemesters: 8,
      maxStudents: 60,
    });

    // Tuition FeeStructure for regression approval check
    const curYear = new Date().getFullYear();
    await FeeStructure.create({
      college_id: collegeA._id,
      course_id: courseA._id,
      category: "GEN",
      academicYear: `${curYear}-${curYear + 1}`,
      totalFee: 50000,
      installments: [
        { name: "Term 1 Tuition", amount: 50000, dueDate: new Date(), order: 1 },
      ],
    });

    adminA = await createUser({
      name: "Admin Alpha",
      email: "admin.alpha@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    adminA2 = await createUser({
      name: "Admin Alpha Two",
      email: "admin2.alpha@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    principalA = await createUser({
      name: "Principal Alpha",
      email: "principal.alpha@test.com",
      role: ROLE.PRINCIPAL,
      college_id: collegeA._id,
    });
    accountantA = await createUser({
      name: "Accountant Alpha",
      email: "accountant.alpha@test.com",
      role: ROLE.ACCOUNTANT,
      college_id: collegeA._id,
    });
    officerA = await createUser({
      name: "Officer Alpha",
      email: "officer.alpha@test.com",
      role: ROLE.ADMISSION_OFFICER,
      college_id: collegeA._id,
    });
    adminB = await createUser({
      name: "Admin Beta",
      email: "admin.beta@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });

    [
      cookieAdminA,
      cookieAdminA2,
      cookiePrincipalA,
      cookieAccountantA,
      cookieOfficerA,
      cookieAdminB,
    ] = await Promise.all([
      issueAuthCookie({ user: adminA, collegeId: collegeA._id }),
      issueAuthCookie({ user: adminA2, collegeId: collegeA._id }),
      issueAuthCookie({ user: principalA, collegeId: collegeA._id }),
      issueAuthCookie({ user: accountantA, collegeId: collegeA._id }),
      issueAuthCookie({ user: officerA, collegeId: collegeA._id }),
      issueAuthCookie({ user: adminB, collegeId: collegeB._id }),
    ]);

    mockRzpOrdersCreate = jest.fn(async (opts) => ({
      id: `order_rzp_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      amount: opts.amount,
      currency: opts.currency,
      status: "created",
      receipt: opts.receipt,
      notes: opts.notes,
    }));
    mockRzpOrdersFetch = jest.fn(async (orderId) => ({
      id: orderId,
      status: "created",
      amount_paid: 0,
      currency: "INR",
    }));
    mockRzpOrdersFetchPayments = jest.fn(async () => ({ items: [] }));

    jest.spyOn(collegeRazorpayService, "getRazorpayInstance").mockResolvedValue({
      orders: {
        create: mockRzpOrdersCreate,
        fetch: mockRzpOrdersFetch,
        fetchPayments: mockRzpOrdersFetchPayments,
      },
      payments: {
        fetch: jest.fn(async (paymentId) => {
          const doc = await RegistrationPayment.findOne({})
            .sort({ createdAt: -1 })
            .lean();
          return {
            id: paymentId,
            order_id: doc?.activeOrderId || doc?.razorpayOrderId || null,
            amount: 50000,
            currency: "INR",
            status: "captured",
          };
        }),
      },
    });
    jest.spyOn(collegeRazorpayService, "getCollegeRazorpayConfig").mockImplementation(async (cId) => ({
      config: {
        collegeId: cId,
        credentials: { keyId: "rzp_test_key_608" },
      },
      keyId: "rzp_test_key_608",
      keySecret: RZP_KEY_SECRET,
      webhookSecret: RZP_WEBHOOK_SECRET,
    }));

    mockStripeSessionsCreate = jest.fn(async (opts) => ({
      id: `cs_test_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      url: "https://checkout.stripe.test/session",
      expires_at: Math.floor(Date.now() / 1000) + 1800,
      metadata: opts.metadata,
    }));
    mockStripeSessionsRetrieve = jest.fn(async (sessionId) => ({
      id: sessionId,
      payment_status: "unpaid",
      status: "open",
      currency: "inr",
      amount_total: 50000,
      payment_intent: null,
      metadata: {},
    }));

    jest.spyOn(collegeStripeService, "getStripeInstance").mockResolvedValue({
      checkout: {
        sessions: {
          create: mockStripeSessionsCreate,
          retrieve: mockStripeSessionsRetrieve,
        },
      },
    });
  });

  const configureCollegeGateways = async (collegeId) => {
    await CollegePaymentConfig.create([
      {
        collegeId,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_key_608",
          keySecret: encryptRazorpayKey(RZP_KEY_SECRET),
          webhookSecret: encrypt(RZP_WEBHOOK_SECRET),
        },
      },
      {
        collegeId,
        gatewayCode: "stripe",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "pk_test_608",
          keySecret: encryptStripeKey("sk_test_608"),
          webhookSecret: encrypt(STRIPE_WEBHOOK_SECRET),
        },
      },
    ]);
  };

  const buildRegPayload = (overrides = {}) => ({
    fullName: "Aarav Deshmukh",
    email: `aarav.${Date.now()}.${Math.floor(Math.random() * 999)}@student.com`,
    password: "StrongPass@123",
    mobileNumber: "9876543210",
    gender: "Male",
    dateOfBirth: "2004-05-15",
    addressLine: "123 FC Road, Shivaji Nagar",
    city: "Pune",
    state: "Maharashtra",
    pincode: "411004",
    department_id: deptA._id.toString(),
    course_id: courseA._id.toString(),
    admissionYear: new Date().getFullYear(),
    currentSemester: 1,
    category: "GEN",
    ...overrides,
  });

  it("1. Enforces gateway prerequisite on registration fee settings & RBAC", async () => {
    // Accountant cannot mutate registration fee policy
    const forbiddenRes = await request(app)
      .put("/api/college/registration-fee-settings")
      .set("Cookie", cookieAccountantA)
      .send({ enabled: true, amount: 500, currency: "INR" });
    expect(forbiddenRes.status).toBe(403);

    // Cannot enable online registration fee without active gateway
    const noGwRes = await request(app)
      .put("/api/college/registration-fee-settings")
      .set("Cookie", cookieAdminA)
      .send({ enabled: true, amount: 500, currency: "INR" });
    expect(noGwRes.status).toBe(400);

    // Configure gateways then enable flat fee
    await configureCollegeGateways(collegeA._id);
    const okRes = await request(app)
      .put("/api/college/registration-fee-settings")
      .set("Cookie", cookieAdminA)
      .send({
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.enabled).toBe(true);
    expect(okRes.body.data.amount).toBe(500);
    expect(okRes.body.data.allowManualFeeWaiver).toBe(true);
    expect(okRes.body.data.paymentGatewayConfigured).toBe(true);
  });

  it("2. Preserves zero-fee existing registration workflow & StudentFee separation", async () => {
    // Registration fee disabled by default -> immediate PENDING submission
    const res = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: "zerofee@student.com" }));

    expect(res.status).toBe(201);
    expect(res.body.data.requiresPayment).toBe(false);
    expect(res.body.data.student.status).toBe(STUDENT_STATUS.PENDING);
    expect(res.body.data.student.registrationFeeStatus).toBe("NOT_REQUIRED");

    const regPayCount = await RegistrationPayment.countDocuments({
      college_id: collegeA._id,
    });
    expect(regPayCount).toBe(0);
    await new Promise((r) => setTimeout(r, 80));
    expect(sendRegEmailSpy).toHaveBeenCalledTimes(1);

    // Can approve normally and create course StudentFee without any interference
    const approveRes = await request(app)
      .put(`/api/students/${res.body.data.student._id}/approve`)
      .set("Cookie", cookieAdminA);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.student.status).toBe("APPROVED");

    const feeDoc = await StudentFee.findOne({
      student_id: res.body.data.student._id,
    });
    expect(feeDoc).toBeTruthy();
    expect(feeDoc.totalFee).toBe(50000);
  });

  it("3. Captures immutable historical feeConfigSnapshot & blocks approval until paid (no auto-approve)", async () => {
    await configureCollegeGateways(collegeA._id);
    await College.findByIdAndUpdate(collegeA._id, {
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: false,
      },
    });

    const payload = buildRegPayload({ email: "snapshot@student.com" });
    const regRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(payload);

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.requiresPayment).toBe(true);
    expect(regRes.body.data.student.status).toBe(STUDENT_STATUS.PENDING_PAYMENT);
    expect(regRes.body.data.registrationPayment.amount).toBe(500);
    expect(
      regRes.body.data.registrationPayment.feeConfigSnapshot.amount,
    ).toBe(500);
    expect(regRes.body.data.registrationPayment.events.length).toBe(1);
    expect(sendRegEmailSpy).not.toHaveBeenCalled();

    const paymentId = regRes.body.data.registrationPayment._id;
    const paymentToken = regRes.body.data.paymentToken;
    const studentId = regRes.body.data.student._id;

    // College raises fee from 500 -> 1200 after applicant submitted draft
    await request(app)
      .put("/api/college/registration-fee-settings")
      .set("Cookie", cookieAdminA)
      .send({ enabled: true, amount: 1200, currency: "INR" });

    // Unpaid applicant MUST NOT be approvable
    const blockedApprove = await request(app)
      .put(`/api/students/${studentId}/approve`)
      .set("Cookie", cookieAdminA);
    expect(blockedApprove.status).toBe(409);
    expect(blockedApprove.body.error.code).toBe("REGISTRATION_FEE_UNPAID");

    // Duplicate PENDING_PAYMENT registration with wrong password still returns generic message (magic-link flow)
    const wrongResume = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: payload.email, password: "WrongPass@123" }));
    expect(wrongResume.status).toBe(200);
    expect(wrongResume.body.message).toBe(REGISTRATION_RESUME_LINK_MESSAGE);

    // Valid password resume also returns generic message (magic-link flow uses email-only, not password)
    const validResume = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(payload);
    expect(validResume.status).toBe(200);
    expect(validResume.body.message).toBe(REGISTRATION_RESUME_LINK_MESSAGE);
    expect(await User.countDocuments({ email: payload.email })).toBe(1);
    expect(await Student.countDocuments({ email: payload.email })).toBe(1);

    // Original paymentToken still honors the locked 500 INR snapshot (not the updated 1200)
    const freshToken = paymentToken;

    // Checkout order created with locked 500 INR (50000 paise), NOT 1200 INR
    const checkoutRes = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token: freshToken });
    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.data.amount).toBe(50000);
    const orderId = checkoutRes.body.data.orderId;

    // Verify Razorpay payment
    const rzpPayId = "pay_rzp_608_1";
    const sig = crypto
      .createHmac("sha256", RZP_KEY_SECRET)
      .update(`${orderId}|${rzpPayId}`)
      .digest("hex");

    const verifyRes = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/verify/razorpay`)
      .send({
        token: freshToken,
        razorpay_order_id: orderId,
        razorpay_payment_id: rzpPayId,
        razorpay_signature: sig,
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.payment.status).toBe("SUCCESSFUL");
    // Must ONLY move to PENDING (Admin Approval Queue), NEVER APPROVED!
    expect(verifyRes.body.data.student.status).toBe(STUDENT_STATUS.PENDING);
    expect(verifyRes.body.data.student.registrationFeeStatus).toBe("PAID");

    // Download PDF receipt (non-GST Phase 1)
    const pdfRes = await request(app)
      .get(`/api/public/registration-fee/${paymentId}/receipt`)
      .query({ token: freshToken });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");

    // Duplicate Razorpay webhook replay is completely idempotent & never resends emails
    const whBody = {
      event: "payment.captured",
      id: "evt_rzp_dup_1",
      payload: {
        payment: {
          entity: {
            id: rzpPayId,
            order_id: orderId,
            amount: 50000,
            currency: "INR",
            status: "captured",
            notes: {
              paymentPurpose: "REGISTRATION_FEE",
              collegeId: collegeA._id.toString(),
              studentId: studentId.toString(),
              registrationPaymentId: paymentId.toString(),
            },
          },
        },
        order: {
          entity: {
            id: orderId,
            notes: { collegeId: collegeA._id.toString() },
          },
        },
      },
    };
    const rawStr = JSON.stringify(whBody);
    const whSig = crypto
      .createHmac("sha256", RZP_WEBHOOK_SECRET)
      .update(rawStr)
      .digest("hex");

    const whReq = {
      headers: {
        "x-razorpay-signature": whSig,
        "x-razorpay-event-id": "evt_rzp_dup_1",
      },
      rawBody: Buffer.from(rawStr, "utf8"),
      body: whBody,
      ip: "127.0.0.1",
    };
    const whRes = createMockRes();
    await handleRazorpayWebhook(whReq, whRes);
    expect(whRes.statusCode).toBe(200);

    // Wait briefly for non-blocking post-payment email promises
    await new Promise((r) => setTimeout(r, 80));
    expect(sendReceiptEmailSpy).toHaveBeenCalledTimes(1);
    expect(sendRegEmailSpy).toHaveBeenCalledTimes(1);

    // Tuition report completely isolated from RegistrationPayment (totalCollected = 0)
    const tuitionReport = await request(app)
      .get("/api/admin/payments/report")
      .set("Cookie", cookieAdminA);
    expect(tuitionReport.status).toBe(200);
    expect(tuitionReport.body.summary?.totalCollected || 0).toBe(0);
    expect(await StudentFee.countDocuments({ student_id: studentId })).toBe(0);

    // Note: Magic-link flow refreshes token via email redeem, not via registration endpoint
    // expect(paymentToken).not.toBe(freshToken);
  });

  it("4. Recovers closed-browser payment via Layer-2 cron polling & ?sync=true without double-pay", async () => {
    await configureCollegeGateways(collegeA._id);
    await College.findByIdAndUpdate(collegeA._id, {
      registrationFeeConfig: {
        enabled: true,
        amount: 750,
        currency: "INR",
      },
    });

    const regRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: "cronrecover@student.com" }));

    const paymentId = regRes.body.data.registrationPayment._id;
    const token = regRes.body.data.paymentToken;
    const studentId = regRes.body.data.student._id;

    // Student creates Stripe session then closes browser BEFORE verify/webhook
    const checkoutRes = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "stripe", token });
    expect(checkoutRes.status).toBe(200);
    const stripeSessionId = checkoutRes.body.data.sessionId;

    // Stripe gateway later confirms session paid
    mockStripeSessionsRetrieve.mockResolvedValue({
      id: stripeSessionId,
      payment_status: "paid",
      status: "complete",
      currency: "inr",
      amount_total: 75000,
      payment_intent: { id: "pi_recovered_608", status: "succeeded" },
      metadata: {
        paymentPurpose: "REGISTRATION_FEE",
        collegeId: collegeA._id.toString(),
        studentId: studentId.toString(),
        registrationPaymentId: paymentId.toString(),
      },
    });

    // Age payment attempt > 15 minutes so 10-minute cron picks it up cleanly
    await RegistrationPayment.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(paymentId) },
      { $set: { updatedAt: new Date(Date.now() - 20 * 60 * 1000) } },
    );

    const cronRes = await reconcilePendingRegistrationPayments();
    expect(cronRes.settled).toBe(1);

    const recoveredPay = await RegistrationPayment.findById(paymentId);
    expect(recoveredPay.status).toBe("SUCCESSFUL");
    expect(recoveredPay.transactionId).toBe("pi_recovered_608");
    expect(
      recoveredPay.events.some((e) => e.source === "CRON" && e.newStatus === "SUCCESSFUL"),
    ).toBe(true);

    const recoveredStudent = await Student.findById(studentId);
    expect(recoveredStudent.status).toBe(STUDENT_STATUS.PENDING);

    // Trying to open checkout again must block with 409 ALREADY_PAID & refuse duplicate session!
    const retryCheckout = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "stripe", token });
    expect(retryCheckout.status).toBe(409);
    expect(retryCheckout.body.error.code).toBe("ALREADY_PAID");
    expect(mockStripeSessionsCreate).toHaveBeenCalledTimes(1);
  });

  it("5. Keeps DISPUTED (reversible hold) vs CHARGED_BACK (final adverse) strictly separate", async () => {
    await configureCollegeGateways(collegeA._id);
    await College.findByIdAndUpdate(collegeA._id, {
      registrationFeeConfig: {
        enabled: true,
        amount: 600,
        currency: "INR",
      },
    });

    const regRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: "dispute@student.com" }));
    const paymentId = regRes.body.data.registrationPayment._id;
    const studentId = regRes.body.data.student._id;

    // Manually reconcile as PAID via Accountant (Admin queue unlocks to PENDING)
    const manualRes = await request(app)
      .post(
        `/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`,
      )
      .set("Cookie", cookieAccountantA)
      .send({
        action: "MARK_PAID",
        gateway: "RAZORPAY",
        transactionId: "pay_manual_608",
        notes: "Verified captured settlement in Razorpay bank statement",
      });
    expect(manualRes.status).toBe(200);
    expect(manualRes.body.data.payment.status).toBe("SUCCESSFUL");

    // Razorpay opens a dispute -> payment moves to DISPUTED, Student gets disputeHold
    const dispOpenBody = {
      event: "payment.dispute.created",
      id: "evt_disp_open_1",
      payload: {
        dispute: {
          entity: {
            id: "disp_608_1",
            payment_id: "pay_manual_608",
            amount: 60000,
            reason_description: "fraudulent claim",
            notes: {
              collegeId: collegeA._id.toString(),
              registrationPaymentId: paymentId.toString(),
            },
          },
        },
      },
    };
    const dispOpenStr = JSON.stringify(dispOpenBody);
    await handleRazorpayWebhook(
      {
        headers: {
          "x-razorpay-signature": crypto
            .createHmac("sha256", RZP_WEBHOOK_SECRET)
            .update(dispOpenStr)
            .digest("hex"),
          "x-razorpay-event-id": "evt_disp_open_1",
        },
        rawBody: Buffer.from(dispOpenStr),
        body: dispOpenBody,
        ip: "127.0.0.1",
      },
      createMockRes(),
    );

    let payDoc = await RegistrationPayment.findById(paymentId);
    let studDoc = await Student.findById(studentId);
    expect(payDoc.status).toBe("DISPUTED");
    expect(studDoc.disputeHold).toBe(true);
    expect(studDoc.registrationFeeStatus).toBe("DISPUTE_HOLD");

    // Approval must be blocked during DISPUTED hold
    const dispApprove = await request(app)
      .put(`/api/students/${studentId}/approve`)
      .set("Cookie", cookieAdminA);
    expect(dispApprove.status).toBe(409);
    expect(dispApprove.body.error.code).toBe("REGISTRATION_FEE_DISPUTED");

    // Principal cannot access reconciliation action -> 403
    const principalBlocked = await request(app)
      .post(
        `/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`,
      )
      .set("Cookie", cookiePrincipalA)
      .send({ action: "RESOLVE_DISPUTE_HOLD", notes: "Principal attempt" });
    expect(principalBlocked.status).toBe(403);

    // Lost dispute webhook transitions DISPUTED -> terminal CHARGED_BACK with netAmount = 0
    const dispLostBody = {
      event: "payment.dispute.lost",
      id: "evt_disp_lost_1",
      payload: {
        dispute: {
          entity: {
            id: "disp_608_1",
            payment_id: "pay_manual_608",
            amount: 60000,
            notes: {
              collegeId: collegeA._id.toString(),
              registrationPaymentId: paymentId.toString(),
            },
          },
        },
      },
    };
    const dispLostStr = JSON.stringify(dispLostBody);
    await handleRazorpayWebhook(
      {
        headers: {
          "x-razorpay-signature": crypto
            .createHmac("sha256", RZP_WEBHOOK_SECRET)
            .update(dispLostStr)
            .digest("hex"),
          "x-razorpay-event-id": "evt_disp_lost_1",
        },
        rawBody: Buffer.from(dispLostStr),
        body: dispLostBody,
        ip: "127.0.0.1",
      },
      createMockRes(),
    );

    payDoc = await RegistrationPayment.findById(paymentId);
    studDoc = await Student.findById(studentId);
    expect(payDoc.status).toBe("CHARGED_BACK");
    expect(payDoc.netAmount).toBe(0);
    expect(studDoc.registrationFeeStatus).toBe("CHARGED_BACK");

    // Terminal CHARGED_BACK cannot be lifted via RESOLVE_DISPUTE_HOLD
    const resolveCb = await request(app)
      .post(
        `/api/admin/payments/registration-reconciliation/${paymentId}/reconcile`,
      )
      .set("Cookie", cookieAccountantA)
      .send({
        action: "RESOLVE_DISPUTE_HOLD",
        notes: "Attempt to lift final chargeback",
      });
    expect(resolveCb.status).toBe(409);
    expect(resolveCb.body.error.code).toBe("CHARGEBACK_FINAL");
  });

  it("6. Enforces Maker-Checker waiver rules, blocks self-approval, paid override, and cross-college access", async () => {
    await configureCollegeGateways(collegeA._id);
    await College.findByIdAndUpdate(collegeA._id, {
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      },
    });

    const regRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: "waiver@student.com" }));
    const studentId = regRes.body.data.student._id;

    // Cross-college Admin B cannot request waiver on College A student
    const crossTenantWaiver = await request(app)
      .post(`/api/students/${studentId}/registration-waiver/request`)
      .set("Cookie", cookieAdminB)
      .send({
        reasonCategory: "ECONOMIC_HARDSHIP",
        reasonDetails: "Cross-tenant malicious request details",
      });
    expect(crossTenantWaiver.status).toBe(404);

    // College Admin A submits waiver (Maker)
    const makerReq = await request(app)
      .post(`/api/students/${studentId}/registration-waiver/request`)
      .set("Cookie", cookieAdminA)
      .send({
        reasonCategory: "SCHOLARSHIP",
        reasonDetails: "State board 98% merit scholarship nominee 2026",
      });
    expect(makerReq.status).toBe(200);
    expect(makerReq.body.data.student.registrationFeeStatus).toBe("WAIVER_PENDING");

    // Self-approval by Admin A MUST fail (403 SELF_APPROVAL_FORBIDDEN) and log SECURITY_POLICY_VIOLATION
    const selfApprove = await request(app)
      .put(`/api/students/${studentId}/registration-waiver/review`)
      .set("Cookie", cookieAdminA)
      .send({ decision: "APPROVE", reviewRemarks: "Self approving" });
    expect(selfApprove.status).toBe(403);
    expect(selfApprove.body.error.code).toBe("SELF_APPROVAL_FORBIDDEN");
    const violationAudit = await SecurityAudit.findOne({
      collegeId: collegeA._id,
      eventType: "SECURITY_POLICY_VIOLATION",
      userId: adminA._id,
    });
    expect(violationAudit).toBeTruthy();

    // Accountant / Admission Officer cannot approve waivers (403)
    const accApprove = await request(app)
      .put(`/api/students/${studentId}/registration-waiver/review`)
      .set("Cookie", cookieAccountantA)
      .send({ decision: "APPROVE" });
    expect(accApprove.status).toBe(403);

    // Principal (Checker) approves -> Student moves PENDING_PAYMENT -> PENDING ONLY (never auto-approved)
    const checkerApprove = await request(app)
      .put(`/api/students/${studentId}/registration-waiver/review`)
      .set("Cookie", cookiePrincipalA)
      .send({
        decision: "APPROVE",
        reviewRemarks: "Verified scholarship document by Principal office",
      });
    expect(checkerApprove.status).toBe(200);
    expect(checkerApprove.body.data.registrationPayment.status).toBe("WAIVED");
    expect(checkerApprove.body.data.student.status).toBe(STUDENT_STATUS.PENDING);
    expect(checkerApprove.body.data.student.registrationFeeStatus).toBe("WAIVED");

    // Cannot request another waiver once already settled/waived
    const secondWaiver = await request(app)
      .post(`/api/students/${studentId}/registration-waiver/request`)
      .set("Cookie", cookieOfficerA)
      .send({
        reasonCategory: "OTHER",
        reasonDetails: "Trying to re-request waiver after settlement",
      });
    expect(secondWaiver.status).toBe(409);
    expect(secondWaiver.body.error.code).toBe("WAIVER_NOT_PERMITTED_AFTER_PAYMENT");

    // Now Admin A approves waived student into APPROVED & creates Tuition StudentFee
    const finalApprove = await request(app)
      .put(`/api/students/${studentId}/approve`)
      .set("Cookie", cookieAdminA);
    expect(finalApprove.status).toBe(200);
    expect(finalApprove.body.student.status).toBe("APPROVED");

    const tuitionFee = await StudentFee.findOne({ student_id: studentId });
    expect(tuitionFee).toBeTruthy();
    expect(tuitionFee.totalFee).toBe(50000);
  });

  it("7. Blocks waiver override after successful payment", async () => {
    await configureCollegeGateways(collegeA._id);
    await College.findByIdAndUpdate(collegeA._id, {
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      },
    });

    const regRes = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send(buildRegPayload({ email: "alreadypaid@student.com" }));
    const studentId = regRes.body.data.student._id;
    const paymentId = regRes.body.data.registrationPayment._id;
    const token = regRes.body.data.paymentToken;

    const checkoutRes = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    const orderId = checkoutRes.body.data.orderId;
    const sig = crypto
      .createHmac("sha256", RZP_KEY_SECRET)
      .update(`${orderId}|pay_done_1`)
      .digest("hex");
    await request(app)
      .post(`/api/public/registration-fee/${paymentId}/verify/razorpay`)
      .send({
        token,
        razorpay_order_id: orderId,
        razorpay_payment_id: "pay_done_1",
        razorpay_signature: sig,
      });

    // Attempting to request waiver on already PAID student fails 409
    const postPaidWaiver = await request(app)
      .post(`/api/students/${studentId}/registration-waiver/request`)
      .set("Cookie", cookieAdminA2)
      .send({
        reasonCategory: "ECONOMIC_HARDSHIP",
        reasonDetails: "Post-payment override attempt should fail",
      });
    expect(postPaidWaiver.status).toBe(409);
    expect(postPaidWaiver.body.error.code).toBe("WAIVER_NOT_PERMITTED_AFTER_PAYMENT");
  });
});

