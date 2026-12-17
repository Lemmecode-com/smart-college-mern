require("dotenv").config();
const validateUrlConfig = require("./src/utils/validateUrlConfig");

// Validate production URL and CORS configuration before starting server
validateUrlConfig();

require("./src/cron/paymentReminder.cron");
require("./src/cron/lowAttendanceAlert.cron");
require("./src/cron/paymentCleanup.cron");
require("./src/cron/paymentReconciliation.cron");
require("./src/cron/registrationPaymentReconciliation.cron");
require("./src/cron/userDeactivation.cron");
const app = require("./app");
const connectDB = require("./src/config/db");
const seedSuperAdmin = require("./src/utils/seedSuperAdmin");
const { initializeCronJobs } = require("./src/config/cron.config");
const validateEncryptionConfig = require("./src/utils/validateEncryptionConfig");
const validateStorageConfig = require("./src/utils/validateStorageConfig");

// Validate encryption configuration before starting server
validateEncryptionConfig();

// Validate storage configuration before starting server
validateStorageConfig();

connectDB().then(async () => {
  await seedSuperAdmin();
  // Initialize default permissions and idempotently ensure enquiry permissions exist
  const permissionService = require("./src/services/permission.service");
  const { upsertEnquiryPermissions } = require("./src/migrations/004-enquiry-permissions");
  await permissionService.initializeDefaultPermissions();
  await upsertEnquiryPermissions();
  await permissionService.initializePlatformSupportFeatures();
  initializeCronJobs();
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`Server running on port http://localhost:${PORT}`),
);


