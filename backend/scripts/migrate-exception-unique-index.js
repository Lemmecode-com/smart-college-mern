/**
 * Manual Migration Script: TimetableException Unique Index (v1 -> v2)
 *
 * Replaces legacy unique partial index:
 *   idx_exception_unique_pending_approved
 *   { college_id: 1, timetable_id: 1, slot_id: 1, exceptionDate: 1, type: 1 }
 *
 * With:
 *   idx_exception_unique_pending_approved_v2
 *   { college_id: 1, timetable_id: 1, slot_id: 1, exceptionDate: 1, type: 1, "extraSlot.startTime": 1 }
 *
 * Safety guarantees:
 * - Checks for conflicting data before creating the target index
 * - Idempotent: if v2 already exists and is valid, does not recreate it
 * - Verifies v2 exists and is valid BEFORE ever dropping the legacy index
 * - Never modifies or deletes any existing exception records
 * - Rollback (--rollback) stops safely if multiple EXTRA rows violate the legacy index
 *
 * Usage:
 *   node scripts/migrate-exception-unique-index.js --dry-run
 *   node scripts/migrate-exception-unique-index.js
 *   node scripts/migrate-exception-unique-index.js --rollback --dry-run
 *   node scripts/migrate-exception-unique-index.js --rollback
 */

const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const COLLECTION_NAME = "timetableexceptions";
const OLD_INDEX_NAME = "idx_exception_unique_pending_approved";
const V2_INDEX_NAME = "idx_exception_unique_pending_approved_v2";

const OLD_INDEX_KEY = {
  college_id: 1,
  timetable_id: 1,
  slot_id: 1,
  exceptionDate: 1,
  type: 1,
};

const V2_INDEX_KEY = {
  college_id: 1,
  timetable_id: 1,
  slot_id: 1,
  exceptionDate: 1,
  type: 1,
  "extraSlot.startTime": 1,
};

const PARTIAL_FILTER = {
  status: { $in: ["PENDING", "APPROVED"] },
  isActive: true,
};

function isSameKey(key1, key2) {
  if (!key1 || !key2) return false;
  const k1 = Object.keys(key1);
  const k2 = Object.keys(key2);
  if (k1.length !== k2.length) return false;
  return k1.every((k, idx) => k === k2[idx] && key1[k] === key2[k]);
}

function isSamePartialFilter(pfe) {
  if (!pfe || pfe.isActive !== true) return false;
  const statuses = pfe.status?.$in;
  return (
    Array.isArray(statuses) &&
    statuses.length === 2 &&
    statuses.includes("PENDING") &&
    statuses.includes("APPROVED")
  );
}

function isValidIndex(idx, expectedName, expectedKey) {
  return Boolean(
    idx &&
      idx.name === expectedName &&
      idx.unique === true &&
      isSameKey(idx.key, expectedKey) &&
      isSamePartialFilter(idx.partialFilterExpression),
  );
}

async function findConflictingDocs(col, { includeExtraStartTime }) {
  const groupId = {
    college_id: "$college_id",
    timetable_id: "$timetable_id",
    slot_id: "$slot_id",
    exceptionDate: "$exceptionDate",
    type: "$type",
  };
  if (includeExtraStartTime) {
    groupId.startTime = "$extraSlot.startTime";
  }

  return col
    .aggregate([
      {
        $match: {
          status: { $in: ["PENDING", "APPROVED"] },
          isActive: true,
        },
      },
      {
        $group: {
          _id: groupId,
          count: { $sum: 1 },
          ids: { $push: "$_id" },
        },
      },
      {
        $match: {
          count: { $gt: 1 },
        },
      },
    ])
    .toArray();
}

function formatConflictDetails(conflicts) {
  return conflicts
    .slice(0, 10)
    .map(
      (c, i) =>
        `  ${i + 1}. type=${c._id.type}, date=${c._id.exceptionDate}, count=${c.count}, ids=[${c.ids.join(", ")}]`,
    )
    .join("\n");
}

async function migrateForward(col, { dryRun }) {
  const initialIndexes = await col.indexes();
  const existingV2 = initialIndexes.find((idx) => idx.name === V2_INDEX_NAME);
  const existingOld = initialIndexes.find((idx) => idx.name === OLD_INDEX_NAME);

  if (existingV2 && !isValidIndex(existingV2, V2_INDEX_NAME, V2_INDEX_KEY)) {
    throw new Error(
      `Existing index "${V2_INDEX_NAME}" has unexpected definition: ${JSON.stringify(existingV2)}. Stopping safely without dropping "${OLD_INDEX_NAME}".`,
    );
  }

  const conflicts = await findConflictingDocs(col, {
    includeExtraStartTime: true,
  });

  if (conflicts.length > 0 && !existingV2) {
    throw new Error(
      `Found ${conflicts.length} conflicting active exception group(s) that violate ${V2_INDEX_NAME}. No indexes modified and no records changed:\n${formatConflictDetails(conflicts)}`,
    );
  }

  if (existingV2) {
    console.log(`[SKIP] ${V2_INDEX_NAME} already exists and is valid.`);
  } else if (dryRun) {
    console.log(
      `[DRY RUN] Would create index ${V2_INDEX_NAME} with keys ${JSON.stringify(V2_INDEX_KEY)}`,
    );
  } else {
    console.log(`[CREATE] Creating ${V2_INDEX_NAME}...`);
    await col.createIndex(V2_INDEX_KEY, {
      name: V2_INDEX_NAME,
      unique: true,
      background: true,
      partialFilterExpression: PARTIAL_FILTER,
    });
  }

  // Verify v2 exists and is valid before ever dropping the old index
  if (!dryRun) {
    const afterCreateIndexes = await col.indexes();
    const verifiedV2 = afterCreateIndexes.find((idx) =>
      isValidIndex(idx, V2_INDEX_NAME, V2_INDEX_KEY),
    );
    if (!verifiedV2) {
      throw new Error(
        `Verification failed: ${V2_INDEX_NAME} not found or invalid after creation. Aborting without dropping ${OLD_INDEX_NAME}.`,
      );
    }
    console.log(`[VERIFY] Confirmed ${V2_INDEX_NAME} exists and is valid.`);
  } else if (!existingV2) {
    console.log(
      `[DRY RUN] Would verify ${V2_INDEX_NAME} exists before dropping ${OLD_INDEX_NAME}.`,
    );
  }

  if (!existingOld) {
    console.log(`[SKIP] Legacy index ${OLD_INDEX_NAME} is already absent.`);
  } else if (dryRun) {
    console.log(
      `[DRY RUN] Would drop legacy index ${OLD_INDEX_NAME} after ${V2_INDEX_NAME} verification.`,
    );
  } else {
    console.log(`[DROP] Dropping legacy index ${OLD_INDEX_NAME}...`);
    await col.dropIndex(OLD_INDEX_NAME);
    console.log(`[DONE] Dropped ${OLD_INDEX_NAME}.`);
  }

  return {
    status: "forward_complete",
    v2Existed: Boolean(existingV2),
    oldExisted: Boolean(existingOld),
    conflictCount: conflicts.length,
    dryRun,
  };
}

