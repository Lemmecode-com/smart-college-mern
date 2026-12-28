const mongoose = require("mongoose");
const Student = require("../models/student.model");
const Course = require("../models/course.model");
const College = require("../models/college.model");
const User = require("../models/user.model");
const FeeStructure = require("../models/feeStructure.model");
const StudentFee = require("../models/studentFee.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const {
  STUDENT_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
} = require("../utils/constants");
const {
  sendAdmissionApprovalEmail,
  sendAdmissionOfferEmail,
  sendAdmissionRejectionEmail,
} = require("../services/email.service");
const AppError = require("../utils/AppError");
const { buildFrontendUrl } = require("../utils/urlBuilder");
const auditLogService = require("../services/auditLog.service");
const securityAuditService = require("../services/securityAudit.service");
const parentCreationService = require("../services/parentCreation.service");
const DocumentService = require("../services/document.service");
const {
  normalizeDivisionValue,
  resolveStudentDivisionRequirement,
  attachDivisionRequirementToStudents,
} = require("../utils/divisionPolicy.util");

const getAdmissionAcademicYear = (student) =>
  student.currentAcademicYear ||
  (student.admissionYear
    ? `${student.admissionYear}-${student.admissionYear + 1}`
    : null);

/**
 * Guard admission approval and enrollment against unpaid, refunded, or disputed
 * registration fee payments (#608 Safeguard #4 & #5).
 */
const assertRegistrationFeeClearedForApproval = async (student) => {
  const regPayment = student.registrationPaymentId
    ? await RegistrationPayment.findOne({
        _id: student.registrationPaymentId,
        college_id: student.college_id,
      }).select("status waiver.status")
    : await RegistrationPayment.findOne({
        college_id: student.college_id,
        student_id: student._id,
      }).select("status waiver.status");

  const unpaidPaymentStatuses = [
    REGISTRATION_PAYMENT_STATUS.INITIATED,
    REGISTRATION_PAYMENT_STATUS.PROCESSING,
    REGISTRATION_PAYMENT_STATUS.FAILED,
    REGISTRATION_PAYMENT_STATUS.CANCELLED,
    REGISTRATION_PAYMENT_STATUS.EXPIRED,
  ];
  const blockedDisputeOrRefundStatuses = [
    REGISTRATION_PAYMENT_STATUS.DISPUTED,
    REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
    REGISTRATION_PAYMENT_STATUS.REFUNDED,
    REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
  ];

  if (
    student.disputeHold ||
    [
      STUDENT_REGISTRATION_FEE_STATUS.DISPUTE_HOLD,
      STUDENT_REGISTRATION_FEE_STATUS.CHARGED_BACK,
      STUDENT_REGISTRATION_FEE_STATUS.REFUNDED,
      STUDENT_REGISTRATION_FEE_STATUS.PARTIALLY_REFUNDED,
    ].includes(student.registrationFeeStatus) ||
    (regPayment && blockedDisputeOrRefundStatuses.includes(regPayment.status))
  ) {
    throw new AppError(
      "Applicant admission is locked because the registration payment is disputed, charged back, or refunded.",
      409,
      "REGISTRATION_FEE_DISPUTED",
    );
  }

  if (
    student.status === STUDENT_STATUS.PENDING_PAYMENT ||
    student.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.PENDING ||
    student.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING ||
    student.registrationFeeStatus === STUDENT_REGISTRATION_FEE_STATUS.WAIVER_REJECTED ||
    (regPayment && unpaidPaymentStatuses.includes(regPayment.status))
  ) {
    throw new AppError(
      "Applicant cannot be approved until the required registration fee is paid or formally waived.",
      409,
      "REGISTRATION_FEE_UNPAID",
    );
  }
};

/**
 * Find the matching fee structure for an admission student.
 */
