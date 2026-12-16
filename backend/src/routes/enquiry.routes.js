const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const checkDataExport = require("../middlewares/checkDataExport.middleware");
const { ROLE } = require("../utils/constants");

const {
  getFieldLibrary,
  getConfig,
  getPreviewConfig,
  updateConfig,
  publishConfig,
  unpublishConfig,
} = require("../controllers/enquiryConfig.controller");

const { validateEnquiryConfigUpdate } = require("../middlewares/validators/enquiryConfig.validator");

const {
  listEnquiries,
  getStats,
  getStaffOptions,
  getEnquiry,
  updateStatus,
  assignEnquiry,
  updateFollowUp,
  addNote,
  exportEnquiries,
} = require("../controllers/enquiry.controller");

const {
  validateListEnquiries,
  validateEnquiryId,
  validateStatusUpdate,
  validateAssignEnquiry,
  validateFollowUpUpdate,
  validateEnquiryNote,
} = require("../middlewares/validators/enquiry.validator");

// Apply auth + collegeMiddleware to all enquiry routes.
// role() is used to match existing tenant routes; permissions seeded in Step 1
// (enquiry-config READ/UPDATE, enquiry READ/UPDATE/DELETE/MANAGE) can replace role()
// via permission() / requirePermission() once UI/role-permission assignment is enabled.
router.use(auth, collegeMiddleware);

// GET /config/library - Field library + type registry
router.get(
  "/config/library",
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  getFieldLibrary
);

// GET /config - Current draft config
router.get(
  "/config",
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  getConfig
);

// GET /config/preview - Preview draft config even when unpublished/disabled
router.get(
  "/config/preview",
  role(ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL),
  getPreviewConfig
);

// PUT /config - Update draft config
router.put(
  "/config",
  role(ROLE.COLLEGE_ADMIN),
  validateEnquiryConfigUpdate,
  updateConfig
);

// POST /config/publish - Publish config
router.post("/config/publish", role(ROLE.COLLEGE_ADMIN), publishConfig);

// POST /config/unpublish - Unpublish config
router.post("/config/unpublish", role(ROLE.COLLEGE_ADMIN), unpublishConfig);

// --- Enquiry CRM ---
const READ_ROLES = [ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER, ROLE.PRINCIPAL];
const WRITE_ROLES = [ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER];

router.get("/", role(...READ_ROLES), validateListEnquiries, listEnquiries);
router.get("/stats", role(...READ_ROLES), getStats);
router.get("/staff-options", role(...READ_ROLES), getStaffOptions);

// GET /enquiries/export - CSV (xlsx not supported on the backend)
// Registered BEFORE "/:id" so "export" is not treated as an enquiry id.
router.get(
  "/export",
  role(...READ_ROLES),
  validateListEnquiries,
  checkDataExport({ admissionOfficer: true }),
  exportEnquiries
);

router.get("/:id", role(...READ_ROLES), validateEnquiryId, getEnquiry);
router.patch("/:id/status", role(...WRITE_ROLES), validateEnquiryId, validateStatusUpdate, updateStatus);
router.patch("/:id/assign", role(...WRITE_ROLES), validateEnquiryId, validateAssignEnquiry, assignEnquiry);
router.patch("/:id/follow-up", role(...WRITE_ROLES), validateEnquiryId, validateFollowUpUpdate, updateFollowUp);
router.post("/:id/notes", role(...WRITE_ROLES), validateEnquiryId, validateEnquiryNote, addNote);

module.exports = router;
