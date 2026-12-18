const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { validateEmail, emailValidatorMessage } = require("../utils/validators");

const userSchema = new mongoose.Schema({
  college_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "College",
    required: function () {
      return this.role !== "SUPER_ADMIN";
    },
  },
  name: String,
  email: {
    type: String,
    unique: true,
    trim: true,
    lowercase: true,
    validate: {
      validator: validateEmail,
      message: emailValidatorMessage,
    },
  },
  password: String,
  role: {
    type: String,
    enum: [
      "SUPER_ADMIN",
      "COLLEGE_ADMIN",
      "PRINCIPAL",
      "HOD",
      "ACCOUNTANT",
      "ADMISSION_OFFICER",
      "EXAM_COORDINATOR",
      "PARENT_GUARDIAN",
      "PLATFORM_SUPPORT",
      "TEACHER",
      "STUDENT",
    ],
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true,
  },
  mustChangePassword: {
    type: Boolean,
    default: false,
  },
  loginAttempts: {
    type: Number,
    default: 0,
  },
  lockedUntil: {
    type: Date,
  },
  tokenVersion: {
    type: Number,
    default: 0,
    index: true,
  },
  mobileNumber: {
    type: String,
    default: "",
  },
  passwordChangedAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  lastLogin: {
    type: Date,
    default: null,
    index: true,
  },
  deactivationReason: {
    type: String,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
}, { timestamps: false });

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
  this.passwordChangedAt = new Date();
});

module.exports = mongoose.model("User", userSchema);
