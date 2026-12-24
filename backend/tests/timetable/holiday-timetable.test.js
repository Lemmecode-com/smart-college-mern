const mongoose = require("mongoose");

jest.mock("../../src/models/timetable.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableSlot.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/models/timetableException.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/services/scheduleCache.service", () => ({
  cache: {
    get: jest.fn(() => null),
    set: jest.fn(),
    generateKey: jest.fn(() => "test-cache-key"),
    invalidateTimetable: jest.fn(),
  },
}));

const Timetable = require("../../src/models/timetable.model");
const TimetableSlot = require("../../src/models/timetableSlot.model");
const TimetableException = require("../../src/models/timetableException.model");
const { getWeeklyTimetableById } = require("../../src/controllers/timetable.controller");
const { generateSchedule } = require("../../src/services/timetableSchedule.service");

const makeChainable = (result) => {
  const chain = {
    populate: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    select: jest.fn(() => chain),
    lean: jest.fn(() => Promise.resolve(result)),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
};

describe("Weekly Timetable Holiday Correctness (Full-day vs Single-slot & IST dates)", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const timetableId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const friSlot1Id = new mongoose.Types.ObjectId();
  const friSlot2Id = new mongoose.Types.ObjectId();

  const sampleTimetable = {
    _id: timetableId,
    college_id: collegeId,
    department_id: deptId,
    course_id: { _id: courseId, name: "Primary", yearLabels: [] },
    semester: 2,
    division: "A",
    academicYear: "2026-2027",
    name: "1st Standard - Sem 2 (2026-2027) - Div A",
    status: "PUBLISHED",
    workingDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT"],
    startDate: new Date("2026-07-01T00:00:00.000Z"),
    endDate: new Date("2027-06-30T00:00:00.000Z"),
  };

  const friSlot1 = {
    _id: friSlot1Id,
    timetable_id: timetableId,
    day: "FRI",
    startTime: "09:00",
    endTime: "10:00",
    slotType: "LECTURE",
    room: "A-1",
    subject_id: { _id: new mongoose.Types.ObjectId(), name: "Sanskrit-I" },
    teacher_id: { _id: new mongoose.Types.ObjectId(), name: "Dr. Teacher" },
    toObject() {
      return {
        _id: this._id,
        timetable_id: this.timetable_id,
        day: this.day,
        startTime: this.startTime,
        endTime: this.endTime,
        slotType: this.slotType,
        room: this.room,
        subject_id: this.subject_id,
        teacher_id: this.teacher_id,
      };
    },
  };

  const friSlot2 = {
    _id: friSlot2Id,
    timetable_id: timetableId,
    day: "FRI",
    startTime: "10:00",
    endTime: "11:00",
    slotType: "TUTORIAL",
    room: "A-2",
    subject_id: { _id: new mongoose.Types.ObjectId(), name: "Mathematics" },
    teacher_id: { _id: new mongoose.Types.ObjectId(), name: "Prof. Rao" },
    toObject() {
      return {
        _id: this._id,
        timetable_id: this.timetable_id,
        day: this.day,
        startTime: this.startTime,
        endTime: this.endTime,
        slotType: this.slotType,
        room: this.room,
        subject_id: this.subject_id,
        teacher_id: this.teacher_id,
      };
    },
  };

  beforeEach(() => {
    jest.useFakeTimers();
    // Fix "today" to Wednesday 23 Dec 2026 in local time (IST week: Mon Dec 21 - Sun Dec 27)
    jest.setSystemTime(new Date(2026, 11, 23, 10, 0, 0));
    jest.clearAllMocks();
    Timetable.findOne.mockImplementation(() => makeChainable({ ...sampleTimetable }));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("handles full-day holiday (slot_id: null) consistently on /weekly and /schedule without dropping template slots", async () => {
    const fullDayHolidayExc = {
      _id: new mongoose.Types.ObjectId(),
      timetable_id: timetableId,
      slot_id: null,
      type: "HOLIDAY",
      status: "APPROVED",
      isActive: true,
      // Local midnight Dec 25, 2026 (matches 2026-12-24T18:30:00.000Z in IST)
      exceptionDate: new Date(2026, 11, 25, 0, 0, 0),
      reason: "Due to holiday for Chrismas",
    };

    TimetableSlot.find.mockImplementation(() => makeChainable([friSlot1]));
    TimetableException.find.mockImplementation(() => makeChainable([fullDayHolidayExc]));

    // 1. /weekly response includes day-level holidays.FRI AND preserves friSlot1 with HOLIDAY status
    const req = {
      params: { timetableId: timetableId.toString() },
      query: {},
      college_id: collegeId,
      user: { id: "u-hod", role: "HOD" },
    };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await getWeeklyTimetableById(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const body = res.json.mock.calls[0][0];
    expect(body.data.holidays).toEqual({
      FRI: {
        exceptionId: fullDayHolidayExc._id,
        date: "2026-12-25",
        reason: "Due to holiday for Chrismas",
        isFullDay: true,
      },
    });
    expect(body.data.weekly.FRI).toHaveLength(1);
    expect(body.data.weekly.FRI[0].status).toBe("HOLIDAY");
    expect(body.data.weekly.FRI[0].exception.reason).toBe("Due to holiday for Chrismas");

    // 2. Default /schedule generateSchedule preserves legacy consumer output (synthetic holiday marker only)
    const defaultSchedule = await generateSchedule(
      timetableId.toString(),
      new Date(2026, 11, 21),
      new Date(2026, 11, 27),
      {},
      collegeId.toString(),
    );

    const defaultFri = defaultSchedule.schedule.find((d) => d.dayName === "FRI");
    expect(defaultFri).toBeDefined();
    expect(defaultFri.date).toBe("2026-12-25");
    expect(defaultFri.isHoliday).toBe(true);
    expect(defaultFri.slots).toHaveLength(1);
    expect(defaultFri.slots[0].isHolidayOnly).toBe(true);

    // 3. Weekly management /schedule (includeHolidayTemplateSlots: true) retains template slots alongside marker
    const schedule = await generateSchedule(
      timetableId.toString(),
      new Date(2026, 11, 21),
      new Date(2026, 11, 27),
      { includeHolidayTemplateSlots: true },
      collegeId.toString(),
    );

    const friSchedule = schedule.schedule.find((d) => d.dayName === "FRI");
    expect(friSchedule).toBeDefined();
    expect(friSchedule.date).toBe("2026-12-25");
    expect(friSchedule.isHoliday).toBe(true);
    expect(friSchedule.isFullDayHoliday).toBe(true);
    expect(friSchedule.holidayReason).toBe("Due to holiday for Chrismas");
    // Contains synthetic marker + real template slot
    expect(friSchedule.slots.some((s) => s.isHolidayOnly)).toBe(true);
    const realSlot = friSchedule.slots.find((s) => !s.isHolidayOnly);
    expect(realSlot).toBeDefined();
    expect(realSlot.status).toBe("HOLIDAY");
    expect(realSlot.subject_id.name).toBe("Sanskrit-I");
  });

  it("handles single-slot holiday (slot_id set) without marking the whole day or other Friday slots", async () => {
    const singleSlotHolidayExc = {
      _id: new mongoose.Types.ObjectId(),
      timetable_id: timetableId,
      slot_id: { _id: friSlot1Id },
      type: "HOLIDAY",
      status: "APPROVED",
      isActive: true,
      exceptionDate: new Date(2026, 11, 25, 0, 0, 0),
      reason: "Lab maintenance break",
    };

    TimetableSlot.find.mockImplementation(() => makeChainable([friSlot1, friSlot2]));
    TimetableException.find.mockImplementation(() => makeChainable([singleSlotHolidayExc]));

    // 1. /weekly does NOT set holidays.FRI and only marks friSlot1 as HOLIDAY
    const req = {
      params: { timetableId: timetableId.toString() },
      query: {},
      college_id: collegeId,
      user: { id: "u-hod", role: "HOD" },
    };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await getWeeklyTimetableById(req, res);

    const body = res.json.mock.calls[0][0];
    expect(body.data.holidays).toEqual({});
    expect(body.data.weekly.FRI).toHaveLength(2);
    expect(body.data.weekly.FRI[0].status).toBe("HOLIDAY");
    expect(body.data.weekly.FRI[1].status).toBeUndefined();

    // 2. /schedule does NOT set isFullDayHoliday on FRI and keeps friSlot2 as SCHEDULED
    const schedule = await generateSchedule(
      timetableId.toString(),
      new Date(2026, 11, 21),
      new Date(2026, 11, 27),
      {},
      collegeId.toString(),
    );

    const friSchedule = schedule.schedule.find((d) => d.dayName === "FRI");
    expect(friSchedule).toBeDefined();
    expect(friSchedule.date).toBe("2026-12-25");
    expect(friSchedule.isHoliday).toBeUndefined();
    expect(friSchedule.isFullDayHoliday).toBeUndefined();
    expect(friSchedule.slots).toHaveLength(2);
    expect(friSchedule.slots[0].status).toBe("HOLIDAY");
    expect(friSchedule.slots[1].status).toBe("SCHEDULED");
  });
});
