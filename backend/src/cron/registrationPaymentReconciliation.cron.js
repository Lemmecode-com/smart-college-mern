const cron = require("node-cron");
const crypto = require("crypto");
const mongoose = require("mongoose");
const RegistrationPayment = require("../models/registrationPayment.model");
const logger = require("../utils/logger");
const { REGISTRATION_PAYMENT_STATUS } = require("../utils/constants");
const {
  probeGatewayAndReconcileIfPaid,
  buildTransactionEvent,
} = require("../services/registrationPayment.service");

const REGISTRATION_CRON_SCHEDULE = "*/10 * * * *";
const DEFAULT_STALE_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_ESCALATION_THRESHOLD_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_BATCH_LIMIT = 50;
const DEFAULT_GATEWAY_TIMEOUT_MS = 10 * 1000; // 10 seconds
const DEFAULT_LOCK_LEASE_MS = 8 * 60 * 1000; // 8 minutes distributed lease
const LOCK_DOC_ID = "registration_payment_reconciliation";

const lockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    ownerId: { type: String, required: true },
    lockedUntil: { type: Date, required: true },
  },
  { collection: "registration_cron_locks", versionKey: false },
);

const RegistrationCronLock =
  mongoose.models.RegistrationCronLock ||
  mongoose.model("RegistrationCronLock", lockSchema);

let inProcessRunning = false;

function withTimeout(promise, timeoutMs, timeoutMessage) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(timeoutMessage);
      err.code = "GATEWAY_TIMEOUT";
      reject(err);
    }, timeoutMs);
    if (typeof timerId.unref === "function") timerId.unref();
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId) clearTimeout(timerId);
  });
}

async function acquireDistributedLock(ownerId, leaseMs = DEFAULT_LOCK_LEASE_MS) {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + leaseMs);
  try {
    const acquired = await RegistrationCronLock.findOneAndUpdate(
      {
        _id: LOCK_DOC_ID,
        $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
      },
      { $set: { ownerId, lockedUntil } },
      { upsert: true, new: true },
    );
    return Boolean(acquired && acquired.ownerId === ownerId);
  } catch (err) {
    // E11000 means another instance inserted an unexpired lock concurrently
    if (err.code === 11000) return false;
    throw err;
  }
}

async function releaseDistributedLock(ownerId) {
  try {
    await RegistrationCronLock.deleteOne({ _id: LOCK_DOC_ID, ownerId });
  } catch (err) {
    logger.logWarning("[RegistrationCron] Failed releasing distributed lock", {
      ownerId,
      error: err.message,
    });
  }
}

/**
 * Isolated Layer-2 Recovery Cron for RegistrationPayment only (#608):
 * - Runs every 10 minutes
 * - Scans INITIATED / PROCESSING payments older than 15 minutes
 * - Protected against overlapping runs via in-process guard + distributed Mongo lease
 * - Enforces batch limit, per-gateway call timeout, and per-record error isolation
 */
