/**
 * READ-ONLY inspection script — does NOT modify any data or indexes.
 *
 * Reports:
 *   a) Users whose stored email is not already trimmed and lowercase
 *      (and any collisions under the non-destructive normalizeEmail policy).
 *   b) Groups of users whose emails would collide under the OLD
 *      express-validator Gmail normalization (dots/plus-tags removed and
 *      googlemail.com rewritten to gmail.com).
 *
 * Usage:
 *   node scripts/checkEmailCollisions.js [envFilePath]
 */

const path = require("path");
const normalizeEmail = require("../src/utils/normalizeEmail");

/**
 * Simulates legacy express-validator `.normalizeEmail()` Gmail canonicalization
 * for collision inspection only (never used for auth/storage).
 *
 * @param {string} email
 * @returns {string}
 */
function legacyGmailKey(email) {
  const normalized = normalizeEmail(email);
  const atIdx = normalized.lastIndexOf("@");
  if (atIdx === -1) return normalized;

  const local = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);

  if (domain === "gmail.com" || domain === "googlemail.com") {
    const withoutPlus = local.split("+")[0];
    const withoutDots = withoutPlus.replace(/\./g, "");
    return `${withoutDots}@gmail.com`;
  }

  return normalized;
}

/**
 * Analyze user email records in memory (pure, read-only).
 *
 * @param {Array<{ _id: *, email?: string, role?: string, name?: string }>} users
 */
function analyzeEmailRecords(users) {
  const nonNormalized = [];
  const byPolicyKey = new Map();
  const byLegacyGmailKey = new Map();

  for (const user of users || []) {
    const rawEmail = user?.email ?? "";
    const policyEmail = normalizeEmail(rawEmail);

    if (typeof rawEmail !== "string" || rawEmail !== policyEmail) {
      nonNormalized.push({
        id: String(user._id),
        role: user.role || null,
        storedEmail: rawEmail,
        normalizedEmail: policyEmail,
      });
    }

    if (!byPolicyKey.has(policyEmail)) byPolicyKey.set(policyEmail, []);
    byPolicyKey.get(policyEmail).push({
      id: String(user._id),
      role: user.role || null,
      email: rawEmail,
    });

    const gmailKey = legacyGmailKey(rawEmail);
    if (!byLegacyGmailKey.has(gmailKey)) byLegacyGmailKey.set(gmailKey, []);
    byLegacyGmailKey.get(gmailKey).push({
      id: String(user._id),
      role: user.role || null,
      email: rawEmail,
    });
  }

  const policyCollisions = [];
  for (const [key, group] of byPolicyKey.entries()) {
    if (group.length > 1) {
      policyCollisions.push({ normalizedEmail: key, users: group });
    }
  }

  const legacyGmailCollisions = [];
  for (const [key, group] of byLegacyGmailKey.entries()) {
    if (group.length > 1) {
      legacyGmailCollisions.push({ legacyGmailKey: key, users: group });
    }
  }

  return {
    totalUsers: (users || []).length,
    nonNormalized,
    policyCollisions,
    legacyGmailCollisions,
  };
}

async function run() {
  const envFile = process.argv[2] || path.resolve(__dirname, "../.env");
  require("dotenv").config({ path: envFile });

  const mongoose = require("mongoose");
  const User = require("../src/models/user.model");

  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI is not set. Provide an env file path or set MONGO_URI.");
    process.exit(1);
  }

  try {
    await mongoose.connect(uri);
    console.log("Connected to MongoDB (read-only inspection).");

    const users = await User.find({})
      .select("_id email role name")
      .lean();

    const report = analyzeEmailRecords(users);

    console.log(`\nTotal users scanned: ${report.totalUsers}`);
    console.log(`\n[A] Users with non-trimmed or non-lowercase email: ${report.nonNormalized.length}`);
    for (const item of report.nonNormalized) {
      console.log(`  - id=${item.id} role=${item.role} stored="${item.storedEmail}" -> normalized="${item.normalizedEmail}"`);
    }

    console.log(`\n[A2] Collisions under trim+lowercase policy: ${report.policyCollisions.length}`);
    for (const col of report.policyCollisions) {
      console.log(`  - key="${col.normalizedEmail}": ${col.users.map((u) => `${u.id}(${u.email})`).join(", ")}`);
    }

    console.log(`\n[B] Groups that would collide under OLD Gmail normalization: ${report.legacyGmailCollisions.length}`);
    for (const col of report.legacyGmailCollisions) {
      console.log(`  - legacyKey="${col.legacyGmailKey}": ${col.users.map((u) => `${u.id}(${u.email})`).join(", ")}`);
    }

    if (report.nonNormalized.length > 0) {
      console.log("\nNote: Non-lowercase/untrimmed emails exist; a separate data migration would be needed before relying purely on exact lowercase matches.");
    }
  } finally {
    await mongoose.disconnect();
    console.log("\nDisconnected (no modifications were made).");
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error("Inspection failed:", err.message);
    process.exit(1);
  });
}

module.exports = {
  legacyGmailKey,
  analyzeEmailRecords,
};
