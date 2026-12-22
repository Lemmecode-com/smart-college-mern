const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const {
  validatePassword,
  getPasswordValidationMessage,
} = require("../../../src/utils/validators");
const {
  validateStudentRegistration,
} = require("../../../src/middlewares/validators/student.validator");
const {
  validateChangePassword,
  validateVerifyOTP,
} = require("../../../src/middlewares/validators/auth.validator");

const buildTestApp = (path, middleware) => {
  const app = express();
  app.use(express.json());
  app.post(path, middleware, (req, res) => {
    res.status(200).json({ success: true });
  });
  return app;
};

describe("Password Whitespace Validation", () => {
  describe("validatePassword utility", () => {
    it("rejects passwords containing leading, trailing, or internal whitespace", () => {
      expect(validatePassword("Ashutosh@Test22 ")).toBe(false);
      expect(validatePassword(" Ashutosh@Test22")).toBe(false);
      expect(validatePassword("Ashutosh @Test22")).toBe(false);
      expect(validatePassword("Ashutosh\t@Test22")).toBe(false);
    });

    it("rejects passwords where space is the only special character", () => {
      expect(validatePassword("Ashutosh Test22")).toBe(false);
    });

    it("accepts strong passwords without whitespace", () => {
      expect(validatePassword("Ashutosh@Test22")).toBe(true);
    });

    it("mentions no-space policy in validation message", () => {
      expect(getPasswordValidationMessage(8).toLowerCase()).toContain("space");
    });
  });

  describe("Auth & Student Registration validators", () => {
    it("rejects registration password containing trailing whitespace", async () => {
      const app = buildTestApp("/register", validateStudentRegistration);
      const res = await request(app)
        .post("/register")
        .send({
          fullName: "Ashutosh Test",
          email: "ashutosh@example.com",
          password: "Ashutosh@Test22 ",
          mobileNumber: "9876543210",
          gender: "Male",
          dateOfBirth: "2004-05-15",
          addressLine: "123 College Road, Pune",
          city: "Pune",
          state: "Maharashtra",
          pincode: "411005",
          department_id: new mongoose.Types.ObjectId().toString(),
          course_id: new mongoose.Types.ObjectId().toString(),
          admissionYear: new Date().getFullYear(),
          currentSemester: 1,
          category: "GEN",
        });

      expect(res.status).toBe(400);
      expect(res.body.errors.some((e) => e.field === "password")).toBe(true);
    });

    it("rejects change-password and OTP-reset newPassword with whitespace", async () => {
      const changeApp = buildTestApp("/change-password", validateChangePassword);
      const changeRes = await request(changeApp)
        .post("/change-password")
        .send({
          currentPassword: "OldPassword@1",
          newPassword: "Ashutosh@Test22 ",
        });
      expect(changeRes.status).toBe(400);

      const otpApp = buildTestApp("/verify-otp", validateVerifyOTP);
      const otpRes = await request(otpApp)
        .post("/verify-otp")
        .send({
          email: "ashutosh@example.com",
          otp: "123456",
          newPassword: " Ashutosh@Test22",
        });
      expect(otpRes.status).toBe(400);
    });
  });
});
