const mongoose = require("mongoose");
const {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
  ENQUIRY_FIELD_TYPES,
  DUPLICATE_MATCH_OPTIONS,
} = require("../constants/enquiry.constants");

const fieldSnapshotSchema = new mongoose.Schema(
  {
    fieldId: { type: String, required: true },
    key: { type: String, required: true },
    label: { type: String, required: true },
    type: { type: String, enum: ENQUIRY_FIELD_TYPES, required: true },
    value: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const collegeEnquirySchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
    },
    enquiryNumber: { type: String, required: true, trim: true },
    formConfigId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EnquiryFormConfig",
      default: null,
    },
    formVersion: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ENQUIRY_STATUSES,
      default: "NEW",
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    assignedAt: { type: Date, default: null },
    nextFollowUpDate: { type: Date, default: null },

    // Canonical indexed fields
    fullName: { type: String, trim: true, default: "" },
    email: { type: String, lowercase: true, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    phoneNormalized: { type: String, trim: true, default: "" },
    departmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      default: null,
    },
    city: { type: String, trim: true, default: "" },
    state: { type: String, trim: true, default: "" },
    dateOfBirth: { type: Date, default: null },
    qualification: { type: String, trim: true, default: "" },
    message: { type: String, trim: true, default: "" },

    // Dynamic responses + immutable field snapshots
    responses: { type: mongoose.Schema.Types.Mixed, default: {} },
    fieldSnapshots: [fieldSnapshotSchema],

    // Source tracking
    source: {
      channel: {
        type: String,
        enum: ENQUIRY_CHANNELS,
        default: "NOVAA_LINK",
      },
      utmSource: { type: String, trim: true, default: "" },
      utmMedium: { type: String, trim: true, default: "" },
      utmCampaign: { type: String, trim: true, default: "" },
      utmTerm: { type: String, trim: true, default: "" },
      utmContent: { type: String, trim: true, default: "" },
      referrer: { type: String, trim: true, default: "" },
      landingUrl: { type: String, trim: true, default: "" },
      embedDomain: { type: String, trim: true, default: "" },
    },

    // Duplicate & conversion metadata
    isDuplicate: { type: Boolean, default: false },
    duplicateOfId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollegeEnquiry",
      default: null,
    },
    duplicateMatchedOn: {
      type: [String],
      enum: DUPLICATE_MATCH_OPTIONS,
      default: [],
    },
    convertedStudentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      default: null,
    },
    convertedAt: { type: Date, default: null },
    convertedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    // Privacy-safe request metadata
    ipHash: { type: String, default: "" },
    userAgent: { type: String, default: "" },
  },
  { timestamps: true }
);

collegeEnquirySchema.index({ college_id: 1, enquiryNumber: 1 }, { unique: true });
collegeEnquirySchema.index({ college_id: 1, status: 1, createdAt: -1 });
collegeEnquirySchema.index({ college_id: 1, assignedTo: 1, nextFollowUpDate: 1 });
collegeEnquirySchema.index({ college_id: 1, email: 1, createdAt: -1 });
collegeEnquirySchema.index({ college_id: 1, phone: 1, createdAt: -1 });
collegeEnquirySchema.index({ college_id: 1, phoneNormalized: 1, createdAt: -1 });
collegeEnquirySchema.index({ college_id: 1, "source.channel": 1, createdAt: -1 });

module.exports = mongoose.model("CollegeEnquiry", collegeEnquirySchema);
