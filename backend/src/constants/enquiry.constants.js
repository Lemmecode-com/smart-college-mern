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
};