const findMatchingFeeStructure = async (student) => {
  const feeCategory = student.category === "OTHER" ? "GEN" : student.category;

  const targetYears = [];
  if (student.admissionYear) {
    targetYears.push(`${student.admissionYear}-${student.admissionYear + 1}`);
  }
  if (
    student.currentAcademicYear &&
    !targetYears.includes(student.currentAcademicYear)
  ) {
    targetYears.push(student.currentAcademicYear);
  }

  for (const year of targetYears) {
    const feeStructure = await FeeStructure.findOne({
      college_id: student.college_id,
      course_id: student.course_id,
      category: feeCategory,
      academicYear: year,
    });
    if (feeStructure) return feeStructure;
  }

  const fallbackNullYear = await FeeStructure.findOne({
    college_id: student.college_id,
    course_id: student.course_id,
    category: feeCategory,
    $or: [{ academicYear: null }, { academicYear: { $exists: false } }],
  });
  if (fallbackNullYear) return fallbackNullYear;

  return FeeStructure.findOne({
    college_id: student.college_id,
    course_id: student.course_id,
    category: feeCategory,
  }).sort({ createdAt: -1 });
};

/**
 * Reuse an existing course-scoped StudentFee or create one from FeeStructure (#565).
 */
const ensureStudentFeeForApproval = async (student, notFoundMessage) => {
  const existingStudentFee = await StudentFee.findOne({
    student_id: student._id,
    college_id: student.college_id,
    course_id: student.course_id,
  });
  if (existingStudentFee) {
    return existingStudentFee;
  }

  const feeStructure = await findMatchingFeeStructure(student);
  if (!feeStructure) {
    throw new AppError(notFoundMessage, 404, "FEE_STRUCTURE_NOT_FOUND");
  }

  const installments = feeStructure.installments.map((inst) => ({
    name: inst.name,
    amount: inst.amount,
    dueDate: inst.dueDate,
    order: inst.order,
    status: "PENDING",
    baseAmount: inst.baseAmount !== undefined ? inst.baseAmount : inst.amount,
    gstAmount: inst.gstAmount !== undefined ? inst.gstAmount : 0,
    taxBreakdown: inst.taxBreakdown ? { ...inst.taxBreakdown } : null,
  }));

  return StudentFee.create({
    student_id: student._id,
    college_id: student.college_id,
    course_id: student.course_id,
    academicYear: getAdmissionAcademicYear(student),
    feeStructure_id: feeStructure._id,
    totalFee: feeStructure.totalFee,
    baseFee:
      feeStructure.baseFee !== undefined
        ? feeStructure.baseFee
        : feeStructure.totalFee,
    totalTax: feeStructure.totalTax !== undefined ? feeStructure.totalTax : 0,
    paidAmount: 0,
    installments,
  });
};

/**
 * Generate a unique enrollment number across students.
 */
const generateUniqueEnrollmentNumber = async (student) => {
  const collegeData = await College.findById(student.college_id).select("code");
  const courseData = await Course.findById(student.course_id).select("code");

  const basePrefix = `${collegeData.code}-${courseData.code}${student.admissionYear}-`;
  let sequence = 1;
  let enrollmentNumber = `${basePrefix}${String(sequence).padStart(4, "0")}`;

  while (await Student.findOne({ enrollmentNumber })) {
    sequence += 1;
    enrollmentNumber = `${basePrefix}${String(sequence).padStart(4, "0")}`;
  }

  return enrollmentNumber;
};

