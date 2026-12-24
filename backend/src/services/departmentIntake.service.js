const mongoose = require("mongoose");
const Course = require("../models/course.model");
const Student = require("../models/student.model");
const AppError = require("../utils/AppError");
const { STUDENT_STATUS } = require("../utils/constants");

const ACTIVE_ADMISSION_STATUSES = [
  STUDENT_STATUS.APPROVED,
  STUDENT_STATUS.ENROLLED,
  STUDENT_STATUS.OFFER_MADE,
  STUDENT_STATUS.SEAT_CONFIRMED,
];

const toObjectId = (id) => {
  if (!id) return null;
  return id instanceof mongoose.Types.ObjectId
    ? id
    : new mongoose.Types.ObjectId(String(id));
};

/**
 * Aggregate active course capacity and active admitted/enrolled students
 * grouped by department_id for a college.
 */
exports.getDepartmentsIntakeStats = async ({ collegeId, departmentIds = null }) => {
  const collegeObjectId = toObjectId(collegeId);
  if (!collegeObjectId) return new Map();

  if (Array.isArray(departmentIds) && departmentIds.length === 0) {
    return new Map();
  }

  const deptFilter = Array.isArray(departmentIds)
    ? { department_id: { $in: departmentIds.map(toObjectId).filter(Boolean) } }
    : {};

  const [courseCapacityAgg, enrolledStudentsAgg] = await Promise.all([
    Course.aggregate([
      {
        $match: {
          college_id: collegeObjectId,
          status: "ACTIVE",
          isActive: { $ne: false },
          ...deptFilter,
        },
      },
      {
        $group: {
          _id: "$department_id",
          allocatedCourseCapacity: { $sum: "$maxStudents" },
          activeCourseCount: { $sum: 1 },
        },
      },
    ]),
    Student.aggregate([
      {
        $match: {
          college_id: collegeObjectId,
          status: { $in: ACTIVE_ADMISSION_STATUSES },
          ...deptFilter,
        },
      },
      {
        $group: {
          _id: "$department_id",
          enrolledStudentsCount: {
            $sum: {
              $cond: [{ $eq: ["$status", STUDENT_STATUS.ENROLLED] }, 1, 0],
            },
          },
          occupiedSeatsCount: { $sum: 1 },
        },
      },
    ]),
  ]);

  const statsMap = new Map();

  for (const row of courseCapacityAgg) {
    if (!row._id) continue;
    const key = String(row._id);
    statsMap.set(key, {
      allocatedCourseCapacity: row.allocatedCourseCapacity || 0,
      activeCourseCount: row.activeCourseCount || 0,
      enrolledStudentsCount: 0,
      occupiedSeatsCount: 0,
    });
  }

  for (const row of enrolledStudentsAgg) {
    if (!row._id) continue;
    const key = String(row._id);
    const existing = statsMap.get(key) || {
      allocatedCourseCapacity: 0,
      activeCourseCount: 0,
      enrolledStudentsCount: 0,
      occupiedSeatsCount: 0,
    };
    existing.enrolledStudentsCount = row.enrolledStudentsCount || 0;
    existing.occupiedSeatsCount = row.occupiedSeatsCount || 0;
    statsMap.set(key, existing);
  }

  return statsMap;
};

/**
 * Merge aggregated intake/capacity/enrolled counts onto a Department document/object.
 */
exports.enrichDepartmentWithIntakeStats = (department, statsMap) => {
  const plain =
    typeof department?.toObject === "function"
      ? department.toObject()
      : { ...department };

  const stats = statsMap?.get(String(plain._id)) || {
    allocatedCourseCapacity: 0,
    activeCourseCount: 0,
    enrolledStudentsCount: 0,
    occupiedSeatsCount: 0,
  };

  const sanctioned = Number(plain.sanctionedStudentIntake) || 0;
  const allocated = Number(stats.allocatedCourseCapacity) || 0;
  const enrolledCount = Number(stats.enrolledStudentsCount) || 0;
  const occupiedCount = Number(stats.occupiedSeatsCount) || 0;

  return {
    ...plain,
    allocatedCourseCapacity: allocated,
    activeCourseCount: Number(stats.activeCourseCount) || 0,
    enrolledStudentsCount: enrolledCount,
    occupiedSeatsCount: occupiedCount,
    pendingEnrollmentCount: Math.max(0, occupiedCount - enrolledCount),
    remainingIntake: Math.max(0, sanctioned - allocated),
    isOverAllocated: allocated > sanctioned,
  };
};

