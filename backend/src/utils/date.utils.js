/**
 * DATE-DAY MAPPING UTILITIES
 *
 * Purpose:
 * - Calculate all dates for a specific day (MON, TUE, etc.) in a date range
 * - Validate if a date matches a day (e.g., is Feb 17 a Monday?)
 * - Get current day name (MON, TUE, etc.)
 * - Check if date is in past/future
 */

/**
 * Get day name from date (timezone-safe)
 * @param {Date|string} date - Date object or ISO string
 * @returns {string} Day name (MON, TUE, WED, THU, FRI, SAT, SUN)
 */
exports.getDayName = (date) => {
  const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

  // Parse as local date to avoid UTC shift
  let d;
  if (date instanceof Date) {
    d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  } else if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [year, month, day] = date.split("-").map(Number);
    d = new Date(year, month - 1, day);
  } else {
    d = new Date(date);
  }

  return days[d.getDay()];
};

/**
 * Check if a date matches a specific day
 * @param {Date|string} date - Date to check
 * @param {string} dayName - Day name (MON, TUE, etc.)
 * @returns {boolean} True if date matches day
 */
exports.isDateMatchesDay = (date, dayName) => {
  const actualDay = exports.getDayName(date);
  return actualDay === dayName;
};

/**
 * Get all dates for a specific day within a date range
 * @param {string} dayName - Day name (MON, TUE, etc.)
 * @param {Date} startDate - Range start
 * @param {Date} endDate - Range end
 * @returns {Date[]} Array of matching dates
 */
exports.getAllDatesForDay = (dayName, startDate, endDate) => {
  const dates = [];

  // Parse as local dates
  const current = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate(),
  );
  const end = new Date(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate(),
  );

  while (current <= end) {
    if (exports.getDayName(current) === dayName) {
      dates.push(new Date(current));
    }
    current.setDate(current.getDate() + 1);
  }

  return dates;
};

/**
 * Get semester date range from academic year
 * @param {string} academicYear - "2025-2026"
 * @param {number} semester - Semester number
 * @returns {{start: Date, end: Date}} Date range
 */
exports.getSemesterDateRange = (academicYear, semester) => {
  const [startYear] = academicYear.split("-").map(Number);

  // Assuming semester starts:
  // Odd semesters (1, 3, 5, 7): August
  // Even semesters (2, 4, 6, 8): January

  let startMonth;
  if (semester % 2 === 1) {
    // Odd semester - August
    startMonth = 7; // 0-indexed (July = 7, so August 1st)
  } else {
    // Even semester - January
    startMonth = 0; // January
  }

  const startDate = new Date(startYear, startMonth, 1);

  // End date: 6 months later
  const endDate = new Date(startYear, startMonth + 6, 30);

  return { start: startDate, end: endDate };
};

/**
 * Check if date is in past
 * @param {Date|string} date - Date to check
 * @returns {boolean} True if date is in past
 */
exports.isPastDate = (date) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const checkDate = new Date(date);
  checkDate.setHours(0, 0, 0, 0);
  return checkDate < today;
};

/**
 * Check if date is in future (more than 7 days ahead)
 * @param {Date|string} date - Date to check
 * @param {number} daysAhead - How many days ahead allowed (default: 7)
 * @returns {boolean} True if date is too far in future
 */
exports.isFutureDate = (date, daysAhead = 7) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const checkDate = new Date(date);
  checkDate.setHours(0, 0, 0, 0);

  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + daysAhead);

  return checkDate > maxDate;
};

/**
 * Check if date is today
 * @param {Date|string} date - Date to check
 * @returns {boolean} True if date is today
 */
exports.isToday = (date) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const checkDate = new Date(date);
  checkDate.setHours(0, 0, 0, 0);
  return checkDate.getTime() === today.getTime();
};

/**
 * Get valid dates for a slot (dates that match slot's day)
 * @param {string} dayName - Slot's day (MON, TUE, etc.)
 * @param {string} academicYear - "2025-2026"
 * @param {number} semester - Semester number
 * @returns {Date[]} Array of valid dates
 */
exports.getValidDatesForSlot = (dayName, academicYear, semester) => {
  const { start, end } = exports.getSemesterDateRange(academicYear, semester);
  return exports.getAllDatesForDay(dayName, start, end);
};

/**
 * Format date to local date string (YYYY-MM-DD)
 * @param {Date} date - Date object
 * @returns {string} Local date string (YYYY-MM-DD)
 */
exports.formatDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Parse date string to local Date object at midnight (avoids UTC shift)
 * @param {string|Date} dateValue - ISO date string (YYYY-MM-DD) or Date
 * @returns {Date} Date object at local midnight
 */
exports.parseLocalDateSafe = (dateValue) => {
  if (dateValue instanceof Date) {
    return new Date(
      dateValue.getFullYear(),
      dateValue.getMonth(),
      dateValue.getDate(),
    );
  }

  // Parse YYYY-MM-DD as local date
  const [year, month, day] = dateValue.split("-").map(Number);
  return new Date(year, month - 1, day);
};

/**
 * Parse date string to Date object (uses local date parsing)
 * @param {string} dateString - YYYY-MM-DD
 * @returns {Date} Date object
 */
exports.parseDate = (dateString) => {
  return exports.parseLocalDateSafe(dateString);
};

const IST_OFFSET_MS = 330 * 60 * 1000;
const IST_DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/**
 * Convert a Date or YYYY-MM-DD / ISO string to its calendar date string in IST (UTC+05:30).
 * @param {Date|string} dateInput
 * @returns {string|null} YYYY-MM-DD in IST
 */
exports.getISTDateString = (dateInput) => {
  if (
    typeof dateInput === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())
  ) {
    return dateInput.trim();
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const day = String(ist.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/**
 * Get UTC Date bounds [start, end) covering the full IST (UTC+05:30) calendar day.
 * @param {Date|string} dateInput
 * @returns {{ istDateStr: string, dayName: string, start: Date, end: Date }|null}
 */
exports.getISTDayBounds = (dateInput) => {
  const istDateStr = exports.getISTDateString(dateInput);
  if (!istDateStr) return null;
  const [year, month, day] = istDateStr.split("-").map(Number);
  const startUtcMs =
    Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  const start = new Date(startUtcMs);
  const end = new Date(startUtcMs + 24 * 60 * 60 * 1000);
  const istMidday = new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0));
  const dayName = IST_DAYS[istMidday.getUTCDay()];
  return { istDateStr, dayName, start, end };
};
