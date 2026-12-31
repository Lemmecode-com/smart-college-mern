const mongoose = require("mongoose");

const Department = require("../models/department.model");
const Course = require("../models/course.model");
const Student = require("../models/student.model");
const User = require("../models/user.model");
const College = require("../models/college.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const AttendanceSession = require("../models/attendanceSession.model");
const AttendanceRecord = require("../models/attendanceRecord.model");
const Timetable = require("../models/timetable.model");
const TimetableSlot = require("../models/timetableSlot.model");
const StudentFee = require("../models/studentFee.model");
const DocumentConfig = require("../models/documentConfig.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const {
  filterSlotsForDateAcrossTimetables,
} = require("../utils/timetableWeek.util");
const {
  STUDENT_STATUS,
  REGISTRATION_PAYMENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  WAIVER_STATUS,
} = require("../utils/constants");
const {
  normalizeDivisionValue,
  resolveStudentDivisionRequirement,
  attachDivisionRequirementToStudents,
} = require("../utils/divisionPolicy.util");
const emailService = require("../services/email.service");
const {
  generatePaymentTokenPair,
  issueRegistrationResumeLinkToken,
  dispatchRegistrationResumeLinkEmail,
  resolveRegistrationFee,
  buildFeeConfigSnapshot,
  buildTransactionEvent,
  getCollegePublicPaymentOptions,
  sanitizePublicRegistrationPayment,
} = require("../services/registrationPayment.service");
const {
  REGISTRATION_RESUME_LINK_MESSAGE,
} = require("../utils/registrationResume.utils");
const collegeService = require("../services/college.service");
const logger = require("../utils/logger");
const auditLogService = require("../services/auditLog.service");
const securityAuditService = require("../services/securityAudit.service");
const { hashRegistrationResumeEmail } = require("../utils/registrationResume.utils");
const { getStorageProvider } = require("../services/storage");
const { createPromotionDecision } = require("../services/promotionDecision.service");
const { checkAlumniEligibility } = require("../services/alumniEligibility.service");
const {
  getActiveStudentFee,
  mapAuthoritativeFeesByStudent,
} = require("../services/studentFee.service");

const {
  processUploadsWithStorage,
  validateFilesAgainstConfig,
} = require("../middlewares/upload.middleware");
const { expandAllowedFormats } = require("../utils/fileValidation");
const DocumentService = require("../services/document.service");
const Document = require("../models/document.model");
const normalizeEmail = require("../utils/normalizeEmail");

async function logRegistrationResumeRequested({ req, college, email, ineligible = false }) {
  try {
    await securityAuditService.logEvent({
      eventType: ineligible
        ? "REGISTRATION_RESUME_LINK_INELIGIBLE"
        : "REGISTRATION_RESUME_LINK_REQUESTED",
      category: "AUTHENTICATION",
      severity: "LOW",
      collegeId: college?._id || null,
      ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
      userAgent: req.get?.("user-agent"),
      endpoint: req.originalUrl,
      method: req.method,
      statusCode: 200,
      metadata: {
        hashedEmail: hashRegistrationResumeEmail(college?.code, email),
      },
    });
  } catch {
    logger.logWarning("Could not audit registration payment resume request", {
      collegeId: college?._id,
    });
  }
}

const resolveDocumentRef = async (student, fieldPath) => {
  if (!fieldPath) return null;

  const doc = await Document.findOne({
    storageKey: fieldPath,
    status: { $ne: "DELETED" },
  }).select("documentId documentType originalFileName mimeType size uploadedAt status");

  if (doc) {
    return {
      documentId: doc.documentId,
      documentType: doc.documentType,
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      size: doc.size,
      uploadedAt: doc.uploadedAt,
      status: doc.status,
      downloadUrl: `/api/documents/${doc.documentId}/download`,
    };
  }

  return null;
};
 
// Resolve student's active documents from Document collection
const resolveActiveStudentDocuments = async (student) => {
  if (!student || !student.documentRefs || student.documentRefs.length === 0) {
    return {};
  }

  const documentIds = student.documentRefs
    .map((dr) => dr.documentId)
    .filter(Boolean);

  const docs = await Document.find({
    documentId: { $in: documentIds },
    status: "ACTIVE",
  })
    .select("documentId documentType originalFileName mimeType size uploadedAt storageKey verificationStatus verifiedAt verifiedBy rejectedAt rejectedBy rejectionReason")
    .populate("verifiedBy", "name")
    .populate("rejectedBy", "name");

  return docs.reduce((acc, doc) => {
    acc[doc.documentType] = {
      documentId: doc.documentId,
      documentType: doc.documentType,
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      size: doc.size,
      uploadedAt: doc.uploadedAt,
      downloadUrl: `/api/documents/${doc.documentId}/download`,
      verificationStatus: doc.verificationStatus || "PENDING",
      verifiedAt: doc.verifiedAt || null,
      verifiedBy: doc.verifiedBy ? { id: doc.verifiedBy._id, name: doc.verifiedBy.name } : null,
      rejectedAt: doc.rejectedAt || null,
      rejectedBy: doc.rejectedBy ? { id: doc.rejectedBy._id, name: doc.rejectedBy.name } : null,
      rejectionReason: doc.rejectionReason || null,
    };
    return acc;
  }, {});
};

const cleanupUploadedStorageFiles = async (storageKeys = []) => {
  if (!Array.isArray(storageKeys) || storageKeys.length === 0) return;

  try {
    const storageService = getStorageProvider().getAdapter();
    await Promise.allSettled(
      storageKeys.map((key) => storageService.deleteFile(key))
    );
  } catch (cleanupError) {
    logger.logError("Failed to clean up uploaded registration files", {
      controller: "student.controller",
      action: "cleanupUploadedStorageFiles",
      error: cleanupError.message,
      storageKeysCount: storageKeys.length,
    });
  }
};

exports.ensureRegistrationOpen = async (req, res, next) => {
  try {
    const { collegeCode } = req.params;
    const college = await collegeService.findCollegeByCode(collegeCode);

    if (college.isActive === false) {
      throw new AppError(
        "College admissions are currently closed.",
        403,
        "COLLEGE_INACTIVE"
      );
    }

    if (!college.setupCompleted) {
      throw new AppError(
        "College admissions are not open yet. Setup is still in progress.",
        400,
        "COLLEGE_SETUP_INCOMPLETE"
      );
    }

    req.registrationCollege = college;
    next();
  } catch (error) {
    next(error);
  }
};

exports.registerStudent = async (req, res, next) => {
  const uploadedStorageKeys = [];

  try {
    const { collegeCode } = req.params;

    const {
      fullName,
      email,
      password,
      mobileNumber,
      gender,
      dateOfBirth,
      addressLine,
      city,
      state,
      pincode,
      department_id,
      course_id,
      admissionYear,
      currentSemester,
      previousQualification,
      previousInstitute,
      category,
      nationality,
      bloodGroup,
      religion,
      hasDisability,
      disabilityType,
      pwdDisability,
      alternateMobile,
      // Parent/Guardian Details
      fatherName,
      fatherMobile,
      fatherEmail,
      motherName,
      motherMobile,
      motherEmail,
      // 10th (SSC) Academic Details
      sscSchoolName,
      sscBoard,
      sscPassingYear,
      sscPercentage,
      sscRollNumber,
      // 12th (HSC) Academic Details
      hscSchoolName,
      hscBoard,
      hscStream: hscStreamRaw,
      hscPassingYear,
      hscPercentage,
      hscRollNumber,
    } = req.body;

    // Convert empty strings to undefined for enum fields to prevent validation errors
    const hscStream = hscStreamRaw === '' ? undefined : hscStreamRaw;

    // 1️⃣ Resolve college and enforce setup completion BEFORE persisting any files
    const college = req.registrationCollege || (await collegeService.findCollegeByCode(collegeCode));

    if (college.isActive === false) {
      throw new AppError(
        "College admissions are currently closed.",
        403,
        "COLLEGE_INACTIVE"
      );
    }

    if (!college.setupCompleted) {
      throw new AppError(
        "College admissions are not open yet. Setup is still in progress.",
        400,
        "COLLEGE_SETUP_INCOMPLETE"
      );
    }

    // 2️⃣ Validate Department & Course before touching storage
    const department = await Department.findOne({
      _id: department_id,
      college_id: college._id,
    });
    if (!department) {
      throw new AppError("Invalid department", 404, "DEPARTMENT_NOT_FOUND");
    }
    if (department.status === "INACTIVE" || department.isActive === false) {
      throw new AppError("Department is inactive and not accepting registrations", 400, "DEPARTMENT_INACTIVE");
    }

    const course = await Course.findOne({
      _id: course_id,
      department_id,
      college_id: college._id,
    });
    if (!course) {
      throw new AppError("Invalid course", 404, "COURSE_NOT_FOUND");
    }
    if (course.status === "INACTIVE" || course.isActive === false) {
      throw new AppError("Course is inactive and not accepting registrations", 400, "COURSE_INACTIVE");
    }

    // 3️⃣ Prevent duplicate email BEFORE touching storage, or resend a resume link for pending payment
    const normalizedEmail = normalizeEmail(email);
    const existingUser = await User.findOne({ email: normalizedEmail }).select("_id");
    const exists = await Student.findOne({
      email: normalizedEmail,
      college_id: college._id,
    });

    if (exists && exists.status === STUDENT_STATUS.PENDING_PAYMENT) {
      const [existingPayment, linkedUser] = await Promise.all([
        RegistrationPayment.findOne({
          college_id: college._id,
          student_id: exists._id,
        }),
        User.findById(exists.user_id).select("isActive"),
      ]);
      const ineligiblePaymentStatuses = new Set([
        REGISTRATION_PAYMENT_STATUS.SUCCESSFUL,
        REGISTRATION_PAYMENT_STATUS.PAID,
        REGISTRATION_PAYMENT_STATUS.WAIVED,
        REGISTRATION_PAYMENT_STATUS.REFUNDED,
        REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
        REGISTRATION_PAYMENT_STATUS.DISPUTED,
        REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
      ]);
      const canIssueResumeLink = Boolean(
        existingPayment &&
        linkedUser?.isActive === true &&
        exists.disputeHold === false &&
        exists.registrationFeeStatus !== STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING &&
        existingPayment.waiver?.status !== WAIVER_STATUS.PENDING_APPROVAL &&
        !ineligiblePaymentStatuses.has(existingPayment.status) &&
        existingPayment.dispute?.status !== "OPEN" &&
        existingPayment.dispute?.status !== "UNDER_REVIEW",
      );
      await logRegistrationResumeRequested({
        req,
        college,
        email: exists.email,
        ineligible: !canIssueResumeLink,
      });
      if (canIssueResumeLink) {
        try {
          const issued = await issueRegistrationResumeLinkToken(existingPayment._id);
          if (issued) {
            dispatchRegistrationResumeLinkEmail({
              rawToken: issued.rawToken,
              payment: issued.payment,
              student: exists,
              college,
            });
          }
        } catch {
          logger.logError("Could not issue registration payment resume link", {
            collegeId: college._id,
          });
        }
      }

      return ApiResponse.success(res, null, REGISTRATION_RESUME_LINK_MESSAGE);
    }

    if (exists || existingUser) {
      throw new AppError(
        "Student already registered with this email",
        409,
        "DUPLICATE_EMAIL",
      );
    }

    // Check Phase-1 registration fee policy (with Department/Course/Category rules) BEFORE touching GridFS storage
    const feePolicy = await resolveRegistrationFee({
      college,
      departmentId: department_id,
      courseId: course_id,
      category,
    });
    const paymentOptions = await getCollegePublicPaymentOptions(college._id);
    const requiresPayment = Boolean(feePolicy.enabled && feePolicy.amount > 0);
    const effectiveFeeAmount = requiresPayment ? Number(feePolicy.amount) : 0;

    // Protect applicant if displayed quote differs from server-computed registration fee
    const rawExpectedFeeAmount = req.body?.expectedFeeAmount;
    if (
      rawExpectedFeeAmount !== undefined &&
      rawExpectedFeeAmount !== null &&
      String(rawExpectedFeeAmount).trim() !== ""
    ) {
      const parsedExpected = Number(rawExpectedFeeAmount);
      if (!Number.isFinite(parsedExpected) || parsedExpected < 0) {
        throw new AppError(
          "Invalid expectedFeeAmount value",
          400,
          "VALIDATION_ERROR",
        );
      }
      if (Math.abs(parsedExpected - effectiveFeeAmount) > 0.01) {
        const feeChangedMsg =
          "The applicable registration fee has changed since you opened the form. Please review the updated fee and submit again.";
        return res.status(409).json({
          success: false,
          code: "FEE_CHANGED",
          message: feeChangedMsg,
          error: {
            code: "FEE_CHANGED",
            message: feeChangedMsg,
          },
          data: {
            amount: effectiveFeeAmount,
            currency: feePolicy.currency,
            required: requiresPayment && paymentOptions.hasActiveGateway,
          },
        });
      }
    }

    if (requiresPayment && !paymentOptions.hasActiveGateway) {
      throw new AppError(
        "Online registration fee payment is currently unavailable because no payment gateway is active for this college.",
        503,
        "PAYMENT_GATEWAY_UNAVAILABLE",
      );
    }

    // Get uploaded files from memory
    const files = req.files || {};

    // Load document configuration for this college
    const docConfig = await DocumentConfig.findOne({
      collegeCode,
      isActive: true,
    });

    // Map document type to field name (backward compatibility)
    const documentFieldMap = {
      "10th_marksheet": "sscMarksheet",
      "12th_marksheet": "hscMarksheet",
      passport_photo: "passportPhoto",
      category_certificate: "categoryCertificate",
      income_certificate: "incomeCertificate",
      character_certificate: "characterCertificate",
      transfer_certificate: "transferCertificate",
      aadhar_card: "aadharCard",
      entrance_exam_score: "entranceExamScore",
      migration_certificate: "migrationCertificate",
      domicile_certificate: "domicileCertificate",
      caste_certificate: "casteCertificate",
      non_creamy_layer_certificate: "nonCreamyLayerCertificate",
      physically_challenged_certificate: "physicallyChallengedCertificate",
      sports_quota_certificate: "sportsQuotaCertificate",
      nri_sponsor_certificate: "nriSponsorCertificate",
      gap_certificate: "gapCertificate",
      affidavit: "affidavit",
    };

    // Validate uploaded file formats & mandatory documents BEFORE persisting to storage
    if (docConfig && docConfig.documents) {
      const allRawFiles = [];
      for (const [fieldName, fileList] of Object.entries(files)) {
        const filesArray = Array.isArray(fileList) ? fileList : [fileList];
        for (const file of filesArray) {
          if (!file?.buffer) continue;
          allRawFiles.push({
            fieldname: fieldName,
            originalname: file.originalname,
            mimetype: file.mimetype,
          });
        }
      }

      if (allRawFiles.length > 0) {
        const validation = validateFilesAgainstConfig(
          allRawFiles,
          docConfig.documents,
          documentFieldMap,
        );

        if (!validation.valid) {
          const errorMessages = validation.errors
            .map((e) => `${e.field}: ${e.message}`)
            .join("; ");
          return res.status(400).json({
            message: `File validation failed: ${errorMessages}`,
          });
        }
      }

      for (const doc of docConfig.documents) {
        const backendFieldName = documentFieldMap[doc.type] || doc.type;
        const fieldFiles = files[backendFieldName];
        const fileList = Array.isArray(fieldFiles) ? fieldFiles : (fieldFiles ? [fieldFiles] : []);

        if (doc.enabled && doc.mandatory && !(fileList.length > 0 && fileList[0]?.buffer)) {
          if (doc.type === "category_certificate" && category === "GEN") {
            continue;
          }
          return res.status(400).json({
            message: `${doc.label} is mandatory`,
          });
        }
      }
    }

    // Upload all files through Storage Service only after all gates pass
    const storageResults = await processUploadsWithStorage(files, "student");
    for (const fileList of Object.values(storageResults || {})) {
      const filesArray = Array.isArray(fileList) ? fileList : [fileList];
      for (const item of filesArray) {
        if (item?.storagePath) {
          uploadedStorageKeys.push(item.storagePath);
        }
      }
    }

    // Build document paths object dynamically
    const documentPaths = {};

    if (docConfig && docConfig.documents) {
      // Save ALL uploaded files (regardless of config)
      // This ensures every uploaded document is saved to database
      const reverseFieldMap = Object.entries(documentFieldMap).reduce(
        (acc, [key, value]) => {
          acc[value] = key;
          return acc;
        },
        {},
      );

      for (const [fieldName, fieldFiles] of Object.entries(storageResults)) {
        let docType = fieldName;

        if (reverseFieldMap[fieldName]) {
          docType = reverseFieldMap[fieldName];
        }

        if (fieldFiles && fieldFiles[0]?.storagePath) {
          documentPaths[docType] = fieldFiles[0].storagePath;
        }
      }
    } else {
      // Use default document fields (backward compatibility)
      // Also handle ALL uploaded files dynamically
      const sscMarksheetPath = storageResults.sscMarksheet?.[0]?.storagePath
        ? storageResults.sscMarksheet[0].storagePath
        : "";
      const hscMarksheetPath = storageResults.hscMarksheet?.[0]?.storagePath
        ? storageResults.hscMarksheet[0].storagePath
        : "";
      const passportPhotoPath = storageResults.passportPhoto?.[0]?.storagePath
        ? storageResults.passportPhoto[0].storagePath
        : "";
      const categoryCertificatePath = storageResults.categoryCertificate?.[0]?.storagePath
        ? storageResults.categoryCertificate[0].storagePath
        : "";

      documentPaths["10th_marksheet"] = sscMarksheetPath;
      documentPaths["12th_marksheet"] = hscMarksheetPath;
      documentPaths["passport_photo"] = passportPhotoPath;
      documentPaths["category_certificate"] = categoryCertificatePath;

      // Also save any other uploaded files (aadhar, etc.)
      for (const [fieldName, fieldFiles] of Object.entries(storageResults)) {
        if (fieldFiles && fieldFiles[0]?.storagePath) {
          const filePath = fieldFiles[0].storagePath;
          // Convert fieldName to docType (e.g., aadharCard -> aadhar_card)
          const docType = fieldName.replace(/([A-Z])/g, "_$1").toLowerCase();
          documentPaths[docType] = filePath;
        }
      }
    }

    // ✅ 4️⃣ Create User FIRST (with password hashing)
    const user = await User.create({
      name: fullName,
      email: normalizedEmail,
      password, // User model will hash this automatically
      role: "STUDENT",
      college_id: college._id,
    });

// ✅ 5️⃣ Create Student WITH user_id reference (NO password field)
     // Rollback User if Student creation fails to prevent orphaned accounts
     let registeredStud;
     try {
       registeredStud = await Student.create({
         user_id: user._id, // ← Link to User
         fullName,
         email: normalizedEmail,
         mobileNumber,
         gender,
         dateOfBirth,
         addressLine,
         city,
         state,
         pincode,
         college_id: college._id,
         department_id,
         course_id,
         admissionYear,
         currentSemester,
         previousQualification,
         previousInstitute,
         category,
         nationality,
         bloodGroup,
         religion,
         hasDisability: hasDisability === "true" || hasDisability === true,
         disabilityType: hasDisability === "true" || hasDisability === true ? disabilityType : undefined,
         pwdDisability: hasDisability === "true" || hasDisability === true ? pwdDisability : undefined,
         alternateMobile,
         // Parent/Guardian Details
         fatherName,
         fatherMobile,
         fatherEmail: fatherEmail ? normalizeEmail(fatherEmail) : fatherEmail,
         motherName,
         motherMobile,
         motherEmail: motherEmail ? normalizeEmail(motherEmail) : motherEmail,
         // 10th (SSC) Academic Details
         sscSchoolName,
         sscBoard,
         sscPassingYear,
         sscPercentage,
         sscRollNumber,
         // 12th (HSC) Academic Details
         hscSchoolName,
         hscBoard,
         hscStream,
         hscPassingYear,
         hscPercentage,
         hscRollNumber,
          // Document records created below — no legacy path fields written
          status: requiresPayment
            ? STUDENT_STATUS.PENDING_PAYMENT
            : STUDENT_STATUS.PENDING,
          registrationFeeStatus: requiresPayment
            ? STUDENT_REGISTRATION_FEE_STATUS.PENDING
            : STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED,
       });
      } catch (studentError) {
        // 🧹 Rollback: Delete orphaned User if Student creation fails
        await User.deleteOne({ _id: user._id });
        throw studentError; // Re-throw to outer catch
      }

      // Create Document records for uploaded files
      if (storageResults && Object.keys(storageResults).length > 0) {
        try {
          const DocumentModel = require("../models/document.model");
           const documentRefs = [];
           const reverseFieldMap = Object.entries(documentFieldMap).reduce(
             (acc, [key, value]) => {
               acc[value] = key;
               return acc;
             },
             {},
           );

           for (const [fieldName, fieldFiles] of Object.entries(storageResults)) {
             if (!fieldFiles || !fieldFiles[0]?.storagePath) continue;

             const docType = reverseFieldMap[fieldName]
               ? reverseFieldMap[fieldName]
               : fieldName.replace(/([A-Z])/g, "_$1").toLowerCase();
            
            const existingDoc = await DocumentModel.findOne({
              storageKey: fieldFiles[0].storagePath,
              status: { $ne: "DELETED" },
            });

            if (existingDoc) {
              documentRefs.push({
                documentId: existingDoc.documentId,
                documentType: docType,
              });
              continue;
            }

            const document = await DocumentService.createDocument({
              ownerType: "Student",
              ownerId: registeredStud._id,
              documentType: docType,
              fileBuffer: fieldFiles[0].buffer,
              originalFileName: fieldFiles[0].originalname,
              mimeType: fieldFiles[0].mimetype,
              size: fieldFiles[0].size,
              uploadedBy: user._id,
              category: "student",
              storageKey: fieldFiles[0].storagePath,
              });

            documentRefs.push({
              documentId: document.documentId,
              documentType: docType,
            });
          }

          if (documentRefs.length > 0) {
            await Student.findByIdAndUpdate(registeredStud._id, { documentRefs });
          }
        } catch (error) {
          console.error("Failed to create Document records:", error.message);
        }
      }

      let registrationPaymentRecord = null;
      let rawPaymentToken = null;
      let paymentTokenExpiresAt = null;

      if (requiresPayment) {
        const feeSnapshot = buildFeeConfigSnapshot(college, feePolicy, {
          departmentId: department_id,
          courseId: course_id,
          category,
        });
        const tokenPair = generatePaymentTokenPair();
        rawPaymentToken = tokenPair.rawToken;
        paymentTokenExpiresAt = tokenPair.expiresAt;

        try {
          registrationPaymentRecord = await RegistrationPayment.create({
            college_id: college._id,
            student_id: registeredStud._id,
            feeConfigSnapshot: feeSnapshot,
            amount: feeSnapshot.amount,
            currency: feeSnapshot.currency,
            status: REGISTRATION_PAYMENT_STATUS.INITIATED,
            paymentTokenHash: tokenPair.tokenHash,
            paymentTokenExpiresAt: tokenPair.expiresAt,
            events: [
              buildTransactionEvent({
                eventType: "REGISTRATION_PAYMENT_INITIATED",
                source: "REGISTRATION_INIT",
                previousStatus: null,
                newStatus: REGISTRATION_PAYMENT_STATUS.INITIATED,
                notes: `Snapshotted Phase-1 flat registration fee ${feeSnapshot.amount} ${feeSnapshot.currency}`,
                metadata: { feeConfigSnapshot: feeSnapshot },
              }),
            ],
          });

          registeredStud.registrationPaymentId = registrationPaymentRecord._id;
          await registeredStud.save();

          try {
            const resumeLink = await issueRegistrationResumeLinkToken(
              registrationPaymentRecord._id,
            );
            if (resumeLink) {
              await logRegistrationResumeRequested({
                req,
                college,
                email: registeredStud.email,
              });
              dispatchRegistrationResumeLinkEmail({
                rawToken: resumeLink.rawToken,
                payment: resumeLink.payment,
                student: registeredStud,
                college,
              });
            }
          } catch {
            logger.logError("Could not issue registration payment resume link", {
              collegeId: college._id,
            });
          }
        } catch (regPayError) {
          await Student.deleteOne({ _id: registeredStud._id });
          await User.deleteOne({ _id: user._id });
          throw regPayError;
        }

        try {
          await auditLogService.logRegistrationFeeEvent({
            collegeId: college._id,
            user: { id: user._id, email: user.email, role: "STUDENT" },
            req,
            action: "REGISTRATION_PAYMENT_INITIATED",
            resourceType: "RegistrationPayment",
            resourceId: registrationPaymentRecord._id,
            newValues: {
              amount: registrationPaymentRecord.amount,
              currency: registrationPaymentRecord.currency,
              status: registrationPaymentRecord.status,
              feeConfigSnapshot: registrationPaymentRecord.feeConfigSnapshot,
            },
          });
        } catch (auditErr) {
          console.error("Failed to audit REGISTRATION_PAYMENT_INITIATED:", auditErr.message);
        }
      }

      // 📧 Send registration success email immediately ONLY when no fee is required;
      // fee-enabled applications send confirmation + receipt once payment is settled or waived.
      if (!requiresPayment) {
        (async () => {
          try {
            const collegeDoc = await College.findById(
              registeredStud.college_id,
            ).select("name");
            const courseDoc = await Course.findById(registeredStud.course_id).select(
              "name",
            );

            await emailService.sendRegistrationSuccessEmail({
              to: registeredStud.email,
              studentName: registeredStud.fullName,
              collegeName: collegeDoc?.name || "Our College",
              courseName: courseDoc?.name,
              admissionYear: registeredStud.admissionYear,
              collegeId: registeredStud.college_id,
            });
          } catch (emailError) {
            logger.logError("Failed to send registration success email", {
              controller: "student.controller",
              action: "registerStudent",
              error: emailError.message,
              stack: emailError.stack,
              studentEmail: registeredStud.email,
              collegeId: registeredStud.college_id,
            });
          }
        })();
      }

    logger.logInfo("Student registration successful", {
      controller: "student.controller",
      action: "registerStudent",
      collegeCode,
      requiresPayment,
    });

    const responsePayload = requiresPayment
      ? {
          student: registeredStud,
          requiresPayment: true,
          registrationPayment: sanitizePublicRegistrationPayment(
            registrationPaymentRecord,
          ),
          paymentToken: rawPaymentToken,
          paymentTokenExpiresAt,
          paymentOptions,
        }
      : {
          student: registeredStud,
          requiresPayment: false,
        };

    ApiResponse.created(
      res,
      responsePayload,
      requiresPayment
        ? "Registration saved. Please complete the registration fee payment to submit your application."
        : "Registration successful. Await college approval.",
    );
  } catch (error) {
    await cleanupUploadedStorageFiles(uploadedStorageKeys);
    logger.logError("Student registration failed", {
      controller: "student.controller",
      action: "registerStudent",
      error: error.message,
    });
    next(error);
  }
};

/**
 * GET FULL STUDENT PROFILE (360 VIEW)
 * FIX: Risk 3 - Large Array Operations in Memory
 * - Use MongoDB aggregation for attendance calculation
 * - Limit data to current semester (optional date range)
 * - Add error handling for graceful degradation
 */
exports.getMyFullProfile = async (req, res, next) => {
  try {
    const student = req.student;
    const { startDate, endDate } = req.query;

    // Validate student exists
    if (!student) {
      throw new AppError("Student profile not found", 404, "STUDENT_NOT_FOUND");
    }

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student profile not found",
      });
    }

    // 1️⃣ College Info
    const college = await College.findById(student.college_id).select(
      "name code email contactNumber address establishedYear",
    );

    if (!college) {
      return res.status(404).json({
        success: false,
        message: "College not found",
      });
    }

    // 2️⃣ Department & Course
    const department = await Department.findById(student.department_id).select(
      "name code",
    );
    const course = await Course.findById(student.course_id).select(
      "name code durationSemesters durationYears yearLabels programLevel",
    );

    // 3️⃣ Document Config (to determine which fields to show)
    const docConfig = await DocumentConfig.findOne({
      collegeCode: college.code,
      isActive: true,
    }).select("documents");

    // Resolve documents from Document collection when available
    const resolvedDocuments = await resolveActiveStudentDocuments(student);

    // 4️⃣ Attendance Summary - Using MongoDB Aggregation (FIX: Risk 3)
    // Build date filter
    let dateFilter = {};
    if (startDate && endDate) {
      dateFilter = {
        lectureDate: {
          $gte: new Date(startDate),
          $lte: new Date(endDate),
        },
      };
    } else {
      // Default: Last 6 months to reduce data load
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
      dateFilter = {
        lectureDate: { $gte: sixMonthsAgo },
      };
    }

    // Use aggregation pipeline for efficient calculation
    let attendanceSummary = [];
    try {
      const attendancePipeline = [
        {
          $match: {
            course_id: student.course_id,
            college_id: student.college_id,
            ...dateFilter,
          },
        },
        {
          $lookup: {
            from: "attendancerecords",
            let: { sessionId: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$session_id", "$$sessionId"] },
                  student_id: student._id,
                },
              },
            ],
            as: "attendanceRecord",
          },
        },
        {
          $lookup: {
            from: "subjects",
            localField: "subject_id",
            foreignField: "_id",
            as: "subject",
          },
        }, 
        {
          $unwind: {
            path: "$subject",
            preserveNullAndEmptyArrays: true,
          },
        },
        {
          $group: {
            _id: "$subject.name",
            totalLectures: { $sum: 1 },
            attended: {
              $sum: {
                $cond: [{ $gt: [{ $size: "$attendanceRecord" }, 0] }, 1, 0],
              },
            },
            present: {
              $sum: {
                $cond: [
                  { $eq: [{ $first: "$attendanceRecord.status" }, "PRESENT"] },
                  1,
                  0,
                ],
              },
            },
          },
        },
        {
          $project: {
            subject: "$_id",
            totalLectures: 1,
            attended: 1,
            present: 1,
            percentage: {
              $cond: [
                { $gt: ["$totalLectures", 0] },
                {
                  $round: [
                    {
                      $multiply: [
                        { $divide: ["$present", "$totalLectures"] },
                        100,
                      ],
                    },
                    2,
                  ],
                },
                0,
              ],
            },
            status: {
              $cond: [
                {
                  $lt: [
                    {
                      $cond: [
                        { $gt: ["$totalLectures", 0] },
                        {
                          $multiply: [
                            { $divide: ["$present", "$totalLectures"] },
                            100,
                          ],
                        },
                        0,
                      ],
                    },
                    75,
                  ],
                },
                "AT_RISK",
                "SAFE",
              ],
            },
          },
        },
        { $sort: { subject: 1 } },
      ];

      attendanceSummary = await AttendanceSession.aggregate(attendancePipeline);
    } catch (aggError) {
      attendanceSummary = [];
    }

    // 5️⃣ Today's Timetable (filtered by student's semester via timetable relationship)
    const today = new Date();
    const dayName = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][today.getDay()];

    let todaysTimetable = [];
    try {
      const semester = Number(student.currentSemester);

      const timetableFilters = {
        college_id: student.college_id,
        status: "PUBLISHED",
        semester,
        academicYear: student.currentAcademicYear,
      };

      if (student.course_id) {
        timetableFilters.course_id = student.course_id;
      }

      const timetables = await Timetable.find(timetableFilters)
        .select("_id semester customizedWeeks")
        .limit(20);

      const timetableIds = timetables.map((t) => t._id);
      const customWeeksByTt = new Map(
        timetables.map((t) => [String(t._id), t.customizedWeeks || []]),
      );

      if (timetableIds.length > 0) {
        const rawSlots = await TimetableSlot.find({
          college_id: student.college_id,
          day: dayName,
          timetable_id: { $in: timetableIds },
        })
          .populate("subject_id", "name code")
          .populate("teacher_id", "name")
          .sort({ startTime: 1 })
          .limit(30);

        todaysTimetable = filterSlotsForDateAcrossTimetables(
          rawSlots,
          today,
          customWeeksByTt,
        ).slice(0, 10);
      }
    } catch (timetableError) {
      todaysTimetable = [];
    }

    // 6️⃣ Final Response - Include ALL student fields from model
    const studentData = {
      id: student._id,
      fullName: student.fullName,
      email: student.email,
      mobileNumber: student.mobileNumber,
      gender: student.gender,
      dateOfBirth: student.dateOfBirth,
      nationality: student.nationality,
      category: student.category,
      bloodGroup: student.bloodGroup,
      admissionYear: student.admissionYear,
      currentSemester: student.currentSemester,
      currentAcademicYear: student.currentAcademicYear,
      enrollmentNumber: student.enrollmentNumber,
      status: student.status,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
      // Address fields
      addressLine: student.addressLine,
      city: student.city,
      state: student.state,
      pincode: student.pincode,
      // Contact fields
      alternateMobileNumber: student.alternateMobile,
      // Parent/Guardian fields
      fatherName: student.fatherName,
      fatherMobile: student.fatherMobile,
      motherName: student.motherName,
      motherMobile: student.motherMobile,
      // 10th (SSC) fields
      sscSchoolName: student.sscSchoolName,
      sscBoard: student.sscBoard,
      sscPassingYear: student.sscPassingYear,
      sscPercentage: student.sscPercentage,
      sscRollNumber: student.sscRollNumber,
      // 12th (HSC) fields
      hscSchoolName: student.hscSchoolName,
      hscBoard: student.hscBoard,
      hscStream: student.hscStream,
hscPassingYear: student.hscPassingYear,
       hscPercentage: student.hscPercentage,
       hscRollNumber: student.hscRollNumber,
       // Document file paths removed — files are served via GridFS through Document collection
        // ERP Document References - populated from Document collection
        documentRefs: student.documentRefs || [],
        // Resolved documents from Document collection (download URLs)
        documents: resolvedDocuments,
        // Additional profile fields
       addressLine2: student.addressLine2 || null,
       country: student.country || "India",
       religion: student.religion || null,
       hasDisability: student.hasDisability || false,
       disabilityType: student.disabilityType || null,
       pwdDisability: student.pwdDisability || null,
       emergencyContactName: student.emergencyContactName || null,
      emergencyContactNumber: student.emergencyContactNumber || null,
      parentGuardianOccupation: student.parentGuardianOccupation || null,
      parentGuardianIncome: student.parentGuardianIncome || null,
      minorityType: student.minorityType || null,
      hostelRequired: student.hostelRequired || false,
      libraryRequired:
        student.libraryRequired !== undefined ? student.libraryRequired : true,
    };

    ApiResponse.success(
      res,
      {
        student: studentData,
        college,
        department,
        course,
        attendance: attendanceSummary,
        todaysTimetable,
        documentConfig: (docConfig?.documents || []).map((doc) => {
          const docObj = doc.toObject ? doc.toObject() : doc;
          return {
            ...docObj,
            allowedFormats: docObj.allowedFormats
              ? expandAllowedFormats(docObj.allowedFormats)
              : docObj.allowedFormats,
          };
        }),
      },
      "Profile fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * STUDENT: Update own profile
 */
exports.updateMyProfile = async (req, res, next) => {
  try {
    const student = req.student;

    const allowedFields = [
      "mobileNumber",
      "addressLine",
      "city",
      "state",
      "pincode",
      "alternateMobile",
      "bloodGroup",
      "religion",
      "nationality",
      "hasDisability",
      "disabilityType",
      "pwdDisability",
      "fatherName",
      "fatherMobile",
      "fatherEmail",
      "motherName",
      "motherMobile",
      "motherEmail",
      "dateOfBirth",
    ];

    const updatedFields = {};

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        if (field === "hasDisability") {
          updatedFields[field] =
            req.body[field] === "true" ||
            req.body[field] === true ||
            req.body[field] === "yes";
        } else {
          updatedFields[field] = req.body[field];
        }
      }
    });

    if (
      req.body.hasDisability === "false" ||
      req.body.hasDisability === false ||
      req.body.hasDisability === "no"
    ) {
      updatedFields.disabilityType = undefined;
      updatedFields.pwdDisability = undefined;
    }

    Object.assign(student, updatedFields);

    await student.save();

    ApiResponse.success(
      res,
      {
        student,
      },
      "Profile updated successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN / ADMISSION_OFFICER: Update student profile (SAFE)
 */
exports.updateStudentByAdmin = async (req, res, next) => {
  try {
    const studentId = req.params.id;

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $ne: "DELETED" },
    });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    // 🔐 Password cannot be updated via this endpoint
    // Student passwords are stored in the User model, not Student model
    // Admins should use the password reset feature to update passwords
    if (req.body.password) {
      return res.status(400).json({
        message:
          "Password cannot be updated here. Use the password reset feature.",
      });
    }

    // 🔐 Email cannot be updated via this endpoint
    // Email changes must go through the centralized secure email-change flow
    if (req.body.email) {
      return res.status(400).json({
        message:
          "Email cannot be updated here. Use the secure email-change flow.",
        code: "EMAIL_CHANGE_NOT_ALLOWED",
      });
    }

    // 🔐 SCOPE: Validate academic fields belong to the admin's college
    if (req.body.department_id) {
      const dept = await Department.findOne({
        _id: req.body.department_id,
        college_id: req.college_id,
      });
      if (!dept) {
        return res.status(400).json({
          message: "Invalid department. Department must belong to your college.",
          code: "INVALID_DEPARTMENT",
        });
      }
    }

    if (req.body.course_id) {
      const effectiveDeptId = req.body.department_id || student.department_id;
      const course = await Course.findOne({
        _id: req.body.course_id,
        department_id: effectiveDeptId,
        college_id: req.college_id,
      });
      if (!course) {
        return res.status(400).json({
          message:
            "Invalid course. Course must belong to your college and the selected department.",
          code: "INVALID_COURSE",
        });
      }
    }

    // 🔐 WORKFLOW: Division can only be assigned/changed for APPROVED, OFFER_MADE, SEAT_CONFIRMED, or ENROLLED students
    if (req.body.division !== undefined) {
      const DIVISION_ASSIGNABLE_STATUSES = [
        STUDENT_STATUS.APPROVED,
        STUDENT_STATUS.OFFER_MADE,
        STUDENT_STATUS.SEAT_CONFIRMED,
        STUDENT_STATUS.ENROLLED,
      ];

      if (!DIVISION_ASSIGNABLE_STATUSES.includes(student.status)) {
        return res.status(400).json({
          message: `Division can only be assigned or changed for students with status: ${DIVISION_ASSIGNABLE_STATUSES.join(", ")}. Current student status: ${student.status}. Please approve the student first.`,
          code: "INVALID_STATUS_FOR_DIVISION_CHANGE",
        });
      }
    }

    // 🔐 SCOPE: Validate division is valid for student's academic context
    if (req.body.division !== undefined) {
      const divisionValue = normalizeDivisionValue(req.body.division);
      const effectiveDeptId = req.body.department_id || student.department_id;
      const effectiveCourseId = req.body.course_id || student.course_id;
      const effectiveSemester = req.body.currentSemester || student.currentSemester;
      const effectiveAcademicYear =
        req.body.currentAcademicYear || student.currentAcademicYear;

      if (divisionValue) {
        // Skip validation if division is not being changed (preserve existing assignments)
        if (divisionValue === normalizeDivisionValue(student.division)) {
          // No change — keep existing value, no validation needed
        } else {
          const validTimetable = await Timetable.findOne({
            college_id: student.college_id,
            department_id: effectiveDeptId,
            course_id: effectiveCourseId,
            semester: effectiveSemester,
            academicYear: effectiveAcademicYear,
            division: divisionValue,
            status: { $ne: "ARCHIVED" },
          });

          if (!validTimetable) {
            return res.status(400).json({
              message: `Invalid division "${divisionValue}". Division must be valid for the student's College, Department, Course, Semester, and Academic Year.`,
              code: "INVALID_DIVISION",
            });
          }
        }
        req.body.division = divisionValue;
      } else {
        const divMeta = await resolveStudentDivisionRequirement({
          college_id: student.college_id,
          department_id: effectiveDeptId,
          course_id: effectiveCourseId,
          currentSemester: effectiveSemester,
          currentAcademicYear: effectiveAcademicYear,
        });
        if (divMeta.timetableDivisions.length > 0) {
          return res.status(400).json({
            message:
              "Division cannot be cleared when named divisions exist for this course and semester.",
            code: "DIVISION_CLEAR_NOT_ALLOWED",
          });
        }
        // Normalize empty string to null
        req.body.division = null;
      }
    }

    // Store old values before update
    const oldStudent = student.toObject();

    // Track which fields are being updated
    const updatedFields = Object.keys(req.body).filter(
      (key) => student[key] !== req.body[key],
    );

    // Update remaining fields safely
    Object.assign(student, req.body);

    await student.save();

    // 📝 Audit log - Student update by admin
    auditLogService
      .logStudentUpdate(oldStudent, student, req.user, req, updatedFields)
      .catch((err) => console.error("Audit log failed:", err));

    ApiResponse.success(
      res,
      {
        student,
      },
      "Student updated successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN / ADMISSION_OFFICER: Get valid divisions for a student's academic context
 * GET /api/students/:id/valid-divisions
 */
exports.getValidDivisionsForStudent = async (req, res, next) => {
  try {
    const studentId = req.params.id;

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $ne: "DELETED" },
    });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    const DIVISION_ASSIGNABLE_STATUSES = [
      STUDENT_STATUS.APPROVED,
      STUDENT_STATUS.OFFER_MADE,
      STUDENT_STATUS.SEAT_CONFIRMED,
      STUDENT_STATUS.ENROLLED,
    ];

    if (!DIVISION_ASSIGNABLE_STATUSES.includes(student.status)) {
      return res.status(400).json({
        message: `Valid divisions can only be fetched for students with status: ${DIVISION_ASSIGNABLE_STATUSES.join(", ")}. Current student status: ${student.status}.`,
        code: "INVALID_STATUS_FOR_DIVISION_QUERY",
      });
    }

    const divPolicy = await resolveStudentDivisionRequirement(student, {
      includeStudentDivision: true,
    });

    ApiResponse.success(
      res,
      {
        divisions: divPolicy.divisions,
        divisionRequired: divPolicy.divisionRequired,
        hasCommonTimetable: divPolicy.hasCommonTimetable,
        hasActiveTimetable: divPolicy.hasActiveTimetable,
      },
      "Valid divisions fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN: Delete student (soft delete)
 */
exports.deleteStudent = async (req, res, next) => {
  try {
    const studentId = req.params.id;

    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
    });

    if (!student) {
      throw new AppError("Student not found", 404, "STUDENT_NOT_FOUND");
    }

    student.status = "DELETED";
    await student.save();

    ApiResponse.success(res, null, "Student deleted successfully");
  } catch (error) {
    next(error);
  }
};

