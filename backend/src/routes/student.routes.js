const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const normalizeCollegeCode = require("../middlewares/normalizeCollegeCode.middleware");
const {
  validateStudentRegistration,
  validateStudentUpdateByAdmin,
  validateStudentProfileUpdate,
  validateStudentId,
  validateCollegeCode,
} = require("../middlewares/validators/student.validator");

const {
  ensureRegistrationOpen,
  registerStudent,
  getMyFullProfile,
  updateMyProfile,
  updateStudentByAdmin,
  getValidDivisionsForStudent,
  deleteStudent,
  getApprovedStudents,
  getStudentById,
  getRegisteredStudents,
  getRegisteredStudentsSummary,
  getRegisteredStudentById,
  getStudentsForTeacher,
  moveToAlumni,
  getAlumni,
  getDeactivatedStudents,
  searchStudents,
  getCollegeDivisions,
  bulkAssignDivision,
} = require("../controllers/student.controller");
const {
  approveStudent,
  confirmEnrollment,
  rejectStudent,
  bulkApproveStudents,
  bulkConfirmEnrollment,
} = require("../controllers/studentApproval.controller");
const {
  requestRegistrationFeeWaiver,
  reviewRegistrationFeeWaiver,
} = require("../controllers/registrationGovernance.controller");
const {
  verifyStudentDocument,
  rejectStudentDocument,
  bulkVerifyStudentDocuments,
  adminUploadStudentDocument,
} = require("../controllers/documentVerification.controller");
const studentMiddleware = require("../middlewares/student.middleware");
const { uploadStudentDocuments, uploadDocument } = require("../middlewares/upload.middleware");
const { ROLE } = require("../utils/constants");

