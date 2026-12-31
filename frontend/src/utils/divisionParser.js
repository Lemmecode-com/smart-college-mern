/**
 * Normalize division lists returned by /students/:id/valid-divisions and
 * /students/college-divisions regardless of whether Axios unwrapping produced
 * an array, a flattened object ({ divisions: [...] }), or a raw ApiResponse
 * envelope ({ data: { divisions: [...] } }).
 */
export function extractDivisionsList(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.divisions)
      ? payload.divisions
      : Array.isArray(payload?.data?.divisions)
        ? payload.data.divisions
        : [];

  const seen = new Set();
  const normalized = [];

  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
}

/**
 * Extract full division requirement metadata returned by /students/:id/valid-divisions.
 */
export function extractDivisionMetadata(payload) {
  const source = payload?.data?.divisions !== undefined ? payload.data : payload;
  return {
    divisions: extractDivisionsList(payload),
    divisionRequired:
      typeof source?.divisionRequired === "boolean"
        ? source.divisionRequired
        : null,
    hasCommonTimetable: Boolean(source?.hasCommonTimetable),
    hasActiveTimetable:
      typeof source?.hasActiveTimetable === "boolean"
        ? source.hasActiveTimetable
        : null,
  };
}

/**
 * Returns true only when a student lacks a division AND the student's academic
 * context requires one before enrollment.
 */
export function isStudentDivisionMissingForEnrollment(student) {
  if (!student) return false;
  if (student.division && String(student.division).trim() !== "") {
    return false;
  }
  return student.divisionRequired !== false;
}

/**
 * Returns true when no active timetable exists for the student's context,
 * requiring explicit admin confirmation prior to enrollment.
 */
export function needsNoTimetableConfirmation(student) {
  if (!student) return false;
  return student.hasActiveTimetable === false;
}