// GET APPROVED STUDENTS FOR COLLEGE ADMIN (WITH FEES) - WITH PAGINATION
exports.getApprovedStudents = async (req, res) => {
  try {
    // 📄 Pagination parameters
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 10000);
    const skip = (page - 1) * limit;

    // 🔍 Filter options
    const { department_id, course_id, semester, search, divisionFilter, withoutDivision } =
      req.query;

    // Build filter
    const filter = {
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED", "OFFER_MADE"] },
    };

    if (department_id) filter.department_id = department_id;
    if (course_id) filter.course_id = course_id;
    if (semester) filter.currentSemester = parseInt(semester);
    if (
      withoutDivision === "true" ||
      String(divisionFilter || "").toUpperCase() === "WITHOUT_DIVISION"
    ) {
      filter.division = { $in: [null, ""] };
    } else if (String(divisionFilter || "").toUpperCase() === "WITH_DIVISION") {
      filter.division = { $nin: [null, ""] };
    }
    if (search) {
      filter.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { mobileNumber: { $regex: search } },
      ];
    }

    // Get total count
    const total = await Student.countDocuments(filter);

    // Get paginated students
    const students = await Student.find(filter)
      .populate("department_id", "name code")
      .populate("course_id", "name")
      .limit(limit)
      .skip(skip)
      .sort({ createdAt: -1 });

    // Attach fee info and division requirement metadata (optimized batch queries)
    const studentIds = students.map((s) => s._id);
    const [fees, studentsWithDiv] = await Promise.all([
      StudentFee.find({
        student_id: { $in: studentIds },
        college_id: req.college_id,
      }),
      attachDivisionRequirementToStudents(students, req.college_id),
    ]);

    const feeMap = mapAuthoritativeFeesByStudent(fees);

    const studentsWithFee = studentsWithDiv.map((studentObj) => ({
      ...studentObj,
      fee: feeMap.get(String(studentObj._id)) || null,
    }));

    ApiResponse.paginate(
      res,
      studentsWithFee,
      {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      "Students fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

// GET INDIVIDUAL APPROVED STUDENT FOR COLLEGE ADMIN (WITH FEES)
exports.getStudentById = async (req, res, next) => {
  try {
    const student = await Student.findOne({
      _id: req.params.id,
      college_id: req.college_id,
    })
      .populate("college_id", "name code")
      .populate("department_id", "name")
      .populate("course_id", "name");

    if (!student) {
      throw new AppError("Student not found", 404, "STUDENT_NOT_FOUND");
    }

    // Use authoritative reader for student fee details
    const feePromise = getActiveStudentFee(student._id, student.college_id, {
      student,
      select: "totalFee paidAmount installments",
    });

    // Timeout after 5 seconds to prevent hanging
    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => resolve(null), 5000);
    });

    const [fee, resolvedDocuments, divPolicy] = await Promise.all([
      Promise.race([feePromise, timeoutPromise]),
      resolveActiveStudentDocuments(student),
      resolveStudentDivisionRequirement(student, { includeStudentDivision: true }),
    ]);

    ApiResponse.success(
      res,
      {
        student: {
          ...student.toObject(),
          documents: resolvedDocuments,
          divisionRequired: divPolicy.divisionRequired,
          hasCommonTimetable: divPolicy.hasCommonTimetable,
          hasActiveTimetable: divPolicy.hasActiveTimetable,
        },
        fee: fee || {
          totalFee: 0,
          paidAmount: 0,
          installments: [],
        },
      },
      "Student details fetched successfully"
    );
  } catch (error) {
    next(error);
  }
};

