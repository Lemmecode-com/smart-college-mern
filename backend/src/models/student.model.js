const mongoose = require("mongoose");
const {
  validateEmail,
  emailValidatorMessage,
  validateIndianMobile,
  mobileValidatorMessage,
  validateIndianPincode,
  pincodeValidatorMessage,
  validatePercentage,
  percentageValidatorMessage,
  validateAge,
  ageValidatorMessage,
  validateAdmissionYear,
  admissionYearValidatorMessage,
  validateYear,
  yearValidatorMessage
} = require("../utils/validators");

const {
  STUDENT_STATUS,
  STUDENT_REGISTRATION_FEE_STATUS,
  CATEGORY,
  GENDER,
} = require("../utils/constants");

const studentSchema = new mongoose.Schema(
  {
    // 🔗 User Reference (Links to User collection)
    // NOTE: Not required - existing students may lack user_id during migration
    // The approval flow creates Users for students missing user_id
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      unique: true,
      sparse: true, // Allows documents without user_id during migration
    },

    // 🔗 College Mapping
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
    },

    department_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      required: true,
    },

    course_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    // 👤 Personal Details
    fullName: {
      type: String,
      required: true,
    },

    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      validate: {
        validator: validateEmail,
        message: emailValidatorMessage
      }
    },

    mobileNumber: {
      type: String,
      required: true,
      validate: {
        validator: validateIndianMobile,
        message: mobileValidatorMessage
      }
    },

    gender: {
      type: String,
      enum: Object.values(GENDER),
      required: true,
    },

    dateOfBirth: {
      type: Date,
      required: true,
      validate: {
        validator: (value) => validateAge(value, 14, 100),
        message: ageValidatorMessage(14, 100)
      }
    },

    // 📍 Address
    addressLine: {
      type: String,
      required: true,
    },

    city: {
      type: String,
      required: true,
    },

    state: {
      type: String,
      required: true,
    },

    pincode: {
      type: String,
      required: true,
      validate: {
        validator: validateIndianPincode,
        message: pincodeValidatorMessage
      }
    },

    // 🎓 Academic Info
    admissionYear: {
      type: Number,
      required: true,
      validate: {
        validator: validateAdmissionYear,
        message: admissionYearValidatorMessage
      }
    },

    currentSemester: {
      type: Number,
      required: true,
      min: 1,
      max: 8
    },

    // ✅ NEW: Current academic year (auto-calculated from semester: Sem 1-2 = Year 1, etc.)
    currentYear: {
      type: Number,
      min: 1,
      max: 4,
      default: 1
    },

    division: {
      type: String,
      default: null,
      trim: true,
      set: (v) => {
        if (v === null || v === undefined || v === "") return v;
        return String(v).trim().toUpperCase();
      },
    },

    previousQualification: String,
    previousInstitute: String,

    // 🧾 Additional
    category: {
      type: String,
      enum: Object.values(CATEGORY),
      required: true,
    },

    nationality: {
      type: String,
      default: "Indian",
    },

    bloodGroup: String,

    alternateMobile: String,

    // 👨‍👩‍👧 Parent/Guardian Details
    fatherName: String,
    fatherMobile: String,
    fatherEmail: {
      type: String,
      trim: true,
      lowercase: true,
      validate: {
        validator: validateEmail,
        message: emailValidatorMessage,
      },
    },
    motherName: String,
    motherMobile: String,
    motherEmail: {
      type: String,
      trim: true,
      lowercase: true,
      validate: {
        validator: validateEmail,
        message: emailValidatorMessage,
      },
    },

    // 📚 10th (SSC) Academic Details
    sscSchoolName: String,
    sscBoard: String,
    sscPassingYear: {
      type: Number,
      validate: {
        validator: (value) => validateYear(value, 1950, 5),
        message: yearValidatorMessage(1950, 5)
      }
    },
    sscPercentage: {
      type: Number,
      validate: {
        validator: validatePercentage,
        message: percentageValidatorMessage
      }
    },
    sscRollNumber: String,

    // 📚 12th (HSC) Academic Details
    hscSchoolName: String,
    hscBoard: String,
    hscStream: {
      type: String,
      enum: ["Science", "Commerce", "Arts", "Vocational", "Other"],
    },
    hscPassingYear: {
      type: Number,
      validate: {
        validator: (value) => validateYear(value, 1950, 5),
        message: yearValidatorMessage(1950, 5)
      }
    },
    hscPercentage: {
      type: Number,
      validate: {
        validator: validatePercentage,
        message: percentageValidatorMessage
      }
    },
    hscRollNumber: String,

    // 📎 Document Uploads (File Paths) - Backward compatibility
    sscMarksheetPath: String,
    hscMarksheetPath: String,
    passportPhotoPath: String,
    categoryCertificatePath: String,

    // 📎 Dynamic Documents - All possible document types (based on DocumentConfig)
    // These fields store file paths for documents uploaded during registration
    incomeCertificatePath: String,
    characterCertificatePath: String,
    transferCertificatePath: String,
    aadharCardPath: String,
    entranceExamScorePath: String,
    migrationCertificatePath: String,
    domicileCertificatePath: String,
    casteCertificatePath: String,
    nonCreamyLayerCertificatePath: String,
    physicallyChallengedCertificatePath: String,
    sportsQuotaCertificatePath: String,
    nriSponsorCertificatePath: String,
    gapCertificatePath: String,
    affidavitPath: String,
    
    // 📎 Generic documents storage (flexible Map for any document type)
    documents: {
      type: Map,
      of: String
    },

    // 🏢 ERP Document References - metadata-driven document management
    documentRefs: [{
      documentId: {
        type: String,
        required: true,
      },
      documentType: {
        type: String,
        required: true,
      },
      createdAt: {
        type: Date,
        default: Date.now,
      },
    }],

    // 📝 Additional Profile Fields (for profile completion)
    addressLine2: String,
    country: {
      type: String,
      default: "India"
    },
    religion: String,
    alternateMobileNumber: String,
    emergencyContactName: String,
    emergencyContactNumber: String,
    parentGuardianOccupation: String,
    parentGuardianIncome: String,
    minorityType: String, // For minority category students
    hasDisability: {
      type: Boolean,
      default: false,
    },
    disabilityType: String, // e.g. Visual, Hearing, Locomotor, etc.
    pwdDisability: String, // Percentage of disability if applicable
    hostelRequired: {
      type: Boolean,
      default: false
    },
    libraryRequired: {
      type: Boolean,
      default: true
    },

    // 🔐 System
    status: {
      type: String,
      enum: [...Object.values(STUDENT_STATUS), "INACTIVE"],
      default: STUDENT_STATUS.PENDING,
    },

    // Tracks pre-suspension status so restore returns student to correct state
    suspendedFromStatus: {
      type: String,
      default: null,
    },

    // Admission Registration Fee tracking (#608) - isolated from post-approval StudentFee
    registrationFeeStatus: {
      type: String,
      enum: Object.values(STUDENT_REGISTRATION_FEE_STATUS),
      default: STUDENT_REGISTRATION_FEE_STATUS.NOT_REQUIRED,
    },
    registrationPaymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RegistrationPayment",
      default: null,
    },
    disputeHold: {
      type: Boolean,
      default: false,
    },

    // 🎓 Alumni Information
    alumniStatus: {
      type: Boolean,
      default: false,
    },
    alumniDate: {
      type: Date,
    },
    graduationYear: {
      type: Number,
    },

    registeredVia: {
      type: String,
      enum: ["SELF"],
      default: "SELF",
    },

    enrollmentNumber: {
      type: String,
      unique: true,
      sparse: true, // Allows existing docs without it during migration
    },

    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    approvedAt: {
      type: Date,
    },

    offerMadeAt: {
      type: Date,
    },

    offerMadeBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    seatConfirmedAt: {
      type: Date,
    },

    enrollmentConfirmedAt: {
      type: Date,
    },

    enrollmentDate: {
      type: Date,
    },

    rejectionReason: {
      type: String,
    },

    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    rejectedAt: {
      type: Date,
    },

    canReapply: {
      type: Boolean,
      default: true,
    },

    // 🎓 Promotion Management
    currentAcademicYear: {
      type: String,
      required: true,
      default: function() {
        // Format: "2024-2025"
        const year = new Date().getFullYear();
        return `${year}-${year + 1}`;
      }
    },

    isPromotionEligible: {
      type: Boolean,
      default: true,
    },

    promotionHistory: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "PromotionHistory",
    }],

    lastPromotionDate: {
      type: Date,
    },

    lastLogin: {
      type: Date,
      default: null,
    },

    deactivationReason: {
      type: String,
      default: null,
    },
  },
  { timestamps: true },
);

