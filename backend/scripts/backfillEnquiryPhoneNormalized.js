/**
 * Idempotent backfill script for `phoneNormalized` on existing CollegeEnquiry
 * documents. Does NOT modify original `phone` values or any other fields.
 *
 * Usage:
 *   node scripts/backfillEnquiryPhoneNormalized.js [envFilePath] [--dry-run]
 */

const path = require("path");
const normalizePhone = require("../src/utils/normalizePhone");

const BATCH_SIZE = 500;

/**
 * Computes idempotent bulk update operations for a batch of enquiry docs.
 *
 * @param {Array<{ _id: *, phone?: string, phoneNormalized?: string }>} docs
 */
function buildBackfillOperations(docs) {
  const ops = [];
  for (const doc of docs || []) {
    const computed = normalizePhone(doc.phone);
    const current = typeof doc.phoneNormalized === "string" ? doc.phoneNormalized : "";
    if (current !== computed) {
      ops.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { phoneNormalized: computed } },
        },
      });
    }
  }
  return ops;
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const envArg = args.find((a) => !a.startsWith("--"));
  const envFile = envArg || path.resolve(__dirname, "../.env");

  require("dotenv").config({ path: envFile });

  const mongoose = require("mongoose");
  const CollegeEnquiry = require("../src/models/collegeEnquiry.model");

  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI is not set. Provide an env file path or set MONGO_URI.");
    process.exit(1);
  }

  let scanned = 0;
  let pendingUpdates = 0;
  let modifiedCount = 0;

  try {
    await mongoose.connect(uri);
    console.log(`Connected to MongoDB (${dryRun ? "DRY RUN" : "APPLY"} mode).`);

    let batch = [];
    const cursor = CollegeEnquiry.find({})
      .select("_id phone phoneNormalized")
      .lean()
      .cursor({ batchSize: BATCH_SIZE });

    for await (const doc of cursor) {
      scanned += 1;
      batch.push(doc);

      if (batch.length >= BATCH_SIZE) {
        const ops = buildBackfillOperations(batch);
        pendingUpdates += ops.length;
        if (!dryRun && ops.length > 0) {
          const res = await CollegeEnquiry.bulkWrite(ops, { ordered: false });
          modifiedCount += res.modifiedCount || 0;
        }
        batch = [];
      }
    }

    if (batch.length > 0) {
      const ops = buildBackfillOperations(batch);
      pendingUpdates += ops.length;
      if (!dryRun && ops.length > 0) {
        const res = await CollegeEnquiry.bulkWrite(ops, { ordered: false });
        modifiedCount += res.modifiedCount || 0;
      }
    }

    console.log(`Scanned enquiries: ${scanned}`);
    console.log(`Documents needing phoneNormalized update: ${pendingUpdates}`);
    if (dryRun) {
      console.log("Dry run complete — no database writes performed.");
    } else {
      console.log(`Modified documents: ${modifiedCount}`);
    }
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected.");
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error("Backfill failed:", err.message);
    process.exit(1);
  });
}

module.exports = {
  buildBackfillOperations,
};