const REGISTERED_BLOCKED_FEE_STATUSES = [
  STUDENT_REGISTRATION_FEE_STATUS.PENDING,
  "PENDING_PAYMENT",
  STUDENT_REGISTRATION_FEE_STATUS.WAIVER_PENDING,
  STUDENT_REGISTRATION_FEE_STATUS.WAIVER_REJECTED,
  STUDENT_REGISTRATION_FEE_STATUS.DISPUTE_HOLD,
  STUDENT_REGISTRATION_FEE_STATUS.CHARGED_BACK,
  STUDENT_REGISTRATION_FEE_STATUS.REFUNDED,
  STUDENT_REGISTRATION_FEE_STATUS.PARTIALLY_REFUNDED,
];

const REGISTERED_BLOCKED_PAYMENT_STATUSES = [
  REGISTRATION_PAYMENT_STATUS.INITIATED,
  REGISTRATION_PAYMENT_STATUS.PROCESSING,
  REGISTRATION_PAYMENT_STATUS.FAILED,
  REGISTRATION_PAYMENT_STATUS.CANCELLED,
  REGISTRATION_PAYMENT_STATUS.EXPIRED,
  REGISTRATION_PAYMENT_STATUS.DISPUTED,
  REGISTRATION_PAYMENT_STATUS.CHARGED_BACK,
  REGISTRATION_PAYMENT_STATUS.REFUNDED,
  REGISTRATION_PAYMENT_STATUS.PARTIALLY_REFUNDED,
];

