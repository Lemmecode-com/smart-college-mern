const mongoose = require("mongoose");
const request = require("supertest");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const Stripe = require("stripe");
const { execSync } = require("child_process");
const path = require("path");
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
const SecurityAudit = require("../../src/models/securityAudit.model");
const Notification = require("../../src/models/notification.model");

const emailService = require("../../src/services/email.service");
const collegeRazorpayService = require("../../src/services/collegeRazorpay.service");
const collegeStripeService = require("../../src/services/collegeStripe.service");
const {
  REGISTRATION_CRON_SCHEDULE,
  RegistrationCronLock,
  reconcilePendingRegistrationPayments,
} = require("../../src/cron/registrationPaymentReconciliation.cron");
const {
  encryptRazorpayKey,
  encryptStripeKey,
  encrypt,
} = require("../../src/utils/encryption.util");
const { STUDENT_STATUS, ROLE } = require("../../src/utils/constants");

const RZP_KEY_SECRET = "test_rzp_secret_sg";
const RZP_WEBHOOK_SECRET = "test_rzp_whsec_sg";
const STRIPE_WEBHOOK_SECRET = "whsec_test_stripe_sg";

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

describe("Issue #608 — Checkout Concurrency Lock, Mismatch Alerts, Self-Approval Audit, Registration Cron & Stripe PI Webhook", () => {
  let collegeA;
  let collegeB;
  let deptA;
  let courseA;
  let adminA;
  let accountantA;
  let officerA;
  let principalA;
  let adminB;
  let cookieAdminA;
  let cookiePrincipalA;
  let sendReceiptEmailSpy;
  let sendRegEmailSpy;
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
      name: "Safeguard Alpha College",
      code: "SGALPHA",
      email: "sgalpha@test.edu",
      setupCompleted: true,
      registrationFeeConfig: {
        enabled: true,
        amount: 500,
        currency: "INR",
        allowManualFeeWaiver: true,
      },
    });
    collegeB = await createCollege({
      name: "Safeguard Beta College",
      code: "SGBETA",
      email: "sgbeta@test.edu",
      setupCompleted: true,
    });

    deptA = await createDepartment({
      college_id: collegeA._id,
      name: "Information Tech",
      code: "IT",
    });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "B.Tech IT",
      code: "BTIT",
      durationSemesters: 8,
      maxStudents: 60,
    });

    adminA = await createUser({
      name: "SG Admin A",
      email: "sgadmina@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    accountantA = await createUser({
      name: "SG Accountant A",
      email: "sgacca@test.com",
      role: ROLE.ACCOUNTANT,
      college_id: collegeA._id,
    });
    officerA = await createUser({
      name: "SG Officer A",
      email: "sgoffa@test.com",
      role: ROLE.ADMISSION_OFFICER,
      college_id: collegeA._id,
    });
    principalA = await createUser({
      name: "SG Principal A",
      email: "sgprina@test.com",
      role: ROLE.PRINCIPAL,
      college_id: collegeA._id,
    });
    adminB = await createUser({
      name: "SG Admin B",
      email: "sgadminb@test.com",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });

    cookieAdminA = await issueAuthCookie({ user: adminA, collegeId: collegeA._id });
    cookiePrincipalA = await issueAuthCookie({
      user: principalA,
      collegeId: collegeA._id,
    });

    await CollegePaymentConfig.create([
      {
        collegeId: collegeA._id,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_sg",
          keySecret: encryptRazorpayKey(RZP_KEY_SECRET),
          webhookSecret: encrypt(RZP_WEBHOOK_SECRET),
        },
      },
      {
        collegeId: collegeA._id,
        gatewayCode: "stripe",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "pk_test_sg",
          keySecret: encryptStripeKey("sk_test_sg"),
          webhookSecret: encryptStripeKey(STRIPE_WEBHOOK_SECRET),
        },
      },
    ]);

    mockRzpOrdersCreate = jest.fn(async (opts) => {
      await new Promise((r) => setTimeout(r, 35));
      return {
        id: `order_sg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        amount: opts.amount,
        currency: opts.currency,
        status: "created",
        receipt: opts.receipt,
        notes: opts.notes,
      };
    });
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
    });
    jest.spyOn(collegeRazorpayService, "getCollegeRazorpayConfig").mockResolvedValue({
      config: { collegeId: collegeA._id, credentials: { keyId: "rzp_test_sg" } },
      keyId: "rzp_test_sg",
      keySecret: RZP_KEY_SECRET,
      webhookSecret: RZP_WEBHOOK_SECRET,
    });

    mockStripeSessionsCreate = jest.fn(async (opts) => ({
      id: `cs_sg_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      url: "https://checkout.stripe.test/sg-session",
      expires_at: Math.floor(Date.now() / 1000) + 1800,
      metadata: opts.metadata,
      payment_intent_data: opts.payment_intent_data,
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

  const registerApplicant = async (emailSuffix) => {
    const res = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send({
        fullName: "Applicant Test",
        email: `applicant.${emailSuffix}.${Date.now()}@student.com`,
        password: "StrongPass@123",
        mobileNumber: "9876543210",
        gender: "Male",
        dateOfBirth: "2004-06-01",
        addressLine: "42 MG Road, Camp Area",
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

  describe("1) 409 PAYMENT_IN_PROGRESS & atomic concurrent createCheckoutOrder lock", () => {
    it("two concurrent create-order calls produce exactly one gateway order and reject the second with 409", async () => {
      const { paymentId, token } = await registerApplicant("concurrent");

      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/public/registration-fee/${paymentId}/checkout`)
          .send({ gateway: "razorpay", token }),
        request(app)
          .post(`/api/public/registration-fee/${paymentId}/checkout`)
          .send({ gateway: "razorpay", token }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);
      const conflictRes = r1.status === 409 ? r1 : r2;
      expect(conflictRes.body.error.code).toBe("PAYMENT_IN_PROGRESS");
      expect(mockRzpOrdersCreate).toHaveBeenCalledTimes(1);
    });

    it("returns 409 PAYMENT_IN_PROGRESS while PROCESSING, and 409 ALREADY_PAID / FEE_ALREADY_WAIVED after settlement", async () => {
      const { paymentId, token } = await registerApplicant("processing");

      await RegistrationPayment.updateOne(
        { _id: paymentId },
        {
          $set: {
            status: "PROCESSING",
            activeOrderId: "order_active_1",
            activeAttemptExpiresAt: new Date(Date.now() + 20 * 60 * 1000),
          },
        },
      );

      const procRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "razorpay", token });
      expect(procRes.status).toBe(409);
      expect(procRes.body.error.code).toBe("PAYMENT_IN_PROGRESS");
      expect(mockRzpOrdersCreate).not.toHaveBeenCalled();

      // After SUCCESSFUL -> 409 ALREADY_PAID
      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { status: "SUCCESSFUL", transactionId: "tx_done_1" } },
      );
      const paidRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "razorpay", token });
      expect(paidRes.status).toBe(409);
      expect(paidRes.body.error.code).toBe("ALREADY_PAID");

      // After WAIVED -> 409 FEE_ALREADY_WAIVED
      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { status: "WAIVED" } },
      );
      const waivedRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "razorpay", token });
      expect(waivedRes.status).toBe(409);
      expect(waivedRes.body.error.code).toBe("FEE_ALREADY_WAIVED");
    });

    it("cancel-attempt expires open Stripe attempt, clears lock, and allows immediate retry", async () => {
      const { paymentId, token } = await registerApplicant("cancelretry");
      const expireMock = jest.fn(async (sessionId) => ({
        id: sessionId,
        status: "expired",
      }));
      jest.spyOn(collegeStripeService, "getStripeInstance").mockResolvedValue({
        checkout: {
          sessions: {
            create: mockStripeSessionsCreate,
            retrieve: mockStripeSessionsRetrieve,
            expire: expireMock,
          },
        },
      });

      const checkoutRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "stripe", token });
      expect(checkoutRes.status).toBe(200);
      const sessionId = checkoutRes.body.data.sessionId;
      expect(sessionId).toBeTruthy();

      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { status: "PROCESSING" } },
      );

      const cancelRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/cancel-attempt`)
        .send({ token });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.cancelled).toBe(true);
      expect(cancelRes.body.data.alreadyPaid).toBe(false);
      expect(cancelRes.body.data.payment.status).toBe("CANCELLED");
      expect(expireMock).toHaveBeenCalledWith(sessionId);

      const dbPayment = await RegistrationPayment.findById(paymentId).lean();
      expect(dbPayment.status).toBe("CANCELLED");
      expect(dbPayment.activeOrderId).toBeNull();
      expect(dbPayment.activeSessionId).toBeNull();
      expect(dbPayment.activeAttemptExpiresAt).toBeNull();

      const retryRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "razorpay", token });
      expect(retryRes.status).toBe(200);
      expect(retryRes.body.data.orderId).toBeTruthy();
    });

    it("cancel-attempt reconciles & settles instead of cancelling if gateway already captured payment", async () => {
      const { paymentId, studentId, token } = await registerApplicant("cancelpaid");

      const checkoutRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "stripe", token });
      expect(checkoutRes.status).toBe(200);
      const sessionId = checkoutRes.body.data.sessionId;

      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { status: "PROCESSING" } },
      );

      mockStripeSessionsRetrieve.mockResolvedValueOnce({
        id: sessionId,
        payment_status: "paid",
        status: "complete",
        currency: "inr",
        amount_total: 50000,
        payment_intent: "pi_sg_captured_123",
        metadata: { paymentId: String(paymentId) },
      });
      const expireMock = jest.fn();
      jest.spyOn(collegeStripeService, "getStripeInstance").mockResolvedValue({
        checkout: {
          sessions: {
            create: mockStripeSessionsCreate,
            retrieve: mockStripeSessionsRetrieve,
            expire: expireMock,
          },
        },
      });

      const cancelRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/cancel-attempt`)
        .send({ token });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.data.alreadyPaid).toBe(true);
      expect(cancelRes.body.data.settled).toBe(true);
      expect(cancelRes.body.data.cancelled).toBe(false);
      expect(cancelRes.body.data.payment.status).toBe("SUCCESSFUL");
      expect(expireMock).not.toHaveBeenCalled();

      const studentAfter = await Student.findById(studentId).lean();
      expect(studentAfter.status).toBe("PENDING");
    });
  });

  describe("2) Amount & Currency mismatch alerts + idempotent 200 webhook acknowledgment", () => {
    const signRzp = (payloadObj) =>
      crypto
        .createHmac("sha256", RZP_WEBHOOK_SECRET)
        .update(JSON.stringify(payloadObj))
        .digest("hex");

    it("logs event, SecurityAudit, single-college Notification, acknowledges 200 on webhook & deduplicates replay", async () => {
      const { paymentId, studentId } = await registerApplicant("mismatch-amt");

      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { razorpayOrderId: "order_mm_1", activeOrderId: "order_mm_1" } },
      );

      const payload = {
        event: "payment.captured",
        id: "evt_mm_amt_1",
        payload: {
          payment: {
            entity: {
              id: "pay_mm_amt_1",
              order_id: "order_mm_1",
              amount: 30000, // Expected 50000 (INR 500)
              currency: "INR",
              notes: {
                paymentPurpose: "REGISTRATION_FEE",
                collegeId: collegeA._id.toString(),
                studentId: studentId.toString(),
                registrationPaymentId: paymentId.toString(),
              },
            },
          },
          order: { entity: { id: "order_mm_1", notes: { collegeId: collegeA._id.toString() } } },
        },
      };

      const res1 = await request(app)
        .post("/api/razorpay/webhook")
        .set("x-razorpay-signature", signRzp(payload))
        .set("x-razorpay-event-id", "evt_mm_amt_1")
        .send(payload);
      expect(res1.status).toBe(200);

      // Replay exact same webhook event
      const res2 = await request(app)
        .post("/api/razorpay/webhook")
        .set("x-razorpay-signature", signRzp(payload))
        .set("x-razorpay-event-id", "evt_mm_amt_1")
        .send(payload);
      expect(res2.status).toBe(200);

      const payDoc = await RegistrationPayment.findById(paymentId);
      expect(payDoc.status).toBe("INITIATED");
      expect(payDoc.reconciliationStatus).toBe("REQUIRES_ACTION");
      const mismatchEvents = payDoc.events.filter(
        (e) => e.eventType === "AMOUNT_MISMATCH_DETECTED",
      );
      expect(mismatchEvents.length).toBe(1);

      const audits = await SecurityAudit.find({
        collegeId: collegeA._id,
        eventType: "SECURITY_POLICY_VIOLATION",
        severity: "HIGH",
      });
      expect(audits.length).toBe(1);

      const notifs = await Notification.find({ college_id: collegeA._id });
      expect(notifs.length).toBe(1);
      const targetIds = notifs[0].target_users.map((id) => id.toString());
      expect(targetIds).toContain(adminA._id.toString());
      expect(targetIds).toContain(accountantA._id.toString());
      expect(targetIds).not.toContain(officerA._id.toString());
      expect(targetIds).not.toContain(principalA._id.toString());
      expect(targetIds).not.toContain(adminB._id.toString());

      const stud = await Student.findById(studentId);
      expect(stud.status).toBe(STUDENT_STATUS.PENDING_PAYMENT);
    });

    it("handles CURRENCY_MISMATCH via webhook (200 idempotent alerts) and rejects verify endpoint (400)", async () => {
      const { paymentId, studentId, token } = await registerApplicant("mismatch-curr");

      const payload = {
        event: "payment.captured",
        id: "evt_mm_curr_1",
        payload: {
          payment: {
            entity: {
              id: "pay_mm_curr_1",
              order_id: "order_mm_curr_1",
              amount: 50000,
              currency: "USD", // Expected INR
              notes: {
                paymentPurpose: "REGISTRATION_FEE",
                collegeId: collegeA._id.toString(),
                studentId: studentId.toString(),
                registrationPaymentId: paymentId.toString(),
              },
            },
          },
          order: { entity: { id: "order_mm_curr_1", notes: { collegeId: collegeA._id.toString() } } },
        },
      };

      const whRes = await request(app)
        .post("/api/razorpay/webhook")
        .set("x-razorpay-signature", signRzp(payload))
        .set("x-razorpay-event-id", "evt_mm_curr_1")
        .send(payload);
      expect(whRes.status).toBe(200);

      const payDoc = await RegistrationPayment.findById(paymentId);
      expect(payDoc.reconciliationStatus).toBe("REQUIRES_ACTION");
      expect(
        payDoc.events.some((e) => e.eventType === "CURRENCY_MISMATCH_DETECTED"),
      ).toBe(true);
      expect(
        await SecurityAudit.countDocuments({ collegeId: collegeA._id, severity: "HIGH" }),
      ).toBe(1);
      expect(await Notification.countDocuments({ college_id: collegeA._id })).toBe(1);

      // Duplicate delivery creates 0 extra notifications/audits/events
      const whDup = await request(app)
        .post("/api/razorpay/webhook")
        .set("x-razorpay-signature", signRzp(payload))
        .set("x-razorpay-event-id", "evt_mm_curr_1")
        .send(payload);
      expect(whDup.status).toBe(200);
      expect(
        await SecurityAudit.countDocuments({ collegeId: collegeA._id, severity: "HIGH" }),
      ).toBe(1);
      expect(await Notification.countDocuments({ college_id: collegeA._id })).toBe(1);

      // Student verify endpoint keeps 400 error on currency mismatch
      await RegistrationPayment.updateOne(
        { _id: paymentId },
        { $set: { stripeSessionId: "cs_curr_verify", activeSessionId: "cs_curr_verify" } },
      );
      mockStripeSessionsRetrieve.mockResolvedValueOnce({
        id: "cs_curr_verify",
        payment_status: "paid",
        status: "complete",
        currency: "usd",
        amount_total: 50000,
        payment_intent: "pi_curr_verify",
        metadata: { registrationPaymentId: paymentId.toString() },
      });
      const verifyRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/verify/stripe`)
        .send({ sessionId: "cs_curr_verify", token });
      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.error.code).toBe("CURRENCY_MISMATCH");
    });
  });

  describe("3) Self-approval SecurityAudit & state immutability", () => {
    it("writes SECURITY_POLICY_VIOLATION audit and preserves pending waiver state when maker reviews own request", async () => {
      const { studentId, paymentId } = await registerApplicant("selfaudit");

      const reqRes = await request(app)
        .post(`/api/students/${studentId}/registration-waiver/request`)
        .set("Cookie", cookieAdminA)
        .send({
          reasonCategory: "SCHOLARSHIP",
          reasonDetails: "Eligible under institution merit waiver guideline",
        });
      expect(reqRes.status).toBe(200);

      const selfRes = await request(app)
        .put(`/api/students/${studentId}/registration-waiver/review`)
        .set("Cookie", cookieAdminA)
        .send({ decision: "REJECT", reviewRemarks: "Self review reject attempt" });

      expect(selfRes.status).toBe(403);
      expect(selfRes.body.error.code).toBe("SELF_APPROVAL_FORBIDDEN");

      const audit = await SecurityAudit.findOne({
        collegeId: collegeA._id,
        eventType: "SECURITY_POLICY_VIOLATION",
        userId: adminA._id,
      });
      expect(audit).toBeTruthy();
      expect(audit.userRole).toBe(ROLE.COLLEGE_ADMIN);
      expect(audit.statusCode).toBe(403);
      const loggedPaymentId = audit.metadata?.get
        ? audit.metadata.get("paymentId")
        : audit.metadata?.paymentId;
      expect(String(loggedPaymentId)).toBe(String(paymentId));

      const payDoc = await RegistrationPayment.findById(paymentId);
      expect(payDoc.waiver.status).toBe("PENDING_APPROVAL");
      expect(payDoc.status).toBe("INITIATED");
      const stud = await Student.findById(studentId);
      expect(stud.status).toBe(STUDENT_STATUS.PENDING_PAYMENT);

      // Cleanup check: Distinct Principal can still review validly
      const okRes = await request(app)
        .put(`/api/students/${studentId}/registration-waiver/review`)
        .set("Cookie", cookiePrincipalA)
        .send({ decision: "APPROVE", reviewRemarks: "Verified scholarship" });
      expect(okRes.status).toBe(200);
    });
  });

  describe("4) Dedicated 10-minute Registration reconciliation cron", () => {
    it("runs on 10-min schedule, leaves hourly tuition cron untouched, settles >15m stuck payments, skips active locks, and retries failures next run", async () => {
      expect(REGISTRATION_CRON_SCHEDULE).toBe("*/10 * * * *");
      const tuitionCronDiff = execSync(
        "git diff backend/src/cron/paymentReconciliation.cron.js",
        { cwd: path.resolve(__dirname, "../../..") },
      )
        .toString()
        .trim();
      expect(tuitionCronDiff).toBe("");

      const { paymentId: freshId } = await registerApplicant("cron-fresh");
      const { paymentId: stuckId, studentId: stuckStudId } =
        await registerApplicant("cron-stuck");
      const { paymentId: retryId } = await registerApplicant("cron-retry");

      // Assign Razorpay orders & age stuck + retry > 15 mins (keep fresh < 15 mins)
      await RegistrationPayment.updateOne(
        { _id: stuckId },
        { $set: { razorpayOrderId: "order_stuck_ok", activeOrderId: "order_stuck_ok", paymentGateway: "RAZORPAY" } },
      );
      await RegistrationPayment.updateOne(
        { _id: retryId },
        { $set: { razorpayOrderId: "order_retry_err", activeOrderId: "order_retry_err", paymentGateway: "RAZORPAY" } },
      );
      const twentyMinAgo = new Date(Date.now() - 20 * 60 * 1000);
      await RegistrationPayment.collection.updateMany(
        {
          _id: {
            $in: [
              new mongoose.Types.ObjectId(stuckId),
              new mongoose.Types.ObjectId(retryId),
            ],
          },
        },
        { $set: { updatedAt: twentyMinAgo } },
      );

      mockRzpOrdersFetch.mockImplementation(async (orderId) => {
        if (orderId === "order_stuck_ok") {
          return { id: orderId, status: "paid", amount_paid: 50000, currency: "INR" };
        }
        throw new Error("Gateway temporary 503 outage");
      });
      mockRzpOrdersFetchPayments.mockImplementation(async (orderId) => {
        if (orderId === "order_stuck_ok") {
          return {
            items: [
              { id: "pay_stuck_ok", status: "captured", amount: 50000, currency: "INR" },
            ],
          };
        }
        return { items: [] };
      });

      // Overlap lock test
      await RegistrationCronLock.create({
        _id: "registration_payment_reconciliation",
        ownerId: "other-instance",
        lockedUntil: new Date(Date.now() + 60000),
      });
      const skippedRes = await reconcilePendingRegistrationPayments();
      expect(skippedRes.skipped).toBe(true);
      await RegistrationCronLock.deleteMany({});

      // Run 1: fresh ignored, stuck settled, retry isolated error
      const run1 = await reconcilePendingRegistrationPayments();
      expect(run1.checked).toBe(2);
      expect(run1.settled).toBe(1);
      expect(run1.failed).toBe(1);

      expect((await RegistrationPayment.findById(freshId)).status).toBe("INITIATED");
      const settledDoc = await RegistrationPayment.findById(stuckId);
      expect(settledDoc.status).toBe("SUCCESSFUL");
      expect((await Student.findById(stuckStudId)).status).toBe(STUDENT_STATUS.PENDING);
      expect((await RegistrationPayment.findById(retryId)).status).toBe("INITIATED");

      // Already-settled no-op check: re-aging settledDoc creates 0 extra runs/emails
      const run2NoopEventsBefore = settledDoc.events.length;
      expect(sendReceiptEmailSpy).toHaveBeenCalledTimes(1);

      // Run 2: gateway recovers for retryId -> settles on next cron pass
      mockRzpOrdersFetch.mockImplementation(async (orderId) => ({
        id: orderId,
        status: "paid",
        amount_paid: 50000,
        currency: "INR",
      }));
      mockRzpOrdersFetchPayments.mockImplementation(async () => ({
        items: [{ id: "pay_retry_ok", status: "captured", amount: 50000, currency: "INR" }],
      }));
      await RegistrationPayment.collection.updateOne(
        { _id: new mongoose.Types.ObjectId(retryId) },
        { $set: { updatedAt: twentyMinAgo } },
      );

      const run2 = await reconcilePendingRegistrationPayments();
      expect(run2.settled).toBe(1);
      expect((await RegistrationPayment.findById(retryId)).status).toBe("SUCCESSFUL");
      expect((await RegistrationPayment.findById(stuckId)).events.length).toBe(
        run2NoopEventsBefore,
      );
      expect(sendRegEmailSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe("5) Stripe checkout metadata & payment_intent.succeeded webhook idempotency", () => {
    it("carries registrationPaymentId in payment_intent_data.metadata and settles idempotently on payment_intent.succeeded", async () => {
      const { paymentId, studentId, token } = await registerApplicant("stripe-pi");

      const checkoutRes = await request(app)
        .post(`/api/public/registration-fee/${paymentId}/checkout`)
        .send({ gateway: "stripe", token });
      expect(checkoutRes.status).toBe(200);
      expect(mockStripeSessionsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          payment_intent_data: {
            metadata: expect.objectContaining({
              paymentPurpose: "REGISTRATION_FEE",
              collegeId: collegeA._id.toString(),
              studentId: studentId.toString(),
              registrationPaymentId: paymentId.toString(),
            }),
          },
        }),
      );

      const eventPayload = {
        id: "evt_stripe_pi_1",
        type: "payment_intent.succeeded",
        data: {
          object: {
            id: "pi_stripe_sg_1",
            amount: 50000,
            amount_received: 50000,
            currency: "inr",
            metadata: {
              paymentPurpose: "REGISTRATION_FEE",
              collegeId: collegeA._id.toString(),
              studentId: studentId.toString(),
              registrationPaymentId: paymentId.toString(),
            },
          },
        },
      };
      const rawJson = JSON.stringify(eventPayload);
      const stripeSig = Stripe.webhooks.generateTestHeaderString({
        payload: rawJson,
        secret: STRIPE_WEBHOOK_SECRET,
      });

      const wh1 = await request(app)
        .post("/api/stripe/webhook")
        .set("stripe-signature", stripeSig)
        .set("content-type", "application/json")
        .send(rawJson);
      expect(wh1.status).toBe(200);

      const settledPay = await RegistrationPayment.findById(paymentId);
      expect(settledPay.status).toBe("SUCCESSFUL");
      expect(settledPay.stripePaymentIntentId).toBe("pi_stripe_sg_1");
      expect(settledPay.transactionId).toBe("pi_stripe_sg_1");
      const stud = await Student.findById(studentId);
      expect(stud.status).toBe(STUDENT_STATUS.PENDING);

      // Replay exact Stripe webhook -> idempotent 200, no extra email or event
      const eventsCount = settledPay.events.length;
      const wh2 = await request(app)
        .post("/api/stripe/webhook")
        .set("stripe-signature", stripeSig)
        .set("content-type", "application/json")
        .send(rawJson);
      expect(wh2.status).toBe(200);
      expect((await RegistrationPayment.findById(paymentId)).events.length).toBe(
        eventsCount,
      );
      expect(sendReceiptEmailSpy).toHaveBeenCalledTimes(1);
    });
  });
});