exports.approveStudent = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    let tempPassword = null;
    let emailResult = { success: false };

    // 1️⃣ Find pending (or pending payment to return clear 409) student
    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $in: [STUDENT_STATUS.PENDING, STUDENT_STATUS.PENDING_PAYMENT] },
    });

    if (!student) {
      throw new AppError(
        "Student not found or already processed",
        404,
        "STUDENT_NOT_FOUND",
      );
    }

    await assertRegistrationFeeClearedForApproval(student);

    // ✅ FIX: Issue #1 - Ensure student has user_id (create User if missing)
    if (!student.user_id) {
      console.log(
        `⚠️  Student ${student.email} missing user_id. Creating User account...`,
      );

      // Check if User already exists with this email
      const existingUser = await User.findOne({ email: student.email });

      if (existingUser) {
        // Link existing User to student
        student.user_id = existingUser._id;
        await student.save();
        console.log(`✅ Linked existing User ${existingUser._id} to student`);
      } else {
        // Create new User account
        // Generate a temporary password (student will reset via forgot password)
        tempPassword = "TempPass" + Math.random().toString(36).slice(-8);

        const newUser = await User.create({
          name: student.fullName,
          email: student.email,
          password: tempPassword,
          role: "STUDENT",
          college_id: student.college_id,
        });

        student.user_id = newUser._id;
        await student.save();
        console.log(`✅ Created new User ${newUser._id} for student`);
      }
    }

    // 2️⃣ Validate course
    const course = await Course.findOne({
      _id: student.course_id,
      college_id: req.college_id,
    });

    if (!course) {
      throw new AppError("Invalid course", 404, "COURSE_NOT_FOUND");
    }

    // ✅ UPDATED: Validate student semester is within course duration
    // Student can be in ANY semester of their enrolled program (1 to durationSemesters)
    if (student.currentSemester > course.durationSemesters) {
      throw new AppError(
        `Student's semester (${student.currentSemester}) exceeds course duration (${course.durationSemesters} semesters). ` +
          `Please verify the student is enrolled in the correct course.`,
        400,
        "SEMESTER_EXCEEDS_DURATION",
      );
    }

    // ✅ Also validate semester is not less than 1
    if (student.currentSemester < 1) {
      throw new AppError(
        `Student's semester must be at least 1, got ${student.currentSemester}`,
        400,
        "INVALID_SEMESTER",
      );
    }

    // 3️⃣ Admission capacity check
    const approvedCount = await Student.countDocuments({
      course_id: student.course_id,
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED", "OFFER_MADE", "SEAT_CONFIRMED"] },
    });

     if (approvedCount >= course.maxStudents) {
       throw new AppError(
         "Admission capacity reached for this course",
         409,
         "CAPACITY_REACHED",
       );
     }

    // ✅ Document Verification Gate: a PENDING student may only be approved once
    // all mandatory documents configured for the college are VERIFIED.
    const unverifiedRequiredDocs = await DocumentService.getUnverifiedRequiredDocumentTypes(
      student.college_id,
      student._id,
    );
    if (unverifiedRequiredDocs.length > 0) {
      throw new AppError(
        "Required documents are not verified. Please verify all required documents before approving.",
        400,
        "DOCUMENTS_NOT_VERIFIED",
      );
    }

    // 4️⃣ Reuse existing course-scoped fee record or create from FeeStructure (#565)
    const studentFee = await ensureStudentFeeForApproval(
      student,
      `No fee structure found for ${course.name} (${student.category} category). Please go to Fee Management → Create Fee Structure before approving this student.`,
    );

    // 5️⃣ Generate unique enrollment number
    student.enrollmentNumber = await generateUniqueEnrollmentNumber(student);

    // 7️⃣ Approve student (set to APPROVED status)
    student.status = "APPROVED";
    student.approvedAt = new Date();
    await student.save();


    // 📝 Audit log - Offer made
    auditLogService
      .logStudentOfferMade(student, req.user, req)
      .catch((err) => console.error("Audit log failed:", err));

    securityAuditService
      .logEvent({
        eventType: "ADMIN_ACTION",
        category: "DATA_MODIFICATION",
        severity: "MEDIUM",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: student.college_id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        endpoint: `/api/students/${studentId}/approve`,
        method: "PUT",
        statusCode: 200,
        metadata: {
          action: "APPROVE_STUDENT",
          studentId: student._id,
          studentEmail: student.email,
          studentName: student.fullName,
          courseId: student.course_id,
          enrollmentNumber: student.enrollmentNumber,
        },
      })
      .catch((err) => console.error("Security audit log failed:", err.message));

    // 📧 Send offer email to student (non-blocking so the response returns immediately)
    (async () => {
      try {
        const college = await College.findById(student.college_id).select(
          "name email",
        );
        const crs = await Course.findById(student.course_id).select("name");
        const loginUrl = buildFrontendUrl("/login");

        emailResult = await sendAdmissionOfferEmail({
          to: student.email,
          studentName: student.fullName,
          courseName: crs?.name || "N/A",
          collegeName: college?.name || "Our College",
          admissionYear: student.admissionYear,
          enrollmentNumber: student.enrollmentNumber,
          loginUrl,
          email: student.email,
          collegeId: student.college_id,
        });
        console.log(`📧 Admission offer email sent to ${student.email}`);
      } catch (e) {
        console.error("❌ Admission offer email failed:", e.message);
      }
    })();

    const message = "Student approved successfully!";

    res.json({
      message,
      emailDelivered: null,
      emailError: null,
      temporaryPassword: tempPassword,

      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        category: student.category,
        admissionYear: student.admissionYear,
        status: student.status,
        course: student.course_id,
        department: student.department_id,
        enrollmentNumber: student.enrollmentNumber,
        offerMadeAt: student.offerMadeAt,
      },

      fee: {
        totalFee: studentFee.totalFee,
        paidAmount: studentFee.paidAmount,
        installments: studentFee.installments,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * BULK APPROVE STUDENTS
 * Accepts an array of student IDs and approves them one by one.
 * If one fails (e.g. missing fee structure), it reports which ones
 * failed WITHOUT stopping the rest.
 */
exports.bulkApproveStudents = async (req, res, next) => {
  try {
    const { studentIds } = req.body;

    if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
      throw new AppError(
        "Provide studentIds array in request body",
        400,
        "INVALID_INPUT",
      );
    }

    if (studentIds.length > 200) {
      throw new AppError(
        "Maximum 200 students can be bulk approved at once",
        400,
        "BATCH_LIMIT_EXCEEDED",
      );
    }

    const results = { approved: [], failed: [] };

    for (const studentId of studentIds) {
      let student = null;
      try {
        // ── 1. Find pending student ──
        student = await Student.findOne({
          _id: studentId,
          college_id: req.college_id,
          status: { $in: [STUDENT_STATUS.PENDING, STUDENT_STATUS.PENDING_PAYMENT] },
        });

        if (!student) {
          results.failed.push({
            studentId,
            reason: "Student not found or already processed",
          });
          continue;
        }

        await assertRegistrationFeeClearedForApproval(student);

        // ── 3. Ensure student has user_id ──
        if (!student.user_id) {
          const existingUser = await User.findOne({ email: student.email });

          if (existingUser) {
            student.user_id = existingUser._id;
            await student.save();
          } else {
            const tempPassword =
              "TempPass" + Math.random().toString(36).slice(-8);
            const newUser = await User.create({
              name: student.fullName,
              email: student.email,
              password: tempPassword,
              role: "STUDENT",
              college_id: student.college_id,
            });
            student.user_id = newUser._id;
            await student.save();
          }
        }

        // ── 3. Validate course ──
        const course = await Course.findOne({
          _id: student.course_id,
          college_id: req.college_id,
        });

        if (!course) {
          results.failed.push({
            studentId,
            fullName: student.fullName,
            reason: "Invalid course",
          });
          continue;
        }

        if (student.currentSemester > course.durationSemesters) {
          results.failed.push({
            studentId,
            fullName: student.fullName,
            reason: `Semester exceeds course duration`,
          });
          continue;
        }

        if (student.currentSemester < 1) {
          results.failed.push({
            studentId,
            fullName: student.fullName,
            reason: `Invalid semester`,
          });
          continue;
        }

        // ── 4. Admission capacity ──
        const approvedCount = await Student.countDocuments({
          course_id: student.course_id,
          college_id: req.college_id,
          status: { $in: ["APPROVED", "ENROLLED", "OFFER_MADE", "SEAT_CONFIRMED"] },
        });

        if (approvedCount >= course.maxStudents) {
          results.failed.push({
            studentId,
            fullName: student.fullName,
            reason: "Admission capacity reached",
          });
          continue;
        }

        // ── 5. Document Verification Gate ──
        const unverified = await DocumentService.getUnverifiedRequiredDocumentTypes(
          student.college_id,
          student._id,
        );
        if (unverified.length > 0) {
          results.failed.push({
            studentId,
            fullName: student.fullName,
            reason: `Required documents not verified: ${unverified.join(", ")}`,
          });
          continue;
        }

        // ── 6. Reuse existing course-scoped fee record or create from FeeStructure (#565) ──
        await ensureStudentFeeForApproval(
          student,
          `No fee structure for ${course.name} (${student.category})`,
        );

        // ── 7. Generate unique enrollment number (FIX: Issue #6) ──
        student.enrollmentNumber = await generateUniqueEnrollmentNumber(student);

        // ── 8. Approve student ──
        student.status = "APPROVED";
        student.approvedAt = new Date();
        await student.save();

        // ── 10. Send offer email (non-blocking) ──
        (async () => {
          try {
            const college = await College.findById(student.college_id).select(
              "name email",
            );
            const crs = await Course.findById(student.course_id).select("name");
            const loginUrl = buildFrontendUrl("/login");

            await sendAdmissionOfferEmail({
              to: student.email,
              studentName: student.fullName,
              courseName: crs?.name || "N/A",
              collegeName: college?.name || "Our College",
              admissionYear: student.admissionYear,
              enrollmentNumber: student.enrollmentNumber,
              loginUrl,
              email: student.email,
              collegeId: student.college_id,
            });
          } catch (e) {
            console.error("❌ Bulk offer email failed:", e.message);
          }
        })();

        results.approved.push({
          studentId: student._id,
          fullName: student.fullName,
          email: student.email,
        });
      } catch (err) {
        results.failed.push({
          studentId,
          ...(student?.fullName ? { fullName: student.fullName } : {}),
          reason: err.message || "Unknown",
        });
      }
    }

    // 📝 Audit log - Bulk student approval
    auditLogService
      .logBulkStudentApproval(
        req.college_id,
        req.user,
        req,
        results.approved.length,
        results.failed.length,
      )
      .catch((err) => console.error("Audit log failed:", err));

    securityAuditService
      .logEvent({
        eventType: "ADMIN_ACTION",
        category: "DATA_MODIFICATION",
        severity: "MEDIUM",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: req.college_id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        endpoint: "/api/students/bulk-approve",
        method: "POST",
        statusCode: 200,
        metadata: {
          action: "BULK_APPROVE_STUDENTS",
          approvedCount: results.approved.length,
          failedCount: results.failed.length,
          approvedStudentIds: results.approved.map((s) => s.studentId),
        },
      })
      .catch((err) => console.error("Security audit log failed:", err.message));

    res.json({
      message: `Bulk approval done: ${results.approved.length} approved, ${results.failed.length} failed`,
      approved: results.approved,
      failed: results.failed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * REJECT STUDENT
 * Sends email notification to student with rejection reason
 * Creates in-app notification for student
 * Allows student to reapply (by not setting permanent block)
 */
exports.rejectStudent = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { reason, allowReapply } = req.body;

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $in: [STUDENT_STATUS.PENDING, STUDENT_STATUS.PENDING_PAYMENT] },
    });

    if (!student) {
      throw new AppError(
        "Student not found or already processed",
        404,
        "STUDENT_NOT_FOUND",
      );
    }

    // Update student status
    student.status = "REJECTED";
    student.rejectionReason = reason || "Not specified";
    student.rejectedBy = req.user.id;
    student.rejectedAt = new Date();

    // If allowReapply is true, student can register again
    student.canReapply = allowReapply !== false; // Default to true

    await student.save();

    // 📝 Audit log - Student rejection
    auditLogService
      .logStudentRejection(student, req.user, req, reason)
      .catch((err) => console.error("Audit log failed:", err));

    securityAuditService
      .logEvent({
        eventType: "ADMIN_ACTION",
        category: "DATA_MODIFICATION",
        severity: "HIGH",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: student.college_id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        endpoint: `/api/students/${studentId}/reject`,
        method: "PUT",
        statusCode: 200,
        metadata: {
          action: "REJECT_STUDENT",
          studentId: student._id,
          studentEmail: student.email,
          studentName: student.fullName,
          reason: reason || "Not specified",
          allowReapply: student.canReapply,
        },
      })
      .catch((err) => console.error("Security audit log failed:", err.message));

    const college = await College.findById(student.college_id)
      .select("name code")
      .lean();

    // 📧 Send rejection email (non-blocking)
    (async () => {
      try {
        await sendAdmissionRejectionEmail({
          to: student.email,
          studentName: student.fullName,
          collegeName: college?.name || "Our College",
          reason:
            student.rejectionReason !== "Not specified"
              ? student.rejectionReason
              : null,
          canReapply: student.canReapply,
          collegeId: student.college_id,
        });
        console.log(`✅ Admission rejection email sent to ${student.email}`);
      } catch (emailError) {
        console.error(
          "❌ Failed to send admission rejection email:",
          emailError.message,
        );
      }
    })();

    // 🔔 Create in-app notification (if User exists)
    try {
      const Notification = require("../models/notification.model");

      await Notification.create({
        college_id: student.college_id,
        createdBy: req.user.id,
        createdByRole: "COLLEGE_ADMIN",
        target: "INDIVIDUAL",
        target_users: [student.user_id].filter(Boolean), // Only if user_id exists
        title: "Admission Application Status",
        message: `Your admission application for ${student.course_id} has been ${allowReapply ? "rejected" : "declined"}. ${reason ? "Reason: " + reason : ""} ${allowReapply ? "You may reapply after addressing the issues." : ""}`,
        type: "ACADEMIC",
        actionUrl: allowReapply && college?.code ? `/register/${college.code}` : undefined,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
      });
      console.log(
        `🔔 In-app notification created for student ${student.email}`,
      );
    } catch (notifError) {
      console.error(
        "❌ Failed to create in-app notification:",
        notifError.message,
      );
    }

    res.json({
      message: "Student rejected successfully",
      canReapply: student.canReapply,
      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        status: student.status,
        rejectionReason: student.rejectionReason,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * CONFIRM ENROLLMENT
 * Transitions student from APPROVED/OFFER_MADE → ENROLLED
 * Called when student confirms their seat and completes enrollment
 */
exports.confirmEnrollment = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const confirmWithoutTimetable = req.body?.confirmWithoutTimetable === true;

    // Find student with APPROVED or OFFER_MADE status
    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $in: ["APPROVED", "OFFER_MADE"] },
    });

    if (!student) {
      throw new AppError(
        "Student not found or not in APPROVED/OFFER_MADE status",
        404,
        "STUDENT_NOT_FOUND",
      );
    }

    await assertRegistrationFeeClearedForApproval(student);

    // ✅ Business Rule: Validate timetable availability and division assignment
    const divMeta = await resolveStudentDivisionRequirement(student);
    const assignedDivision = normalizeDivisionValue(student.division);

    if (!divMeta.hasActiveTimetable) {
      if (!confirmWithoutTimetable) {
        throw new AppError(
          "No active timetable exists for this student's course and semester. Explicitly confirm enrollment without a timetable to proceed.",
          400,
          "TIMETABLE_CONFIRMATION_REQUIRED",
        );
      }
    } else if (divMeta.timetableDivisions.length > 0) {
      if (!assignedDivision) {
        throw new AppError(
          "Student must have a division assigned before enrollment. Please assign a division first.",
          400,
          "DIVISION_NOT_ASSIGNED",
        );
      }
      if (!divMeta.timetableDivisions.includes(assignedDivision)) {
        throw new AppError(
          `Student's assigned division "${assignedDivision}" is not listed in active timetables. Valid divisions: ${divMeta.timetableDivisions.join(", ")}.`,
          400,
          "INVALID_DIVISION",
        );
      }
    }

    student.division = assignedDivision;

    // Check if student has made payment (at least first installment)
    const studentFee = await StudentFee.findOne({
      student_id: student._id,
      college_id: student.college_id,
    });

    if (studentFee && studentFee.paidAmount < (studentFee.totalFee * 0.25)) {
      // Allow enrollment even without 25% payment for now (can be enforced later)
    }

    // Transition to ENROLLED (student confirmed seat)
    student.status = "ENROLLED";
    student.seatConfirmedAt = student.seatConfirmedAt || new Date();
    student.enrollmentConfirmedAt = new Date();
    student.enrollmentDate = new Date();
    student.approvedBy = req.user.id;
    student.approvedAt = new Date();
    await student.save();

    let parentCreationResult = null;
    try {
      parentCreationResult = await parentCreationService.createParentUsers(student);
      if (parentCreationResult.count > 0) {
        console.log(`✅ Created ${parentCreationResult.count} parent accounts for ${student.fullName}`);
      }
    } catch (error) {
      console.error(
        "❌ Failed to create parent accounts:",
        error.message,
      );
      parentCreationResult = { count: 0, parents: [], error: error.message };
    }

    // 📝 Audit log - Enrollment confirmed
    auditLogService
      .logStudentEnrollment(student, req.user, req)
      .catch((err) => console.error("Audit log failed:", err));

    securityAuditService
      .logEvent({
        eventType: "ADMIN_ACTION",
        category: "DATA_MODIFICATION",
        severity: "HIGH",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: student.college_id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        endpoint: `/api/students/${studentId}/confirm-enrollment`,
        method: "PUT",
        statusCode: 200,
        metadata: {
          action: "CONFIRM_ENROLLMENT",
          studentId: student._id,
          studentEmail: student.email,
          studentName: student.fullName,
          enrollmentNumber: student.enrollmentNumber,
        },
      })
      .catch((err) => console.error("Security audit log failed:", err.message));

    // 📧 Send enrollment confirmation email
    (async () => {
      try {
        const college = await College.findById(student.college_id).select(
          "name email",
        );
        const crs = await Course.findById(student.course_id).select("name");
        const loginUrl = buildFrontendUrl("/login");

        await sendAdmissionApprovalEmail({
          to: student.email,
          studentName: student.fullName,
          courseName: crs?.name || "N/A",
          collegeName: college?.name || "Our College",
          admissionYear: student.admissionYear,
          enrollmentNumber: student.enrollmentNumber,
          loginUrl,
          email: student.email,
          collegeId: student.college_id,
        });
        console.log(`📧 Enrollment confirmation email sent to ${student.email}`);
      } catch (e) {
        console.error("❌ Enrollment email failed:", e.message);
      }
    })();

    res.json({
      message: "Enrollment confirmed successfully",
      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
        status: student.status,
        enrollmentNumber: student.enrollmentNumber,
        enrollmentDate: student.enrollmentDate,
      },
      parentAccounts: parentCreationResult ? {
        created: parentCreationResult.count,
        parents: parentCreationResult.parents,
        warning: parentCreationResult.warning || null,
        error: parentCreationResult.error,
      } : null,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * BULK CONFIRM ENROLLMENT
 * Transitions multiple students from APPROVED/OFFER_MADE/SEAT_CONFIRMED → ENROLLED.
 * Enforces division assignment per student.
 * Creates parent user accounts and sends confirmation emails.
 */
exports.bulkConfirmEnrollment = async (req, res, next) => {
  try {
    const { studentIds, confirmWithoutTimetable: rawConfirmWithoutTimetable } = req.body;
    const confirmWithoutTimetable = rawConfirmWithoutTimetable === true;

    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      throw new AppError("Provide studentIds array in request body", 400, "INVALID_INPUT");
    }

    if (studentIds.length > 200) {
      throw new AppError("Cannot process more than 200 students at a time", 400, "BATCH_LIMIT_EXCEEDED");
    }

    const validStudentIds = studentIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validStudentIds.length === 0) {
      throw new AppError("No valid student IDs provided", 400, "INVALID_INPUT");
    }

    const students = await Student.find({
      _id: { $in: validStudentIds },
      college_id: req.college_id,
      status: { $ne: "DELETED" },
    });

    if (students.length === 0) {
      throw new AppError("No matching students found", 404, "STUDENT_NOT_FOUND");
    }

    const ENROLLABLE_STATUSES = ["APPROVED", "OFFER_MADE", "SEAT_CONFIRMED"];
    const results = { enrolled: [], failed: [] };
    const allParentAccounts = [];

    const studentsWithDivMeta = await attachDivisionRequirementToStudents(
      students,
      req.college_id,
      { includeTimetableDivisions: true },
    );
    const divMetaByStudentId = new Map(
      studentsWithDivMeta.map((s) => [String(s._id), s]),
    );

    for (const student of students) {
      try {
        if (student.status === "ENROLLED") {
          results.failed.push({
            studentId: student._id,
            fullName: student.fullName,
            reason: "Student is already enrolled",
          });
          continue;
        }

        if (!ENROLLABLE_STATUSES.includes(student.status)) {
          results.failed.push({
            studentId: student._id,
            fullName: student.fullName,
            reason: `Student status must be approved before enrollment. Current status: ${student.status}`,
          });
          continue;
        }

        await assertRegistrationFeeClearedForApproval(student);

        // Enforce timetable & division rules per student (no-timetable confirmation never bypasses division requirement)
        const divMeta = divMetaByStudentId.get(String(student._id));
        const assignedDivision = normalizeDivisionValue(student.division);

        if (!divMeta?.hasActiveTimetable) {
          if (!confirmWithoutTimetable) {
            results.failed.push({
              studentId: student._id,
              fullName: student.fullName,
              reason:
                "No active timetable exists for this student's course and semester. Confirmation required.",
            });
            continue;
          }
        } else if (
          Array.isArray(divMeta.timetableDivisions) &&
          divMeta.timetableDivisions.length > 0
        ) {
          if (!assignedDivision) {
            results.failed.push({
              studentId: student._id,
              fullName: student.fullName,
              reason: "Division not assigned. Please assign division first.",
            });
            continue;
          }
          if (!divMeta.timetableDivisions.includes(assignedDivision)) {
            results.failed.push({
              studentId: student._id,
              fullName: student.fullName,
              reason: `Assigned division "${assignedDivision}" is not listed in active timetables.`,
            });
            continue;
          }
        }

        student.division = assignedDivision;

        // Transition to ENROLLED
        const now = new Date();
        student.status = "ENROLLED";
        student.seatConfirmedAt = student.seatConfirmedAt || now;
        student.enrollmentConfirmedAt = now;
        student.enrollmentDate = now;
        student.approvedBy = req.user.id;
        student.approvedAt = now;
        await student.save();

        // Create parent users
        let parentCreationResult = null;
        try {
          parentCreationResult = await parentCreationService.createParentUsers(student);
          if (parentCreationResult.count > 0 && Array.isArray(parentCreationResult.parents)) {
            parentCreationResult.parents.forEach((parent) => {
              allParentAccounts.push({
                ...parent,
                studentName: student.fullName,
              });
            });
          }
        } catch (parentErr) {
          console.error(`Parent creation failed for ${student.fullName}:`, parentErr.message);
        }

        // Audit log (non-blocking)
        auditLogService
          .logStudentEnrollment(student, req.user, req)
          .catch((err) => console.error("Audit log failed:", err));

        // Send enrollment confirmation email (non-blocking)
        (async () => {
          try {
            const college = await College.findById(student.college_id).select("name email");
            const crs = await Course.findById(student.course_id).select("name");
            const loginUrl = buildFrontendUrl("/login");

            await sendAdmissionApprovalEmail({
              to: student.email,
              studentName: student.fullName,
              courseName: crs?.name || "N/A",
              collegeName: college?.name || "Our College",
              admissionYear: student.admissionYear,
              enrollmentNumber: student.enrollmentNumber,
              loginUrl,
              email: student.email,
              collegeId: student.college_id,
            });
          } catch (e) {
            console.error(`❌ Enrollment email failed for ${student.email}:`, e.message);
          }
        })();

        results.enrolled.push({
          id: student._id,
          fullName: student.fullName,
          email: student.email,
          division: student.division,
          enrollmentNumber: student.enrollmentNumber,
          enrollmentDate: student.enrollmentDate,
        });
      } catch (studentErr) {
        results.failed.push({
          studentId: student._id,
          fullName: student.fullName,
          reason: studentErr.message || "Failed to enroll student",
        });
      }
    }

    // Security audit log for the batch action
    securityAuditService
      .logEvent({
        eventType: "ADMIN_ACTION",
        category: "DATA_MODIFICATION",
        severity: "HIGH",
        userId: req.user.id,
        userEmail: req.user.email,
        userRole: req.user.role,
        collegeId: req.college_id,
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
        endpoint: "/api/students/bulk-confirm-enrollment",
        method: "POST",
        statusCode: 200,
        metadata: {
          action: "BULK_CONFIRM_ENROLLMENT",
          totalRequested: validStudentIds.length,
          enrolledCount: results.enrolled.length,
          failedCount: results.failed.length,
          parentAccountsCount: allParentAccounts.length,
        },
      })
      .catch((err) => console.error("Security audit log failed:", err.message));

    res.json({
      message: `Successfully confirmed enrollment for ${results.enrolled.length} student(s)`,
      enrolled: results.enrolled,
      failed: results.failed,
      parentAccounts: {
        created: allParentAccounts.length,
        parents: allParentAccounts,
      },
    });
  } catch (error) {
    next(error);
  }
};
