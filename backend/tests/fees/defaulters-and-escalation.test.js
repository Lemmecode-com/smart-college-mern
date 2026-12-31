const mongoose = require("mongoose");

jest.mock("../../src/models/studentFee.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../../src/models/student.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/college.model", () => ({
  findById: jest.fn(),
}));

jest.mock("../../src/models/document.model", () => ({}));
jest.mock("../../src/services/storage", () => ({
  getStorageProvider: jest.fn(() => ({
    getAdapter: jest.fn(() => ({
      uploadFile: jest.fn().mockResolvedValue({ storagePath: "mock/proof.png" }),
    })),
  })),
}));
jest.mock("../../src/services/document.service", () => ({
  createDocument: jest.fn().mockResolvedValue({ documentId: "doc1" }),
}));
jest.mock("../../src/services/email.service", () => ({
  sendPaymentReceiptEmail: jest.fn().mockResolvedValue(true),
  sendPaymentReminderEmail: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../src/utils/pdfReceipt", () => ({
  generatePaymentReceiptPdf: jest.fn().mockResolvedValue(Buffer.from("pdf")),
}));
jest.mock("../../src/models/notification.model", () => ({
  create: jest.fn().mockResolvedValue({}),
}));
jest.mock("../../src/models/collegeEmailConfig.model", () => ({
  getActiveConfig: jest.fn().mockResolvedValue(null),
}));

const StudentFee = require("../../src/models/studentFee.model");
const Student = require("../../src/models/student.model");
const College = require("../../src/models/college.model");
const Notification = require("../../src/models/notification.model");
const {
  getDueDayDiff,
  getEscalationLevelForDays,
} = require("../../src/services/studentFee.service");
const {
  getDefaulters,
  markInstallmentAsPaid,
  getPaymentOverdueStats,
  triggerPaymentReminders,
} = require("../../src/controllers/admin.payment.controller");
const {
  sendPaymentDueReminders,
  getPaymentOverdueReport,
} = require("../../src/services/paymentReminder.service");

const makeFindChain = (result) => ({
  populate: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(result),
});

