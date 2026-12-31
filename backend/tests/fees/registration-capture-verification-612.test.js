const request = require("supertest");
const crypto = require("crypto");
const Stripe = require("stripe");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  createCollege,
  createDepartment,
  createCourse,
} = require("../helpers/factories");
const app = require("../../app");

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
const { STUDENT_STATUS } = require("../../src/utils/constants");

const RZP_KEY_SECRET = "test_rzp_secret_612";
const RZP_WEBHOOK_SECRET = "test_rzp_whsec_612";
const STRIPE_WEBHOOK_SECRET = "whsec_test_stripe_612";

describe("Issue #612 — Razorpay capture verification & webhook 200/500 handling", () => {
  let collegeA;
  let deptA;
  let courseA;
  let sendReceiptEmailSpy;
  let sendRegEmailSpy;
  let mockRzpPaymentsFetch;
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
      name: "Capture College",
      code: "CAPTA01",
      email: "capture@test.edu",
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

    await CollegePaymentConfig.create([
      {
        collegeId: collegeA._id,
        gatewayCode: "razorpay",
        isActive: true,
        configuration: { currency: "INR", enabled: true, testMode: true },
        credentials: {
          keyId: "rzp_test_612",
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
          keyId: "pk_test_612",
          keySecret: encryptStripeKey("sk_test_612"),
          webhookSecret: encryptStripeKey(STRIPE_WEBHOOK_SECRET),
        },
      },
    ]);

    mockRzpPaymentsFetch = jest.fn(async (paymentId) => {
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
    });

    jest.spyOn(collegeRazorpayService, "getRazorpayInstance").mockResolvedValue({
      orders: {
        create: jest.fn(async (opts) => ({
          id: `order_612_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
          amount: opts.amount,
          currency: opts.currency,
          status: "created",
          receipt: opts.receipt,
          notes: opts.notes,
        })),
        fetch: jest.fn(async (orderId) => ({
          id: orderId,
          status: "created",
          amount_paid: 0,
          currency: "INR",
        })),
        fetchPayments: jest.fn(async () => ({ items: [] })),
      },
      payments: {
        fetch: mockRzpPaymentsFetch,
      },
    });
    jest.spyOn(collegeRazorpayService, "getCollegeRazorpayConfig").mockResolvedValue({
      config: { collegeId: collegeA._id, credentials: { keyId: "rzp_test_612" } },
      keyId: "rzp_test_612",
      keySecret: RZP_KEY_SECRET,
      webhookSecret: RZP_WEBHOOK_SECRET,
    });

    mockStripeSessionsCreate = jest.fn(async (opts) => ({
      id: `cs_612_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      url: "https://checkout.stripe.test/612-session",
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

  const registerApplicant = async (suffix) => {
    const res = await request(app)
      .post(`/api/students/register/${collegeA.code}`)
      .send({
        fullName: "Applicant Test",
        email: `applicant.${suffix}.${Date.now()}.${Math.floor(Math.random() * 100000)}@student.com`,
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

  const checkoutRazorpay = async ({ paymentId, token }) => {
    const res = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "razorpay", token });
    expect(res.status).toBe(200);
    return res.body.data.orderId;
  };

  const checkoutStripe = async ({ paymentId, token }) => {
    const res = await request(app)
      .post(`/api/public/registration-fee/${paymentId}/checkout`)
      .send({ gateway: "stripe", token });
    expect(res.status).toBe(200);
    return res.body.data.sessionId;
  };

  const signVerify = (orderId, payId) =>
    crypto
      .createHmac("sha256", RZP_KEY_SECRET)
      .update(`${orderId}|${payId}`)
      .digest("hex");

  const postVerifyRazorpay = async ({ paymentId, token, orderId, payId }) =>
    request(app)
      .post(`/api/public/registration-fee/${paymentId}/verify/razorpay`)
      .send({
        token,
        razorpay_order_id: orderId,
        razorpay_payment_id: payId,
        razorpay_signature: signVerify(orderId, payId),
      });

  const buildRazorpayCaptured = ({
    ctx,
    orderId,
    payId,
    eventId,
    amount = 50000,
    currency = "INR",
    registrationPaymentId = null,
  }) => ({
    event: "payment.captured",
    id: eventId,
    payload: {
      payment: {
        entity: {
          id: payId,
          order_id: orderId,
          amount,
          currency,
          status: "captured",
          notes: {
            paymentPurpose: "REGISTRATION_FEE",
            collegeId: collegeA._id.toString(),
            studentId: ctx.studentId.toString(),
            registrationPaymentId: (registrationPaymentId || ctx.paymentId).toString(),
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
  });

  const postRazorpayWebhook = async (payload, eventId) => {
    const sig = crypto
      .createHmac("sha256", RZP_WEBHOOK_SECRET)
      .update(JSON.stringify(payload))
      .digest("hex");
    return request(app)
      .post("/api/razorpay/webhook")
      .set("x-razorpay-signature", sig)
      .set("x-razorpay-event-id", eventId)
      .send(payload);
  };

  const buildStripeSessionEvent = ({
    ctx,
    sessionId,
    type,
    eventId,
    paymentStatus = "paid",
    paymentIntentId = "pi_612_1",
    amountTotal = 50000,
  }) => ({
    id: eventId,
    type,
    data: {
      object: {
        id: sessionId,
        object: "checkout.session",
        payment_status: paymentStatus,
        status: "complete",
        amount_total: amountTotal,
        currency: "inr",
        payment_intent: paymentIntentId,
        metadata: {
          paymentPurpose: "REGISTRATION_FEE",
          collegeId: collegeA._id.toString(),
          studentId: ctx.studentId.toString(),
          registrationPaymentId: ctx.paymentId.toString(),
        },
      },
    },
  });

  const postStripeWebhook = async (eventObj) => {
    const rawJson = JSON.stringify(eventObj);
    const stripeSig = Stripe.webhooks.generateTestHeaderString({
      payload: rawJson,
      secret: STRIPE_WEBHOOK_SECRET,
    });
    return request(app)
      .post("/api/stripe/webhook")
      .set("stripe-signature", stripeSig)
      .set("content-type", "application/json")
      .send(rawJson);
  };

  describe("verifyRazorpayRegistrationPayment", () => {
    it("settles a captured payment only after gateway fetch confirms exact amount and currency", async () => {
      const ctx = await registerApplicant("captured-ok");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_captured_ok";

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(200);
      expect(res.body.data.payment.status).toBe("SUCCESSFUL");
      expect(mockRzpPaymentsFetch).toHaveBeenCalledWith(payId);
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("SUCCESSFUL");
      expect(doc.paidAmount).toBe(500);
      expect((await Student.findById(ctx.studentId)).status).toBe(STUDENT_STATUS.PENDING);
    });

    it("returns processing for authorized, keeps student PENDING_PAYMENT, then captured webhook settles it", async () => {
      const ctx = await registerApplicant("authorized");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_authorized";

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: payId,
        order_id: orderId,
        amount: 50000,
        currency: "INR",
        status: "authorized",
      });

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(200);
      expect(res.body.data.processing).toBe(true);
      expect(res.body.data.settled).toBe(false);
      expect(res.body.data.payment.status).toBe("PROCESSING");
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("PROCESSING");
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );

      const whRes = await postRazorpayWebhook(
        buildRazorpayCaptured({ ctx, orderId, payId, eventId: "evt_612_auth_capture" }),
        "evt_612_auth_capture",
      );
      expect(whRes.status).toBe(200);
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("SUCCESSFUL");
      expect((await Student.findById(ctx.studentId)).status).toBe(STUDENT_STATUS.PENDING);
    });

    it("marks a failed gateway payment FAILED with 400 and keeps the student unpaid", async () => {
      const ctx = await registerApplicant("failed");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_failed";

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: payId,
        order_id: orderId,
        amount: 50000,
        currency: "INR",
        status: "failed",
      });

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("PAYMENT_NOT_CAPTURED");
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("FAILED");
      expect(doc.attempts.find((a) => a.orderId === orderId).status).toBe("FAILED");
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("does not downgrade an already settled payment when a later verify reports failed", async () => {
      const ctx = await registerApplicant("settled-no-downgrade");
      const orderId = await checkoutRazorpay(ctx);

      const first = await postVerifyRazorpay({ ...ctx, orderId, payId: "pay_612_settled" });
      expect(first.status).toBe(200);
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("SUCCESSFUL");

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: "pay_612_settled",
        order_id: orderId,
        amount: 50000,
        currency: "INR",
        status: "failed",
      });
      const second = await postVerifyRazorpay({ ...ctx, orderId, payId: "pay_612_settled" });
      expect(second.status).toBe(200);
      expect(second.body.data.alreadyPaid).toBe(true);
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("SUCCESSFUL");
    });

    it("flags amount mismatch for reconciliation and does not settle", async () => {
      const ctx = await registerApplicant("amount-mismatch");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_amount_mm";

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: payId,
        order_id: orderId,
        amount: 30000,
        currency: "INR",
        status: "captured",
      });

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("AMOUNT_MISMATCH");
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("INITIATED");
      expect(doc.reconciliationStatus).toBe("REQUIRES_ACTION");
      expect(doc.events.some((e) => e.eventType === "AMOUNT_MISMATCH_DETECTED")).toBe(true);
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("flags currency mismatch for reconciliation and does not settle", async () => {
      const ctx = await registerApplicant("currency-mismatch");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_currency_mm";

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: payId,
        order_id: orderId,
        amount: 50000,
        currency: "USD",
        status: "captured",
      });

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("CURRENCY_MISMATCH");
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("INITIATED");
      expect(doc.reconciliationStatus).toBe("REQUIRES_ACTION");
      expect(doc.events.some((e) => e.eventType === "CURRENCY_MISMATCH_DETECTED")).toBe(true);
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("rejects an order id that does not belong to the payment record without calling the gateway", async () => {
      const ctx = await registerApplicant("wrong-order-body");
      await checkoutRazorpay(ctx);

      const res = await postVerifyRazorpay({
        ...ctx,
        orderId: "order_not_on_record",
        payId: "pay_612_wrong_order",
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("ORDER_MISMATCH");
      expect(mockRzpPaymentsFetch).not.toHaveBeenCalled();
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("INITIATED");
    });

    it("rejects when the fetched gateway payment belongs to a different order", async () => {
      const ctx = await registerApplicant("wrong-order-gateway");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_wrong_gw_order";

      mockRzpPaymentsFetch.mockResolvedValueOnce({
        id: payId,
        order_id: "order_someone_else",
        amount: 50000,
        currency: "INR",
        status: "captured",
      });

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("ORDER_MISMATCH");
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("INITIATED");
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("returns a retryable 503 and changes no state when the gateway fetch fails", async () => {
      const ctx = await registerApplicant("fetch-error");
      const orderId = await checkoutRazorpay(ctx);
      const payId = "pay_612_fetch_err";

      mockRzpPaymentsFetch.mockRejectedValueOnce(new Error("gateway timeout"));

      const res = await postVerifyRazorpay({ ...ctx, orderId, payId });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("GATEWAY_FETCH_ERROR");
      const doc = await RegistrationPayment.findById(ctx.paymentId);
      expect(doc.status).toBe("INITIATED");
      expect(doc.events.some((e) => e.newStatus === "FAILED")).toBe(false);
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });
  });

  describe("webhooks", () => {
    it("does not settle twice on a duplicate payment.captured webhook", async () => {
      const ctx = await registerApplicant("dup-webhook");
      const orderId = await checkoutRazorpay(ctx);
      const payload = buildRazorpayCaptured({
        ctx,
        orderId,
        payId: "pay_612_dup_wh",
        eventId: "evt_612_dup",
      });

      const first = await postRazorpayWebhook(payload, "evt_612_dup");
      expect(first.status).toBe(200);
      const afterFirst = await RegistrationPayment.findById(ctx.paymentId);
      expect(afterFirst.status).toBe("SUCCESSFUL");

      const second = await postRazorpayWebhook(payload, "evt_612_dup");
      expect(second.status).toBe(200);

      const afterSecond = await RegistrationPayment.findById(ctx.paymentId);
      expect(afterSecond.status).toBe("SUCCESSFUL");
      expect(
        afterSecond.events.filter((e) => e.eventType === "PAYMENT_SETTLED").length,
      ).toBe(1);
      expect(sendReceiptEmailSpy).toHaveBeenCalledTimes(1);
    });

    it.each(["DISPUTED", "CHARGED_BACK", "REFUNDED"])(
      "acknowledges a late payment.captured webhook on a %s record with 200 and no data change",
      async (lockedStatus) => {
        const ctx = await registerApplicant(`late-${lockedStatus.toLowerCase()}`);
        const orderId = await checkoutRazorpay(ctx);
        await RegistrationPayment.updateOne(
          { _id: ctx.paymentId },
          { $set: { status: lockedStatus } },
        );
        const before = await RegistrationPayment.findById(ctx.paymentId);
        const eventId = `evt_612_late_${lockedStatus.toLowerCase()}`;

        const res = await postRazorpayWebhook(
          buildRazorpayCaptured({
            ctx,
            orderId,
            payId: `pay_612_late_${lockedStatus.toLowerCase()}`,
            eventId,
          }),
          eventId,
        );

        expect(res.status).toBe(200);
        const after = await RegistrationPayment.findById(ctx.paymentId);
        expect(after.status).toBe(lockedStatus);
        expect(after.events.length).toBe(before.events.length);
        expect(after.paidAmount).toBe(before.paidAmount);
        expect((await Student.findById(ctx.studentId)).status).toBe(
          STUDENT_STATUS.PENDING_PAYMENT,
        );
      },
    );

    it("returns 500 for an unexpected webhook processing error so the gateway retries", async () => {
      const ctx = await registerApplicant("unexpected-500");
      const orderId = await checkoutRazorpay(ctx);

      const res = await postRazorpayWebhook(
        buildRazorpayCaptured({
          ctx,
          orderId,
          payId: "pay_612_unexpected",
          eventId: "evt_612_unexpected",
          registrationPaymentId: "invalid-id",
        }),
        "evt_612_unexpected",
      );

      expect(res.status).toBe(500);
    });

    it("does not settle a Stripe checkout.session.completed with payment_status unpaid", async () => {
      const ctx = await registerApplicant("stripe-unpaid");
      const sessionId = await checkoutStripe(ctx);

      const res = await postStripeWebhook(
        buildStripeSessionEvent({
          ctx,
          sessionId,
          type: "checkout.session.completed",
          eventId: "evt_612_stripe_unpaid",
          paymentStatus: "unpaid",
        }),
      );

      expect(res.status).toBe(200);
      expect((await RegistrationPayment.findById(ctx.paymentId)).status).toBe("INITIATED");
      expect((await Student.findById(ctx.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("settles on checkout.session.async_payment_succeeded and marks FAILED on async_payment_failed", async () => {
      const ctxOk = await registerApplicant("stripe-async-ok");
      const sessionOk = await checkoutStripe(ctxOk);

      const okRes = await postStripeWebhook(
        buildStripeSessionEvent({
          ctx: ctxOk,
          sessionId: sessionOk,
          type: "checkout.session.async_payment_succeeded",
          eventId: "evt_612_async_ok",
          paymentIntentId: "pi_612_async_ok",
        }),
      );
      expect(okRes.status).toBe(200);
      expect((await RegistrationPayment.findById(ctxOk.paymentId)).status).toBe("SUCCESSFUL");
      expect((await Student.findById(ctxOk.studentId)).status).toBe(STUDENT_STATUS.PENDING);

      const ctxFail = await registerApplicant("stripe-async-fail");
      const sessionFail = await checkoutStripe(ctxFail);

      const failRes = await postStripeWebhook(
        buildStripeSessionEvent({
          ctx: ctxFail,
          sessionId: sessionFail,
          type: "checkout.session.async_payment_failed",
          eventId: "evt_612_async_fail",
          paymentStatus: "unpaid",
          paymentIntentId: "pi_612_async_fail",
        }),
      );
      expect(failRes.status).toBe(200);
      expect((await RegistrationPayment.findById(ctxFail.paymentId)).status).toBe("FAILED");
      expect((await Student.findById(ctxFail.studentId)).status).toBe(
        STUDENT_STATUS.PENDING_PAYMENT,
      );
    });

    it("acknowledges a late Stripe checkout.session.completed on a DISPUTED record with 200 and no data change", async () => {
      const ctx = await registerApplicant("stripe-late-disputed");
      const sessionId = await checkoutStripe(ctx);
      await RegistrationPayment.updateOne(
        { _id: ctx.paymentId },
        { $set: { status: "DISPUTED" } },
      );
      const before = await RegistrationPayment.findById(ctx.paymentId);

      const res = await postStripeWebhook(
        buildStripeSessionEvent({
          ctx,
          sessionId,
          type: "checkout.session.completed",
          eventId: "evt_612_stripe_late_disputed",
          paymentIntentId: "pi_612_late_disputed",
        }),
      );

      expect(res.status).toBe(200);
      const after = await RegistrationPayment.findById(ctx.paymentId);
      expect(after.status).toBe("DISPUTED");
      expect(after.events.length).toBe(before.events.length);
    });
  });
});
