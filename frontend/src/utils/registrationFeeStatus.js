const BLOCKED_FEE_STATUSES = new Set([
  "PENDING",
  "PENDING_PAYMENT",
  "WAIVER_PENDING",
  "WAIVER_REJECTED",
  "DISPUTE_HOLD",
  "CHARGED_BACK",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

const BLOCKED_PAYMENT_STATUSES = new Set([
  "INITIATED",
  "PROCESSING",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "DISPUTED",
  "CHARGED_BACK",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

const BLOCKED_WAIVER_STATUSES = new Set([
  "PENDING_APPROVAL",
  "REQUESTED",
]);

/**
 * Returns true when an applicant's registration fee is unpaid, pending waiver,
 * disputed, charged back, or refunded — blocking admission approval.
 *
 * @param {object | null | undefined} student
 * @returns {boolean}
 */
export function isRegistrationFeeBlocked(student) {
  if (!student) return false;
  if (student.status === "PENDING_PAYMENT" || student.disputeHold) return true;
  if (BLOCKED_FEE_STATUSES.has(student.registrationFeeStatus)) return true;
  const payStatus = student.registrationPayment?.status;
  if (payStatus && BLOCKED_PAYMENT_STATUSES.has(payStatus)) return true;
  const waiverStatus = student.registrationPayment?.waiver?.status;
  if (waiverStatus && BLOCKED_WAIVER_STATUSES.has(waiverStatus)) return true;
  return false;
}
