import { describe, it, expect } from "vitest";
import {
  findOverlappingSchedules,
  conflictingSubjectKeys,
  clearRowAndOverlapErrors,
  dateKey,
  toMinutes,
} from "../../utils/examScheduleOverlap";

const entry = (subject, subjectName, date, start, end) => ({
  subject,
  subjectName,
  examDate: date,
  startTime: start,
  endTime: end,
});

describe("examScheduleOverlap - shared overlap detection utility", () => {
  const DATE = "2027-11-10";

  it("1. same date, overlapping times -> returns conflict", () => {
    const conflicts = findOverlappingSchedules([
      entry("s1", "Math", DATE, "10:00", "11:00"),
      entry("s2", "Physics", DATE, "10:30", "11:30"),
    ]);
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].a.subjectName).toBe("Math");
    expect(conflicts[0].b.subjectName).toBe("Physics");
  });

  it("2. same date, non-overlapping times -> no conflict", () => {
    const conflicts = findOverlappingSchedules([
      entry("s1", "Math", DATE, "10:00", "11:00"),
      entry("s2", "Physics", DATE, "11:00", "12:00"),
    ]);
    expect(conflicts.length).toBe(0);
  });

  it("3. same date, back-to-back (end == next start) -> no conflict", () => {
    const conflicts = findOverlappingSchedules([
      entry("s1", "Math", DATE, "10:00", "11:00"),
      entry("s2", "Physics", DATE, "11:00", "12:00"),
    ]);
    expect(conflicts.length).toBe(0);
  });

  it("4. different dates, same times -> no conflict", () => {
    const conflicts = findOverlappingSchedules([
      entry("s1", "Math", "2027-11-10", "10:00", "11:00"),
      entry("s2", "Physics", "2027-11-11", "10:00", "11:00"),
    ]);
    expect(conflicts.length).toBe(0);
  });

  it("5. entries with missing date/time are skipped", () => {
    const conflicts = findOverlappingSchedules([
      entry("s1", "Math", DATE, "10:00", "11:00"),
      { subject: "s2", subjectName: "Physics" }, // no date/times
      { subject: "s3", subjectName: "Chem", examDate: DATE }, // no times
    ]);
    expect(conflicts.length).toBe(0);
  });

  it("6. conflictingSubjectKeys returns keys of all rows in conflict", () => {
    const keys = conflictingSubjectKeys([
      entry("s1", "Math", DATE, "10:00", "11:00"),
      entry("s2", "Physics", DATE, "10:30", "11:30"),
      entry("s3", "Chem", DATE, "12:00", "13:00"), // not in conflict
    ]);
    expect(keys.has("s1")).toBe(true);
    expect(keys.has("s2")).toBe(true);
    expect(keys.has("s3")).toBe(false);
  });

  it("7. toMinutes converts HH:mm correctly", () => {
    expect(toMinutes("10:30")).toBe(630);
    expect(toMinutes("09:00")).toBe(540);
    expect(toMinutes("23:59")).toBe(1439);
    expect(toMinutes("")).toBeNull();
    expect(toMinutes(null)).toBeNull();
  });

  it("8. dateKey normalizes ISO timestamps to YYYY-MM-DD", () => {
    expect(dateKey("2027-11-10")).toBe("2027-11-10");
    expect(dateKey("2027-11-10T09:30:00.000Z")).toBe("2027-11-10");
    expect(dateKey("")).toBeNull();
  });

  it("9. clearRowAndOverlapErrors clears edited row and all overlap-flagged partner rows while preserving range errors", () => {
    const errors = new Map([
      ["s1", { message: "Overlap", isOverlap: true }],
      ["s2", { message: "Overlap", isOverlap: true }],
      ["s3", { message: "Start time must be earlier than end time." }],
      ["__overlap__", { message: '"Math" and "Physics" overlap.', isOverlap: true }],
    ]);

    const next = clearRowAndOverlapErrors(errors, "s1");
    expect(next.has("s1")).toBe(false);
    expect(next.has("s2")).toBe(false);
    expect(next.has("__overlap__")).toBe(false);
    expect(next.has("s3")).toBe(true);
  });
});