// ✅ NEW: Auto-calculate currentYear from currentSemester before saving
studentSchema.pre('save', async function(next) {
  try {
    if (this.currentSemester) {
      // Calculate year: Sem 1-2 = Year 1, Sem 3-4 = Year 2, etc.
      this.currentYear = Math.ceil(this.currentSemester / 2);
    }
  } catch (error) {
    throw error;
  }
});

// Prevent duplicate registration per college
studentSchema.index({ college_id: 1, email: 1 }, { unique: true });

// ⚡ PERFORMANCE: Indexes for common queries
studentSchema.index({ college_id: 1, status: 1 });
studentSchema.index({ college_id: 1, department_id: 1 });
studentSchema.index({ college_id: 1, course_id: 1 });
studentSchema.index({ user_id: 1 });
studentSchema.index({ college_id: 1, currentSemester: 1 });
studentSchema.index({ college_id: 1, currentYear: 1 });
studentSchema.index({ status: 1, admissionYear: 1 });
studentSchema.index({ college_id: 1, course_id: 1, currentSemester: 1, division: 1 });
studentSchema.index(
  { college_id: 1, status: 1, currentSemester: 1, fullName: 1 },
  { background: true }
);
studentSchema.index({ "documentRefs.documentId": 1 });
studentSchema.index({ "documentRefs.documentType": 1 });

module.exports = mongoose.model("Student", studentSchema);