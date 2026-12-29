const { cache: scheduleCache } = require("../../src/services/scheduleCache.service");
const {
  normalizeWeekStartDate,
  getWeekSaturdayDate,
  filterSlotsForWeek,
  filterSlotsForDateAcrossTimetables,
} = require("../../src/utils/timetableWeek.util");

describe("Timetable week-scoping & cache invalidation", () => {
  beforeEach(() => {
    scheduleCache.clear();
  });

  it("invalidates both standard and _withTemplate/:withTemplate cache entries for a timetable", () => {
    const ttId = "tt-cache-123";
    const key1 = scheduleCache.generateKey(ttId, "2026-12-21", "2026-12-26", "col1");
    const key2 = scheduleCache.generateKey(ttId, "2026-12-21", "2026-12-26", "col1_withTemplate");
    // Even if a caller passes a colon inside type, generateKey + invalidateTimetable must handle it
    const key3 = scheduleCache.generateKey(ttId, "2026-12-28", "2027-01-02", "col1:withTemplate");
    const otherKey = scheduleCache.generateKey("tt-other", "2026-12-21", "2026-12-26", "col1_withTemplate");

    scheduleCache.set(key1, { ok: 1 });
    scheduleCache.set(key2, { ok: 2 });
    scheduleCache.set(key3, { ok: 3 });
    scheduleCache.set(otherKey, { ok: 4 });

    scheduleCache.invalidateTimetable(ttId);

    expect(scheduleCache.get(key1)).toBeNull();
    expect(scheduleCache.get(key2)).toBeNull();
    expect(scheduleCache.get(key3)).toBeNull();
    expect(scheduleCache.get(otherKey)).toEqual({ ok: 4 });
  });

  it("isolates week-specific slots from other weeks while preserving legacy fallback", () => {
    expect(normalizeWeekStartDate("2026-12-23")).toBe("2026-12-21");
    expect(normalizeWeekStartDate("2026-12-27")).toBe("2026-12-21");
    expect(getWeekSaturdayDate("2026-12-21")).toBe("2026-12-26");

    const ttId = "tt1";
    const slots = [
      { _id: "w1", timetable_id: { _id: ttId, customizedWeeks: ["2026-12-21"] }, weekStartDate: "2026-12-21", day: "MON" },
      { _id: "w2", timetable_id: { _id: ttId, customizedWeeks: ["2026-12-21"] }, weekStartDate: "2026-12-28", day: "TUE" },
    ];

    expect(filterSlotsForWeek(slots, "2026-12-21", ["2026-12-21"]).map((s) => s._id)).toEqual(["w1"]);
    // Next week ("2026-12-28") has its own slot w2 and must NOT leak w1
    expect(filterSlotsForWeek(slots, "2026-12-28", ["2026-12-21"]).map((s) => s._id)).toEqual(["w2"]);
    // Uncustomized third week ("2027-01-04") has NO legacy slots, so stays empty
    expect(filterSlotsForWeek(slots, "2027-01-04", ["2026-12-21", "2026-12-28"])).toEqual([]);

    // Legacy fallback: unscoped slots apply to uncustomized weeks
    const legacySlots = [{ _id: "leg1", timetable_id: { _id: ttId, customizedWeeks: [] }, weekStartDate: null, day: "MON" }];
    expect(filterSlotsForDateAcrossTimetables(legacySlots, "2026-12-23").map((s) => s._id)).toEqual(["leg1"]);
  });
});
