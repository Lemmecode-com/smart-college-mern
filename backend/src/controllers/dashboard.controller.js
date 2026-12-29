const Student = require("../models/student.model");
const Teacher = require("../models/teacher.model");
const Course = require("../models/course.model");
const Department = require("../models/department.model");
const AttendanceRecord = require("../models/attendanceRecord.model");
const AttendanceSession = require("../models/attendanceSession.model");
const StudentFee = require("../models/studentFee.model");
const College = require("../models/college.model");
const Timetable = require("../models/timetable.model");
const TimetableSlot = require("../models/timetableSlot.model");
const Notification = require("../models/notification.model");
const NotificationRead = require("../models/notificationRead.model");
const Inquiry = require("../models/inquiry.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const { getNotificationVisibilityQuery } = require("../services/notificationVisibility.service");
const { parseLocalDateSafe, getDayName } = require("../utils/date.utils");
const {
  filterSlotsForDateAcrossTimetables,
} = require("../utils/timetableWeek.util");
const { getActiveStudentFee } = require("../services/studentFee.service");

const aggregateDepartmentDistribution = async (Model, collegeId) => {
  const [counts, departments] = await Promise.all([
    Model.aggregate([
      { $match: { college_id: collegeId } },
      { $group: { _id: "$department_id", count: { $sum: 1 } } },
    ]),
    Department.find({ college_id: collegeId }).select("_id name").lean(),
  ]);
  const knownIds = new Set(departments.map((department) => department._id.toString()));
  const countsByDepartment = new Map();
  let unassignedCount = 0;

  counts.forEach(({ _id, count }) => {
    const id = _id?.toString();
    if (id && knownIds.has(id)) {
      countsByDepartment.set(id, count);
    } else {
      unassignedCount += count;
    }
  });

  const distribution = departments.map((department) => ({
    id: department._id.toString(),
    name: department.name,
    count: countsByDepartment.get(department._id.toString()) || 0,
  }));
  if (unassignedCount > 0) {
    distribution.push({
      id: "unassigned",
      name: "Unassigned department",
      count: unassignedCount,
    });
  }
  return distribution.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

/**
 * 👨‍🎓 STUDENT DASHBOARD
 */
exports.studentDashboard = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const collegeId = req.college_id;

    if (!userId || !collegeId) {
      throw new AppError(
        "User ID or College ID missing",
        400,
        "INVALID_REQUEST",
      );
    }

    /* =====================================================
       1️⃣ STUDENT PROFILE
    ===================================================== */

    // ✅ Use user_id instead of _id
    const student = await Student.findOne({
      user_id: userId,
      college_id: collegeId,
    })
      .populate("course_id", "name")
      .populate("department_id", "name")
      .select("user_id college_id department_id course_id currentSemester currentAcademicYear approvedAt createdAt fullName enrollmentNumber division")
      .lean();

    if (!student) {
      throw new AppError("Student not found", 404, "STUDENT_NOT_FOUND");
    }

    /* =====================================================
       2️⃣ DATE & DAY CALCULATION
    ===================================================== */
    // Use client-provided date if available (timezone-safe), otherwise fall back to server date
    let todayDate;
    if (req.query.date) {
      // Validate YYYY-MM-DD format
      const dateStr = req.query.date;
      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      if (dateRegex.test(dateStr)) {
        // Parse using timezone-safe utility (treats YYYY-MM-DD as local date)
        todayDate = parseLocalDateSafe(dateStr);
      }
    }
    // Fallback to server date if no valid client date provided
    if (!todayDate) {
      todayDate = new Date();
    }
    const dayName = getDayName(todayDate);

    /* =====================================================
       3️⃣ CONCURRENT SUB-QUERIES (PROMISE.ALL)
       - Attendance aggregation
       - Today's timetable lookup (Timetable + TimetableSlot)
       - Fee summary lookup
       - Latest notifications chain (NotificationRead -> Notification)
    ===================================================== */

    // ⚡ Sub-query 1: Attendance aggregate
    const fetchAttendance = async () => {
      const attendanceStats = await AttendanceRecord.aggregate([
        {
          $match: {
            student_id: student._id,
            college_id: collegeId,
          },
        },
        {
          $lookup: {
            from: "attendancesessions",
            localField: "session_id",
            foreignField: "_id",
            as: "session",
          },
        },
        {
          $unwind: "$session",
        },
        {
          $lookup: {
            from: "subjects",
            localField: "session.subject_id",
            foreignField: "_id",
            as: "subject",
          },
        },
        {
          $unwind: "$subject",
        },
        {
          $group: {
            _id: "$subject._id",
            subjectName: { $first: "$subject.name" },
            subjectCode: { $first: "$subject.code" },
            total: { $sum: 1 },
            present: {
              $sum: { $cond: [{ $eq: ["$status", "PRESENT"] }, 1, 0] },
            },
          },
        },
      ]);

      const total = attendanceStats.reduce((sum, s) => sum + s.total, 0);
      const present = attendanceStats.reduce((sum, s) => sum + s.present, 0);
      const absent = total - present;
      const percentage = total > 0 ? Math.round((present / total) * 100) : 0;

      const subjectWiseAttendance = attendanceStats.map((stat) => ({
        subject: stat.subjectName || "Unknown",
        code: stat.subjectCode || "N/A",
        total: stat.total || 0,
        present: stat.present || 0,
        percentage:
          stat.total > 0 ? Math.round((stat.present / stat.total) * 100) : 0,
      }));

      return {
        attendanceSummary: {
          total: total || 0,
          present: present || 0,
          absent: absent || 0,
          percentage: percentage || 0,
          warning: percentage < 75,
        },
        subjectWiseAttendance,
      };
    };

    // ⚡ Sub-query 2: Today's timetable slots
    const fetchTodaysTimetable = async () => {
      try {
        const semester = Number(student.currentSemester);
        const academicYear = student.currentAcademicYear;

        // Build timetable query matching student's context
        // Only PUBLISHED timetables are visible to students
        const timetableQuery = {
          college_id: collegeId,
          department_id: student.department_id?._id || student.department_id,
          course_id: student.course_id?._id || student.course_id,
          semester,
          academicYear,
          status: "PUBLISHED",
        };

        // Division filtering with null fallback (same as getStudentTodayTimetable)
        if (student.division) {
          timetableQuery.$or = [
            { division: student.division },
            { division: null },
          ];
        } else {
          timetableQuery.division = null;
        }

        const matchingTimetables = await Timetable.find(timetableQuery)
          .select("_id semester academicYear division customizedWeeks")
          .lean();

        const timetableIds = matchingTimetables.map((t) => t._id);
        const customWeeksByTt = new Map(
          matchingTimetables.map((t) => [String(t._id), t.customizedWeeks || []]),
        );

        if (timetableIds.length > 0) {
          const allTodaySlots = await TimetableSlot.find({
            college_id: collegeId,
            day: dayName,
            timetable_id: { $in: timetableIds },
          })
            .populate("subject_id", "name code")
            .populate("teacher_id", "name")
            .sort({ startTime: 1 })
            .limit(40)
            .lean();

          const todaySlots = filterSlotsForDateAcrossTimetables(
            allTodaySlots,
            today,
            customWeeksByTt,
          ).slice(0, 20);

          return todaySlots.map((slot) => ({
            subject: slot.subject_id?.name || "No Subject",
            code: slot.subject_id?.code || "N/A",
            teacher: slot.teacher_id?.name || "TBA",
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: slot.room || "TBA",
            slotType: slot.slotType || "Regular",
          }));
        }
        return [];
      } catch (timetableError) {
        return [];
      }
    };

    // ⚡ Sub-query 3: Fee summary lookup via authoritative reader
    const fetchFeeSummary = async () => {
      const fee = await getActiveStudentFee(student._id, collegeId, {
        student,
        select: "college_id totalFee paidAmount",
        lean: true,
      });

      if (!fee) return null;

      // Validate tenant defensively: if college_id is present, ensure it matches collegeId
      if (fee.college_id && String(fee.college_id) !== String(collegeId)) {
        return null;
      }

      const due = fee.totalFee - fee.paidAmount;

      return {
        totalFee: fee.totalFee,
        paid: fee.paidAmount,
        due,
        paymentStatus:
          due === 0 ? "PAID" : due < fee.totalFee ? "PARTIAL" : "DUE",
      };
    };

    // ⚡ Sub-query 4: Latest notifications chain (NotificationRead -> Notification)
    const fetchLatestNotifications = async () => {
      const readRecords = await NotificationRead.find({
        user_id: student.user_id,
      })
        .select("notification_id")
        .lean();

      const readIds = readRecords.map((r) => r.notification_id);

      const visibilityQuery = await getNotificationVisibilityQuery({
        collegeId: req.college_id,
        role: req.user.role,
        userId: req.user.id,
        studentProfile: {
          department_id: student.department_id?._id || student.department_id,
          course_id: student.course_id?._id || student.course_id,
          currentSemester: student.currentSemester,
          approvedAt: student.approvedAt,
          createdAt: student.createdAt,
        },
      });

      const rawNotifications = await Notification.find({
        ...visibilityQuery,
        _id: { $nin: readIds },
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

      return rawNotifications.map((n) => ({
        _id: n._id,
        title: n.title,
        message: n.message,
        type: n.type,
        actionUrl: n.actionUrl,
        createdAt: n.createdAt,
      }));
    };

    // Execute independent queries in parallel
    const [
      attendanceData,
      todaysTimetable,
      feeSummary,
      latestNotifications,
    ] = await Promise.all([
      fetchAttendance(),
      fetchTodaysTimetable(),
      fetchFeeSummary(),
      fetchLatestNotifications(),
    ]);

    /* =====================================================
       4️⃣ FINAL RESPONSE
    ===================================================== */

    ApiResponse.success(
      res,
      {
        student: {
          name: student.fullName || "Student",
          enrollmentNumber: student.enrollmentNumber || "N/A",
          course: student.course_id?.name || "Not Assigned",
          department: student.department_id?.name || "Not Assigned",
          semester: student.currentSemester || student.semester || null,
        },

        attendanceSummary: attendanceData.attendanceSummary,
        subjectWiseAttendance: attendanceData.subjectWiseAttendance,
        todaysTimetable,
        feeSummary,
        latestNotifications: latestNotifications || [],
      },
      "Dashboard data fetched successfully",
    );
  } catch (error) {
    console.error("❌ [DASHBOARD] Student Dashboard Error:", error);
    console.error("❌ [DASHBOARD] Error Stack:", error.stack);
    next(error);
  }
};

/**
 * 👩‍🏫 TEACHER DASHBOARD
 */
exports.teacherDashboard = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const collegeId = req.college_id;

    // 🔹 Get Teacher Info
    const teacher = await Teacher.findOne({
      user_id: userId,
      college_id: collegeId,
    }).select("name email employeeId designation department_id")
      .populate("department_id", "name");

    if (!teacher) {
      throw new AppError("Teacher not found", 404, "TEACHER_NOT_FOUND");
    }

    // 🔹 Get Sessions
    const sessions = await AttendanceSession.find({
      teacher_id: teacher._id,
      college_id: collegeId,
    })
      .populate("course_id", "name code")
      .populate("subject_id", "name code")
      .populate("department_id", "name code")
      .sort({ createdAt: -1 });

    // 🔹 Attendance Records
    const records = await AttendanceRecord.find({
      markedBy: teacher._id,
    });

    // 🔹 Stats Calculations
    const totalLecturesTaken = sessions.length;
    const openSessions = sessions.filter((s) => s.status === "OPEN").length;
    const closedSessions = sessions.filter((s) => s.status === "CLOSED").length;

    const totalPresent = records.filter((r) => r.status === "PRESENT").length;
    const totalAbsent = records.filter((r) => r.status === "ABSENT").length;

    const attendanceMarked = records.length;

    const attendancePercentage =
      attendanceMarked > 0
        ? ((totalPresent / attendanceMarked) * 100).toFixed(2)
        : 0;

    const totalStudentsHandled = sessions.reduce(
      (sum, s) => sum + (s.totalStudents || 0),
      0,
    );

    // Check if teacher is HOD of their department
    let isHod = false;
    if (teacher.department_id) {
      const department = await Department.findOne({
        _id: teacher.department_id,
        hod_id: teacher._id,
        college_id: collegeId,
      });
      isHod = !!department;
    }

    ApiResponse.success(
      res,
      {
        teacher: {
          name: teacher.name,
          email: teacher.email,
          employeeId: teacher.employeeId,
          designation: teacher.designation,
          isHod,
        },
        stats: {
          totalLecturesTaken,
          openSessions,
          closedSessions,
          attendanceMarked,
          totalStudentsHandled,
          totalPresent,
          totalAbsent,
          attendancePercentage,
        },
        recentLectures: sessions.slice(0, 5).map((session) => {
          const dept = session.department_id || teacher.department_id;
          return {
            ...session.toObject(),
            department_id: dept ? { _id: dept._id, name: dept.name } : null,
          };
        }),
      },
      "Teacher dashboard data fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 👩‍🏫 COLLEGE ADMIN DASHBOARD
 * Optimized: Uses countDocuments() instead of loading full records
 */
exports.collegeAdminDashboard = async (req, res, next) => {
  try {
    if (!req.college_id) {
      throw new AppError(
        "College ID not available. Please login again.",
        403,
        "COLLEGE_ID_MISSING",
      );
    }

    const collegeId = req.college_id;

    const college = await College.findById(collegeId).select(
      "name code email establishedYear logo registrationUrl logoDocumentId setupCompleted",
    );

    if (!college) {
      throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
    }

    // 🔥 OPTIMIZED: Use countDocuments() instead of loading all records
    const activeStudentStatuses = ["APPROVED", "ENROLLED", "OFFER_MADE", "SEAT_CONFIRMED"];
    const [
      totalStudents,
      totalTeachers,
      totalDepartments,
      totalCourses,
      pendingAdmissionsCount,
      activeStudentsCount,
      studentsByDepartment,
      teachersByDepartment,
      coursesByDepartment,
      studentsByStatus,
      monthlyAdmissions,
    ] = await Promise.all([
      Student.countDocuments({ college_id: collegeId }),
      Teacher.countDocuments({ college_id: collegeId }),
      Department.countDocuments({ college_id: collegeId }),
      Course.countDocuments({ college_id: collegeId }),
      Student.countDocuments({ college_id: collegeId, status: "PENDING" }),
      Student.countDocuments({ college_id: collegeId, status: { $in: activeStudentStatuses } }),
      aggregateDepartmentDistribution(Student, collegeId),
      aggregateDepartmentDistribution(Teacher, collegeId),
      aggregateDepartmentDistribution(Course, collegeId),
      Student.aggregate([
        { $match: { college_id: collegeId } },
        {
          $group: {
            _id: { $ifNull: ["$status", "UNSPECIFIED"] },
            count: { $sum: 1 },
          },
        },
        { $sort: { count: -1, _id: 1 } },
      ]),
      Student.aggregate([
        {
          $match: {
            college_id: collegeId,
            createdAt: {
              $gte: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 11, 1)),
            },
          },
        },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);
    const monthlyAdmissionsByKey = new Map(
      monthlyAdmissions.map(({ _id, count }) => [
        `${_id.year}-${String(_id.month).padStart(2, "0")}`,
        count,
      ]),
    );
    const currentMonth = new Date();
    const admissionsTrend = Array.from({ length: 12 }, (_, index) => {
      const month = new Date(Date.UTC(
        currentMonth.getUTCFullYear(),
        currentMonth.getUTCMonth() - 11 + index,
        1,
      ));
      const key = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}`;
      return {
        month: month.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
        year: month.getUTCFullYear(),
        count: monthlyAdmissionsByKey.get(key) || 0,
      };
    });

    // 🔥 OPTIMIZED: Fetch only last 6 non-pending students (pending shown separately)
    const recentStudents = await Student.find({ college_id: collegeId, status: { $ne: "PENDING" } })
      .sort({ createdAt: -1 })
      .limit(6)
      .select("fullName email enrollmentNumber status createdAt")
      .populate("course_id", "name")
      .populate("department_id", "name");

    // 🔥 OPTIMIZED: Fetch only pending admissions (usually small count)
    const pendingAdmissions = await Student.find({
      college_id: collegeId,
      status: "PENDING",
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("fullName email enrollmentNumber createdAt");

    ApiResponse.success(
      res,
      {
        college: {
          id: college._id,
          name: college.name,
          code: college.code,
          email: college.email,
          establishedYear: college.establishedYear,
          logo: college.logo,
          logoDocumentId: college.logoDocumentId,
          logoUrl: college.logoDocumentId ? `/api/documents/${college.logoDocumentId}` : null,
          registrationUrl: college.registrationUrl,
          setupCompleted: Boolean(college.setupCompleted),
        },

        stats: {
          totalStudents,
          totalTeachers,
          totalDepartments,
          totalCourses,
          pendingAdmissions: pendingAdmissionsCount,
          activeStudents: activeStudentsCount,
        },

        analytics: {
          studentsByDepartment,
          teachersByDepartment,
          coursesByDepartment,
          studentsByStatus: studentsByStatus.map(({ _id, count }) => ({
            status: _id,
            count,
          })),
          admissionsTrend,
        },

        recentStudents,
        pendingAdmissions,
      },
      "College admin dashboard data fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 🧑‍💼 SUPER ADMIN DASHBOARD
 */
exports.superAdminDashboard = async (req, res, next) => {
  try {
    const [colleges, students, teachers, totalInquiries, newInquiries, recentInquiries] = await Promise.all([
      College.find().select("name status address establishedYear createdAt"),
      Student.countDocuments(),
      Teacher.countDocuments(),
      Inquiry.countDocuments(),
      Inquiry.countDocuments({ status: "NEW" }),
      Inquiry.find().sort({ createdAt: -1 }).limit(5).lean(),
    ]);

    ApiResponse.success(
      res,
      {
        stats: {
          totalColleges: colleges.length,
          totalStudents: students,
          totalTeachers: teachers,
          totalInquiries,
          newInquiries,
        },
        colleges,
        recentInquiries,
      },
      "Super admin dashboard data fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 🏫 PRINCIPAL DASHBOARD (read-only)
 */
exports.principalDashboard = async (req, res, next) => {
  try {
    const collegeId = req.college_id;

    if (!collegeId) {
      throw new AppError("College ID missing", 403, "COLLEGE_ID_MISSING");
    }

    const college = await College.findById(collegeId).select("name code email establishedYear logo address contactNumber logoDocumentId");

    if (!college) {
      throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
    }

    const activeStudentStatuses = ["APPROVED", "ENROLLED", "OFFER_MADE", "SEAT_CONFIRMED"];
    const [
      totalStudents,
      totalTeachers,
      totalDepartments,
      totalCourses,
      pendingAdmissions,
      activeStudentsCount,
    ] = await Promise.all([
      Student.countDocuments({ college_id: collegeId }),
      Teacher.countDocuments({ college_id: collegeId }),
      Department.countDocuments({ college_id: collegeId }),
      Course.countDocuments({ college_id: collegeId }),
      Student.countDocuments({ college_id: collegeId, status: "PENDING" }),
      Student.countDocuments({ college_id: collegeId, status: { $in: activeStudentStatuses } }),
    ]);

    const recentStudents = await Student.find({ college_id: collegeId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("fullName email enrollmentNumber status")
      .populate("course_id", "name")
      .populate("department_id", "name");

    ApiResponse.success(
      res,
      {
        college: {
          id: college._id,
          name: college.name,
          code: college.code,
          email: college.email,
          establishedYear: college.establishedYear,
          logo: college.logo,
          logoDocumentId: college.logoDocumentId,
          logoUrl: college.logoDocumentId ? `/api/documents/${college.logoDocumentId}` : null,
          address: college.address,
          contactNumber: college.contactNumber,
        },
        stats: {
          totalStudents,
          totalTeachers,
          totalDepartments,
          totalCourses,
          pendingAdmissions,
          activeStudents: activeStudentsCount,
        },
        recentStudents,
      },
      "Principal dashboard data fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/**
 * 🌍 PUBLIC STATS (for landing page — no auth required)
 */
exports.publicStats = async (req, res, next) => {
  try {
    const [totalColleges, totalStudents, totalTeachers] = await Promise.all([
      College.countDocuments(),
      Student.countDocuments(),
      Teacher.countDocuments(),
    ]);

    ApiResponse.success(
      res,
      {
        totalColleges,
        totalStudents,
        totalTeachers,
        systemUptime: "99.9%",
      },
      "Public stats fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};