// 🌍 PUBLIC STUDENT REGISTRATION
router.post(
  "/register/:collegeCode",
  normalizeCollegeCode,
  validateCollegeCode,
  ensureRegistrationOpen,
  uploadStudentDocuments,
  validateStudentRegistration,
  registerStudent,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL → LIST REGISTERED STUDENTS (PENDING)
router.get(
  "/registered-summary",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getRegisteredStudentsSummary,
);

router.get(
  "/registered",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getRegisteredStudents,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER → APPROVAL WORKFLOW
router.put(
  "/:studentId/approve",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  validateStudentId,
  approveStudent,
);

router.put(
  "/:studentId/confirm-enrollment",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  validateStudentId,
  confirmEnrollment,
);

router.put(
  "/:studentId/reject",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  validateStudentId,
  rejectStudent,
);

// 🔐 MAKER-CHECKER REGISTRATION FEE WAIVER WORKFLOW (#608)
// Maker: ADMISSION_OFFICER, ACCOUNTANT, COLLEGE_ADMIN submit request
router.post(
  "/:studentId/registration-waiver/request",
  auth,
  role(ROLE.ADMISSION_OFFICER, ROLE.ACCOUNTANT, ROLE.COLLEGE_ADMIN),
  collegeMiddleware,
  validateStudentId,
  requestRegistrationFeeWaiver,
);

// Checker: ONLY PRINCIPAL or distinct COLLEGE_ADMIN approve/reject (approvedBy !== requestedBy)
router.put(
  "/:studentId/registration-waiver/review",
  auth,
  role(ROLE.PRINCIPAL, ROLE.COLLEGE_ADMIN),
  collegeMiddleware,
  validateStudentId,
  reviewRegistrationFeeWaiver,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL → DOCUMENT VERIFICATION
// Verify (approve) a single uploaded Student document.
router.put(
  "/:studentId/documents/:documentId/verify",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  validateStudentId,
  verifyStudentDocument,
);

// Reject a single uploaded Student document (requires a reason).
router.put(
  "/:studentId/documents/:documentId/reject",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  validateStudentId,
  rejectStudentDocument,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER → ADMIN UPLOAD / REPLACE STUDENT DOCUMENT
router.post(
  "/:studentId/documents/:documentType/admin-upload",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  uploadDocument,
  adminUploadStudentDocument,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER → BULK APPROVE STUDENTS
router.post(
  "/bulk-approve",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  bulkApproveStudents,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER → BULK CONFIRM ENROLLMENT
router.post(
  "/bulk-confirm-enrollment",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  bulkConfirmEnrollment,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL → BULK DOCUMENT VERIFICATION
router.post(
  "/bulk-verify-documents",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  bulkVerifyStudentDocuments,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL → BULK ASSIGN DIVISION
router.post(
  "/bulk-assign-division",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  bulkAssignDivision,
);

// 🔐 COLLEGE ADMIN / ADMISSION_OFFICER / PRINCIPAL → GET COLLEGE DIVISIONS
router.get(
  "/college-divisions",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getCollegeDivisions,
);

// 🎓 GET STUDENT'S FULL PROFILE (COLLEGE + FEES + ATTENDANCE)
router.get(
  "/my-profile",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  studentMiddleware,
  getMyFullProfile,
);

// 🔒 SECURE DOCUMENT ACCESS (prevents cross-student access)
const { getStudentDocument } = require("../controllers/student.controller");
router.get("/documents/:documentId", auth, getStudentDocument);

// 🎓 STUDENT: Update own profile
router.put(
  "/update-my-profile",
  auth,
  role("STUDENT"),
  collegeMiddleware,
  studentMiddleware,
  validateStudentProfileUpdate,
  updateMyProfile,
);

// 🏛️ ADMIN / ADMISSION_OFFICER: Update student
router.put(
  "/:id",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  validateStudentId,
  validateStudentUpdateByAdmin,
  updateStudentByAdmin,
);

// 🏛️ ADMIN / ADMISSION_OFFICER: Get valid divisions for a student's academic context
router.get(
  "/:id/valid-divisions",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  validateStudentId,
  getValidDivisionsForStudent,
);

// 🏛️ ADMIN: Delete student
router.delete(
  "/:id",
  auth,
  role("COLLEGE_ADMIN"),
  collegeMiddleware,
  validateStudentId,
  deleteStudent,
);

//ADMIN / ADMISSION_OFFICER / PRINCIPAL / EXAM_COORDINATOR / ACCOUNTANT: GETS approved students
router.get(
  "/approved-students",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL, ROLE.EXAM_COORDINATOR, ROLE.ACCOUNTANT),
  collegeMiddleware,
  getApprovedStudents,
);

//ADMIN / ADMISSION_OFFICER / PRINCIPAL / EXAM_COORDINATOR / ACCOUNTANT: GET individual approved student
router.get(
  "/approved-stud/:id",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL, ROLE.EXAM_COORDINATOR, ROLE.ACCOUNTANT),
  collegeMiddleware,
  getStudentById,
);

//ADMIN / ADMISSION_OFFICER / PRINCIPAL: GET individual registered student
router.get(
  "/registered/:id",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getRegisteredStudentById,
);

// TEACHER: Get students for the logged-in teacher
router.get(
  "/teacher",
  auth,
  role("TEACHER"),
  collegeMiddleware,
  getStudentsForTeacher,
);

// 🎓 ADMIN/ADMISSION_OFFICER: Move student to Alumni
router.post(
  "/:studentId/to-alumni",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER),
  collegeMiddleware,
  moveToAlumni,
);

// 🎓 ADMIN/ADMISSION_OFFICER/PRINCIPAL: Get all Alumni
router.get(
  "/alumni",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getAlumni,
);

// 🚫 ADMIN/ADMISSION_OFFICER/PRINCIPAL: Get deactivated students (for reactivation)
router.get(
  "/deactivated",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  collegeMiddleware,
  getDeactivatedStudents,
);

// 🔍 ACCOUNTANT/COLLEGE_ADMIN/PRINCIPAL: Search students by name/email
router.get(
  "/search",
  auth,
  role(ROLE.COLLEGE_ADMIN, ROLE.ACCOUNTANT, ROLE.PRINCIPAL),
  collegeMiddleware,
  searchStudents,
);

module.exports = router;