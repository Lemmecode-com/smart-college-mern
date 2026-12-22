const Stripe = require("stripe");
const StudentFee = require("../models/studentFee.model");
const Student = require("../models/student.model");
const College = require("../models/college.model");
const RegistrationPayment = require("../models/registrationPayment.model");
const CollegePaymentConfig = require("../models/collegePaymentConfig.model");
const { sendPaymentReceiptEmail } = require("../services/email.service");
const { REGISTRATION_PAYMENT_STATUS } = require("../utils/constants");
const {
  settleRegistrationPaymentSuccess,
  updateNonSettledPaymentState,
  processRegistrationRefund,
  processRegistrationDispute,
} = require("../services/registrationPayment.service");
const { decryptStripeKey } = require("../utils/encryption.util");
const logger = require("../utils/logger");

const extractStripeId = (val) =>
  typeof val === "string" ? val : val?.id || null;

async function resolveRegistrationPaymentFromStripeObject(obj, collegeId) {
  if (!obj) return null;
  const meta = obj.metadata || {};

  if (meta.registrationPaymentId) {
    const byId = await RegistrationPayment.findOne({
      _id: meta.registrationPaymentId,
      ...(collegeId ? { college_id: collegeId } : {}),
    });
    if (byId) return byId;
  }

  const piId =
    extractStripeId(obj.payment_intent) ||
    (String(obj.id || "").startsWith("pi_") ? obj.id : null);
  const sessId = String(obj.id || "").startsWith("cs_") ? obj.id : null;

  const orClauses = [];
  if (sessId) {
    orClauses.push(
      { activeSessionId: sessId },
      { stripeSessionId: sessId },
      { "attempts.sessionId": sessId },
    );
  }
  if (piId) {
    orClauses.push({ stripePaymentIntentId: piId }, { transactionId: piId });
  }

  if (orClauses.length === 0) return null;
  return RegistrationPayment.findOne({
    ...(collegeId ? { college_id: collegeId } : {}),
    $or: orClauses,
  });
}

/**
 * Get Stripe instance and webhook secret for a specific college
 * @param {string} collegeId - The college ID
 * @returns {Promise<{stripe: Stripe, webhookSecret: string}>}
 */
async function getCollegeStripeWebhookConfig(collegeId) {
  const config = await CollegePaymentConfig.findOne({
    collegeId,
    gatewayCode: "stripe",
    isActive: true,
  });

  if (!config) {
    throw new Error(`Stripe config not found for college ${collegeId}`);
  }

  // Decrypt secrets
  const secretKey = decryptStripeKey(config.credentials.keySecret);
  const webhookSecret = config.credentials.webhookSecret
    ? decryptStripeKey(config.credentials.webhookSecret)
    : null;

  const stripe = new Stripe(secretKey, {
    apiVersion: "2023-10-16",
  });

  return {
    stripe,
    webhookSecret,
    config,
  };
}

/**
 * Multi-tenant Stripe Webhook Handler
 */
