require("dotenv").config({ path: require("path").join(__dirname, "../../.env") });
const mongoose = require("mongoose");
const StudentFee = require("../models/studentFee.model");
const Student = require("../models/student.model");
const Notification = require("../models/notification.model");
const { getDueDayDiff } = require("../services/studentFee.service");

/**
 * Migration 005:
 * Resets reminderSent / escalationLevel on future PENDING installments that were
 * prematurely flagged as DUE_TODAY before commit debac8b1, and deactivates any
 * stale "Payment Due Today" notifications for students with no due/overdue
 * pending installments.
 *
 * Safe and idempotent to run multiple times.
 */
const run = async () => {
  const MONGO_URI = process.env.MONGO_URI;
  if (!MONGO_URI) {
    console.error("❌ MONGO_URI not found in .env");
    process.exit(1);
  }

  try {
    console.log("🔄 Connecting to MongoDB...");
    await mongoose.connect(MONGO_URI);
    console.log("✅ Connected\n");

    const now = new Date();
    const fees = await StudentFee.find({ "installments.status": "PENDING" });

    let resetInstallments = 0;
    let updatedFeeDocs = 0;
    const studentsWithDueOrOverdue = new Set();

    for (const fee of fees) {
      let modified = false;

      for (const inst of fee.installments) {
        if (inst.status !== "PENDING") continue;

        const dayDiff = getDueDayDiff(inst.dueDate, now);
        if (dayDiff !== null && dayDiff >= 0) {
          if (fee.student_id) {
            studentsWithDueOrOverdue.add(String(fee.student_id));
          }
          continue;
        }

        // Future installment (dayDiff < 0) should never carry sent reminder state
        const hasStaleState =
          inst.reminderSent === true ||
          (inst.escalationLevel && inst.escalationLevel !== "NONE") ||
          Boolean(inst.lastReminderDate) ||
          (inst.reminderCount && inst.reminderCount > 0) ||
          inst.finalNoticeSent === true;

        if (hasStaleState) {
          inst.reminderSent = false;
          inst.lastReminderDate = null;
          inst.escalationLevel = "NONE";
          inst.reminderCount = 0;
          inst.finalNoticeSent = false;
          modified = true;
          resetInstallments++;
        }
      }

      if (modified) {
        await fee.save();
        updatedFeeDocs++;
      }
    }

    // Deactivate premature "Payment Due Today" notifications for students who
    // currently have no pending installment due today or overdue.
    const dueTodayNotifications = await Notification.find({
      type: "FEE",
      title: "Payment Due Today",
      isActive: true,
    }).select("_id target_users");

    const allTargetUserIds = [
      ...new Set(
        dueTodayNotifications.flatMap((n) =>
          (n.target_users || []).map((id) => String(id)),
        ),
      ),
    ];

    const linkedStudents =
      allTargetUserIds.length > 0
        ? await Student.find({ user_id: { $in: allTargetUserIds } })
            .select("_id user_id")
            .lean()
        : [];

    const userIdHasDueInstallment = new Set();
    for (const s of linkedStudents) {
      if (studentsWithDueOrOverdue.has(String(s._id))) {
        userIdHasDueInstallment.add(String(s.user_id));
      }
    }

    const staleNotificationIds = dueTodayNotifications
      .filter((n) => {
        const users = (n.target_users || []).map((id) => String(id));
        return users.length > 0 && users.every((uid) => !userIdHasDueInstallment.has(uid));
      })
      .map((n) => n._id);

    let deactivatedNotifications = 0;
    if (staleNotificationIds.length > 0) {
      const res = await Notification.updateMany(
        { _id: { $in: staleNotificationIds } },
        { $set: { isActive: false } },
      );
      deactivatedNotifications = res.modifiedCount || 0;
    }

    console.log(
      `📈 Summary: ${resetInstallments} future installments reset across ${updatedFeeDocs} StudentFee docs; ${deactivatedNotifications} stale "Payment Due Today" notifications deactivated.`,
    );
    await mongoose.disconnect();
    console.log("🔌 Disconnected\nDone!");
  } catch (err) {
    console.error("❌ Migration error:", err);
    process.exit(1);
  }
};

run();
