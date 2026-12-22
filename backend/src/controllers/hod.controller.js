const mongoose = require("mongoose");
const Teacher = require("../models/teacher.model");
const Subject = require("../models/subject.model");
const Department = require("../models/department.model");
const ApiResponse = require("../utils/ApiResponse");
const AppError = require("../utils/AppError");
const hodDashboardService = require("../services/hodDashboard.service");
const teacherSubjectAssignmentService = require("../services/teacherSubjectAssignment.service");

/**
 * GET HOD Dashboard Statistics
 * GET /api/hod/dashboard
 */
const getHodDashboard = async (req, res) => {
  try {
    // req.department is attached by hodMiddleware (works whether or not a Teacher record exists)
    const department = req.department;

    if (!department) {
      throw new AppError("Department not found for this HOD", 404, "DEPARTMENT_NOT_FOUND");
    }

    const collegeId = req.user.college_id;
    const teacher = req.teacher;

    const data = await hodDashboardService.getHodDashboardData({
      collegeId,
      department,
      teacher,
    });

    ApiResponse.success(res, data, "HOD dashboard data fetched successfully");
  } catch (error) {
    throw error;
  }
};

/**
 * GET HOD Profile
 * GET /api/hod/profile
 */
const getHodProfile = async (req, res) => {
  try {
    // Prefer Teacher record linked to this user (populated by middleware when available)
    const teacher = req.teacher || await Teacher.findOne({ user_id: req.user.id });
    const department = req.department || await Department.findOne({ hod_id: teacher?._id });

    if (!teacher || !department) {
      throw new AppError("HOD profile not found", 404, "HOD_PROFILE_NOT_FOUND");
    }

    ApiResponse.success(res, {
      teacher: {
        id: teacher._id,
        employeeId: teacher.employeeId,
        name: teacher.name,
        email: teacher.email,
        status: teacher.status,
        department: {
          id: department._id,
          name: department.name,
          code: department.code
        },
        dateOfJoining: teacher.dateOfJoining,
        specialization: teacher.specialization,
        phone: teacher.phone
      }
    }, "HOD profile fetched successfully");
  } catch (error) {
    throw error;
  }
};

/**
 * GET Department Details (for HOD's department)
 * GET /api/hod/department
 */
const getHodDepartment = async (req, res) => {
   try {
     // Department was already resolved by hodMiddleware (with or without a Teacher record)
     const department = req.department;
const departmentDetail = await Department.findById(department._id)
      .populate("hod_id", "name employeeId email mobileNumber");
 
     if (!departmentDetail) {
       throw new AppError("Department not found for this HOD", 404, "DEPARTMENT_NOT_FOUND");
     }
 
     ApiResponse.success(res, { department: departmentDetail }, "HOD department details fetched successfully");
   } catch (error) {
     throw error;
   }
 };

/**
 * GET Teachers in HOD's Department (with full profile fields & assigned subjects)
 * GET /api/hod/teachers
 */
const getHodTeachers = async (req, res) => {
  try {
    // Department was already resolved by hodMiddleware
    const department = req.department;

    if (!department) {
      throw new AppError("Department not found for this HOD", 404, "DEPARTMENT_NOT_FOUND");
    }

    const collegeId = req.college_id || req.user?.college_id;

    const [teachers, departmentSubjects] = await Promise.all([
      Teacher.find({
        department_id: department._id,
        ...(collegeId && { college_id: collegeId }),
      })
        .populate("user_id", "name email")
        .populate("courses", "name code")
        .populate("subjects", "name code semester credits subjectType")
        .select(
          "employeeId name email mobileNumber gender designation qualification experienceYears employmentType joiningDate address city state specialization status courses subjects",
        )
        .lean(),
      Subject.find({
        department_id: department._id,
        ...(collegeId && { college_id: collegeId }),
        status: "ACTIVE",
      })
        .populate("course_id", "name code")
        .select("name code semester credits subjectType course_id teacher_id")
        .lean(),
    ]);

    const subjectsByTeacher = new Map();
    for (const subj of departmentSubjects) {
      if (!subj.teacher_id) continue;
      const tid = String(subj.teacher_id);
      if (!subjectsByTeacher.has(tid)) subjectsByTeacher.set(tid, []);
      subjectsByTeacher.get(tid).push(subj);
    }

    const enrichedTeachers = teachers.map((t) => ({
      ...t,
      assignedSubjects: subjectsByTeacher.get(String(t._id)) || [],
    }));

    ApiResponse.success(
      res,
      { teachers: enrichedTeachers },
      "Teachers in department fetched successfully",
    );
  } catch (error) {
    throw error;
  }
};

/**
 * GET Subjects in HOD's Department
 * GET /api/hod/subjects
 */
