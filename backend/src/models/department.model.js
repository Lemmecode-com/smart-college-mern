const mongoose = require("mongoose");

const departmentSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true
    },

    name: {
      type: String,
      required: true,
      trim: true
    },

    code: {
      type: String,
      required: true,
      uppercase: true
    },

    type: {
      type: String,
      enum: ["ACADEMIC", "ADMINISTRATIVE"],
      required: true
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE"
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true
    },

    hod_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Teacher",
      default: null // assigned later
    },

    programsOffered: {
      type: [String], // ["UG", "PG"]
      required: true
    },

    startYear: {
      type: Number,
      required: true
    },

    sanctionedFacultyCount: {
      type: Number,
      required: true,
      min: [0, "Sanctioned Faculty Count cannot be negative"],
      validate: {
        validator: Number.isInteger,
        message: "Sanctioned Faculty Count must be a whole number"
      }
    },

    sanctionedStudentIntake: {
      type: Number,
      required: true,
      min: [0, "Sanctioned Student Intake cannot be negative"],
      validate: {
        validator: Number.isInteger,
        message: "Sanctioned Student Intake must be a whole number"
      }
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    }
  },
  { timestamps: true }
);

// Prevent duplicate department code per college
departmentSchema.index(
  { college_id: 1, code: 1 },
  { unique: true }
);

module.exports = mongoose.model("Department", departmentSchema);