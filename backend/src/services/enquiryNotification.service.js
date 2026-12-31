const Notification = require("../models/notification.model");
const User = require("../models/user.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const notificationService = require("./notification.service");
const collegeEmailService = require("./collegeEmail.service");
const logger = require("../utils/logger");
const { buildFrontendUrl } = require("../utils/urlBuilder");
const { validateEmail } = require("../utils/validators");

const EMAIL_TIMEOUT_MS = 8000;
const MAX_SUBJECT_LENGTH = 150;
const MAX_ACK_MESSAGE_LENGTH = 2000;
const MAX_NAME_LENGTH = 100;

const escapeHtml = (value) =>
  String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const maskEmail = (email) => {
  const s = String(email || "");
  const at = s.indexOf("@");
  if (at <= 0) return "***";
  return `${s.slice(0, 1)}***@${s.slice(at + 1)}`;
};

const sanitizeForLog = (text) =>
  String(text || "").replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, (m) => maskEmail(m));

const sanitizeHeaderText = (value, maxLength = MAX_SUBJECT_LENGTH) =>
  String(value == null ? "" : value)
    .replace(/[\r\n]+/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLength);

const sanitizeDisplayName = (value) =>
  sanitizeHeaderText(value, MAX_NAME_LENGTH).replace(/["<>]/g, "");

const sendWithTimeout = (transporter, mailOptions) => {
  let sendPromise;
  try {
    sendPromise = Promise.resolve(transporter.sendMail(mailOptions));
  } catch (err) {
    sendPromise = Promise.reject(err);
  }
  sendPromise.catch(() => {});
  return Promise.race([
    sendPromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Email send timed out")), EMAIL_TIMEOUT_MS)
    ),
  ]);
};

const formatDateTime = (date) => {
  const d = date ? new Date(date) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  } catch {
    return d.toISOString();
  }
};

const lookupName = async (Model, id, collegeId) => {
  if (!id) return "";
  try {
    const doc = await Model.findOne({ _id: id, college_id: collegeId })
      .select("name")
      .lean();
    return doc?.name || "";
  } catch {
    return "";
  }
};

/**
 * Notify staff / prospect about a newly saved college enquiry.
 * Fire-and-forget: every failure is logged (masked, no PII) and swallowed
 * so enquiry creation is never affected. Never awaited by the submit path.
 */
