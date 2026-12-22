const StudentFee = require("../models/studentFee.model");
const Student = require("../models/student.model");
const AppError = require("../utils/AppError");
const { getActiveStudentFee, recalculateStudentFeePaidAmount } = require("../services/studentFee.service");

exports.mockPaymentSuccess = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === "production") {
      throw new AppError(
        "Mock payment endpoint is disabled in production",
        403,
        "MOCK_PAYMENT_DISABLED"
      );
    }

    const userId = req.user.id;  // This is User._id
    const collegeId = req.college_id;
    const { installmentName } = req.body;

    // ✅ Prefer student attached by studentMiddleware, fall back to lookup
    const student = req.student || await Student.findOne({
      user_id: userId,
      college_id: collegeId
    });

    if (!student) {
      throw new AppError("Student not found", 404, "STUDENT_NOT_FOUND");
    }

    // Find student fee record using authoritative reader
    const studentFee = await getActiveStudentFee(student._id, collegeId, { student });
    
    if (!studentFee) {
      throw new AppError("Student fee record not found", 404, "FEE_RECORD_NOT_FOUND");
    }

    const installment = studentFee.installments.find(
      (i) => i.name === installmentName,
    );

    if (!installment) {
      throw new AppError("Invalid installment", 404, "INSTALLMENT_NOT_FOUND");
    }

    if (installment.status === "PAID") {
      return res.json({
        message: "Installment already paid",
        paidAmount: studentFee.paidAmount,
        remainingAmount: studentFee.totalFee - studentFee.paidAmount
      });
    }

    // ✅ Mark installment paid
    installment.status = "PAID";
    installment.escalationLevel = "NONE";
    installment.paidAt = new Date();
    installment.paymentGateway = "MOCK";
    installment.transactionId = `MOCK_TXN_${Date.now()}`;

    // ✅ Recalculate paidAmount & paymentStatus
    recalculateStudentFeePaidAmount(studentFee);

    await studentFee.save();

    const remainingAmount = studentFee.totalFee - studentFee.paidAmount;

    res.json({
      message: "Mock payment successful",
      totalFee: studentFee.totalFee,
      paidAmount: studentFee.paidAmount,
      remainingAmount,
      installment
    });
  } catch (err) {
    next(err);
  }
};