exports.handleStripeWebhook = async (req, res) => {
  const sig = req.headers["stripe-signature"];
  let event;
  let collegeId = null;

  logger.logInfo("Webhook received", {
    hasSignature: !!sig,
    ip: req.ip,
  });

  // Handle raw body from express.raw() middleware
  let rawBody;
  if (Buffer.isBuffer(req.body)) {
    rawBody = req.body;
    try {
      req.body = JSON.parse(rawBody.toString("utf8"));
    } catch (parseError) {
      logger.logError("Failed to parse webhook body", {
        error: parseError.message,
        ip: req.ip,
      });
      return res.status(400).send("Invalid JSON body");
    }
  } else {
    rawBody = Buffer.from(
      typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}),
    );
  }

  try {
    // First, extract college ID from payload metadata or linked RegistrationPayment / Student / StudentFee
    const payloadObj = req.body?.data?.object;
    const payloadMeta = payloadObj?.metadata || {};

    collegeId = payloadMeta.collegeId || null;

    if (!collegeId && payloadMeta.registrationPaymentId) {
      const rp = await RegistrationPayment.findById(
        payloadMeta.registrationPaymentId,
      ).select("college_id");
      if (rp) collegeId = rp.college_id?.toString();
    }

    if (!collegeId && payloadObj) {
      const rp = await resolveRegistrationPaymentFromStripeObject(payloadObj, null);
      if (rp) collegeId = rp.college_id?.toString();
    }

    if (!collegeId && payloadMeta.studentId) {
      const student = await Student.findById(payloadMeta.studentId).select("college_id");
      if (student) {
        collegeId = student.college_id?.toString();
      }
    }

    if (!collegeId && payloadObj?.payment_intent) {
      const feeByTx = await StudentFee.findOne({
        "installments.transactionId": payloadObj.payment_intent,
      }).select("college_id");
      if (feeByTx) collegeId = feeByTx.college_id?.toString();
    }

    // ✅ Step 1: Validate college ID is present (multi-tenant requirement)
    if (!collegeId) {
      logger.logError("Webhook rejected - cannot determine college ID", {
        eventType: req.body?.type,
        ip: req.ip,
      });
      return res
        .status(400)
        .send(
          "Missing college ID in webhook payload. Each college must configure their own Stripe webhook.",
        );
    }

    // ✅ Step 2: Get college-specific Stripe config
    const { stripe, webhookSecret } =
      await getCollegeStripeWebhookConfig(collegeId);

    // ✅ Step 3: Validate webhook secret is configured
    if (!webhookSecret) {
      logger.logError("Webhook secret not configured for college", {
        collegeId,
      });
      return res
        .status(400)
        .send(
          "Webhook secret not configured for this college. Please configure webhook secret in college admin dashboard.",
        );
    }

    // ✅ Step 4: Verify webhook signature using college-specific secret
    try {
      event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
      logger.logInfo("Webhook signature verified (college-specific)", {
        collegeId,
        eventType: event.type,
      });
    } catch (err) {
      logger.logError("Webhook signature verification failed", {
        error: err.message,
        collegeId,
      });
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // ✅ Step 2: Handle the event
    logger.logInfo(`Event received: ${event.type}`);

    switch (event.type) {
      /* ========================================
         CHECKOUT SESSION COMPLETED
         Student completed payment on Stripe
      ======================================== */
      case "checkout.session.completed": {
        logger.logInfo("Processing checkout.session.completed", {
          sessionId: event.data.object?.id,
          studentId: event.data.object?.metadata?.studentId,
        });

        const session = event.data.object;
        const { studentId, installmentName, paymentPurpose } = session.metadata || {};

        const regPayment =
          paymentPurpose === "REGISTRATION_FEE" ||
          Boolean(session.metadata?.registrationPaymentId)
            ? await resolveRegistrationPaymentFromStripeObject(session, collegeId)
            : !installmentName
              ? await resolveRegistrationPaymentFromStripeObject(session, collegeId)
              : null;

        if (regPayment) {
          const stripePiId = extractStripeId(session.payment_intent);
          if (session.payment_status !== "paid") {
            // Session completed but payment not yet paid (e.g. async method still processing)
            // Do not settle; the async_payment_succeeded webhook will handle it
            logger.logWarning("checkout.session.completed: payment_status is not 'paid', skipping settlement", {
              sessionId: session.id,
              paymentStatus: session.payment_status,
              paymentId: regPayment._id,
            });
            break;
          }
          try {
            await settleRegistrationPaymentSuccess({
              paymentId: regPayment._id,
              collegeId,
              gateway: "STRIPE",
              stripeSessionId: session.id,
              stripePaymentIntentId: stripePiId,
              transactionId: stripePiId || session.id,
              paidAmount: session.amount_total
                ? session.amount_total / 100
                : regPayment.amount,
              currency: (
                session.currency ||
                regPayment.currency ||
                "INR"
              ).toUpperCase(),
              webhookEventId: event.id,
              source: "WEBHOOK",
            });
          } catch (regErr) {
            if (
              ["PAYMENT_DISPUTED_LOCKED", "PAYMENT_STATE_CONFLICT", "PAYMENT_TERMINAL_OR_DISPUTED"].includes(
                regErr.code,
              )
            ) {
              logger.logWarning("checkout.session.completed ignored due to terminal/disputed state", {
                paymentId: regPayment._id,
                code: regErr.code,
                stripeSessionId: session.id,
                stripePaymentIntentId: stripePiId,
                gatewayPaymentId: stripePiId,
                amount: session.amount_total,
                currency: session.currency || null,
              });
            } else {
              throw regErr;
            }
          }
          break;
        }

        if (!studentId || !installmentName) {
          logger.logError("Missing metadata in session", {
            studentId,
            installmentName,
          });
          return res.status(400).send("Missing metadata");
        }

        // Find student fee record
        const studentFee = await StudentFee.findOne({
          student_id: studentId,
        });

        if (!studentFee) {
          logger.logError("Fee record not found for student", { studentId });
          return res.status(404).send("Fee record not found");
        }

        // Find the specific installment
        const installment = studentFee.installments.find(
          (i) => i.name === installmentName,
        );

        if (!installment) {
          logger.logError("Installment not found", { installmentName });
          return res.status(404).send("Installment not found");
        }

        // 🔒 IDEMPOTENCY: Check if already paid (DUPLICATE EVENT PROTECTION - Layer 1)
        if (installment.status === "PAID") {
          logger.logWarning(
            "⚠️ Installment already paid - checking if receipt email was sent",
            {
              studentId,
              installmentName,
              sessionId: session.id,
            },
          );

          // 📧 WEBHOOK PRIMARY: Always ensure receipt email is sent (even if already paid)
          // This handles case where confirm-payment endpoint processed first but didn't send email
          try {
            const student = await Student.findById(studentId).populate(
              "college_id",
              "name email gstin state",
            );

            if (student && !installment.receiptEmailSentAt) {
              await sendPaymentReceiptEmail({
                to: student.email,
                studentName: student.fullName,
                installment: {
                  name: installment.name,
                  amount: installment.amount,
                  baseAmount: installment.baseAmount !== undefined ? installment.baseAmount : (installment.taxBreakdown?.taxableBase || installment.amount),
                  gstAmount: installment.gstAmount !== undefined ? installment.gstAmount : (installment.taxBreakdown?.totalTax || 0),
                  taxBreakdown: installment.taxBreakdown || null,
                  paidAt: installment.paidAt,
                  transactionId: installment.transactionId,
                },
                totalFee: studentFee.totalFee,
                paidAmount: studentFee.paidAmount,
                remainingAmount: studentFee.totalFee - studentFee.paidAmount,
                collegeId: student.college_id?._id || student.college_id,
                collegeGstin: student.college_id?.gstin || null,
              });

              // Mark email as sent
              await StudentFee.updateOne(
                {
                  _id: studentFee._id,
                  "installments._id": installment._id,
                },
                {
                  $set: {
                    "installments.$.receiptEmailSentAt": new Date(),
                  },
                },
              );

              logger.logInfo("✅ Receipt email sent (already paid case)", {
                studentId,
                to: student.email,
              });
            } else if (installment.receiptEmailSentAt) {
              logger.logInfo("ℹ️ Receipt email already sent - skipping", {
                studentId,
                emailSentAt: installment.receiptEmailSentAt,
              });
            }
          } catch (emailErr) {
            logger.logWarning(
              "⚠️ Failed to send receipt email (already paid case)",
              {
                error: emailErr.message,
                studentId,
              },
            );
            // Don't fail the webhook if email fails
          }

          return res.send("Already paid (email checked)");
        }

        // 🔒 IDEMPOTENCY: Check if already paid (Layer 1 - handles case where confirm-payment already processed)
        // Note: Layer 2 (stripeSessionId check) removed - it was causing early-return before payment verification
        // The atomic update with status:PENDING check handles race conditions

        // 🔒 IDEMPOTENCY: Atomic update to prevent race conditions
        // Only update if status is still PENDING (primary idempotency guard)
        // Note: stripeSessionId was set during create-checkout-session, so $ne check is INVALID

        const webhookStartTime = Date.now();

        const webhookUpdateQuery = {
          _id: studentFee._id,
          "installments._id": installment._id,
          "installments.status": "PENDING",
        };

        const updateResult = await StudentFee.updateOne(
          webhookUpdateQuery,
          {
            $set: {
              "installments.$.status": "PAID",
              "installments.$.escalationLevel": "NONE",
              "installments.$.paidAt": new Date(),
              "installments.$.transactionId": session.payment_intent,
              "installments.$.paymentGateway": "STRIPE",
              "installments.$.stripeSessionId": session.id,
            },
          },
        );

        logger.logInfo("🔒 Atomic webhook update completed", {
          studentId,
          matchedCount: updateResult.matchedCount,
          modifiedCount: updateResult.modifiedCount,
          sessionId: session.id,
        });

        // If no documents matched, another webhook already processed this
        if (updateResult.matchedCount === 0) {
          logger.logWarning("⚠️ Webhook race condition prevented", {
            studentId,
            installmentName,
            sessionId: session.id,
          });
          return res.send("Already processed (race condition prevented)");
        }

        // 🔒 Recalculate paidAmount from all PAID installments (source of truth)
        const updatedFee = await StudentFee.findById(studentFee._id);
        updatedFee.paidAmount = updatedFee.installments
          .filter((i) => i.status === "PAID")
          .reduce((sum, i) => sum + i.amount, 0);
        await updatedFee.save();

        logger.logInfo("✅ Payment recorded atomically via webhook", {
          studentId,
          sessionId: session.id,
          paymentIntent: session.payment_intent,
          paidAmount: updatedFee.paidAmount,
          remainingAmount: updatedFee.totalFee - updatedFee.paidAmount,
        });

        // 📧 WEBHOOK PRIMARY: Send receipt email (source of truth)
        try {
          const student = await Student.findById(studentId).populate(
            "college_id",
            "name email gstin state",
          );
          if (student) {
            await sendPaymentReceiptEmail({
              to: student.email,
              studentName: student.fullName,
              installment: {
                name: installment.name,
                amount: installment.amount,
                baseAmount: installment.baseAmount !== undefined ? installment.baseAmount : (installment.taxBreakdown?.taxableBase || installment.amount),
                gstAmount: installment.gstAmount !== undefined ? installment.gstAmount : (installment.taxBreakdown?.totalTax || 0),
                taxBreakdown: installment.taxBreakdown || null,
                paidAt: new Date(),
                transactionId: session.payment_intent,
              },
              totalFee: updatedFee.totalFee,
              paidAmount: updatedFee.paidAmount,
              remainingAmount: updatedFee.totalFee - updatedFee.paidAmount,
              collegeId: student.college_id?._id || student.college_id,
              collegeGstin: student.college_id?.gstin || null,
            });

            // Mark email as sent in database (tracks that webhook sent it)
            await StudentFee.updateOne(
              { _id: studentFee._id, "installments._id": installment._id },
              { $set: { "installments.$.receiptEmailSentAt": new Date() } },
            );

            logger.logInfo("✅ Receipt email sent by webhook (primary)", {
              studentId,
              to: student.email,
            });
          }
        } catch (emailErr) {
          logger.logWarning("⚠️ Failed to send receipt email", {
            error: emailErr.message,
            studentId,
          });
          // Don't fail the webhook if email fails
        }

        break;
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object;
        const { paymentPurpose, installmentName } = session.metadata || {};
        const regPayment =
          paymentPurpose === "REGISTRATION_FEE" ||
          Boolean(session.metadata?.registrationPaymentId) ||
          !installmentName
            ? await resolveRegistrationPaymentFromStripeObject(session, collegeId)
            : null;

        if (regPayment) {
          const stripePiId = extractStripeId(session.payment_intent);
          if (session.payment_status !== "paid") {
            logger.logWarning("checkout.session.async_payment_succeeded: payment_status is not 'paid', skipping settlement", {
              sessionId: session.id,
              paymentStatus: session.payment_status,
              paymentId: regPayment._id,
            });
            break;
          }
          try {
            await settleRegistrationPaymentSuccess({
              paymentId: regPayment._id,
              collegeId,
              gateway: "STRIPE",
              stripeSessionId: session.id,
              stripePaymentIntentId: stripePiId,
              transactionId: stripePiId || session.id,
              paidAmount: session.amount_total
                ? session.amount_total / 100
                : regPayment.amount,
              currency: (
                session.currency ||
                regPayment.currency ||
                "INR"
              ).toUpperCase(),
              webhookEventId: event.id,
              source: "WEBHOOK",
            });
          } catch (regErr) {
            if (
              ["PAYMENT_DISPUTED_LOCKED", "PAYMENT_STATE_CONFLICT", "PAYMENT_TERMINAL_OR_DISPUTED"].includes(
                regErr.code,
              )
            ) {
              logger.logWarning("checkout.session.async_payment_succeeded ignored due to terminal/disputed state", {
                paymentId: regPayment._id,
                code: regErr.code,
                stripeSessionId: session.id,
                stripePaymentIntentId: stripePiId,
                amount: session.amount_total,
                currency: session.currency || null,
              });
            } else {
              throw regErr;
            }
          }
        }
        break;
      }

      case "checkout.session.async_payment_failed": {
        const session = event.data.object;
        const { paymentPurpose, installmentName } = session.metadata || {};
        const regPayment =
          paymentPurpose === "REGISTRATION_FEE" ||
          Boolean(session.metadata?.registrationPaymentId) ||
          !installmentName
            ? await resolveRegistrationPaymentFromStripeObject(session, collegeId)
            : null;

        if (regPayment) {
          await updateNonSettledPaymentState({
            paymentId: regPayment._id,
            targetStatus: REGISTRATION_PAYMENT_STATUS.FAILED,
            gateway: "STRIPE",
            sessionId: session.id,
            failureReason: "Stripe async payment failed",
            source: "WEBHOOK",
            webhookEventId: event.id,
          });
        }
        break;
      }

      /* ========================================
         PAYMENT INTENT SUCCEEDED
         Payment confirmed by Stripe
      ======================================== */
      case "payment_intent.succeeded": {
        const paymentIntent = event.data.object;
        logger.logInfo("Processing payment_intent.succeeded", {
          paymentIntentId: paymentIntent?.id,
        });

        const { paymentPurpose, installmentName } = paymentIntent?.metadata || {};
        const regPayment =
          paymentPurpose === "REGISTRATION_FEE" ||
          Boolean(paymentIntent?.metadata?.registrationPaymentId) ||
          !installmentName
            ? await resolveRegistrationPaymentFromStripeObject(
                paymentIntent,
                collegeId,
              )
            : null;

        if (regPayment) {
          try {
            const rawSmallest =
              paymentIntent.amount_received !== undefined &&
              paymentIntent.amount_received !== null
                ? paymentIntent.amount_received
                : paymentIntent.amount;
            const paidAmount =
              rawSmallest !== undefined && rawSmallest !== null
                ? rawSmallest / 100
                : regPayment.amount;
            await settleRegistrationPaymentSuccess({
              paymentId: regPayment._id,
              collegeId,
              gateway: "STRIPE",
              stripeSessionId:
                regPayment.activeSessionId || regPayment.stripeSessionId || null,
              stripePaymentIntentId: paymentIntent.id,
              transactionId: paymentIntent.id,
              paidAmount,
              currency: (
                paymentIntent.currency ||
                regPayment.currency ||
                "INR"
              ).toUpperCase(),
              webhookEventId: event.id,
              source: "WEBHOOK",
            });
          } catch (regErr) {
            if (
              ["PAYMENT_DISPUTED_LOCKED", "PAYMENT_STATE_CONFLICT", "PAYMENT_TERMINAL_OR_DISPUTED"].includes(
                regErr.code,
              )
            ) {
              logger.logWarning(
                "Registration payment_intent.succeeded ignored due to terminal/disputed state",
                {
                  paymentId: regPayment._id,
                  code: regErr.code,
                  stripePaymentIntentId: paymentIntent.id,
                  stripeSessionId:
                    regPayment.activeSessionId || regPayment.stripeSessionId || null,
                  amount: paymentIntent.amount_received ?? paymentIntent.amount ?? null,
                  currency: paymentIntent.currency || null,
                },
              );
            } else {
              throw regErr;
            }
          }
        }
        break;
      }

      /* ========================================
         PAYMENT INTENT PAYMENT FAILED
         Payment failed - Update installment status
      ======================================== */
      case "payment_intent.payment_failed": {
        logger.logError("Processing payment_intent.payment_failed", {
          paymentIntentId: event.data.object?.id,
        });

        const paymentIntent = event.data.object;
        const { studentId, installmentName, paymentPurpose } =
          paymentIntent.metadata || {};

        const regPayment =
          paymentPurpose === "REGISTRATION_FEE" ||
          Boolean(paymentIntent.metadata?.registrationPaymentId) ||
          !installmentName
            ? await resolveRegistrationPaymentFromStripeObject(
                paymentIntent,
                collegeId,
              )
            : null;

        if (regPayment) {
          await updateNonSettledPaymentState({
            paymentId: regPayment._id,
            targetStatus: REGISTRATION_PAYMENT_STATUS.FAILED,
            gateway: "STRIPE",
            sessionId: regPayment.activeSessionId || regPayment.stripeSessionId,
            failureReason:
              paymentIntent.last_payment_error?.message ||
              "Stripe payment failed",
            source: "WEBHOOK",
            webhookEventId: event.id,
          });
          break;
        }

        // Update installment status to FAILED if we have metadata
        if (studentId && installmentName) {
          try {
            const studentFee = await StudentFee.findOne({
              student_id: studentId,
            });

            if (!studentFee) break;

            const installment = studentFee.installments.find(
              (i) => i.name === installmentName,
            );

            if (installment && installment.status !== "PAID") {
              installment.status = "FAILED";
              installment.failureReason =
                paymentIntent.last_payment_error?.message;
              installment.failedAt = new Date();
              await studentFee.save();

              logger.logInfo("Installment marked as FAILED", {
                studentId,
                installmentName,
              });
            }
          } catch (error) {
            logger.logError("Error updating failed payment", {
              error: error.message,
              studentId,
            });
          }
        }

        break;
      }

      case "checkout.session.expired": {
        const session = event.data.object;
        const regPayment = await resolveRegistrationPaymentFromStripeObject(
          session,
          collegeId,
        );
        if (regPayment) {
          await updateNonSettledPaymentState({
            paymentId: regPayment._id,
            targetStatus: REGISTRATION_PAYMENT_STATUS.EXPIRED,
            gateway: "STRIPE",
            sessionId: session.id,
            failureReason: "Stripe checkout session expired",
            source: "WEBHOOK",
            webhookEventId: event.id,
          });
        }
        break;
      }

      case "payment_intent.processing": {
        const paymentIntent = event.data.object;
        const regPayment = await resolveRegistrationPaymentFromStripeObject(
          paymentIntent,
          collegeId,
        );
        if (regPayment) {
          await updateNonSettledPaymentState({
            paymentId: regPayment._id,
            targetStatus: REGISTRATION_PAYMENT_STATUS.PROCESSING,
            gateway: "STRIPE",
            sessionId: regPayment.activeSessionId || regPayment.stripeSessionId,
            source: "WEBHOOK",
            webhookEventId: event.id,
          });
        }
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object;
        const regPayment = await resolveRegistrationPaymentFromStripeObject(
          charge,
          collegeId,
        );
        if (regPayment) {
          const latestRefund = charge.refunds?.data?.[0];
          const refundAmount = latestRefund?.amount
            ? latestRefund.amount / 100
            : Math.max(
                0,
                (charge.amount_refunded || charge.amount || 0) / 100 -
                  (regPayment.refundedAmount || 0),
              );
          await processRegistrationRefund({
            paymentId: regPayment._id,
            collegeId,
            refundId: latestRefund?.id || `RFD-${charge.id}-${event.id}`,
            gateway: "STRIPE",
            refundAmount,
            reason: latestRefund?.reason || "Stripe charge refunded",
            webhookEventId: event.id,
          });
        }
        break;
      }

      case "charge.dispute.created":
      case "charge.dispute.closed": {
        const dispute = event.data.object;
        const regPayment = await resolveRegistrationPaymentFromStripeObject(
          dispute,
          collegeId,
        );
        if (regPayment) {
          let outcome = "OPEN";
          if (event.type === "charge.dispute.closed") {
            if (dispute.status === "won") outcome = "WON";
            else if (dispute.status === "lost") outcome = "LOST";
            else outcome = "UNDER_REVIEW";
          }
          await processRegistrationDispute({
            paymentId: regPayment._id,
            collegeId,
            disputeId: dispute.id,
            gateway: "STRIPE",
            reason: dispute.reason || null,
            amount: dispute.amount ? dispute.amount / 100 : regPayment.amount,
            outcome,
            notes: `Stripe dispute event ${event.type} (${dispute.status || "open"})`,
            webhookEventId: event.id,
          });
        }
        break;
      }

      default:
        logger.logWarning(`Unhandled event type: ${event.type}`);
    }

    // ✅ Step 3: Acknowledge receipt
    logger.logInfo("Webhook processed successfully");
    res.json({ received: true });
  } catch (error) {
    logger.logError("Webhook handler error", {
      error: error.message,
    });
    // Return 500 to Stripe so they retry
    return res.status(500).send("Webhook handler failed");
  }
};
