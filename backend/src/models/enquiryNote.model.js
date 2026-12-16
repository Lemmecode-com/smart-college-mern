const mongoose = require("mongoose");

const enquiryNoteSchema = new mongoose.Schema(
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
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    note: { type: String, required: true, trim: true },
    followUpDate: { type: Date, default: null },
  },
  { timestamps: true }
);

enquiryNoteSchema.index({ college_id: 1, enquiryId: 1, createdAt: -1 });

module.exports = mongoose.model("EnquiryNote", enquiryNoteSchema);
