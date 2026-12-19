/**
 * Normalize phone numbers for duplicate enquiry matching while keeping the
 * original submitted string intact for display.
 *
 * Policy:
 * - Strip all non-digit characters.
 * - Drop leading zeros (e.g. trunk prefix "09876543210").
 * - If more than 10 digits remain (e.g. "+91 98765 43210"), keep the last 10.
 * - Return "" for empty, non-primitive, or too-short (< 7 digits) inputs.
 *
 * @param {*} value - Raw phone input
 * @returns {string} Normalized phone digits or ""
 */
const normalizePhone = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" && typeof value !== "number") return "";

  let digits = String(value).replace(/\D/g, "");
  if (!digits) return "";

  digits = digits.replace(/^0+/, "");
  if (digits.length < 7) return "";

  if (digits.length > 10) {
    digits = digits.slice(-10);
  }

  return digits;
};

module.exports = normalizePhone;
