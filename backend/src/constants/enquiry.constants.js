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

module.exports = {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
  ENQUIRY_FIELD_TYPES,
  ENQUIRY_FIELD_SOURCES,
  ENQUIRY_HISTORY_EVENTS,
  DUPLICATE_MATCH_OPTIONS,
};