async function migrateRollback(col, { dryRun }) {
  const conflicts = await findConflictingDocs(col, {
    includeExtraStartTime: false,
  });

  if (conflicts.length > 0) {
    throw new Error(
      `Rollback stopped safely: ${conflicts.length} active exception group(s) (such as multiple EXTRA classes on the same date) would violate ${OLD_INDEX_NAME}. No indexes or records were modified:\n${formatConflictDetails(conflicts)}`,
    );
  }

  const initialIndexes = await col.indexes();
  const existingOld = initialIndexes.find((idx) => idx.name === OLD_INDEX_NAME);
  const existingV2 = initialIndexes.find((idx) => idx.name === V2_INDEX_NAME);

  if (existingOld && !isValidIndex(existingOld, OLD_INDEX_NAME, OLD_INDEX_KEY)) {
    throw new Error(
      `Existing index "${OLD_INDEX_NAME}" has unexpected definition: ${JSON.stringify(existingOld)}. Stopping rollback safely.`,
    );
  }

  if (existingOld) {
    console.log(`[SKIP] ${OLD_INDEX_NAME} already exists and is valid.`);
  } else if (dryRun) {
    console.log(
      `[DRY RUN] Would recreate ${OLD_INDEX_NAME} with keys ${JSON.stringify(OLD_INDEX_KEY)}.`,
    );
  } else {
    console.log(`[CREATE] Recreating ${OLD_INDEX_NAME}...`);
    await col.createIndex(OLD_INDEX_KEY, {
      name: OLD_INDEX_NAME,
      unique: true,
      background: true,
      partialFilterExpression: PARTIAL_FILTER,
    });
  }

  if (!dryRun) {
    const afterCreateIndexes = await col.indexes();
    const verifiedOld = afterCreateIndexes.find((idx) =>
      isValidIndex(idx, OLD_INDEX_NAME, OLD_INDEX_KEY),
    );
    if (!verifiedOld) {
      throw new Error(
        `Rollback verification failed: ${OLD_INDEX_NAME} not found or invalid. Aborting without dropping ${V2_INDEX_NAME}.`,
      );
    }
    console.log(`[VERIFY] Confirmed ${OLD_INDEX_NAME} exists and is valid.`);
  }

  if (!existingV2) {
    console.log(`[SKIP] ${V2_INDEX_NAME} is already absent.`);
  } else if (dryRun) {
    console.log(
      `[DRY RUN] Would drop ${V2_INDEX_NAME} after verifying ${OLD_INDEX_NAME}.`,
    );
  } else {
    console.log(`[DROP] Dropping ${V2_INDEX_NAME}...`);
    await col.dropIndex(V2_INDEX_NAME);
    console.log(`[DONE] Dropped ${V2_INDEX_NAME}.`);
  }

  return {
    status: "rollback_complete",
    oldExisted: Boolean(existingOld),
    v2Existed: Boolean(existingV2),
    conflictCount: 0,
    dryRun,
  };
}

async function runMigration() {
  const dryRun = process.argv.includes("--dry-run");
  const rollback = process.argv.includes("--rollback");

  console.log(
    `\n=== TIMETABLE EXCEPTION INDEX MIGRATION ${rollback ? "(ROLLBACK) " : ""}${dryRun ? "(DRY RUN)" : ""} ===\n`,
  );

  const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGO_URI (or MONGODB_URI) environment variable is missing.");
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });
  try {
    const col = mongoose.connection.db.collection(COLLECTION_NAME);
    if (rollback) {
      await migrateRollback(col, { dryRun });
    } else {
      await migrateForward(col, { dryRun });
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runMigration()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error(`\n❌ ${err.message}\n`);
      process.exit(1);
    });
}

module.exports = {
  COLLECTION_NAME,
  OLD_INDEX_NAME,
  V2_INDEX_NAME,
  OLD_INDEX_KEY,
  V2_INDEX_KEY,
  PARTIAL_FILTER,
  isValidIndex,
  findConflictingDocs,
  migrateForward,
  migrateRollback,
  runMigration,
};
