const ENQUIRY_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "CONVERTED",
  "NOT_INTERESTED",
  "INVALID",
];

const ENQUIRY_CHANNELS = [
  "NOVAA_LINK",
  "EXTERNAL_EMBED",
  "MANUAL",
  "OTHER",
];

const ENQUIRY_FIELD_TYPES = [
  "text",
  "number",
  "email",
  "phone",
  "textarea",
  "dropdown",
  "date",
  "department",
  "course",
];

const ENQUIRY_FIELD_SOURCES = ["LIBRARY", "CUSTOM"];

const ENQUIRY_HISTORY_EVENTS = [
  "CREATED",
  "STATUS_CHANGED",
  "ASSIGNED",
  "NOTE_ADDED",
  "FOLLOW_UP_UPDATED",
  "CONVERTED",
];

const DUPLICATE_MATCH_OPTIONS = ["email", "phone"];

const ENQUIRY_PUBLIC_CHANNELS = ["NOVAA_LINK", "EXTERNAL_EMBED"];

const ENQUIRY_HONEYPOT_FIELD = "_hp_website";
const ENQUIRY_FORM_TOKEN_MIN_AGE_MS = 3000;
const ENQUIRY_FORM_TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const ENQUIRY_SUBMIT_MAX_BODY_BYTES = 20 * 1024;
const ENQUIRY_CANONICAL_KEYS = [
  "fullName",
  "email",
  "phone",
  "department",
  "course",
  "city",
  "state",
  "dateOfBirth",
  "qualification",
  "message",
];

/**
 * Returns true if the given date falls before today's local calendar date.
 * Handles YYYY-MM-DD strings as local calendar dates to avoid UTC shift bugs.
 */
const isPastDay = (date) => {
  if (date === null || date === undefined) return false;
  let d;
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    const [y, m, dayNum] = date.trim().split("-").map(Number);
    d = new Date(y, m - 1, dayNum);
  } else {
    d = date instanceof Date ? date : new Date(date);
  }
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const targetMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return targetMidnight < todayMidnight;
};

module.exports = {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
  ENQUIRY_PUBLIC_CHANNELS,
  ENQUIRY_FIELD_TYPES,
  ENQUIRY_FIELD_SOURCES,
  ENQUIRY_HISTORY_EVENTS,
  DUPLICATE_MATCH_OPTIONS,
  ENQUIRY_HONEYPOT_FIELD,
  ENQUIRY_FORM_TOKEN_MIN_AGE_MS,
  ENQUIRY_FORM_TOKEN_MAX_AGE_MS,
  ENQUIRY_SUBMIT_MAX_BODY_BYTES,
  ENQUIRY_CANONICAL_KEYS,
  isPastDay,
};
