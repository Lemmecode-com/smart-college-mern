const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { validateEmail } = require("../../../src/utils/validators");
const {
  validateStudentRegistration,
} = require("../../../src/middlewares/validators/student.validator");
const Student = require("../../../src/models/student.model");

const buildRegistrationTestApp = () => {
  const app = express();
  app.use(express.json());
  app.post("/test-register", validateStudentRegistration, (req, res) => {
    res.status(200).json({ success: true, body: req.body });
  });
  return app;
};

const validRegistrationPayload = (overrides = {}) => ({
  fullName: "Rohan Sharma",
  email: "stc_student2@gmail.com",
  password: "Password@123",
  mobileNumber: "9876543210",
  gender: "Male",
  dateOfBirth: "2004-05-15",
  addressLine: "123 College Road, Shivaji Nagar",
  city: "Pune",
  state: "Maharashtra",
  pincode: "411005",
  department_id: new mongoose.Types.ObjectId().toString(),
  course_id: new mongoose.Types.ObjectId().toString(),
  admissionYear: new Date().getFullYear(),
  currentSemester: 1,
  category: "GEN",
  ...overrides,
});

describe("Email Validation (Consecutive Dots & Format Safeguards)", () => {
  describe("validateEmail utility", () => {
    it("rejects consecutive dots in domain and local-part", () => {
      expect(validateEmail("stc_student2@gmail..com")).toBe(false);
      expect(validateEmail("stc_stude..nt2@gmail.com")).toBe(false);
      expect(validateEmail("a..b@college..edu.in")).toBe(false);
    });

    it("rejects leading or trailing dots and malformed domains", () => {
      expect(validateEmail(".stc_student2@gmail.com")).toBe(false);
      expect(validateEmail("stc_student2.@gmail.com")).toBe(false);
      expect(validateEmail("stc_student2@.gmail.com")).toBe(false);
      expect(validateEmail("stc_student2@gmail.com.")).toBe(false);
      expect(validateEmail("stc_student2@gmail")).toBe(false);
      expect(validateEmail("stc_student2@-gmail.com")).toBe(false);
    });

    it("accepts valid email addresses and empty optional input", () => {
      expect(validateEmail("")).toBe(true);
      expect(validateEmail("stc_student2@gmail.com")).toBe(true);
      expect(validateEmail("stc.student+1@college.edu.in")).toBe(true);
      expect(validateEmail("admin@sub-domain.university.ac.in")).toBe(true);
    });
  });

  describe("validateStudentRegistration middleware", () => {
    const app = buildRegistrationTestApp();

    it("rejects student email with consecutive dots in domain (stc_student2@gmail..com)", async () => {
      const res = await request(app)
        .post("/test-register")
        .send(validRegistrationPayload({ email: "stc_student2@gmail..com" }));

      expect(res.status).toBe(400);
      expect(res.body.errors.some((e) => e.field === "email")).toBe(true);
    });

    it("rejects student email with consecutive dots in local-part (stc_stude..nt2@gmail.com)", async () => {
      const res = await request(app)
        .post("/test-register")
        .send(validRegistrationPayload({ email: "stc_stude..nt2@gmail.com" }));

      expect(res.status).toBe(400);
      expect(res.body.errors.some((e) => e.field === "email")).toBe(true);
    });

    it("rejects fatherEmail and motherEmail with consecutive dots", async () => {
      const res = await request(app)
        .post("/test-register")
        .send(
          validRegistrationPayload({
            fatherEmail: "father@gmail..com",
            motherEmail: "mo..ther@gmail.com",
          }),
        );

      expect(res.status).toBe(400);
      const fields = res.body.errors.map((e) => e.field);
      expect(fields).toContain("fatherEmail");
      expect(fields).toContain("motherEmail");
    });

    it("accepts valid student and parent emails", async () => {
      const res = await request(app)
        .post("/test-register")
        .send(
          validRegistrationPayload({
            email: "stc_student2@gmail.com",
            fatherEmail: "father.sharma@gmail.com",
            motherEmail: "mother.sharma@gmail.com",
          }),
        );

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe("Student model schema validation", () => {
    it("flags consecutive dots in student, father, and mother email fields", () => {
      const student = new Student({
        college_id: new mongoose.Types.ObjectId(),
        user_id: new mongoose.Types.ObjectId(),
        fullName: "Rohan Sharma",
        email: "stc_stude..nt2@gmail.com",
        fatherEmail: "father@gmail..com",
        motherEmail: "mo..ther@gmail.com",
        mobileNumber: "9876543210",
        gender: "Male",
        dateOfBirth: new Date("2004-05-15"),
        addressLine: "123 College Road, Shivaji Nagar",
        city: "Pune",
        state: "Maharashtra",
        pincode: "411005",
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        admissionYear: 2026,
        currentSemester: 1,
        password: "hashed-password",
      });

      const validationError = student.validateSync();
      expect(validationError).toBeDefined();
      expect(validationError.errors.email).toBeDefined();
      expect(validationError.errors.fatherEmail).toBeDefined();
      expect(validationError.errors.motherEmail).toBeDefined();
    });
  });
});
