const StudentFee = require("../models/studentFee.model");
const Student = require("../models/student.model");
const College = require("../models/college.model");
const Document = require("../models/document.model");
const {
   getPaymentOverdueReport,
} = require("../services/paymentReminder.service");
const { sendPaymentReceiptEmail } = require("../services/email.service");
const { generatePaymentReceiptPdf } = require("../utils/pdfReceipt");
const AppError = require("../utils/AppError");
const path = require("path");
const { getStorageProvider } = require("../services/storage");
const DocumentService = require("../services/document.service");
const {
   deriveStatus,
   getSemesterMap,
   buildFeeRecord,
   filterInstallmentsByDate,
} = require("../services/reports.service");
const {
   selectAuthoritativeFee,
   recalculateStudentFeePaidAmount,
   getDueDayDiff,
   getEscalationLevelForDays,
} = require("../services/studentFee.service");

/**
 * COLLEGE ADMIN: Payment report with date filtering support
 */
exports.getCollegePaymentReport = async (req, res) => {
   try {
     const collegeId = req.college_id;
      const { startDate, endDate, studentId, search } = req.query;

      if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date range: Start Date cannot be after End Date",
          code: "INVALID_DATE_RANGE",
        });
      }

     let matchConditions = { college_id: collegeId };

     if (studentId) {
       matchConditions.student_id = studentId;
     }

     // Add date filtering if provided
     if (startDate || endDate) {
       matchConditions.installments = {};

       if (startDate) {
         matchConditions.installments.$elemMatch = {
           ...matchConditions.installments.$elemMatch,
           paidAt: { $gte: new Date(startDate) }
         };
       }

       if (endDate) {
         matchConditions.installments.$elemMatch = {
           ...matchConditions.installments.$elemMatch,
           paidAt: { $lte: new Date(endDate) }
         };
       }
     }

      const fees = await StudentFee.find(matchConditions)
        .populate(
          "student_id",
          "fullName email enrollment_number currentSemester currentYear currentAcademicYear admissionYear",
        )
        .populate("course_id", "name code")
        .lean();

      // Consolidate StudentFee records by student_id so each student appears once per academic year.
      // Semester (fee-record) details are preserved in feeRecords.
      const semesterMap = await getSemesterMap(collegeId, fees.map((f) => f._id));

      const endDateTime = endDate
        ? (() => {
            const d = new Date(endDate);
            d.setUTCHours(23, 59, 59, 999);
            return d;
          })()
        : null;

      const hasDateFilter = startDate || endDate;

      const grouped = new Map();
      for (const fee of fees) {
        if (!fee.student_id || !fee.course_id) continue;
        const key = fee.student_id._id
          ? fee.student_id._id.toString()
          : String(fee.student_id);
        if (!grouped.has(key)) {
          grouped.set(key, {
            student: fee.student_id,
            course: fee.course_id,
            fees: [],
          });
        }
        grouped.get(key).fees.push(fee);
      }

      let totalCollected = 0;
      const report = [];

      for (const group of grouped.values()) {
        const student = group.student;
        const activeFee = selectAuthoritativeFee(group.fees);

        const totalFee = activeFee ? Number(activeFee.totalFee) || 0 : 0;
        const paidAmount = activeFee ? Number(activeFee.paidAmount) || 0 : 0;
        const pendingAmount = Math.max(0, totalFee - paidAmount);

        totalCollected += paidAmount;

        const feeRecords = (activeFee ? [activeFee] : []).map((fee) => {
          const record = buildFeeRecord(fee, semesterMap);
          if (hasDateFilter) {
            record.installments = filterInstallmentsByDate(
              fee.installments,
              startDate,
              endDate,
              endDateTime,
            );
          }
          return record;
        });

        // Show strictly the authoritative fee's installments (never append duplicate/other docs)
        const installments = activeFee
          ? (hasDateFilter
              ? filterInstallmentsByDate(
                  activeFee.installments,
                  startDate,
                  endDate,
                  endDateTime,
                )
              : activeFee.installments || [])
          : [];

        report.push({
          student: group.student,
          course: group.course,
          student_id: group.student,
          totalFee,
          paidAmount,
          pendingAmount,
          status: deriveStatus(totalFee, paidAmount),
          installments,
          feeRecords,
        });
      }

     res.json({
       totalCollected,
       totalStudents: report.length,
       report,
       dateRange: startDate || endDate ? { startDate, endDate } : null,
     });
  } catch (error) {
    console.error("Admin payment report error:", error);
    res.status(500).json({
      message: "Failed to fetch payment report",
    });
  }
};

