const mongoose = require("mongoose");

const enquiryCounterSchema = new mongoose.Schema(
  {
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "College",
      required: true,
    },
    yearMonth: { type: String, required: true, trim: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true }
);

enquiryCounterSchema.index({ college_id: 1, yearMonth: 1 }, { unique: true });

module.exports = mongoose.model("EnquiryCounter", enquiryCounterSchema);
