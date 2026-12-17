const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const { requirePermission } = require("../middlewares/permission.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
const checkDataExport = require("../middlewares/checkDataExport.middleware");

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

// Apply auth + collegeMiddleware + granular RBAC permissions to all enquiry routes.
router.use(auth, collegeMiddleware);

// GET /config/library - Field library + type registry
router.get(
  "/config/library",
  requirePermission("enquiry-config", "READ"),
  getFieldLibrary
);

// GET /config - Current draft config
router.get(
  "/config",
  requirePermission("enquiry-config", "READ"),
  getConfig
);

// GET /config/preview - Preview draft config even when unpublished/disabled
router.get(
  "/config/preview",
  requirePermission("enquiry-config", "READ"),
  getPreviewConfig
);

// PUT /config - Update draft config
router.put(
  "/config",
  requirePermission("enquiry-config", "UPDATE"),
  validateEnquiryConfigUpdate,
  updateConfig
);

// POST /config/publish - Publish config
router.post(
  "/config/publish",
  requirePermission("enquiry-config", "UPDATE"),
  publishConfig
);

// POST /config/unpublish - Unpublish config
router.post(
  "/config/unpublish",
  requirePermission("enquiry-config", "UPDATE"),
  unpublishConfig
);

// --- Enquiry CRM ---
router.get("/", requirePermission("enquiry", "READ"), validateListEnquiries, listEnquiries);
router.get("/stats", requirePermission("enquiry", "READ"), getStats);
router.get("/staff-options", requirePermission("enquiry", "READ"), getStaffOptions);

// GET /enquiries/export - CSV & Excel (.xlsx)
// Registered BEFORE "/:id" so "export" is not treated as an enquiry id.
router.get(
  "/export",
  requirePermission("enquiry", "READ"),
  validateListEnquiries,
  checkDataExport({ admissionOfficer: true }),
  exportEnquiries
);

router.get("/:id", requirePermission("enquiry", "READ"), validateEnquiryId, getEnquiry);
router.patch("/:id/status", requirePermission("enquiry", "UPDATE"), validateEnquiryId, validateStatusUpdate, updateStatus);
router.patch("/:id/assign", requirePermission("enquiry", "UPDATE"), validateEnquiryId, validateAssignEnquiry, assignEnquiry);
router.patch("/:id/follow-up", requirePermission("enquiry", "UPDATE"), validateEnquiryId, validateFollowUpUpdate, updateFollowUp);
router.post("/:id/notes", requirePermission("enquiry", "UPDATE"), validateEnquiryId, validateEnquiryNote, addNote);

module.exports = router;