const getHodSubjects = async (req, res) => {
  try {
    const department = req.department;
    if (!department) {
      throw new AppError("Department not found for this HOD", 404, "DEPARTMENT_NOT_FOUND");
    }

    const collegeId = req.college_id || req.user?.college_id;
    const subjects = await Subject.find({
      department_id: department._id,
      ...(collegeId && { college_id: collegeId }),
      status: "ACTIVE",
    })
      .populate("course_id", "name code")
      .populate("teacher_id", "name email employeeId")
      .select("name code semester credits subjectType course_id teacher_id")
      .sort({ semester: 1, name: 1 })
      .lean();

    ApiResponse.success(
      res,
      { subjects },
      "Department subjects fetched successfully",
    );
  } catch (error) {
    throw error;
  }
};

/**
 * PUT Assign/Update Subjects for a Teacher in HOD's Department
 * PUT /api/hod/teachers/:teacherId/subjects
 */
const assignHodTeacherSubjects = async (req, res) => {
  try {
    const department = req.department;
    if (!department) {
      throw new AppError("Department not found for this HOD", 404, "DEPARTMENT_NOT_FOUND");
    }

    const collegeId = req.college_id || req.user?.college_id;
    const { teacherId } = req.params;
    const { subjectIds } = req.body;

    if (!mongoose.Types.ObjectId.isValid(teacherId)) {
      throw new AppError("Invalid teacher ID", 400, "INVALID_TEACHER_ID");
    }

    if (!Array.isArray(subjectIds)) {
      throw new AppError("subjectIds must be an array", 400, "INVALID_REQUEST");
    }

    const normalizedIds = [
      ...new Set(subjectIds.map((id) => String(id).trim()).filter(Boolean)),
    ];

    for (const id of normalizedIds) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError(`Invalid subject ID: ${id}`, 400, "INVALID_SUBJECT_ID");
      }
    }

    const teacher = await Teacher.findOne({
      _id: teacherId,
      department_id: department._id,
      college_id: collegeId,
    });

    if (!teacher) {
      throw new AppError(
        "Teacher not found in your department",
        404,
        "TEACHER_NOT_FOUND",
      );
    }

    // Verify all requested subjects belong to HOD's department and are active
    if (normalizedIds.length > 0) {
      const validSubjects = await Subject.find({
        _id: { $in: normalizedIds },
        department_id: department._id,
        college_id: collegeId,
        status: "ACTIVE",
      })
        .select("_id")
        .lean();

      if (validSubjects.length !== normalizedIds.length) {
        throw new AppError(
          "One or more subjects do not belong to your department or are inactive",
          400,
          "SUBJECT_DEPARTMENT_MISMATCH",
        );
      }
    }

    // Determine subjects to unassign (currently assigned to this teacher in dept, not in requested list)
    const currentlyAssigned = await Subject.find({
      teacher_id: teacher._id,
      department_id: department._id,
      college_id: collegeId,
      status: "ACTIVE",
    })
      .select("_id")
      .lean();

    const targetSet = new Set(normalizedIds);
    const toUnassign = currentlyAssigned
      .map((s) => String(s._id))
      .filter((id) => !targetSet.has(id));

    for (const subjectId of toUnassign) {
      await teacherSubjectAssignmentService.unassignSubjectFromTeacher(
        teacher._id,
        subjectId,
        collegeId,
      );
    }

    const assignmentErrors = [];
    for (const subjectId of normalizedIds) {
      try {
        await teacherSubjectAssignmentService.assignSubjectToTeacher(
          teacher._id,
          subjectId,
          collegeId,
        );
      } catch (err) {
        assignmentErrors.push({
          subjectId,
          message: err.message,
          code: err.code,
        });
      }
    }

    if (assignmentErrors.length > 0 && assignmentErrors.length === normalizedIds.length) {
      throw new AppError(
        assignmentErrors[0].message || "Failed to assign subjects",
        400,
        assignmentErrors[0].code || "ASSIGNMENT_FAILED",
      );
    }

    const { subjects: assignedSubjects } =
      await teacherSubjectAssignmentService.getTeacherSubjects(
        teacher._id,
        collegeId,
      );

    ApiResponse.success(
      res,
      {
        teacherId: teacher._id,
        assignedSubjects,
        unassignedCount: toUnassign.length,
        errors: assignmentErrors,
      },
      assignmentErrors.length > 0
        ? "Subjects partially updated (some subjects could not be assigned)"
        : "Teacher subjects updated successfully",
    );
  } catch (error) {
    throw error;
  }
};

module.exports = {
  getHodDashboard,
  getHodProfile,
  getHodDepartment,
  getHodTeachers,
  getHodSubjects,
  assignHodTeacherSubjects,
};