async function reconcilePendingRegistrationPayments({
  olderThanMs = DEFAULT_STALE_THRESHOLD_MS,
  escalationThresholdMs = DEFAULT_ESCALATION_THRESHOLD_MS,
  batchLimit = DEFAULT_BATCH_LIMIT,
  timeoutMs = DEFAULT_GATEWAY_TIMEOUT_MS,
  leaseMs = DEFAULT_LOCK_LEASE_MS,
} = {}) {
  const runId = `reg-recon-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const startedAt = Date.now();

  if (inProcessRunning) {
    logger.logWarning("[RegistrationCron] Skipping overlapping in-process run", {
      runId,
    });
    return {
      skipped: true,
      reason: "OVERLAP_IN_PROCESS",
      checked: 0,
      settled: 0,
      escalated: 0,
      failed: 0,
    };
  }

  inProcessRunning = true;
  let distributedAcquired = false;

  try {
    distributedAcquired = await acquireDistributedLock(runId, leaseMs);
    if (!distributedAcquired) {
      logger.logWarning("[RegistrationCron] Skipping run - distributed lock held", {
        runId,
      });
      return {
        skipped: true,
        reason: "OVERLAP_DISTRIBUTED_LOCK",
        checked: 0,
        settled: 0,
        escalated: 0,
        failed: 0,
      };
    }

    const now = new Date();
    const staleCutoff = new Date(now.getTime() - olderThanMs);
    const escalationCutoff = new Date(now.getTime() - escalationThresholdMs);

    // Expire truly abandoned INITIATED registrations past token + attempt expiry
    await RegistrationPayment.updateMany(
      {
        status: REGISTRATION_PAYMENT_STATUS.INITIATED,
        paymentTokenExpiresAt: { $lte: now },
        $or: [
          { activeAttemptExpiresAt: null },
          { activeAttemptExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          status: REGISTRATION_PAYMENT_STATUS.EXPIRED,
          activeOrderId: null,
          activeSessionId: null,
          activeAttemptExpiresAt: null,
          activeCheckoutUrl: null,
        },
      },
    );

    const candidates = await RegistrationPayment.find({
      status: {
        $in: [
          REGISTRATION_PAYMENT_STATUS.INITIATED,
          REGISTRATION_PAYMENT_STATUS.PROCESSING,
        ],
      },
      reconciliationStatus: { $nin: ["RECONCILED", "REQUIRES_ACTION"] },
      $or: [
        { "attempts.0": { $exists: true } },
        { activeOrderId: { $ne: null } },
        { razorpayOrderId: { $ne: null } },
        { activeSessionId: { $ne: null } },
        { stripeSessionId: { $ne: null } },
      ],
      updatedAt: { $lte: staleCutoff },
    })
      .sort({ updatedAt: 1 })
      .limit(batchLimit);

    logger.logInfo("[RegistrationCron] Reconciliation scan started", {
      runId,
      candidateCount: candidates.length,
      batchLimit,
      staleCutoff: staleCutoff.toISOString(),
    });

    let settledCount = 0;
    let escalatedCount = 0;
    let failedCount = 0;

    for (const payment of candidates) {
      try {
        const probe = await withTimeout(
          probeGatewayAndReconcileIfPaid(payment, {
            source: "CRON",
            throwOnGatewayError: true,
          }),
          timeoutMs,
          `Gateway probe timed out after ${timeoutMs}ms for payment ${payment._id}`,
        );

        if (probe?.settled) {
          settledCount++;
          continue;
        }

        const fresh =
          probe?.payment || (await RegistrationPayment.findById(payment._id));
        if (!fresh) continue;

        const latestAttempt =
          fresh.attempts && fresh.attempts.length > 0
            ? fresh.attempts[fresh.attempts.length - 1]
            : null;
        const refDate =
          latestAttempt?.initiatedAt || fresh.updatedAt || fresh.createdAt;

        if (
          refDate &&
          new Date(refDate) <= escalationCutoff &&
          [
            REGISTRATION_PAYMENT_STATUS.INITIATED,
            REGISTRATION_PAYMENT_STATUS.PROCESSING,
          ].includes(fresh.status)
        ) {
          const alreadyEscalated =
            fresh.reconciliationStatus === "REQUIRES_ACTION";
          fresh.reconciliationStatus = "REQUIRES_ACTION";
          fresh.reconciliationFlag =
            "Pending gateway confirmation for >1 hour after payment attempt";
          fresh.reconciliationCheckedAt = new Date();
          if (!alreadyEscalated) {
            fresh.events.push(
              buildTransactionEvent({
                eventType: "CRON_ESCALATED_REQUIRES_ACTION",
                source: "CRON",
                previousStatus: fresh.status,
                newStatus: fresh.status,
                gateway: fresh.paymentGateway,
                notes:
                  "Escalated for manual Finance reconciliation (>1 hour pending)",
              }),
            );
            escalatedCount++;
          }
          await fresh.save();
        }
      } catch (err) {
        failedCount++;
        logger.logError("[RegistrationCron] Failed processing payment record", {
          runId,
          paymentId: payment._id,
          error: err.message,
          code: err.code || null,
        });
      }
    }

    const durationMs = Date.now() - startedAt;
    logger.logInfo("[RegistrationCron] Reconciliation scan finished", {
      runId,
      checked: candidates.length,
      settled: settledCount,
      escalated: escalatedCount,
      failed: failedCount,
      durationMs,
    });

    return {
      skipped: false,
      checked: candidates.length,
      settled: settledCount,
      escalated: escalatedCount,
      failed: failedCount,
      durationMs,
    };
  } finally {
    if (distributedAcquired) {
      await releaseDistributedLock(runId);
    }
    inProcessRunning = false;
  }
}

let scheduledTask = null;
function startRegistrationReconciliationCron() {
  if (scheduledTask) return scheduledTask;
  scheduledTask = cron.schedule(REGISTRATION_CRON_SCHEDULE, async () => {
    try {
      await reconcilePendingRegistrationPayments();
    } catch (error) {
      logger.logError("[RegistrationCron] Scheduled run error", {
        error: error.message,
      });
    }
  });
  logger.logInfo(
    `[RegistrationCron] Scheduled registration fee reconciliation (${REGISTRATION_CRON_SCHEDULE})`,
  );
  return scheduledTask;
}

if (process.env.NODE_ENV !== "test") {
  startRegistrationReconciliationCron();
}

module.exports = {
  REGISTRATION_CRON_SCHEDULE,
  RegistrationCronLock,
  reconcilePendingRegistrationPayments,
  startRegistrationReconciliationCron,
};
