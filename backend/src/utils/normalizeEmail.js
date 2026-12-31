/**
 * Non-destructive email normalization.
 *
 * Policy (single source of truth):
 * - Trim leading/trailing whitespace and lowercase only.
 * - Preserve dots, plus-tags (+tag), and domain names (e.g. googlemail.com
 *   is NOT rewritten to gmail.com).
 *
 * @param {*} value - Raw email value
 * @returns {string} Normalized email string (empty string for null/undefined)
 */
const normalizeEmail = (value) => {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLowerCase();
};

module.exports = normalizeEmail;
