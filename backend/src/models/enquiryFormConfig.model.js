const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");
const {
  ENQUIRY_FIELD_SOURCES,
  ENQUIRY_FIELD_TYPES,
  DUPLICATE_MATCH_OPTIONS,
} = require("../constants/enquiry.constants");

const fieldSchema = new mongoose.Schema(
  {
    fieldId: { type: String, default: () => uuidv4(), immutable: true },
    key: { type: String, required: true, trim: true },
    source: { type: String, enum: ENQUIRY_FIELD_SOURCES, required: true },
    type: { type: String, enum: ENQUIRY_FIELD_TYPES, required: true },
    label: { type: String, required: true, trim: true },
    placeholder: { type: String, trim: true },
    required: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    options: [
      {
        label: { type: String, required: true, trim: true },
        value: { type: String, required: true, trim: true },
        _id: false,
      },
    ],
    validation: {
      minLength: Number,
      maxLength: Number,
      min: Number,
      max: Number,
      pattern: String,
    },
  },
  { _id: false }
);

const enquiryFormConfigSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
      unique: true,
    },
    collegeCode: { type: String, lowercase: true, trim: true, index: true },
    isEnabled: { type: Boolean, default: false },
    isPublished: { type: Boolean, default: false },
    publishedAt: { type: Date, default: null },
    version: { type: Number, default: 1 },
    title: { type: String, default: "Enquiry Form", trim: true },
    description: { type: String, default: "", trim: true },
    fields: [fieldSchema],
    allowedEmbedDomains: [String],
    notifications: {
      notifyStaffOnNew: { type: Boolean, default: true },
      staffEmails: [String],
      notifyUserIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      sendProspectAck: { type: Boolean, default: false },
      ackSubject: { type: String, default: "" },
      ackMessage: { type: String, default: "" },
    },
    duplicatePolicy: {
      enabled: { type: Boolean, default: true },
      windowDays: { type: Number, default: 7, min: 1, max: 365 },
      matchOn: {
        type: [String],
        enum: DUPLICATE_MATCH_OPTIONS,
        default: ["email", "phone"],
      },
    },
    spamProtection: {
      honeypotEnabled: { type: Boolean, default: true },
      captchaEnabled: { type: Boolean, default: false },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("EnquiryFormConfig", enquiryFormConfigSchema);
