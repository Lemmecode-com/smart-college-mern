const mongoose = require("mongoose");
const TimetableSchema = new mongoose.Schema(
  {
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

    semester: {
      type: Number,
      required: true,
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

    academicYear: {
      type: String, // "2025-2026"
      required: true,
      validate: {
        validator: function (value) {
          // Validate format: YYYY-YYYY (e.g., "2025-2026")
          return /^\d{4}-\d{4}$/.test(value);
        },
        message: "academicYear must be in YYYY-YYYY format (e.g., '2025-2026')",
      },
    },

    name: {
      type: String,
      required: true, // human readable
    },

    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "ARCHIVED"],
      default: "DRAFT",
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher", // HOD
    },

    // ================= DATE-WISE SCHEDULING FIELDS =================

    startDate: {
      type: Date,
      // NOTE: During migration, existing timetables will get default values
      // New timetables MUST have startDate and endDate
      validate: {
        validator: function (value) {
          // If endDate is also set, ensure startDate < endDate
          if (this.endDate && value) {
            return value < this.endDate;
          }
          return true;
        },
        message: "startDate must be before endDate",
      },
    },

    endDate: {
      type: Date,
      validate: {
        validator: function (value) {
          // If startDate is also set, ensure endDate > startDate
          if (this.startDate && value) {
            return value > this.startDate;
          }
          return true;
        },
        message: "endDate must be after startDate",
      },
    },

    workingDays: {
      type: [String],
      enum: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
      default: ["MON", "TUE", "WED", "THU", "FRI", "SAT"],
      validate: {
        validator: function (value) {
          return Array.isArray(value) && value.length > 0;
        },
        message: "workingDays must be a non-empty array",
      },
    },

    timezone: {
      type: String,
      default: "Asia/Kolkata", // IST for Indian colleges
      trim: true,
    },

    // Weeks ("YYYY-MM-DD" Mondays) managed with their own independent week-specific slots
    customizedWeeks: {
      type: [String],
      default: [],
    },

    // ================= METADATA =================

    metadata: {
      type: Object,
      default: {},
      // Can store: { isExamSchedule: false, specialNotes: "", academicCalendarId: ObjectId }
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

// ================= INDEXES =================

// Partial unique constraint: only ONE non-ARCHIVED timetable per academic
// context. ARCHIVED timetables are historical records and must NOT block
// creation of a new active/draft timetable for the same context.
//
// NOTE: MongoDB does not allow mixing "partialFilterExpression" with "sparse",
// and "$ne" is not supported in partial indexes. So the null-division case is
// handled explicitly via $type: "string" (division present) vs division: null
// (division absent), instead of the sparse flag.
TimetableSchema.index(
  {
    college_id: 1,
    department_id: 1,
    course_id: 1,
    semester: 1,
    academicYear: 1,
    division: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      division: { $type: "string" },
      status: { $in: ["DRAFT", "PUBLISHED"] },
    },
    name: "uniq_active_timetable_with_division",
  },
);

// Backward-compatible partial index for timetables without division (division: null)
TimetableSchema.index(
  {
    college_id: 1,
    department_id: 1,
    course_id: 1,
    semester: 1,
    academicYear: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      division: null,
      status: { $in: ["DRAFT", "PUBLISHED"] },
    },
    name: "uniq_active_timetable_no_division",
  },
);

// Index for division-based student timetable lookups
TimetableSchema.index({ college_id: 1, course_id: 1, semester: 1, division: 1, status: 1 });

// Index for date-range queries (finding active timetables)
TimetableSchema.index({ college_id: 1, startDate: 1, endDate: 1, status: 1 });

// Index for finding timetables active on a specific date
TimetableSchema.index({ startDate: 1, endDate: 1, status: 1 });

// Index for department-based queries
TimetableSchema.index({ department_id: 1, status: 1, createdAt: -1 });

// Index for course-based queries (student timetable lookups)
TimetableSchema.index({ course_id: 1, status: 1 });

// ================= PRE-SAVE VALIDATION =================

TimetableSchema.pre("save", function () {
  if (this.startDate && this.endDate) {
    const start = new Date(this.startDate);
    const end = new Date(this.endDate);
    const diffYears = (end - start) / (1000 * 60 * 60 * 24 * 365);

    if (diffYears > 2) {
      throw new Error("Timetable date range cannot exceed 2 years");
    }
  }

  if (this.metadata && typeof this.metadata === "object") {
    Object.keys(this.metadata).forEach((key) => {
      if (typeof this.metadata[key] === "string") {
        this.metadata[key] = this.metadata[key].trim();
      }
    });
  }
});

module.exports = mongoose.model("Timetable", TimetableSchema);
