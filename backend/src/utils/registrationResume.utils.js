const crypto = require("crypto");

const REGISTRATION_RESUME_LINK_MESSAGE =
  "If an application is waiting for payment, we have emailed a link to that address.";

function hashRegistrationResumeEmail(collegeCode, email) {
  const normalizedCode = String(collegeCode || "").trim().toUpperCase();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  return crypto
    .createHash("sha256")
    .update(`${normalizedCode}\0${normalizedEmail}`)
    .digest("hex");
}

module.exports = {
  REGISTRATION_RESUME_LINK_MESSAGE,
  hashRegistrationResumeEmail,
};