const REGISTERED_BLOCKED_WAIVER_STATUSES = [
  WAIVER_STATUS.PENDING_APPROVAL,
  "REQUESTED",
];

// REGISTERED STUDENTS SUMMARY (ACCURATE COUNTS & STATS ACROSS ALL PAGES)
exports.getRegisteredStudentsSummary = async (req, res, next) => {
  try {
    const collegeObjectId = new mongoose.Types.ObjectId(String(req.college_id));

    const [summary] = await Student.aggregate([
      {
        $match: {
          college_id: collegeObjectId,
          status: {
            $in: [STUDENT_STATUS.PENDING, STUDENT_STATUS.PENDING_PAYMENT],
          },
        },
      },
      {
        $lookup: {
          from: RegistrationPayment.collection.name,
          let: { sid: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$student_id", "$$sid"] },
                    { $eq: ["$college_id", collegeObjectId] },
                  ],
                },
              },
            },
            {
              $project: {
                status: 1,
                waiverStatus: "$waiver.status",
              },
            },
            { $limit: 1 },
          ],
          as: "regPay",
        },
      },
      {
        $addFields: {
          regPayDoc: { $arrayElemAt: ["$regPay", 0] },
        },
      },
      {
        $addFields: {
          isReady: {
            $and: [
              { $eq: ["$status", STUDENT_STATUS.PENDING] },
              { $ne: ["$disputeHold", true] },
              {
                $not: [
                  {
                    $in: [
                      { $ifNull: ["$registrationFeeStatus", "__NONE__"] },
                      REGISTERED_BLOCKED_FEE_STATUSES,
                    ],
                  },
                ],
              },
              {
                $not: [
                  {
                    $in: [
                      { $ifNull: ["$regPayDoc.status", "__NONE__"] },
                      REGISTERED_BLOCKED_PAYMENT_STATUSES,
                    ],
                  },
                ],
              },
              {
                $not: [
                  {
                    $in: [
                      { $ifNull: ["$regPayDoc.waiverStatus", "__NONE__"] },
                      REGISTERED_BLOCKED_WAIVER_STATUSES,
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      {
        $facet: {
          counts: [
            {
              $group: {
                _id: null,
                total: { $sum: 1 },
                READY: { $sum: { $cond: ["$isReady", 1, 0] } },
                AWAITING_PAYMENT: {
                  $sum: {
                    $cond: [
                      { $eq: ["$status", STUDENT_STATUS.PENDING_PAYMENT] },
                      1,
                      0,
                    ],
                  },
                },
                WAIVER_PENDING: {
                  $sum: {
                    $cond: [
                      {
                        $in: [
                          { $ifNull: ["$regPayDoc.waiverStatus", "__NONE__"] },
                          REGISTERED_BLOCKED_WAIVER_STATUSES,
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
                DISPUTE_HOLD: {
                  $sum: {
                    $cond: [{ $eq: ["$disputeHold", true] }, 1, 0],
                  },
                },
              },
            },
          ],
          byDepartment: [
            {
              $group: {
                _id: "$department_id",
                count: { $sum: 1 },
              },
            },
            {
              $lookup: {
                from: Department.collection.name,
                let: { did: "$_id" },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ["$_id", "$$did"] },
                          { $eq: ["$college_id", collegeObjectId] },
                        ],
                      },
                    },
                  },
                  { $project: { name: 1 } },
                  { $limit: 1 },
                ],
                as: "dept",
              },
            },
            {
              $project: {
                name: {
                  $ifNull: [{ $arrayElemAt: ["$dept.name", 0] }, "Unknown"],
                },
                count: 1,
              },
            },
          ],
          byCourse: [
            {
              $group: {
                _id: "$course_id",
                count: { $sum: 1 },
              },
            },
            {
              $lookup: {
                from: Course.collection.name,
                let: { cid: "$_id" },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $and: [
                          { $eq: ["$_id", "$$cid"] },
                          { $eq: ["$college_id", collegeObjectId] },
                        ],
                      },
                    },
                  },
                  { $project: { name: 1 } },
                  { $limit: 1 },
                ],
                as: "course",
              },
            },
            {
              $project: {
                name: {
                  $ifNull: [{ $arrayElemAt: ["$course.name", 0] }, "Unknown"],
                },
                count: 1,
              },
            },
          ],
          byYear: [
            {
              $group: {
                _id: { $ifNull: ["$admissionYear", "Unknown"] },
                count: { $sum: 1 },
              },
            },
          ],
        },
      },
    ]);

    const countRow = summary?.counts?.[0] || {};
    const byDepartment = {};
    for (const row of summary?.byDepartment || []) {
      const key = row.name || "Unknown";
      byDepartment[key] = (byDepartment[key] || 0) + row.count;
    }

    const byCourse = {};
    for (const row of summary?.byCourse || []) {
      const key = row.name || "Unknown";
      byCourse[key] = (byCourse[key] || 0) + row.count;
    }

    const byYear = {};
    for (const row of summary?.byYear || []) {
      const key = String(row._id ?? "Unknown");
      byYear[key] = (byYear[key] || 0) + row.count;
    }

    return ApiResponse.success(
      res,
      {
        counts: {
          READY: countRow.READY || 0,
          AWAITING_PAYMENT: countRow.AWAITING_PAYMENT || 0,
          WAIVER_PENDING: countRow.WAIVER_PENDING || 0,
          DISPUTE_HOLD: countRow.DISPUTE_HOLD || 0,
        },
        stats: {
          total: countRow.total || 0,
          byDepartment,
          byCourse,
          byYear,
        },
      },
      "Registered students summary fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

// REGISTERED (PENDING) STUDENTS - WITH PAGINATION
exports.getRegisteredStudents = async (req, res, next) => {
  try {
    // 📄 Pagination parameters
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 1000);
    const skip = (page - 1) * limit;

    // 🔍 Filter options
    const {
      department_id,
      course_id,
      search,
      status,
      waiverStatus,
      disputeHold,
      queue,
      readyOnly,
    } = req.query;

    const allowedStatuses = [
      STUDENT_STATUS.PENDING,
      STUDENT_STATUS.PENDING_PAYMENT,
    ];
    const allowedQueues = new Set([
      "READY",
      "AWAITING_PAYMENT",
      "WAIVER_PENDING",
      "DISPUTE_HOLD",
    ]);
    const normalizedQueue = queue
      ? String(queue).toUpperCase()
      : readyOnly === "true"
        ? "READY"
        : null;
    const resolvedQueue =
      normalizedQueue && allowedQueues.has(normalizedQueue)
        ? normalizedQueue
        : null;

    // Build filter (default stays PENDING so unpaid/abandoned drafts stay isolated from Approval Queue)
    let statusFilter = STUDENT_STATUS.PENDING;
    if (resolvedQueue === "READY") {
      statusFilter = STUDENT_STATUS.PENDING;
    } else if (resolvedQueue === "AWAITING_PAYMENT") {
      statusFilter = STUDENT_STATUS.PENDING_PAYMENT;
    } else if (
      resolvedQueue === "WAIVER_PENDING" ||
      resolvedQueue === "DISPUTE_HOLD" ||
      status === "ALL"
    ) {
      statusFilter = { $in: allowedStatuses };
    } else if (status && allowedStatuses.includes(status)) {
      statusFilter = status;
    }

    const filter = {
      college_id: req.college_id,
      status: statusFilter,
    };

    if (department_id) filter.department_id = department_id;
    if (course_id) filter.course_id = course_id;

    if (resolvedQueue === "READY") {
      filter.disputeHold = { $ne: true };
      filter.registrationFeeStatus = { $nin: REGISTERED_BLOCKED_FEE_STATUSES };
    } else if (resolvedQueue === "DISPUTE_HOLD" || disputeHold === "true") {
      filter.disputeHold = true;
    }

    if (resolvedQueue === "WAIVER_PENDING") {
      const matchedStudentIds = await RegistrationPayment.find({
        college_id: req.college_id,
        "waiver.status": { $in: REGISTERED_BLOCKED_WAIVER_STATUSES },
      }).distinct("student_id");
      filter._id = { $in: matchedStudentIds };
    } else if (!resolvedQueue && waiverStatus) {
      const normalizedWaiverStatus =
        String(waiverStatus).toUpperCase() === "REQUESTED"
          ? "PENDING_APPROVAL"
          : String(waiverStatus).toUpperCase();
      const matchedStudentIds = await RegistrationPayment.find({
        college_id: req.college_id,
        "waiver.status": normalizedWaiverStatus,
      }).distinct("student_id");
      filter._id = { $in: matchedStudentIds };
    }

    if (search && String(search).trim()) {
      const trimmedSearch = String(search).trim();
      const escapedSearch = trimmedSearch.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );
      const regex = new RegExp(escapedSearch, "i");
      const [matchingDepts, matchingCourses] = await Promise.all([
        Department.find({ college_id: req.college_id, name: regex })
          .select("_id")
          .lean(),
        Course.find({ college_id: req.college_id, name: regex })
          .select("_id")
          .lean(),
      ]);

      const searchOr = [{ fullName: regex }, { email: regex }];
      if (matchingDepts.length > 0) {
        searchOr.push({
          department_id: { $in: matchingDepts.map((d) => d._id) },
        });
      }
      if (matchingCourses.length > 0) {
        searchOr.push({
          course_id: { $in: matchingCourses.map((c) => c._id) },
        });
      }
      const numericYear = Number(trimmedSearch);
      if (
        Number.isInteger(numericYear) &&
        String(numericYear) === trimmedSearch
      ) {
        searchOr.push({ admissionYear: numericYear });
      }
      filter.$or = searchOr;
    }

    let total = 0;
    let students = [];

    if (resolvedQueue === "READY") {
      const collegeObjectId = new mongoose.Types.ObjectId(
        String(req.college_id),
      );
      const aggMatch = {
        ...filter,
        college_id: collegeObjectId,
      };
      if (department_id) {
        if (!mongoose.Types.ObjectId.isValid(department_id)) {
          return ApiResponse.paginate(
            res,
            [],
            { page, limit, total: 0, pages: 0, hasMore: false },
            "Pending students fetched successfully",
          );
        }
        aggMatch.department_id = new mongoose.Types.ObjectId(
          String(department_id),
        );
      }
      if (course_id) {
        if (!mongoose.Types.ObjectId.isValid(course_id)) {
          return ApiResponse.paginate(
            res,
            [],
            { page, limit, total: 0, pages: 0, hasMore: false },
            "Pending students fetched successfully",
          );
        }
        aggMatch.course_id = new mongoose.Types.ObjectId(String(course_id));
      }

      const [aggResult] = await Student.aggregate([
        { $match: aggMatch },
        {
          $lookup: {
            from: RegistrationPayment.collection.name,
            let: { sid: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$student_id", "$$sid"] },
                      { $eq: ["$college_id", collegeObjectId] },
                    ],
                  },
                },
              },
              {
                $project: {
                  status: 1,
                  waiverStatus: "$waiver.status",
                },
              },
              { $limit: 1 },
            ],
            as: "regPay",
          },
        },
        {
          $addFields: {
            regPayDoc: { $arrayElemAt: ["$regPay", 0] },
          },
        },
        {
          $match: {
            $and: [
              {
                $expr: {
                  $not: [
                    {
                      $in: [
                        { $ifNull: ["$regPayDoc.status", "__NONE__"] },
                        REGISTERED_BLOCKED_PAYMENT_STATUSES,
                      ],
                    },
                  ],
                },
              },
              {
                $expr: {
                  $not: [
                    {
                      $in: [
                        { $ifNull: ["$regPayDoc.waiverStatus", "__NONE__"] },
                        REGISTERED_BLOCKED_WAIVER_STATUSES,
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
        {
          $facet: {
            metadata: [{ $count: "total" }],
            ids: [
              { $sort: { createdAt: -1, _id: -1 } },
              { $skip: skip },
              { $limit: limit },
              { $project: { _id: 1 } },
            ],
          },
        },
      ]);

      total = aggResult?.metadata?.[0]?.total || 0;
      const pageIds = (aggResult?.ids || []).map((doc) => doc._id);
      if (pageIds.length > 0) {
        students = await Student.find({
          _id: { $in: pageIds },
          college_id: req.college_id,
        })
          .populate("department_id", "name code")
          .populate("course_id", "name")
          .sort({ createdAt: -1, _id: -1 });
      }
    } else {
      // Get total count
      total = await Student.countDocuments(filter);

      // Get paginated students
      students = await Student.find(filter)
        .populate("department_id", "name code")
        .populate("course_id", "name")
        .limit(limit)
        .skip(skip)
        .sort({ createdAt: -1, _id: -1 });
    }

    // Fetch required document types for the college
    const requiredTypes = await DocumentService.getRequiredDocumentTypes(req.college_id);

    // Batch query active documents belonging to this page of students
    const studentIds = students.map((s) => s._id);
    const [allDocs, regPayments] = await Promise.all([
      Document.find({
        ownerType: "Student",
        ownerId: { $in: studentIds },
        status: "ACTIVE",
      })
        .select("ownerId documentType verificationStatus")
        .lean(),
      RegistrationPayment.find({
        college_id: req.college_id,
        student_id: { $in: studentIds },
      })
        .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
        .lean(),
    ]);

    const paymentByStudent = {};
    for (const p of regPayments) {
      paymentByStudent[p.student_id.toString()] = p;
    }

    const docsByStudent = {};
    for (const doc of allDocs) {
      const sid = doc.ownerId.toString();
      if (!docsByStudent[sid]) docsByStudent[sid] = {};
      docsByStudent[sid][doc.documentType] = doc;
    }

    const studentsWithDivMeta = await attachDivisionRequirementToStudents(
      students,
      req.college_id,
    );

    const studentsWithSummary = studentsWithDivMeta.map((studentObj) => {
      const studentDocs = docsByStudent[String(studentObj._id)] || {};

      const totalRequired = requiredTypes.length;
      let uploadedRequired = 0;
      let verifiedRequired = 0;
      const missingTypes = [];
      const unverifiedTypes = [];
      let hasRejected = false;

      for (const doc of Object.values(studentDocs)) {
        if (doc.verificationStatus === "REJECTED") {
          hasRejected = true;
        }
      }

      if (totalRequired > 0) {
        for (const type of requiredTypes) {
          const doc = studentDocs[type];
          if (doc) {
            uploadedRequired++;
            if (doc.verificationStatus === "VERIFIED") {
              verifiedRequired++;
            } else {
              unverifiedTypes.push(type);
            }
          } else {
            missingTypes.push(type);
            unverifiedTypes.push(type);
          }
        }
      } else {
        const uploadedList = Object.values(studentDocs);
        uploadedRequired = uploadedList.length;
        verifiedRequired = uploadedList.filter((d) => d.verificationStatus === "VERIFIED").length;
      }

      let docStatus = "ALL_VERIFIED";
      if (hasRejected) {
        docStatus = "REJECTED";
      } else if (missingTypes.length > 0) {
        docStatus = "MISSING";
      } else if (unverifiedTypes.length > 0 || (totalRequired > 0 && verifiedRequired < totalRequired)) {
        docStatus = "PENDING_VERIFICATION";
      }

      studentObj.documentSummary = {
        totalRequired,
        uploadedRequired,
        verifiedRequired,
        missingTypes,
        unverifiedTypes,
        hasRejected,
        status: docStatus,
      };

      studentObj.registrationPayment =
        paymentByStudent[String(studentObj._id)] || null;

      return studentObj;
    });

    ApiResponse.paginate(
      res,
      studentsWithSummary,
      {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      "Pending students fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

// ADMIN GETS REGISTERED (PENDING) INDIVUDUAL STUDENT
exports.getRegisteredStudentById = async (req, res) => {
  try {
    const student = await Student.findOne({
      _id: req.params.id,
      college_id: req.college_id,
      status: { $in: [STUDENT_STATUS.PENDING, STUDENT_STATUS.PENDING_PAYMENT] },
    })
      .populate("college_id", "name code")
      .populate("department_id", "name")
      .populate("course_id", "name");

    if (!student) {
      return res.status(404).json({
        message: "Registered student not found",
      });
    }

    const [registrationPayment, resolvedDocuments, divPolicy] = await Promise.all([
      RegistrationPayment.findOne({
        college_id: req.college_id,
        student_id: student._id,
      })
        .select("-paymentTokenHash -resumeLinkTokenHash -resumeLinkTokenExpiresAt -resumeLinkTokenUsedAt")
        .lean(),
      resolveActiveStudentDocuments(student),
      resolveStudentDivisionRequirement(student),
    ]);

// Format student data — legacy file path fields removed (now GridFS-based)
    const studentData = {
        ...student.toObject(),
        sscMarksheetPath: null,
        hscMarksheetPath: null,
        passportPhotoPath: null,
        categoryCertificatePath: null,
        incomeCertificatePath: null,
        characterCertificatePath: null,
        transferCertificatePath: null,
        aadharCardPath: null,
        entranceExamScorePath: null,
        migrationCertificatePath: null,
        domicileCertificatePath: null,
        casteCertificatePath: null,
        nonCreamyLayerCertificatePath: null,
        physicallyChallengedCertificatePath: null,
        sportsQuotaCertificatePath: null,
        nriSponsorCertificatePath: null,
        gapCertificatePath: null,
        affidavitPath: null,
documentRefs: student.documentRefs || [],
        documents: resolvedDocuments,
        registrationPayment: registrationPayment || null,
        divisionRequired: divPolicy.divisionRequired,
        hasCommonTimetable: divPolicy.hasCommonTimetable,
        hasActiveTimetable: divPolicy.hasActiveTimetable,
      };

    ApiResponse.success(
      res,
      {
        student: studentData,
      },
      "Pending student fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * TEACHER: Get students for the logged-in teacher
 * GET /students/teacher
 */
exports.getStudentsForTeacher = async (req, res) => {
  try {
    // 📄 Pagination parameters
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 1000);
    const skip = (page - 1) * limit;

    // First, get the teacher's profile to find their assigned subjects
    const teacher = await require("../models/teacher.model").findOne({
      user_id: req.user.id,
      college_id: req.college_id,
    });

    if (!teacher) {
      return res.status(404).json({ message: "Teacher profile not found" });
    }

    // Get subjects taught by this teacher
    const subjects = await require("../models/subject.model")
      .find({
        teacher_id: teacher._id,
        college_id: req.college_id,
      })
      .select("course_id");

    if (!subjects || subjects.length === 0) {
      return res.json({
        students: [],
        pagination: {
          page: 1,
          limit,
          total: 0,
          pages: 0,
          hasMore: false,
        },
      });
    }

    // Extract course IDs from subjects
    const courseIds = subjects.map((subject) => subject.course_id);

    // Build filter for students
    const filter = {
      course_id: { $in: courseIds },
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    };

    // Get total count
    const total = await require("../models/student.model").countDocuments(
      filter,
    );

    // Get paginated students
    const students = await require("../models/student.model")
      .find(filter)
      .select("fullName email course_id status")
      .limit(limit)
      .skip(skip)
      .sort({ createdAt: -1 });

    // Populate course names
    const populatedStudents = await require("../models/student.model").populate(
      students,
      {
        path: "course_id",
        select: "name",
      },
    );

    ApiResponse.paginate(
      res,
      { students: populatedStudents },
      {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      "Students fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 🎓 MOVE STUDENT TO ALUMNI
 * Only accessible by COLLEGE_ADMIN
 * Moves a student who has completed their course to Alumni status
 */
exports.moveToAlumni = async (req, res, next) => {
  try {
    const { studentId } = req.params;
    const { graduationYear } = req.body || {};

    // Find student
    const student = await Student.findOne({
      _id: studentId,
      college_id: req.college_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    }).populate("course_id", "name code durationSemesters");

    if (!student) {
      throw new AppError(
        "Student not found or not approved",
        404,
        "STUDENT_NOT_FOUND",
      );
    }

    // Check if student is in final semester (based on course duration)
    const maxSemester = student.course_id?.durationSemesters || 8;
    if (student.currentSemester < maxSemester) {
      throw new AppError(
        "Student has not completed the course yet. Cannot move to Alumni.",
        400,
        "NOT_ELIGIBLE_FOR_ALUMNI",
      );
    }

    // Revalidate authoritative Alumni Eligibility using dedicated service
    const eligibility = await checkAlumniEligibility(student._id, req.college_id);
    if (!eligibility.eligible) {
      const reasonMsg =
        eligibility.blockers?.map((b) => b.message).join("; ") ||
        eligibility.message ||
        "Student is not eligible for Alumni status.";
      throw new AppError(
        `Student not eligible for Alumni: ${reasonMsg}`,
        409,
        "ALUMNI_ELIGIBILITY_FAILED",
      );
    }

    // Move to Alumni status
    student.status = "ALUMNI";
    student.alumniStatus = true;
    student.alumniDate = new Date();
    student.graduationYear = graduationYear || new Date().getFullYear();

    await student.save();

    const attendanceMode = eligibility.checks?.attendance?.isFallback
      ? "cumulative (fallback)"
      : "final-semester";

    auditLogService
      .logAudit({
        collegeId: req.college_id,
        userId: req.user?.id || req.user?._id,
        userEmail: req.user?.email || "admin@college.com",
        userRole: req.user?.role || "COLLEGE_ADMIN",
        ipAddress: req.ip || "127.0.0.1",
        action: "UPDATE",
        resourceType: "Student",
        resourceId: student._id,
        details: {
          studentId: student._id,
          graduationYear: student.graduationYear,
          status: "ALUMNI",
          attendanceMode,
          attendancePercentage: eligibility.checks?.attendance?.actualPercentage,
          attendanceStatus: eligibility.checks?.attendance?.status,
        },
      })
      .catch((auditErr) => {
        logger.warn(`Failed to create audit log for moveToAlumni: ${auditErr.message}`);
      });

    ApiResponse.success(
      res,
      {
        student: {
          fullName: student.fullName,
          email: student.email,
          status: student.status,
          alumniStatus: student.alumniStatus,
          alumniDate: student.alumniDate,
          graduationYear: student.graduationYear,
          course_id: student.course_id,
          attendanceMode,
        },
      },
      `${student.fullName} has been moved to Alumni successfully`,
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 🎓 GET ALL ALUMNI
 * Only accessible by COLLEGE_ADMIN
 */
exports.getAlumni = async (req, res, next) => {
  try {
    const { graduationYear, course_id } = req.query;

    const filter = {
      college_id: req.college_id,
      status: "ALUMNI",
    };

    if (graduationYear) {
      filter.graduationYear = parseInt(graduationYear);
    }

    if (course_id) {
      filter.course_id = course_id;
    }

    const alumni = await Student.find(filter)
      .populate("course_id", "name code")
      .populate("department_id", "name code")
      .sort({ alumniDate: -1 });

    ApiResponse.success(
      res,
      {
        count: alumni.length,
        alumni,
      },
      "Alumni fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET DEACTIVATED STUDENTS — For history and reactivation
 * GET /students/deactivated
 */
exports.getDeactivatedStudents = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const { department_id, course_id, search } = req.query;

    const filter = {
      college_id: req.college_id,
      status: "DEACTIVATED",
    };

    if (department_id) filter.department_id = department_id;
    if (course_id) filter.course_id = course_id;
    if (search) {
      filter.$or = [
        { fullName: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    const total = await Student.countDocuments(filter);

    const students = await Student.find(filter)
      .populate("department_id", "name code")
      .populate("course_id", "name")
      .select(
        "fullName email mobileNumber admissionYear status user_id department_id course_id",
      )
      .limit(limit)
      .skip(skip)
      .sort({ updatedAt: -1 });

    ApiResponse.paginate(
      res,
      students,
      {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      "Deactivated students fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * GET STUDENT DOCUMENT (SECURE - prevents cross-student access)
 * Uses documentId-based lookup via Document collection + GridFS.
 */
exports.getStudentDocument = async (req, res, next) => {
  try {
    const { documentId } = req.params;
    const user = req.user;

    if (!user) {
      return next(new AppError("Authentication required", 401, "UNAUTHORIZED"));
    }

    const document = await Document.findOne({
      documentId,
      ownerType: "Student",
      status: "ACTIVE",
    }).select("documentId ownerId storageKey originalFileName mimeType size");

    if (!document) {
      return next(new AppError("Document not found", 404, "DOCUMENT_NOT_FOUND"));
    }

    const ownerStudent = await Student.findById(document.ownerId).select(
      "_id user_id college_id",
    );

    if (!ownerStudent) {
      return next(new AppError("Document not found", 404, "DOCUMENT_NOT_FOUND"));
    }

    // 🔒 Authorization check
    const isOwner =
      ownerStudent.user_id &&
      ownerStudent.user_id.toString() === user.id.toString();
    const isCollegeStaff =
      ["COLLEGE_ADMIN", "ADMISSION_OFFICER", "PRINCIPAL"].includes(
        user.role,
      ) &&
      user.college_id &&
      ownerStudent.college_id &&
      user.college_id.toString() === ownerStudent.college_id.toString();

    if (!isOwner && !isCollegeStaff) {
      return next(
        new AppError(
          "Not authorized to access this document",
          403,
          "UNAUTHORIZED",
        ),
      );
    }

    // Verify access through DocumentService
    const hasAccess = await DocumentService._hasAccess(document, user);
    if (!hasAccess) {
      return next(
        new AppError(
          "Not authorized to access this document",
          403,
          "UNAUTHORIZED",
        ),
      );
    }

    const storageService = getStorageProvider().getAdapter();
    const fileData = await storageService.downloadFile(document.storageKey);

    const ext = require("path").extname(document.originalFileName).toLowerCase();
    const contentTypes = {
      ".pdf": "application/pdf",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
    };
    const contentType = contentTypes[ext] || "application/octet-stream";

    res.setHeader("Content-Type", contentType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${document.originalFileName}"`,
    );
    if (fileData.size) {
      res.setHeader("Content-Length", fileData.size);
    }

    const { pipeline } = require("stream");
    const stream = fileData.buffer;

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

/**
 * SEARCH STUDENTS (ACCOUNTANT/COLLEGE_ADMIN/PRINCIPAL)
 * GET /api/students/search?q=searchTerm
 */
exports.searchStudents = async (req, res) => {
  try {
    const { role, college_id } = req.user;
    const { q: searchQuery } = req.query;

    if (!["COLLEGE_ADMIN", "ACCOUNTANT", "PRINCIPAL"].includes(role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only admin, accountant, or principal can search students."
      });
    }

    if (!searchQuery || searchQuery.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: "Search query must be at least 2 characters long"
      });
    }

    // Search for students by name or email in the college
    const students = await Student.find({
      college_id,
      $or: [
        { fullName: { $regex: searchQuery.trim(), $options: 'i' } },
        { email: { $regex: searchQuery.trim(), $options: 'i' } }
      ]
    })
    .populate('course_id', 'name')
    .select('fullName email course_id admissionYear status')
    .limit(20) // Limit results to prevent overwhelming the UI
    .sort({ fullName: 1 });

    res.json({
      success: true,
      students,
      count: students.length
    });

  } catch (error) {
    console.error("Student search error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to search students"
    });
  }
};

/**
 * COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL: Get all distinct divisions defined in college timetables
 * GET /api/students/college-divisions
 */
exports.getCollegeDivisions = async (req, res, next) => {
  try {
    const rawDivisions = await Timetable.find({
      college_id: req.college_id,
      division: { $nin: [null, ""] },
      status: { $ne: "ARCHIVED" },
    }).distinct("division");

    const divisions = Array.from(
      new Set(
        rawDivisions
          .filter((d) => typeof d === "string" && d.trim().length > 0)
          .map((d) => d.trim().toUpperCase()),
      ),
    ).sort();

    ApiResponse.success(
      res,
      { divisions },
      "College divisions fetched successfully"
    );
  } catch (error) {
    next(error);
  }
};

/**
 * COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL: Bulk assign division to students
 * POST /api/students/bulk-assign-division
 * Body: { studentIds: [...], division: "A" }
 */
exports.bulkAssignDivision = async (req, res, next) => {
  try {
    const { studentIds, division } = req.body;

    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      throw new AppError("Provide studentIds array in request body", 400, "INVALID_INPUT");
    }

    if (studentIds.length > 200) {
      throw new AppError("Cannot process more than 200 students at a time", 400, "BATCH_LIMIT_EXCEEDED");
    }

    const divisionValue = division?.toString().trim().toUpperCase() || null;
    if (!divisionValue) {
      throw new AppError("Division is required", 400, "INVALID_INPUT");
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

    const DIVISION_ASSIGNABLE_STATUSES = [
      STUDENT_STATUS.APPROVED,
      STUDENT_STATUS.OFFER_MADE,
      STUDENT_STATUS.SEAT_CONFIRMED,
      STUDENT_STATUS.ENROLLED,
    ];

    const results = { updated: [], failed: [] };

    for (const student of students) {
      if (!DIVISION_ASSIGNABLE_STATUSES.includes(student.status)) {
        results.failed.push({
          studentId: student._id,
          fullName: student.fullName,
          reason: `Division can only be assigned to approved students. Current status: ${student.status}`,
        });
        continue;
      }

      // Check if student's course/semester has timetables configured
      const courseTimetablesCount = await Timetable.countDocuments({
        college_id: student.college_id,
        course_id: student.course_id,
        semester: student.currentSemester,
        status: { $ne: "ARCHIVED" },
      });

      if (courseTimetablesCount > 0) {
        const validTimetable = await Timetable.findOne({
          college_id: student.college_id,
          department_id: student.department_id,
          course_id: student.course_id,
          semester: student.currentSemester,
          academicYear: student.currentAcademicYear,
          division: divisionValue,
          status: { $ne: "ARCHIVED" },
        });

        if (!validTimetable) {
          results.failed.push({
            studentId: student._id,
            fullName: student.fullName,
            reason: `Division "${divisionValue}" is not valid for timetable in this student's course/semester`,
          });
          continue;
        }
      }

      student.division = divisionValue;
      await student.save();

      results.updated.push({
        studentId: student._id,
        fullName: student.fullName,
        division: divisionValue,
      });
    }

    ApiResponse.success(
      res,
      {
        totalRequested: studentIds.length,
        updatedCount: results.updated.length,
        failedCount: results.failed.length,
        updated: results.updated,
        failed: results.failed,
      },
      `Successfully assigned Division ${divisionValue} to ${results.updated.length} student(s)`
    );
  } catch (error) {
    next(error);
  }
};
