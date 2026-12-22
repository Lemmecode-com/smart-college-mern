/**
 * Custom Validators for Smart College MERN
 * 
 * Purpose:
 * - Centralized validation logic for all models
 * - Consistent error messages
 * - Easy to maintain and update
 */

const EMAIL_LOCAL_PART_REGEX =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const EMAIL_DOMAIN_LABEL_REGEX = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const EMAIL_TLD_REGEX = /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]{2,})$/;

/**
 * 1. Email Validator
 * Validates standard email format and rejects consecutive, leading, or trailing dots
 */
exports.validateEmail = (email) => {
  if (!email) return true; // Let required handle empty values
  const value = String(email).trim();
  if (!value || value.length > 254 || value.includes('..')) return false;

  const parts = value.split('@');
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (!local || local.length > 64 || !EMAIL_LOCAL_PART_REGEX.test(local)) {
    return false;
  }

  if (!domain || domain.length > 253) return false;

  const domainLabels = domain.split('.');
  if (domainLabels.length < 2) return false;
  if (!domainLabels.every((label) => EMAIL_DOMAIN_LABEL_REGEX.test(label))) {
    return false;
  }

  return EMAIL_TLD_REGEX.test(domainLabels[domainLabels.length - 1]);
};

exports.emailValidatorMessage = 'Please provide a valid email address';

/**
 * 2. Indian Mobile Number Validator
 * Validates 10-digit Indian mobile numbers (must start with 6-9)
 */
exports.validateIndianMobile = (mobile) => {
  if (!mobile) return true; // Let required handle empty values
  const regex = /^[6-9]\d{9}$/;
  return regex.test(mobile);
};

exports.mobileValidatorMessage = 'Please provide a valid 10-digit Indian mobile number (must start with 6-9)';

/**
 * 3. Indian Pincode Validator
 * Validates 6-digit Indian pincode
 */
exports.validateIndianPincode = (pincode) => {
  if (!pincode) return true; // Let required handle empty values
  const regex = /^\d{6}$/;
  return regex.test(pincode);
};

exports.pincodeValidatorMessage = 'Please provide a valid 6-digit Indian pincode';

/**
 * 4. Percentage Validator
 * Validates percentage is between 0 and 100
 */
exports.validatePercentage = (percentage) => {
  if (percentage === null || percentage === undefined) return true; // Let required handle empty values
  return percentage >= 0 && percentage <= 100;
};

exports.percentageValidatorMessage = 'Percentage must be between 0 and 100';

/**
 * 5. Age/Date of Birth Validator
 * Validates age is within acceptable range (default: 14-100 years)
 */
exports.validateAge = (dateOfBirth, minAge = 14, maxAge = 100) => {
  if (!dateOfBirth) return true; // Let required handle empty values
  
  const today = new Date();
  const birthDate = new Date(dateOfBirth);
  
  // Check if date is valid
  if (isNaN(birthDate.getTime())) {
    return false;
  }
  
  // Check if date is in future
  if (birthDate > today) {
    return false;
  }
  
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age >= minAge && age <= maxAge;
};

exports.ageValidatorMessage = (minAge = 14, maxAge = 100) => 
  `Age must be between ${minAge} and ${maxAge} years`;

/**
 * 6. Admission Year Validator
 * Validates admission year is within reasonable range
 * (current year - 5 to current year + 1)
 */
exports.validateAdmissionYear = (year) => {
  if (!year) return true; // Let required handle empty values
  const currentYear = new Date().getFullYear();
  return year >= currentYear - 5 && year <= currentYear + 1;
};

exports.admissionYearValidatorMessage = () => {
  const currentYear = new Date().getFullYear();
  return `Admission year must be between ${currentYear - 5} and ${currentYear + 1}`;
};

/**
 * 7. Year Validator (generic)
 * Validates a year is reasonable (1900 to current year + 5)
 */
exports.validateYear = (year, minYear = 1900, maxYearOffset = 5) => {
  if (!year) return true;
  const currentYear = new Date().getFullYear();
  const maxYear = currentYear + maxYearOffset;
  return year >= minYear && year <= maxYear;
};

exports.yearValidatorMessage = (minYear = 1900, maxYearOffset = 5) => {
  const currentYear = new Date().getFullYear();
  return `Year must be between ${minYear} and ${currentYear + maxYearOffset}`;
};

/**
 * 8. Password Strength Validator
 * Centralized password policy for all password entry points
 * Policy: min 8 characters, no whitespace, with uppercase, lowercase, number, and special character
 */
exports.validatePassword = (password, minLength = 8) => {
  if (!password || typeof password !== 'string') return false;
  if (/\s/.test(password)) return false;
  if (password.length < (minLength || 8)) return false;
  if (!/[A-Z]/.test(password)) return false;
  if (!/[a-z]/.test(password)) return false;
  if (!/[0-9]/.test(password)) return false;
  if (!/[^A-Za-z0-9\s]/.test(password)) return false;
  return true;
};

exports.getPasswordValidationMessage = (minLength = 8) =>
  `Password must be at least ${minLength || 8} characters long, must not contain spaces, and must include uppercase, lowercase, number, and special character`;

exports.passwordValidationMessage = exports.getPasswordValidationMessage(8);

/**
 * 9. Joining Date Validator
 * Validates joining date is not in the future
 */
exports.validateJoiningDate = (joiningDate) => {
  if (!joiningDate) return true;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const checkDate = new Date(joiningDate);
  checkDate.setHours(0, 0, 0, 0);
  return checkDate <= today;
};

exports.joiningDateValidatorMessage = 'Joining Date cannot be a future date';

/**
 * 10. Expiry Date Validator
 * Validates expiry date is not in the past (must be today or a future date)
 */
exports.validateExpiryDate = (expiryDate) => {
  if (!expiryDate) return true;

  const date = new Date(expiryDate);
  if (isNaN(date.getTime())) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);

  return date >= today;
};

exports.expiryDateValidatorMessage = 'Expiry Date must be today or a future date.';