/**
 * COLLEGE ADMIN: Get Payment Overdue Report with Escalation Levels (FIX: Issue #10)
 * Returns summary of overdue payments categorized by escalation level
 */
exports.getPaymentOverdueStats = async (req, res, next) => {
  try {
    const report = await getPaymentOverdueReport({ collegeId: req.college_id });

    res.json({
      success: true,
      ...report,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN: Manually trigger payment reminders (FIX: Issue #10)
 * Allows admin to send reminders on-demand
 */
exports.triggerPaymentReminders = async (req, res, next) => {
  try {
    const {
      sendPaymentDueReminders,
    } = require("../services/paymentReminder.service");
    const result = await sendPaymentDueReminders({ collegeId: req.college_id });

    res.json({
      success: true,
      message: "Payment reminders processed successfully",
      ...result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN: Mark installment as PAID for offline payments
 * POST /api/admin/payments/mark-paid
 *
 * Accepts: studentId, installmentId, paymentMode (CASH/CHEQUE/DD), referenceNumber, remarks
 * Marks installment as PAID with paymentGateway: "OFFLINE"
 *
 * Validation:
 * - Reference number required for CHEQUE/DD
 * - Only PENDING installments can be marked
 * - College isolation enforced
 */
exports.markInstallmentAsPaid = async (req, res, next) => {
  try {
    const { studentId, installmentId, paymentMode, referenceNumber, remarks } =
      req.body;
    const adminUserId = req.user.id;
    const collegeId = req.college_id;

    let proofUrl = null;
    let proofFileName = null;
    let proofFileType = null;
    let proofFileSize = null;
    let proofUploadedAt = null;

    // Enforce proof of payment (receipt) for all offline payments.
    // The multer middleware (uploadPaymentProof.single("proof")) runs before
    // this controller, so req.file is only set when a valid file is attached.
    if (!req.file) {
      throw new AppError(
        "Proof of payment (receipt) is required when marking an installment as paid offline",
        400,
        "PROOF_REQUIRED",
      );
    }

    const storageService = getStorageProvider().getAdapter();
    const uploadResult = await storageService.uploadFile(
      req.file.buffer,
      req.file.originalname,
      "payment-proof",
      {
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
      }
    );

    proofUrl = uploadResult.storagePath;
    proofFileName = req.file.originalname;
    proofFileType = req.file.mimetype;
    proofFileSize = req.file.size;
    proofUploadedAt = new Date();

    // Validate required fields
    if (!studentId || !installmentId || !paymentMode) {
      throw new AppError(
        "studentId, installmentId, and paymentMode are required",
        400,
        "MISSING_REQUIRED_FIELDS",
      );
    }

    // Validate payment mode
    const validPaymentModes = ["CASH", "CHEQUE", "DD"];
    if (!validPaymentModes.includes(paymentMode)) {
      throw new AppError(
        "Invalid payment mode. Must be CASH, CHEQUE, or DD",
        400,
        "INVALID_PAYMENT_MODE",
      );
    }

    // Validate reference number required for CHEQUE/DD
    if (
      (paymentMode === "CHEQUE" || paymentMode === "DD") &&
      !referenceNumber
    ) {
      throw new AppError(
        `Reference number is required for ${paymentMode} payments`,
        400,
        "REFERENCE_NUMBER_REQUIRED",
      );
    }

    // Find student with college isolation
    const student = await Student.findOne({
      _id: studentId,
      college_id: collegeId,
    });

    if (!student) {
      throw new AppError(
        "Student not found or does not belong to your college",
        404,
        "STUDENT_NOT_FOUND",
      );
    }

    // Find student fee record(s)
    const studentFees = await StudentFee.find({
      student_id: student._id,
      college_id: collegeId,
    });

    if (!studentFees || studentFees.length === 0) {
      throw new AppError(
        "Fee record not found for this student",
        404,
        "FEE_RECORD_NOT_FOUND",
      );
    }

    let studentFee = null;
    let foundInstallment = null;

    for (const fee of studentFees) {
      foundInstallment = fee.installments.id(installmentId);
      if (foundInstallment) {
        studentFee = fee;
        break;
      }
    }

    if (!studentFee || !foundInstallment) {
      throw new AppError("Installment not found", 404, "INSTALLMENT_NOT_FOUND");
    }

    const installment = foundInstallment;

    // Idempotency check: Only PENDING installments can be marked
    if (installment.status !== "PENDING") {
      throw new AppError(
        `Cannot mark as paid. Installment status is ${installment.status} (must be PENDING)`,
        400,
        "INSTALLMENT_NOT_PENDING",
      );
    }

    // Validate installment order: Previous installments must be paid
    const installmentOrder = installment.order || 0;
    if (installmentOrder > 1) {
      const unpaidPrevious = studentFee.installments.some(
        (i) => i.order < installmentOrder && i.status !== "PAID",
      );
      if (unpaidPrevious) {
        throw new AppError(
          "Cannot pay this installment. Previous installments are still pending.",
          400,
          "PREVIOUS_INSTALLMENTS_PENDING",
        );
      }
    }

    // Generate transaction ID for offline payment
    const transactionId = `OFF-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

    // Create Document record for payment proof
    let paymentProofDocumentId = null;
    if (proofUrl) {
      try {
        const paymentDoc = await DocumentService.createDocument({
          ownerType: "StudentFee",
          ownerId: studentFee._id,
          documentType: "payment_proof",
          fileBuffer: req.file.buffer,
          originalFileName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
          uploadedBy: adminUserId,
          category: "payment-proof",
          storageKey: proofUrl,
        });
        paymentProofDocumentId = paymentDoc.documentId;
      } catch (docError) {
        console.error("Failed to create Document record for payment proof:", docError.message);
      }
    }

    // Update installment as PAID
    installment.status = "PAID";
    installment.escalationLevel = "NONE";
    installment.paymentGateway = "OFFLINE";
    installment.paymentMode = paymentMode;
    installment.referenceNumber = referenceNumber || null;
    installment.remarks = remarks || null;
    installment.transactionId = transactionId;
    installment.paidAt = new Date();
    installment.markedByAdmin = adminUserId;

    if (proofUrl) {
      installment.proofUrl = proofUrl;
      installment.proofFileName = proofFileName;
      installment.proofFileType = proofFileType;
      installment.proofFileSize = proofFileSize;
      installment.proofUploadedAt = proofUploadedAt;
      installment.documentId = paymentProofDocumentId;
    }

    // Recalculate total paid amount from all PAID installments to prevent drift
    recalculateStudentFeePaidAmount(studentFee);

    await studentFee.save();

    // Send receipt email (non-blocking, don't fail if email fails)
    try {
      const college = await College.findById(collegeId).select("name gstin state address email contactNumber");

      const pdfBuffer = await generatePaymentReceiptPdf({
        studentName: student.fullName,
        enrollmentNumber: student.enrollmentNumber,
        installment,
        totalFee: studentFee.totalFee,
        paidAmount: studentFee.paidAmount,
        remainingAmount: studentFee.totalFee - studentFee.paidAmount,
        collegeName: college?.name || "",
        collegeGstin: college?.gstin || null,
        transactionId: installment.transactionId,
        paymentMode: installment.paymentMode,
        paidAt: installment.paidAt,
        taxDetails: installment.taxBreakdown || null,
      });

      await sendPaymentReceiptEmail({
        to: student.email,
        studentName: student.fullName,
        installment: {
          name: installment.name,
          amount: installment.amount,
          baseAmount: installment.baseAmount !== undefined ? installment.baseAmount : (installment.taxBreakdown?.taxableBase || installment.amount),
          gstAmount: installment.gstAmount !== undefined ? installment.gstAmount : (installment.taxBreakdown?.totalTax || 0),
          taxBreakdown: installment.taxBreakdown || null,
          paidAt: installment.paidAt,
          transactionId: installment.transactionId,
        },
        totalFee: studentFee.totalFee,
        paidAmount: studentFee.paidAmount,
        remainingAmount: studentFee.totalFee - studentFee.paidAmount,
        collegeId: collegeId,
        collegeGstin: college?.gstin || null,
        attachments: [
          {
            filename: `receipt-${installment.transactionId}.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ],
      });
    } catch (emailErr) {
      console.error("Failed to send receipt email:", emailErr.message);
    }

    res.json({
      success: true,
      message: `Installment marked as PAID successfully via ${paymentMode}`,
      data: {
        installmentId: installment._id,
        studentId: student._id,
        studentName: student.fullName,
        installmentName: installment.name,
        amount: installment.amount,
        paymentMode: installment.paymentMode,
        referenceNumber: installment.referenceNumber,
        remarks: installment.remarks,
        markedByAdmin: installment.markedByAdmin,
        paymentGateway: installment.paymentGateway,
        transactionId: installment.transactionId,
        paidAt: installment.paidAt,
        totalPaid: studentFee.paidAmount,
        remainingAmount: studentFee.totalFee - studentFee.paidAmount,
        proofUrl: installment.proofUrl,
        proofFileName: installment.proofFileName,
        proofFileType: installment.proofFileType,
        proofFileSize: installment.proofFileSize,
        proofUploadedAt: installment.proofUploadedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN/ACCOUNTANT/PRINCIPAL: Get defaulters list with filters
 * GET /api/admin/payments/defaulters
 *
 * Includes:
 * - Student details (name, email, enrollment)
 * - Installment details (name, amount, due date, days overdue)
 * - Escalation level (always derived from live daysOverdue)
 * - Pending amount
 * - Filters: courseId, escalationLevel, search term
 * - Summary totals
 */
exports.getDefaulters = async (req, res, next) => {
  try {
    const collegeId = req.college_id;
    const { courseId, escalationLevel, search } = req.query;
    const now = new Date();
    // Pre-filter upper bound (+1 day) safely accommodates UTC/local date offsets;
    // exact calendar-day due check is enforced per installment via getDueDayDiff.
    const queryUpperBound = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      23,
      59,
      59,
      999,
    );

    const matchConditions = {
      college_id: collegeId,
      installments: {
        $elemMatch: {
          status: "PENDING",
          dueDate: { $lte: queryUpperBound },
        },
      },
    };

    if (courseId) {
      matchConditions.course_id = courseId;
    }

    let fees = await StudentFee.find(matchConditions)
      .populate("student_id", "fullName email enrollment_number")
      .populate("course_id", "name code")
      .lean();

    // To prevent duplicate or legacy docs from falsely marking a student as a defaulter,
    // verify each candidate against their single authoritative StudentFee
    const studentIds = [
      ...new Set(
        fees
          .map((f) => f.student_id?._id || f.student_id)
          .filter(Boolean)
          .map(String),
      ),
    ];

    if (studentIds.length > 0) {
      const allStudentFees = await StudentFee.find({
        college_id: collegeId,
        student_id: { $in: studentIds },
      }).lean();

      const feesByStudent = new Map();
      for (const f of allStudentFees) {
        const sId = String(f.student_id);
        if (!feesByStudent.has(sId)) feesByStudent.set(sId, []);
        feesByStudent.get(sId).push(f);
      }

      const authoritativeFeeIds = new Set();
      for (const sFees of feesByStudent.values()) {
        const authFee = selectAuthoritativeFee(sFees);
        if (authFee) {
          authoritativeFeeIds.add(String(authFee._id));
        }
      }

      // Filter to include only authoritative fees
      fees = fees.filter((fee) => authoritativeFeeIds.has(String(fee._id)));
    }

    let defaulters = [];

    fees.forEach((fee) => {
      if (!fee.student_id || !fee.course_id) return;

      fee.installments.forEach((installment) => {
        if (installment.status !== "PENDING") return;
        if (!installment.dueDate || !installment._id) return;

        const dayDiff = getDueDayDiff(installment.dueDate, now);
        if (dayDiff === null || dayDiff < 0) return;

        const daysOverdue = dayDiff;
        const escalation = getEscalationLevelForDays(daysOverdue);

        if (escalationLevel && escalation !== escalationLevel) return;

        if (search && fee.student_id) {
          const searchLower = search.toLowerCase();
          const matchesName = (fee.student_id.fullName || "").toLowerCase().includes(searchLower);
          const matchesEnrollment = (fee.student_id.enrollment_number || "").toLowerCase().includes(searchLower);
          const matchesEmail = (fee.student_id.email || "").toLowerCase().includes(searchLower);
          if (!matchesName && !matchesEnrollment && !matchesEmail) return;
        }

        defaulters.push({
          student: {
            id: fee.student_id._id,
            name: fee.student_id.fullName,
            email: fee.student_id.email,
            enrollmentNumber: fee.student_id.enrollment_number,
          },
          course: {
            id: fee.course_id._id,
            name: fee.course_id.name,
            code: fee.course_id.code,
          },
          installment: {
            id: installment._id,
            name: installment.name,
            amount: installment.amount,
            dueDate: installment.dueDate,
            daysOverdue,
            escalationLevel: escalation,
          },
          pendingAmount: installment.amount,
        });
      });
    });

    const summary = {
      totalDefaulters: [...new Set(defaulters.map(d => d.student.id))].length,
      totalPendingAmount: defaulters.reduce((sum, d) => sum + d.pendingAmount, 0),
      byEscalation: {
        DUE_TODAY: defaulters.filter(d => d.installment.escalationLevel === "DUE_TODAY").length,
        SLIGHTLY_OVERDUE: defaulters.filter(d => d.installment.escalationLevel === "SLIGHTLY_OVERDUE").length,
        MODERATELY_OVERDUE: defaulters.filter(d => d.installment.escalationLevel === "MODERATELY_OVERDUE").length,
        SEVERELY_OVERDUE: defaulters.filter(d => d.installment.escalationLevel === "SEVERELY_OVERDUE").length,
        CRITICALLY_OVERDUE: defaulters.filter(d => d.installment.escalationLevel === "CRITICALLY_OVERDUE").length,
      },
    };

    res.json({
      success: true,
      defaulters,
      summary,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * 🏦 ADMIN/ACCOUNTANT/PRINCIPAL: Serve payment proof document securely
 * GET /api/admin/payments/proof/:installmentId
 *
 * Validates:
 * - User has access (COLLEGE_ADMIN, ACCOUNTANT, PRINCIPAL)
 * - College isolation (proof belongs to user's college)
 * - File exists on disk
 * - Path traversal prevention
 */
exports.servePaymentProof = async (req, res, next) => {
  try {
    const { installmentId } = req.params;
    const collegeId = req.college_id;

    const studentFee = await StudentFee.findOne({
      "installments._id": installmentId,
      college_id: collegeId,
    });

    if (!studentFee) {
      return next(
        new AppError("Payment proof not found or access denied", 404, "PROOF_NOT_FOUND"),
      );
    }

    const installment = studentFee.installments.id(installmentId);

    if (!installment) {
      return next(
        new AppError("No proof document uploaded for this installment", 404, "NO_PROOF_UPLOADED"),
      );
    }

    const storageService = getStorageProvider().getAdapter();
    let fileData, originalFileName, contentType;

    // Prefer Document collection lookup when documentId is available
    if (installment.documentId) {
      const docRecord = await Document.findOne({
        documentId: installment.documentId,
        status: "ACTIVE",
      }).select("storageKey originalFileName mimeType size");

if (docRecord) {
         const downloaded = await storageService.downloadFile(docRecord.storageKey);
         fileData = downloaded.buffer;
         originalFileName = docRecord.originalFileName;
         contentType = downloaded.contentType;
       } else {
         return next(
           new AppError("No proof document uploaded for this installment", 404, "NO_PROOF_UPLOADED"),
         );
       }
     } else {
       return next(
         new AppError("No proof document uploaded for this installment", 404, "NO_PROOF_UPLOADED"),
       );
     }

    const ext = path.extname(originalFileName).toLowerCase();
    const contentTypes = {
      ".pdf": "application/pdf",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
    };
    contentType = contentTypes[ext] || "application/octet-stream";

    res.setHeader("Content-Type", contentType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${originalFileName}"`,
    );
    if (fileData.size) {
      res.setHeader("Content-Length", fileData.size);
    }

    const { pipeline } = require("stream");
    const stream = fileData;

    if (stream && typeof stream.pipe === "function") {
      pipeline(stream, res, (err) => {
        if (err) return next(err);
      });
    } else {
      res.send(stream);
    }
  } catch (error) {
    next(error);
  }
};
