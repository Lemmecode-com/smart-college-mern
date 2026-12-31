const { formatDate, parseLocalDateSafe } = require("./date.utils");

/**
 * Normalize a Date or date string ("YYYY-MM-DD" / ISO) to the Monday ("YYYY-MM-DD")
 * of its academic week in local calendar coordinates.
 * @param {Date|string} dateInput
 * @returns {string|null} "YYYY-MM-DD" or null if invalid
 */
function normalizeWeekStartDate(dateInput) {
  if (!dateInput) return null;
  let dateObj;
  if (dateInput instanceof Date) {
    if (Number.isNaN(dateInput.getTime())) return null;
    dateObj = new Date(
      dateInput.getFullYear(),
      dateInput.getMonth(),
      dateInput.getDate(),
    );
  } else if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (!match) return null;
    dateObj = parseLocalDateSafe(match[1]);
    if (Number.isNaN(dateObj.getTime())) return null;
  } else {
    return null;
  }

  const dayOfWeek = dateObj.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate() + mondayOffset,
  );
  return formatDate(monday);
}

/**
 * Build Saturday end date ("YYYY-MM-DD") from a week's Monday ("YYYY-MM-DD").
 * @param {string} weekStartDate
 * @returns {string|null}
 */
function getWeekSaturdayDate(weekStartDate) {
  const weekMon = normalizeWeekStartDate(weekStartDate);
  if (!weekMon) return null;
  const monday = parseLocalDateSafe(weekMon);
  const saturday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 5,
  );
  return formatDate(saturday);
}

/**
 * Resolve effective slots for a single timetable in a target week.
 * - If that week has week-specific slots OR is listed in `customizedWeeks`,
 *   return only slots matching `weekStartDate === weekMon`.
 * - Otherwise fall back to legacy/unscoped template slots (`!slot.weekStartDate`).
 *
 * @param {Array} slots
 * @param {Date|string} weekDateOrStart
 * @param {Array<string>} customizedWeeks
 * @returns {Array}
 */
function filterSlotsForWeek(slots = [], weekDateOrStart, customizedWeeks = []) {
  const weekMon = normalizeWeekStartDate(weekDateOrStart);
  if (!weekMon) return Array.isArray(slots) ? slots : [];

  const customizedSet = new Set(
    (Array.isArray(customizedWeeks) ? customizedWeeks : [])
      .map((w) => normalizeWeekStartDate(w) || String(w))
      .filter(Boolean),
  );

  const hasWeekSpecific =
    customizedSet.has(weekMon) ||
    slots.some((slot) => slot?.weekStartDate === weekMon);

  if (hasWeekSpecific) {
    return slots.filter((slot) => slot?.weekStartDate === weekMon);
  }

  return slots.filter((slot) => !slot?.weekStartDate);
}

/**
 * Filter slots belonging to multiple timetables for a given target date/week.
 * Accepts slots whose `timetable_id` may be populated (with optional `customizedWeeks`)
 * or a plain ObjectId, optionally supplemented by `customizedWeeksByTimetable`.
 *
 * @param {Array} slots
 * @param {Date|string} dateInput
 * @param {Map<string, Array<string>>} [customizedWeeksByTimetable]
 * @returns {Array}
 */
function filterSlotsForDateAcrossTimetables(
  slots = [],
  dateInput,
  customizedWeeksByTimetable = null,
) {
  const weekMon = normalizeWeekStartDate(dateInput);
  if (!weekMon || !Array.isArray(slots) || slots.length === 0) {
    return Array.isArray(slots) ? slots : [];
  }

  const grouped = new Map();
  const customWeeksMap = new Map();

  slots.forEach((slot) => {
    const rawTt = slot?.timetable_id;
    const ttId =
      rawTt && typeof rawTt === "object" && rawTt._id
        ? String(rawTt._id)
        : rawTt
          ? String(rawTt)
          : "__none__";

    if (!grouped.has(ttId)) grouped.set(ttId, []);
    grouped.get(ttId).push(slot);

    if (!customWeeksMap.has(ttId)) {
      const fromMap = customizedWeeksByTimetable?.get?.(ttId);
      const fromDoc =
        rawTt && typeof rawTt === "object" && Array.isArray(rawTt.customizedWeeks)
          ? rawTt.customizedWeeks
          : [];
      customWeeksMap.set(ttId, fromMap || fromDoc);
    }
  });

  const resolvedIds = new Set();
  grouped.forEach((ttSlots, ttId) => {
    const matched = filterSlotsForWeek(
      ttSlots,
      weekMon,
      customWeeksMap.get(ttId) || [],
    );
    matched.forEach((slot) => resolvedIds.add(slot));
  });

  return slots.filter((slot) => resolvedIds.has(slot));
}

/**
 * Materialize legacy (`weekStartDate: null`) slots into a specific week on first edit/delete,
 * so modifying one week never mutates other weeks.
 *
 * @returns {Promise<{ weekMon: string, idMap: Map<string, string> }>}
 */
async function ensureWeekMaterialized({
  TimetableSlot,
  Timetable,
  timetable,
  weekStartDate,
  collegeId,
}) {
  const weekMon = normalizeWeekStartDate(weekStartDate);
  const idMap = new Map();
  if (!weekMon || !timetable?._id) {
    return { weekMon, idMap };
  }

  const alreadyCustomized =
    Array.isArray(timetable.customizedWeeks) &&
    timetable.customizedWeeks.includes(weekMon);

  const hasSlotsForWeek = await TimetableSlot.exists({
    timetable_id: timetable._id,
    college_id: collegeId,
    weekStartDate: weekMon,
  });

  if (alreadyCustomized || hasSlotsForWeek) {
    if (!alreadyCustomized && typeof Timetable.updateOne === "function") {
      await Timetable.updateOne(
        { _id: timetable._id, college_id: collegeId },
        { $addToSet: { customizedWeeks: weekMon } },
      );
    }
    return { weekMon, idMap };
  }

  const legacySlots = await TimetableSlot.find({
    timetable_id: timetable._id,
    college_id: collegeId,
    $or: [{ weekStartDate: null }, { weekStartDate: { $exists: false } }],
  }).lean();

  if (legacySlots.length > 0) {
    const clonedDocs = legacySlots.map((legacy) => {
      const { _id, createdAt, updatedAt, __v, ...rest } = legacy;
      return {
        ...rest,
        weekStartDate: weekMon,
      };
    });

    const inserted = await TimetableSlot.insertMany(clonedDocs);
    legacySlots.forEach((legacy, idx) => {
      if (inserted[idx]?._id) {
        idMap.set(String(legacy._id), String(inserted[idx]._id));
      }
    });
  }

  if (typeof Timetable.updateOne === "function") {
    await Timetable.updateOne(
      { _id: timetable._id, college_id: collegeId },
      { $addToSet: { customizedWeeks: weekMon } },
    );
  }

  return { weekMon, idMap };
}

module.exports = {
  normalizeWeekStartDate,
  getWeekSaturdayDate,
  filterSlotsForWeek,
  filterSlotsForDateAcrossTimetables,
  ensureWeekMaterialized,
};
