/**
 * Strip all whitespace characters from password inputs (e.g. accidental
 * trailing/leading spaces on copy-paste or Spacebar presses).
 */
export function stripPasswordWhitespace(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, "");
}

export function hasPasswordWhitespace(value) {
  return typeof value === "string" && /\s/.test(value);
}

/**
 * Validate password strength and disallow any whitespace.
 * Returns an error message string or null if valid.
 */
export function validateStrongPassword(password, minLength = 8) {
  if (!password) return "Password is required";
  if (hasPasswordWhitespace(password)) {
    return "Password cannot contain spaces";
  }
  if (password.length < minLength) {
    return `Password must be at least ${minLength} characters long`;
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must include at least one uppercase letter (A-Z)";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must include at least one lowercase letter (a-z)";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must include at least one number (0-9)";
  }
  if (!/[^A-Za-z0-9\s]/.test(password)) {
    return "Password must include at least one special character (!@#$%^&* etc.)";
  }
  return null;
}