const notifyNewEnquiry = async ({ enquiry, config, college } = {}) => {
  let enquiryNumberForLog = null;
  try {
    if (!enquiry || !enquiry._id || !config) return;
    enquiryNumberForLog = enquiry.enquiryNumber || null;
    const collegeId = enquiry.college_id || college?._id || config.college_id;
    if (!collegeId) return;

    const notificationsCfg = config.notifications || {};
    const notifyStaff = notificationsCfg.notifyStaffOnNew === true;
    const isDuplicate = enquiry.isDuplicate === true;
    const enquiryNumber = String(enquiry.enquiryNumber || "");
    const prospectName =
      sanitizeDisplayName(enquiry.fullName) || "A prospective student";
    const collegeName = sanitizeHeaderText(college?.name, 100) || "NOVAA Smart College";
    const detailPath = `/enquiries/${enquiry._id}`;
    let detailLink = detailPath;
    try {
      detailLink = buildFrontendUrl(detailPath);
    } catch {
      detailLink = detailPath;
    }

    let transporterCtx = null;
    let transporterTried = false;
    const getTransporterOnce = async () => {
      if (!transporterTried) {
        transporterTried = true;
        try {
          transporterCtx = await collegeEmailService.getCollegeTransporter(collegeId);
        } catch (err) {
          logger.logError("Enquiry notification email transporter unavailable", {
            error: sanitizeForLog(err.message),
            enquiryNumber: enquiryNumberForLog,
          });
          transporterCtx = null;
        }
      }
      return transporterCtx;
    };
    const buildFrom = (ctx) =>
      `"${sanitizeDisplayName(collegeName || ctx?.fromName) || "NOVAA Smart College"}" <${sanitizeHeaderText(ctx?.fromEmail, 254)}>`;

    // 3a. In-app notifications (one per recipient, deduped in DB + by index)
    if (notifyStaff) {
      try {
        const recipients = await User.find({
          college_id: collegeId,
          isActive: true,
          role: { $in: ["COLLEGE_ADMIN", "ADMISSION_OFFICER"] },
        })
          .select("_id")
          .lean();

        const title = `New enquiry ${enquiryNumber}`;
        const message = isDuplicate
          ? `${enquiryNumber} — ${prospectName} submitted a new enquiry. This may be a possible duplicate.`
          : `${enquiryNumber} — ${prospectName} submitted a new enquiry.`;

        for (const recipient of recipients) {
          const existing = await Notification.findOne({
            college_id: collegeId,
            relatedCollegeEnquiryId: enquiry._id,
            target_users: recipient._id,
          })
            .select("_id")
            .lean();
          if (existing) continue;
          await notificationService.createNotification({
            college_id: collegeId,
            createdByRole: "SYSTEM",
            target: "INDIVIDUAL",
            target_users: [recipient._id],
            targetRoles: recipient.role
              ? [recipient.role]
              : ["COLLEGE_ADMIN", "ADMISSION_OFFICER"],
            title,
            message,
            type: "ENQUIRY",
            priority: "NORMAL",
            actionUrl: detailPath,
            relatedCollegeEnquiryId: enquiry._id,
          });
        }
      } catch (err) {
        logger.logError("Failed to create enquiry in-app notifications", {
          error: sanitizeForLog(err.message),
          enquiryNumber: enquiryNumberForLog,
        });
      }
    }

    // 3b. Staff email
    const staffEmails = Array.isArray(notificationsCfg.staffEmails)
      ? notificationsCfg.staffEmails
          .filter(
            (e) =>
              typeof e === "string" &&
              !/[\r\n]/.test(e) &&
              validateEmail(e.trim()) &&
              e.trim().length <= 254
          )
          .map((e) => e.trim())
          .slice(0, 20)
      : [];
    if (notifyStaff && staffEmails.length > 0) {
      try {
        const ctx = await getTransporterOnce();
        if (ctx?.transporter) {
          const [departmentName, courseName] = await Promise.all([
            lookupName(Department, enquiry.departmentId, collegeId),
            lookupName(Course, enquiry.courseId, collegeId),
          ]);
          const channel = sanitizeHeaderText(enquiry.source?.channel, 50) || "NOVAA_LINK";
          const subject = sanitizeHeaderText(
            `New enquiry ${enquiryNumber}${isDuplicate ? " (possible duplicate)" : ""}`
          );
          const submittedAt = formatDateTime(enquiry.createdAt);
          const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff; color: #1e293b;">
          <div style="border-bottom: 2px solid #0f3a4a; padding-bottom: 16px; margin-bottom: 20px;">
            <h1 style="color: #0f3a4a; margin: 0 0 6px 0; font-size: 22px; font-weight: 700;">New enquiry received</h1>
            <p style="color: #64748b; margin: 0; font-size: 14px;">${escapeHtml(enquiryNumber)}</p>
          </div>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr><td style="padding: 6px 0; color: #64748b; width: 140px;"><b>Enquiry Number:</b></td><td style="padding: 6px 0; color: #1e293b; font-weight: 600;">${escapeHtml(enquiryNumber)}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><b>Name:</b></td><td style="padding: 6px 0; color: #1e293b;">${escapeHtml(prospectName)}</td></tr>
              ${departmentName ? `<tr><td style="padding: 6px 0; color: #64748b;"><b>Department:</b></td><td style="padding: 6px 0; color: #1e293b;">${escapeHtml(departmentName)}</td></tr>` : ""}
              ${courseName ? `<tr><td style="padding: 6px 0; color: #64748b;"><b>Course:</b></td><td style="padding: 6px 0; color: #1e293b;">${escapeHtml(courseName)}</td></tr>` : ""}
              <tr><td style="padding: 6px 0; color: #64748b;"><b>Source:</b></td><td style="padding: 6px 0; color: #1e293b;">${escapeHtml(channel)}</td></tr>
              <tr><td style="padding: 6px 0; color: #64748b;"><b>Submitted At:</b></td><td style="padding: 6px 0; color: #1e293b;">${escapeHtml(submittedAt)}</td></tr>
              ${isDuplicate ? `<tr><td style="padding: 6px 0; color: #64748b;"><b>Note:</b></td><td style="padding: 6px 0; color: #1e293b;">Possible duplicate submission</td></tr>` : ""}
            </table>
          </div>
          <p style="font-size: 14px; line-height: 1.6; margin: 0 0 16px 0;">
            <a href="${escapeHtml(detailLink)}" style="color: #2563eb; font-weight: 600;">View this enquiry</a>
          </p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0 16px 0;" />
          <div style="font-size: 12px; color: #94a3b8; line-height: 1.5; text-align: center;">
            <p style="margin: 0;">This is an automated alert from ${escapeHtml(collegeName)}.</p>
          </div>
        </div>`;
          await sendWithTimeout(ctx.transporter, {
            from: buildFrom(ctx),
            to: staffEmails.join(", "),
            subject,
            html,
          });
          logger.logInfo("Enquiry staff email sent", {
            enquiryNumber: enquiryNumberForLog,
            recipientCount: staffEmails.length,
          });
        }
      } catch (err) {
        logger.logError("Failed to send enquiry staff email", {
          error: sanitizeForLog(err.message),
          enquiryNumber: enquiryNumberForLog,
        });
      }
    }

    // 3c. Prospect acknowledgement
    const prospectEmailRaw = typeof enquiry.email === "string" ? enquiry.email.trim() : "";
    if (
      notificationsCfg.sendProspectAck === true &&
      prospectEmailRaw &&
      !/[\r\n]/.test(prospectEmailRaw) &&
      prospectEmailRaw.length <= 254 &&
      validateEmail(prospectEmailRaw)
    ) {
      try {
        const ctx = await getTransporterOnce();
        if (ctx?.transporter) {
          const rawSubject =
            typeof notificationsCfg.ackSubject === "string" &&
            notificationsCfg.ackSubject.trim()
              ? notificationsCfg.ackSubject
              : `Thank you for your enquiry [${enquiryNumber}]`;
          const subject = sanitizeHeaderText(rawSubject);

          const rawMessage =
            typeof notificationsCfg.ackMessage === "string" &&
            notificationsCfg.ackMessage.trim()
              ? notificationsCfg.ackMessage.slice(0, MAX_ACK_MESSAGE_LENGTH)
              : `Thank you for contacting ${collegeName}. We have received your enquiry and our admissions team will get back to you shortly.`;
          const substituted = rawMessage
            .replaceAll("{collegeName}", collegeName)
            .replaceAll("{enquiryNumber}", enquiryNumber)
            .replaceAll("{name}", prospectName);
          const messageHtml = escapeHtml(substituted).replace(/\n/g, "<br />");

          const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff; color: #1e293b;">
          <div style="border-bottom: 2px solid #0f3a4a; padding-bottom: 16px; margin-bottom: 20px;">
            <h1 style="color: #0f3a4a; margin: 0 0 6px 0; font-size: 22px; font-weight: 700;">${escapeHtml(collegeName)}</h1>
            <p style="color: #64748b; margin: 0; font-size: 14px;">Enquiry Acknowledgement</p>
          </div>
          <p style="font-size: 16px; line-height: 1.6; margin: 0 0 16px 0;">
            Dear <strong>${escapeHtml(prospectName)}</strong>,
          </p>
          <p style="font-size: 15px; line-height: 1.6; color: #334155; margin: 0 0 16px 0;">${messageHtml}</p>
          <div style="background: #f0fdfa; border: 1px solid #ccfbf1; border-left: 4px solid #0d9488; padding: 14px 18px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 600; text-transform: uppercase; color: #0f766e; letter-spacing: 0.05em;">Your Enquiry Reference Number</p>
            <p style="margin: 0; font-size: 18px; font-weight: 700; color: #115e59; font-family: monospace;">${escapeHtml(enquiryNumber)}</p>
          </div>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0 16px 0;" />
          <div style="font-size: 12px; color: #94a3b8; line-height: 1.5; text-align: center;">
            <p style="margin: 0;">This is an automated acknowledgement from ${escapeHtml(collegeName)}.</p>
            <p style="margin: 0;">A copy of this acknowledgement was sent to ${escapeHtml(maskEmail(prospectEmailRaw))}.</p>
          </div>
        </div>`;
          await sendWithTimeout(ctx.transporter, {
            from: buildFrom(ctx),
            to: prospectEmailRaw,
            subject,
            html,
          });
          logger.logInfo("Enquiry acknowledgement email sent", {
            enquiryNumber: enquiryNumberForLog,
            recipientEmail: maskEmail(prospectEmailRaw),
          });
        }
      } catch (err) {
        logger.logError("Failed to send enquiry acknowledgement email", {
          error: sanitizeForLog(err.message),
          enquiryNumber: enquiryNumberForLog,
          recipientEmail: maskEmail(prospectEmailRaw),
        });
      }
    }
  } catch (err) {
    logger.logError("Enquiry notification dispatch failed", {
      error: sanitizeForLog(err.message),
      enquiryNumber: enquiryNumberForLog,
    });
  }
};

module.exports = {
  notifyNewEnquiry,
  escapeHtml,
  maskEmail,
  sanitizeHeaderText,
};
