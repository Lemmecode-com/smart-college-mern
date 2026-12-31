const mongoose = require("mongoose");

jest.mock("../../src/models/timetableSlot.model", () => {
  const actual = jest.requireActual("../../src/models/timetableSlot.model");
  actual.findOne = jest.fn();
  actual.create = jest.fn();
  actual.findOneAndUpdate = jest.fn();
  return actual;
});

jest.mock("../../src/models/timetable.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/department.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/teacher.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/subject.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/services/scheduleCache.service", () => ({
  cache: { invalidateTimetable: jest.fn() },
}));

jest.mock("../../src/services/exceptionValidation.service", () => ({
  findTeacherConflictSlot: jest.fn().mockResolvedValue(null),
}));

const TimetableSlot = require("../../src/models/timetableSlot.model");
const Timetable = require("../../src/models/timetable.model");
const Department = require("../../src/models/department.model");
const Teacher = require("../../src/models/teacher.model");
const Subject = require("../../src/models/subject.model");
const TimetableException = require("../../src/models/timetableException.model");
const { addSlot, updateSlot } = require("../../src/controllers/timetableSlot.controller");

describe("Timetable Room Uppercase Normalization (#628)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("normalizes room to trimmed uppercase in TimetableSlot and TimetableException schemas", () => {
    const slot = new TimetableSlot({
      college_id: new mongoose.Types.ObjectId(),
      department_id: new mongoose.Types.ObjectId(),
      course_id: new mongoose.Types.ObjectId(),
      timetable_id: new mongoose.Types.ObjectId(),
      day: "MON",
      startTime: "09:00",
      endTime: "10:00",
      subject_id: new mongoose.Types.ObjectId(),
      teacher_id: new mongoose.Types.ObjectId(),
      room: "  a-101  ",
    });
    expect(slot.room).toBe("A-101");

    const exc = new TimetableException({
      college_id: new mongoose.Types.ObjectId(),
      timetable_id: new mongoose.Types.ObjectId(),
      exceptionDate: new Date(),
      type: "ROOM_CHANGE",
      reason: "Lab maintenance",
      newRoom: " lab-2 ",
      extraSlot: {
        startTime: "10:00",
        endTime: "11:00",
        room: "sem-hall-1",
      },
    });
    expect(exc.newRoom).toBe("LAB-2");
    expect(exc.extraSlot.room).toBe("SEM-HALL-1");
  });

  it("normalizes room to uppercase in addSlot and updateSlot controllers", async () => {
    const collegeId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const ttId = new mongoose.Types.ObjectId();
    const subjId = new mongoose.Types.ObjectId();
    const teacherId = new mongoose.Types.ObjectId();
    const slotId = new mongoose.Types.ObjectId();

    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      course_id: courseId,
      semester: 1,
      academicYear: "2026-2027",
      status: "DRAFT",
    });
    Subject.findOne.mockResolvedValue({
      _id: subjId,
      name: "Algorithms",
      semester: 1,
      teacher_id: teacherId,
    });
    Teacher.findOne.mockResolvedValue({ _id: teacherId, name: "Prof. Rao" });
    TimetableSlot.findOne.mockResolvedValueOnce(null); // no time conflict
    TimetableSlot.create.mockImplementation(async (doc) => ({ _id: slotId, ...doc }));

    const addReq = {
      college_id: collegeId,
      user: { id: new mongoose.Types.ObjectId(), role: "HOD" },
      body: {
        timetable_id: String(ttId),
        semester: 1,
        day: "MON",
        startTime: "09:00",
        endTime: "10:00",
        subject_id: String(subjId),
        teacher_id: String(teacherId),
        room: " lab-3 ",
      },
    };
    const addRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    await addSlot(addReq, addRes, jest.fn());

    expect(TimetableSlot.create).toHaveBeenCalledWith(
      expect.objectContaining({ room: "LAB-3" }),
    );
    expect(addRes.status).toHaveBeenCalledWith(201);

    // updateSlot
    TimetableSlot.findOne.mockResolvedValueOnce({
      _id: slotId,
      timetable_id: ttId,
      subject_id: subjId,
      teacher_id: teacherId,
      day: "MON",
      startTime: "09:00",
      endTime: "10:00",
    });
    Department.findOne.mockResolvedValue({ _id: deptId, hod_id: teacherId });
    TimetableSlot.findOneAndUpdate.mockResolvedValue({ _id: slotId, room: "B-204" });

    const updateReq = {
      college_id: collegeId,
      user: { id: new mongoose.Types.ObjectId(), role: "HOD" },
      params: { slotId: String(slotId) },
      body: { room: " b-204 " },
    };
    const updateRes = { json: jest.fn() };

    await updateSlot(updateReq, updateRes, jest.fn());

    expect(TimetableSlot.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: String(slotId), college_id: collegeId },
      expect.objectContaining({ room: "B-204" }),
      { new: true },
    );
  });
});
