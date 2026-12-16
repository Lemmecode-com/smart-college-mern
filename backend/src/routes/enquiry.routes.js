const express = require("express");
const router = express.Router();

const auth = require("../middlewares/auth.middleware");
const role = require("../middlewares/role.middleware");
const collegeMiddleware = require("../middlewares/college.middleware");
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

module.exports = router;