describe("Pending Dues (getDefaulters), Offline Payment & Escalation Fixes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("getDueDayDiff & getEscalationLevelForDays", () => {
    it("distinguishes future dates, due today, and overdue buckets", () => {
      const ref = new Date(2026, 11, 22, 12, 0, 0); // 22 Dec 2026
      const future = new Date(2027, 0, 29, 0, 0, 0); // 29 Jan 2027
      const today = new Date(2026, 11, 22, 0, 0, 0);
      const oneDayAgo = new Date(2026, 11, 21, 0, 0, 0);
      const fiftyFourDaysAgo = new Date(2026, 9, 29, 0, 0, 0);

      expect(getDueDayDiff(future, ref)).toBeLessThan(0);
      expect(getEscalationLevelForDays(getDueDayDiff(future, ref))).toBe("NONE");

      expect(getDueDayDiff(today, ref)).toBe(0);
      expect(getEscalationLevelForDays(0)).toBe("DUE_TODAY");

      expect(getDueDayDiff(oneDayAgo, ref)).toBe(1);
      expect(getEscalationLevelForDays(1)).toBe("SLIGHTLY_OVERDUE");

      expect(getDueDayDiff(fiftyFourDaysAgo, ref)).toBe(54);
      expect(getEscalationLevelForDays(54)).toBe("CRITICALLY_OVERDUE");
    });
  });

  describe("getDefaulters", () => {
    it("excludes PAID installments and future installments (never marks future installment as DUE_TODAY)", async () => {
      const collegeId = new mongoose.Types.ObjectId();
      const studentId = new mongoose.Types.ObjectId();
      const courseId = new mongoose.Types.ObjectId();
      const feeId = new mongoose.Types.ObjectId();

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const nextMonth = new Date(Date.now() + 38 * 24 * 60 * 60 * 1000);

      const feeDoc = {
        _id: feeId,
        college_id: collegeId,
        student_id: {
          _id: studentId,
          fullName: "Nora Jain",
          email: "stc_student2@gmail.com",
          enrollment_number: "stc-SCI-MA2026-0001",
        },
        course_id: {
          _id: courseId,
          name: "Master of Science (Chemistry)",
          code: "MSC-CHEM",
        },
        paidAmount: 9000,
        totalFee: 18000,
        installments: [
          {
            _id: new mongoose.Types.ObjectId(),
            name: "Installment 1",
            amount: 9000,
            dueDate: yesterday,
            status: "PAID",
            escalationLevel: "SLIGHTLY_OVERDUE", // stale value from before payment
          },
          {
            _id: new mongoose.Types.ObjectId(),
            name: "Installment 2",
            amount: 9000,
            dueDate: nextMonth,
            status: "PENDING",
            escalationLevel: "NONE",
          },
        ],
      };

      StudentFee.find
        .mockReturnValueOnce(makeFindChain([feeDoc]))
        .mockReturnValueOnce(makeFindChain([feeDoc]));

      const req = { college_id: collegeId, query: {} };
      const res = { json: jest.fn() };
      const next = jest.fn();

      await getDefaulters(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.json).toHaveBeenCalledTimes(1);
      const payload = res.json.mock.calls[0][0];
      expect(payload.defaulters).toEqual([]);
      expect(payload.summary.totalDefaulters).toBe(0);
      expect(payload.summary.byEscalation.DUE_TODAY).toBe(0);
      expect(payload.summary.byEscalation.SLIGHTLY_OVERDUE).toBe(0);

      // Verify $elemMatch is used in MongoDB query
      const firstQuery = StudentFee.find.mock.calls[0][0];
      expect(firstQuery.installments).toBeDefined();
      expect(firstQuery.installments.$elemMatch).toBeDefined();
      expect(firstQuery.installments.$elemMatch.status).toBe("PENDING");
    });

    it("computes escalationLevel from live daysOverdue even when stored escalationLevel is stale (54 days overdue => CRITICALLY_OVERDUE)", async () => {
      const collegeId = new mongoose.Types.ObjectId();
      const studentId = new mongoose.Types.ObjectId();
      const courseId = new mongoose.Types.ObjectId();
      const feeId = new mongoose.Types.ObjectId();

      const fiftyFourDaysAgo = new Date(Date.now() - 54 * 24 * 60 * 60 * 1000);
      const sixtyNineDaysAgo = new Date(Date.now() - 69 * 24 * 60 * 60 * 1000);

      const feeDoc = {
        _id: feeId,
        college_id: collegeId,
        student_id: {
          _id: studentId,
          fullName: "Arpita Kunjir",
          email: "arpita@gmail.com",
          enrollment_number: "ENR-01",
        },
        course_id: {
          _id: courseId,
          name: "MSC IT",
          code: "MSCIT",
        },
        paidAmount: 0,
        totalFee: 5100,
        installments: [
          {
            _id: new mongoose.Types.ObjectId(),
            name: "Sem Fees",
            amount: 100,
            dueDate: fiftyFourDaysAgo,
            status: "PENDING",
            escalationLevel: "MODERATELY_OVERDUE", // stale stored level (8-15 days)
          },
          {
            _id: new mongoose.Types.ObjectId(),
            name: "Lab Fees",
            amount: 5000,
            dueDate: sixtyNineDaysAgo,
            status: "PENDING",
            escalationLevel: "SEVERELY_OVERDUE", // stale stored level (16-30 days)
          },
        ],
      };

      StudentFee.find
        .mockReturnValueOnce(makeFindChain([feeDoc]))
        .mockReturnValueOnce(makeFindChain([feeDoc]));

      const req = {
        college_id: collegeId,
        query: { escalationLevel: "CRITICALLY_OVERDUE" },
      };
      const res = { json: jest.fn() };
      const next = jest.fn();

      await getDefaulters(req, res, next);

      expect(next).not.toHaveBeenCalled();
      const payload = res.json.mock.calls[0][0];
      expect(payload.defaulters).toHaveLength(2);
      expect(payload.defaulters[0].installment.daysOverdue).toBeGreaterThanOrEqual(54);
      expect(payload.defaulters[0].installment.escalationLevel).toBe("CRITICALLY_OVERDUE");
      expect(payload.defaulters[1].installment.daysOverdue).toBeGreaterThanOrEqual(69);
      expect(payload.defaulters[1].installment.escalationLevel).toBe("CRITICALLY_OVERDUE");
      expect(payload.summary.byEscalation.CRITICALLY_OVERDUE).toBe(2);
    });
  });

  describe("markInstallmentAsPaid", () => {
    it("resets installment.escalationLevel to NONE when marking installment PAID", async () => {
      const collegeId = new mongoose.Types.ObjectId();
      const studentId = new mongoose.Types.ObjectId();
      const instId = new mongoose.Types.ObjectId();

      const inst = {
        _id: instId,
        name: "Installment 1",
        order: 1,
        amount: 9000,
        status: "PENDING",
        escalationLevel: "SLIGHTLY_OVERDUE",
      };

      const studentFee = {
        _id: new mongoose.Types.ObjectId(),
        totalFee: 18000,
        paidAmount: 0,
        paymentStatus: "PENDING",
        installments: Object.assign([inst], {
          id: (id) => (String(id) === String(instId) ? inst : null),
        }),
        save: jest.fn().mockResolvedValue(true),
      };

      Student.findOne.mockResolvedValue({
        _id: studentId,
        fullName: "Nora Jain",
        email: "stc_student2@gmail.com",
        enrollmentNumber: "stc-SCI-MA2026-0001",
      });
      StudentFee.find.mockResolvedValue([studentFee]);
      College.findById.mockReturnValue({
        select: jest.fn().mockResolvedValue({ name: "Test College" }),
      });

      const req = {
        college_id: collegeId,
        user: { id: new mongoose.Types.ObjectId() },
        file: {
          buffer: Buffer.from("receipt"),
          originalname: "proof.png",
          mimetype: "image/png",
          size: 7,
        },
        body: {
          studentId: String(studentId),
          installmentId: String(instId),
          paymentMode: "CASH",
        },
      };
      const res = { json: jest.fn() };

      const next = jest.fn();
      await markInstallmentAsPaid(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(inst.status).toBe("PAID");
      expect(inst.escalationLevel).toBe("NONE");
      expect(studentFee.save).toHaveBeenCalledTimes(1);
    });
  });

  describe("paymentReminder.service", () => {
    it("does not send DUE_TODAY reminders or report future installments as due", async () => {
      const nextMonth = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const feeDoc = {
        _id: new mongoose.Types.ObjectId(),
        student_id: {
          _id: new mongoose.Types.ObjectId(),
          user_id: new mongoose.Types.ObjectId(),
          college_id: new mongoose.Types.ObjectId(),
          fullName: "Nora Jain",
          email: "stc_student2@gmail.com",
          status: "ACTIVE",
        },
        installments: [
          {
            _id: new mongoose.Types.ObjectId(),
            amount: 9000,
            dueDate: nextMonth,
            status: "PENDING",
            reminderSent: false,
            escalationLevel: "NONE",
          },
        ],
        save: jest.fn().mockResolvedValue(true),
      };

      StudentFee.find.mockReturnValue({
        populate: jest.fn().mockResolvedValue([feeDoc]),
      });

      const reminderResult = await sendPaymentDueReminders();
      expect(reminderResult.reminderCount).toBe(0);
      expect(Notification.create).not.toHaveBeenCalled();

      const report = await getPaymentOverdueReport();
      expect(report.DUE_TODAY).toEqual([]);
      expect(report.summary.total).toBe(0);
    });

    it("scopes reminders and overdue stats by collegeId, deduplicates StudentFee, and creates SYSTEM notifications", async () => {
      const collegeId = new mongoose.Types.ObjectId();
      const studentId = new mongoose.Types.ObjectId();
      const userId = new mongoose.Types.ObjectId();
      const todayDue = new Date();

      const legacyFeeDoc = {
        _id: new mongoose.Types.ObjectId(),
        college_id: collegeId,
        paidAmount: 0,
        createdAt: new Date(Date.now() - 10000),
        student_id: {
          _id: studentId,
          user_id: userId,
          college_id: collegeId,
          fullName: "Nora Jain",
          email: "nora@test.com",
          status: "APPROVED",
        },
        installments: [
          {
            _id: new mongoose.Types.ObjectId(),
            amount: 4000,
            dueDate: todayDue,
            status: "PENDING",
            reminderSent: false,
            escalationLevel: "NONE",
          },
        ],
        save: jest.fn().mockResolvedValue(true),
      };

      const authoritativeFeeDoc = {
        _id: new mongoose.Types.ObjectId(),
        college_id: collegeId,
        paidAmount: 5000,
        createdAt: new Date(),
        student_id: legacyFeeDoc.student_id,
        installments: [
          {
            _id: new mongoose.Types.ObjectId(),
            amount: 4000,
            dueDate: todayDue,
            status: "PENDING",
            reminderSent: false,
            escalationLevel: "NONE",
          },
        ],
        save: jest.fn().mockResolvedValue(true),
      };

      StudentFee.find.mockReturnValue({
        populate: jest.fn().mockResolvedValue([legacyFeeDoc, authoritativeFeeDoc]),
      });

      const req = { college_id: collegeId };
      const res = { json: jest.fn() };
      const next = jest.fn();

      await triggerPaymentReminders(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(StudentFee.find).toHaveBeenCalledWith({
        "installments.status": "PENDING",
        college_id: collegeId,
      });
      expect(Notification.create).toHaveBeenCalledTimes(1);
      expect(Notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          college_id: collegeId,
          createdBy: null,
          createdByRole: "SYSTEM",
          target: "INDIVIDUAL",
          target_users: [userId],
          title: "Payment Due Today",
        }),
      );
      expect(authoritativeFeeDoc.save).toHaveBeenCalledTimes(1);
      expect(legacyFeeDoc.save).not.toHaveBeenCalled();

      await getPaymentOverdueStats(req, res, next);
      expect(StudentFee.find).toHaveBeenLastCalledWith({
        "installments.status": "PENDING",
        college_id: collegeId,
      });
    });
  });
});
