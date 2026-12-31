const mongoose = require("mongoose");
const { ENQUIRY_HISTORY_EVENTS } = require("../constants/enquiry.constants");

const enquiryHistorySchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
    },
    enquiryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollegeEnquiry",
      required: true,
    },
    eventType: {
      type: String,
      enum: ENQUIRY_HISTORY_EVENTS,
      required: true,
    },
    oldValue: { type: mongoose.Schema.Types.Mixed, default: null },
    newValue: { type: mongoose.Schema.Types.Mixed, default: null },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

enquiryHistorySchema.index({ college_id: 1, enquiryId: 1, createdAt: -1 });

module.exports = mongoose.model("EnquiryHistory", enquiryHistorySchema);
