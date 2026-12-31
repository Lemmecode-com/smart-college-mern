/**
 * Exam Schedule Overlap Detection
 *
 * Pure helpers for detecting overlapping exam time slots within a single
 * timetable schedule. Two entries on the same examDate overlap iff
 *   s1 < e2 && s2 < e1   (times converted to minutes, half-open ranges)
 * Back-to-back slots (end == next start) are allowed.
 *
 * Entries with missing examDate/startTime/endTime are skipped.
 */

const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const toMinutes = (value) => {
  if (!value || typeof value !== "string") return null;
  const match = TIME_REGEX.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

const rangesOverlap = (start1, end1, start2, end2) => start1 < end2 && start2 < end1;

export const dateKey = (examDate) => {
  if (!examDate) return null;
  const d = new Date(examDate);
  if (Number.isNaN(d.getTime())) return null;
  // Normalize to a calendar-day key so same-day comparisons are timezone-safe.
  return d.toISOString().slice(0, 10);
};

/**
 * Returns all conflicting pairs among schedule entries.
 *
 * @param {Array} entries - array of { subject?, subjectName?, examDate, startTime, endTime, ... }
 * @returns {Array} array of { a, b, date, overlapStart, overlapEnd }
 */
export const findOverlappingSchedules = (entries) => {
  const conflicts = [];
  const byDate = new Map();

  for (const entry of entries || []) {
    if (!entry) continue;
    const { examDate, startTime, endTime } = entry;
    if (!examDate || !startTime || !endTime) continue;

    const start = toMinutes(startTime);
    const end = toMinutes(endTime);
    if (start === null || end === null || start >= end) continue;

    const key = dateKey(examDate);
    if (!key) continue;

    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(entry);
  }

  for (const [, dayEntries] of byDate) {
    for (let i = 0; i < dayEntries.length; i++) {
      const a = dayEntries[i];
      const startA = toMinutes(a.startTime);
      const endA = toMinutes(a.endTime);
      for (let j = i + 1; j < dayEntries.length; j++) {
        const b = dayEntries[j];
        const startB = toMinutes(b.startTime);
        const endB = toMinutes(b.endTime);

        if (rangesOverlap(startA, endA, startB, endB)) {
          const overlapStart = Math.max(startA, startB);
          const overlapEnd = Math.min(endA, endB);
          conflicts.push({
            a,
            b,
            date: a.examDate,
            overlapStart,
            overlapEnd,
          });
        }
      }
    }
  }

  return conflicts;
};

/**
 * Returns a Set of subject keys involved in any conflict, for row highlighting.
 */
export const conflictingSubjectKeys = (entries) => {
  const conflicts = findOverlappingSchedules(entries);
  const keys = new Set();
  for (const { a, b } of conflicts) {
    const ka = a.subject ?? a.subjectName ?? String(a._id);
    const kb = b.subject ?? b.subjectName ?? String(b._id);
    keys.add(String(ka));
    keys.add(String(kb));
  }
  return keys;
};

/**
 * Clears the validation error for the edited subject and any stale overlap
 * errors on partner rows so resolved conflicts disappear immediately.
 */
export const clearRowAndOverlapErrors = (currentErrors, subjectKey) => {
  if (!currentErrors || currentErrors.size === 0) return currentErrors;
  const strKey = String(subjectKey);
  let changed = false;
  const next = new Map();
  for (const [key, val] of currentErrors.entries()) {
    if (String(key) === strKey || val?.isOverlap) {
      changed = true;
    } else {
      next.set(key, val);
    }
  }
  return changed ? next : currentErrors;
};

/**
 * Human readable time label for error messages.
 */
export const formatTimeLabel = (minutes) => {
  if (minutes === null) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};
