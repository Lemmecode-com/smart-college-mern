const mockStripeSessionsCreate = jest.fn();

jest.mock("../../src/services/collegeStripe.service", () => ({
  getStripeInstance: jest.fn(async () => ({
    checkout: {
      sessions: {
        create: mockStripeSessionsCreate,
        retrieve: jest.fn(),
      },
    },
  })),
  getCollegeStripeConfig: jest.fn(),
}));

const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const StudentFee = require("../../src/models/studentFee.model");
const CollegePaymentConfig = require("../../src/models/collegePaymentConfig.model");
const collegeRazorpayService = require("../../src/services/collegeRazorpay.service");
const { encryptRazorpayKey, encrypt } = require("../../src/utils/encryption.util");

const { createRazorpayOrder } = require("../../src/controllers/razorpay.payment.controller");
const { createCheckoutSession } = require("../../src/controllers/stripe.payment.controller");
const { createParentPaymentOrder } = require("../../src/controllers/parent.controller");

const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");

describe("Payment order integer paise conversion", () => {
  let college;
  let department;
  let course;
  let studentUser;
  let parentUser;
  let student;
  let mockRazorpayOrdersCreate;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    jest.clearAllMocks();

    mockRazorpayOrdersCreate = jest.fn(async (payload) => ({
      id: "order_test_123",
      amount: payload.amount,
      currency: payload.currency,
      receipt: payload.receipt,
      status: "created",
    }));

    mockStripeSessionsCreate.mockImplementation(async (payload) => ({
      id: "cs_test_123",
      url: "https://checkout.stripe.com/pay/cs_test_123",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      payload,
    }));

    jest
      .spyOn(collegeRazorpayService, "getRazorpayInstance")
      .mockResolvedValue({
        orders: {
          create: mockRazorpayOrdersCreate,
          fetch: jest.fn(),
        },
      });

    const uniqueSuffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;

    college = await createCollege({
      name: "Paise Test College",
      code: `PTC_${uniqueSuffix.slice(-4)}`,
      email: `ptc_${uniqueSuffix}@example.com`,
    });
    department = await createDepartment({ college_id: college._id });
    course = await createCourse({
      college_id: college._id,
      department_id: department._id,
    });
    studentUser = await createUser({
      role: "STUDENT",
      college_id: college._id,
      email: `student_ptc_${uniqueSuffix}@example.com`,
    });
    parentUser = await createUser({
      role: "PARENT_GUARDIAN",
      college_id: college._id,
      email: `parent_ptc_${uniqueSuffix}@example.com`,
    });
    student = await createStudent({
      college_id: college._id,
      user_id: studentUser._id,
      department_id: department._id,
      course_id: course._id,
      email: `student_ptc_${uniqueSuffix}@example.com`,
      fullName: "Student Paise",
    });

    await CollegePaymentConfig.create({
      collegeId: college._id,
      gatewayCode: "razorpay",
      credentials: {
        keyId: "rzp_test_paise_key",
        keySecret: encryptRazorpayKey("test_secret_paise_123456"),
        webhookSecret: encrypt("test_whsec_paise_123456"),
      },
      configuration: {
        currency: "INR",
        enabled: true,
        testMode: true,
      },
      isActive: true,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createMockReqRes({ body = {}, params = {}, user, college_id, linkedStudentIds = [] }) {
    const req = {
      body,
      params,
      user,
      college_id,
      linkedStudentIds,
    };
    const res = {
      statusCode: 200,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.body = data;
        return this;
      },
    };
    const next = jest.fn((err) => {
      if (err) {
        res.statusCode = err.statusCode || 500;
        res.body = { error: err.message, code: err.code };
      }
    });
    return { req, res, next };
  }

  test.each([
    { rawAmount: 20963.14, expectedPaise: 2096314 }, // IEEE-754 float: 20963.14 * 100 === 2096314.0000000002
    { rawAmount: 20963.29, expectedPaise: 2096329 }, // IEEE-754 float: 20963.29 * 100 === 2096328.9999999998
    { rawAmount: 20963.333, expectedPaise: 2096333 }, // Multi-decimal installment amount
  ])(
    "createRazorpayOrder sends strict integer paise ($expectedPaise) for rupee amount $rawAmount",
    async ({ rawAmount, expectedPaise }) => {
      await StudentFee.create({
        student_id: student._id,
        college_id: college._id,
        course_id: course._id,
        totalFee: rawAmount,
        paidAmount: 0,
        installments: [
          {
            name: "Installment 3",
            amount: rawAmount,
            dueDate: new Date(),
            order: 1,
            status: "PENDING",
          },
        ],
      });

      const { req, res, next } = createMockReqRes({
        body: { installmentName: "Installment 3" },
        user: { id: studentUser._id.toString() },
        college_id: college._id.toString(),
      });

      await createRazorpayOrder(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(mockRazorpayOrdersCreate).toHaveBeenCalledTimes(1);
      const orderPayload = mockRazorpayOrdersCreate.mock.calls[0][0];
      expect(Number.isInteger(orderPayload.amount)).toBe(true);
      expect(orderPayload.amount).toBe(expectedPaise);
      expect(res.body.amount).toBe(expectedPaise);
    },
  );

  test("createRazorpayOrder rejects sub-paise amount that rounds to 0", async () => {
    await StudentFee.create({
      student_id: student._id,
      college_id: college._id,
      course_id: course._id,
      totalFee: 0.001,
      paidAmount: 0,
      installments: [
        {
          name: "Tiny Installment",
          amount: 0.001,
          dueDate: new Date(),
          order: 1,
          status: "PENDING",
        },
      ],
    });

    const { req, res, next } = createMockReqRes({
      body: { installmentName: "Tiny Installment" },
      user: { id: studentUser._id.toString() },
      college_id: college._id.toString(),
    });

    await createRazorpayOrder(req, res, next);

    expect(mockRazorpayOrdersCreate).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe("INVALID_AMOUNT");
  });

  test("createCheckoutSession (Stripe) sends strict integer unit_amount in paise", async () => {
    await StudentFee.create({
      student_id: student._id,
      college_id: college._id,
      course_id: course._id,
      totalFee: 20963.14,
      paidAmount: 0,
      installments: [
        {
          name: "Installment 3",
          amount: 20963.14,
          dueDate: new Date(),
          order: 1,
          status: "PENDING",
        },
      ],
    });

    const { req, res, next } = createMockReqRes({
      body: { installmentName: "Installment 3" },
      user: { id: studentUser._id.toString() },
      college_id: college._id.toString(),
    });

    await createCheckoutSession(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockStripeSessionsCreate).toHaveBeenCalledTimes(1);
    const sessionPayload = mockStripeSessionsCreate.mock.calls[0][0];
    const unitAmount = sessionPayload.line_items[0].price_data.unit_amount;
    expect(Number.isInteger(unitAmount)).toBe(true);
    expect(unitAmount).toBe(2096314);
  });

  test("createParentPaymentOrder sends strict integer unit_amount in paise", async () => {
    await StudentFee.create({
      student_id: student._id,
      college_id: college._id,
      course_id: course._id,
      totalFee: 20963.29,
      paidAmount: 0,
      installments: [
        {
          name: "Installment 3",
          amount: 20963.29,
          dueDate: new Date(),
          order: 1,
          status: "PENDING",
        },
      ],
    });

    const { req, res, next } = createMockReqRes({
      params: { studentId: student._id.toString() },
      body: { installmentName: "Installment 3" },
      user: { id: parentUser._id.toString() },
      college_id: college._id.toString(),
      linkedStudentIds: [student._id.toString()],
    });

    await createParentPaymentOrder(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(mockStripeSessionsCreate).toHaveBeenCalledTimes(1);
    const sessionPayload = mockStripeSessionsCreate.mock.calls[0][0];
    const unitAmount = sessionPayload.line_items[0].price_data.unit_amount;
    expect(Number.isInteger(unitAmount)).toBe(true);
    expect(unitAmount).toBe(2096329);
  });
});