exports.enrichDepartmentsList = async (departments, collegeId) => {
  if (!Array.isArray(departments) || departments.length === 0) {
    return [];
  }
  const statsMap = await exports.getDepartmentsIntakeStats({
    collegeId,
    departmentIds: departments.map((d) => d._id),
  });
  return departments.map((d) =>
    exports.enrichDepartmentWithIntakeStats(d, statsMap),
  );
};

/**
 * Compute sum of maxStudents for active courses in a department,
 * optionally excluding a specific course (for updates).
 */
exports.getDepartmentAllocatedCapacity = async ({
  collegeId,
  departmentId,
  excludeCourseId = null,
}) => {
  const match = {
    college_id: toObjectId(collegeId),
    department_id: toObjectId(departmentId),
    status: "ACTIVE",
    isActive: { $ne: false },
  };

  if (excludeCourseId) {
    match._id = { $ne: toObjectId(excludeCourseId) };
  }

  const agg = await Course.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        allocatedCapacity: { $sum: "$maxStudents" },
        activeCourseCount: { $sum: 1 },
      },
    },
  ]);

  return {
    allocatedCapacity: agg[0]?.allocatedCapacity || 0,
    activeCourseCount: agg[0]?.activeCourseCount || 0,
  };
};

/**
 * Count occupied student seats inside a specific course.
 */
exports.getCourseOccupiedSeatsCount = async ({ collegeId, courseId }) => {
  return Student.countDocuments({
    college_id: toObjectId(collegeId),
    course_id: toObjectId(courseId),
    status: { $in: ACTIVE_ADMISSION_STATUSES },
  });
};

/**
 * Ensure assigning `requestedCourseMax` active seats inside `department`
 * keeps SUM(active Course.maxStudents) <= department.sanctionedStudentIntake.
 */
exports.assertDepartmentIntakeCapacity = async ({
  collegeId,
  department,
  requestedCourseMax,
  excludeCourseId = null,
}) => {
  const { allocatedCapacity } = await exports.getDepartmentAllocatedCapacity({
    collegeId,
    departmentId: department._id,
    excludeCourseId,
  });

  const sanctionedIntake = Number(department.sanctionedStudentIntake) || 0;
  const requested = Number(requestedCourseMax) || 0;
  const projectedAllocated = allocatedCapacity + requested;
  const remainingCapacity = Math.max(0, sanctionedIntake - allocatedCapacity);

  if (projectedAllocated > sanctionedIntake) {
    throw new AppError(
      `Total active course capacity (${projectedAllocated}) exceeds department "${department.name}" sanctioned intake (${sanctionedIntake}). Remaining available capacity: ${remainingCapacity} seat(s).`,
      400,
      "DEPARTMENT_INTAKE_EXCEEDED",
      {
        departmentId: String(department._id),
        departmentName: department.name,
        sanctionedStudentIntake: sanctionedIntake,
        currentAllocatedCapacity: allocatedCapacity,
        remainingCapacity,
        requestedCapacity: requested,
        projectedAllocatedCapacity: projectedAllocated,
      },
    );
  }

  return {
    sanctionedStudentIntake: sanctionedIntake,
    currentAllocatedCapacity: allocatedCapacity,
    remainingCapacity,
    projectedAllocatedCapacity: projectedAllocated,
  };
};

exports.ACTIVE_ADMISSION_STATUSES = ACTIVE_ADMISSION_STATUSES;
