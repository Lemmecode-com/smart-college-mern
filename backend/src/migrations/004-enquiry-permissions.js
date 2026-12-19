require("dotenv").config({ path: require("path").join(__dirname, "../../.env") });
const mongoose = require("mongoose");
const Permission = require("../models/permission.model");
const { ROLE } = require("../utils/constants");
const logger = require("../utils/logger");

const ENQUIRY_PERMISSIONS = [
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry-config", action: "READ" },
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry-config", action: "UPDATE" },
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry", action: "READ" },
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry", action: "UPDATE" },
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry", action: "DELETE" },
  { role: ROLE.COLLEGE_ADMIN, resource: "enquiry", action: "MANAGE" },
  { role: ROLE.ADMISSION_OFFICER, resource: "enquiry-config", action: "READ" },
  { role: ROLE.ADMISSION_OFFICER, resource: "enquiry", action: "READ" },
  { role: ROLE.ADMISSION_OFFICER, resource: "enquiry", action: "UPDATE" },
  { role: ROLE.ADMISSION_OFFICER, resource: "enquiry", action: "DELETE" },
  { role: ROLE.ADMISSION_OFFICER, resource: "enquiry", action: "MANAGE" },
  { role: ROLE.PRINCIPAL, resource: "enquiry-config", action: "READ" },
  { role: ROLE.PRINCIPAL, resource: "enquiry", action: "READ" },
];

/**
 * Idempotently upsert enquiry-config and enquiry permissions across all roles.
 * Safe to run repeatedly against existing databases.
 */
async function upsertEnquiryPermissions() {
  let inserted = 0;
  for (const perm of ENQUIRY_PERMISSIONS) {
    const res = await Permission.updateOne(
      {
        role: perm.role,
        resource: perm.resource,
        action: perm.action,
        college_id: null,
      },
      {
        $setOnInsert: {
          role: perm.role,
          resource: perm.resource,
          action: perm.action,
          college_id: null,
          isActive: true,
        },
      },
      { upsert: true }
    );
    if (res.upsertedCount > 0) {
      inserted += res.upsertedCount;
    }
  }
  return { totalDefined: ENQUIRY_PERMISSIONS.length, inserted };
}

async function run() {
  const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!mongoUri) {
    logger.logError("MONGO_URI or MONGODB_URI is not set in environment.");
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri);
    const result = await upsertEnquiryPermissions();
    logger.logInfo("Enquiry permissions migration complete", result);
  } catch (error) {
    logger.logError("Enquiry permissions migration failed", { error: error.message });
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  run();
}

module.exports = {
  ENQUIRY_PERMISSIONS,
  upsertEnquiryPermissions,
  run,
};
