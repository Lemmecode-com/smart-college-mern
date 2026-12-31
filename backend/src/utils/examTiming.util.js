const IST_TIMEZONE = "Asia/Kolkata";
const istDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Formats a Date into YYYY-MM-DD in Asia/Kolkata calendar time.
 */
function toIstDateString(dateValue) {
  if (!dateValue) return null;
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  return istDateFormatter.format(d);
}

/**
 * Builds an absolute Date object for an exam date + HH:mm time in Asia/Kolkata (+05:30).
 */
function buildIstDateTime(examDate, timeStr) {
  if (!examDate || typeof timeStr !== "string" || !TIME_REGEX.test(timeStr.trim())) {
    return null;
  }
  const dateStr = toIstDateString(examDate);
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T${timeStr.trim()}:00+05:30`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Evaluates a subject's schedule timing window and marks-entry / removal eligibility.
 *
 * @param {Object} params
 * @param {Object|null} params.schedule - ExamSchedule document (lean or mongoose)
 * @param {ObjectId|string} params.subjectId
 * @param {string} [params.examStatus] - Exam.status ("DRAFT" | "PUBLISHED")
 * @param {Date} [params.now]
 */
function getSubjectScheduleTiming({
  schedule,
  subjectId,
  examStatus = "PUBLISHED",
  now = new Date(),
}) {
  const refNow = now instanceof Date ? now : new Date(now);

  if (!schedule) {
    if (examStatus === "PUBLISHED") {
      return {
        timingStatus: "SCHEDULE_NOT_PUBLISHED",
        canEnterMarks: false,
        isLockedForRemoval: false,
        examDate: null,
        startTime: null,
        endTime: null,
        startAt: null,
        endAt: null,
      };
    }

    return {
      timingStatus: "UNSCHEDULED",
      canEnterMarks: true,
      isLockedForRemoval: false,
      examDate: null,
      startTime: null,
      endTime: null,
      startAt: null,
      endAt: null,
    };
  }

  const entry = (schedule.subjects || []).find(
    (s) => String(s.subject?._id || s.subject) === String(subjectId),
  );

  const startAt = entry ? buildIstDateTime(entry.examDate, entry.startTime) : null;
  const endAt = entry ? buildIstDateTime(entry.examDate, entry.endTime) : null;

  if (schedule.status !== "PUBLISHED") {
    return {
      timingStatus: "SCHEDULE_NOT_PUBLISHED",
      canEnterMarks: false,
      isLockedForRemoval: false,
      examDate: entry?.examDate || null,
      startTime: entry?.startTime || null,
      endTime: entry?.endTime || null,
      startAt,
      endAt,
    };
  }

  if (!entry || !startAt || !endAt) {
    return {
      timingStatus: "NOT_SCHEDULED",
      canEnterMarks: false,
      isLockedForRemoval: false,
      examDate: entry?.examDate || null,
      startTime: entry?.startTime || null,
      endTime: entry?.endTime || null,
      startAt: null,
      endAt: null,
    };
  }

  if (refNow < startAt) {
    return {
      timingStatus: "UPCOMING",
      canEnterMarks: false,
      isLockedForRemoval: false,
      examDate: entry.examDate,
      startTime: entry.startTime,
      endTime: entry.endTime,
      startAt,
      endAt,
    };
  }

  if (refNow < endAt) {
    return {
      timingStatus: "ONGOING",
      canEnterMarks: false,
      isLockedForRemoval: true,
      examDate: entry.examDate,
      startTime: entry.startTime,
      endTime: entry.endTime,
      startAt,
      endAt,
    };
  }

  return {
    timingStatus: "ENDED",
    canEnterMarks: true,
    isLockedForRemoval: true,
    examDate: entry.examDate,
    startTime: entry.startTime,
    endTime: entry.endTime,
    startAt,
    endAt,
  };
}

module.exports = {
  toIstDateString,
  buildIstDateTime,
  getSubjectScheduleTiming,
};
