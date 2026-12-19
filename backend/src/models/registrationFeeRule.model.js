const mongoose = require("mongoose");
const { CATEGORY } = require("../utils/constants");

function normalizeCombinationPart(value) {
  if (value === null || value === undefined || value === "") {
    return "ALL";
  }
  return String(value).trim();
}

const registrationFeeRuleSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
      index: true,
    },
    department_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },
    course_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },
    category: {
      type: String,
      enum: [...Object.values(CATEGORY), null],
      default: null,
      uppercase: true,
      trim: true,
    },
    combinationKey: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
      max: 1000000,
      set: (v) => {
        const num = Number(v);
        return Number.isFinite(num) ? Math.round(num * 100) / 100 : v;
      },
    },
    currency: {
      type: String,
      enum: ["INR", "USD"],
      default: "INR",
      uppercase: true,
      trim: true,
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

registrationFeeRuleSchema.pre("validate", function () {
  if (this.department_id === "" || this.department_id === undefined) {
    this.department_id = null;
  }
  if (this.course_id === "" || this.course_id === undefined) {
    this.course_id = null;
  }
  if (this.category === "" || this.category === undefined || this.category === null) {
    this.category = null;
  } else {
    this.category = String(this.category).trim().toUpperCase();
  }

  if (this.college_id) {
    this.combinationKey = [
      String(this.college_id),
      normalizeCombinationPart(this.department_id),
      normalizeCombinationPart(this.course_id),
      normalizeCombinationPart(this.category),
    ].join(":");
  }
});

registrationFeeRuleSchema.index(
  { combinationKey: 1 },
  { unique: true, name: "registration_fee_rule_combination_unique" },
);

registrationFeeRuleSchema.index(
  { college_id: 1, department_id: 1, course_id: 1, category: 1 },
  { unique: true, name: "registration_fee_rule_scope_unique" },
);

registrationFeeRuleSchema.statics.buildCombinationKey = function ({
  college_id,
  department_id = null,
  course_id = null,
  category = null,
}) {
  return [
    String(college_id),
    normalizeCombinationPart(department_id),
    normalizeCombinationPart(course_id),
    normalizeCombinationPart(category ? String(category).trim().toUpperCase() : null),
  ].join(":");
};

module.exports = mongoose.model("RegistrationFeeRule", registrationFeeRuleSchema);
