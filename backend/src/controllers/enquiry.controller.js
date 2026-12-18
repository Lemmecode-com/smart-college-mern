const ExcelJS = require("exceljs");
const EnquiryService = require("../services/enquiry.service");
const AuditService = require("../services/auditLog.service");
const ApiResponse = require("../utils/ApiResponse");
const logger = require("../utils/logger");
const CollegeEnquiry = require("../models/collegeEnquiry.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const User = require("../models/user.model");

const MAX_EXPORT_ROWS = 5000;
const MAX_CUSTOM_COLUMNS = 30;
const EXPORT_SELECT =
  "enquiryNumber createdAt status fullName email phone departmentId courseId city state source nextFollowUpDate isDuplicate duplicateOfId duplicateMatchedOn assignedTo fieldSnapshots";

const BASE_EXPORT_HEADERS = [
  "Enquiry Number", "Created At", "Status", "Name", "Email", "Phone",
  "Department / Course", "City", "State", "Source Channel",
  "UTM Source", "UTM Medium", "UTM Campaign", "Assigned To",
  "Next Follow-Up", "Is Duplicate", "Duplicate Of", "Match Reason",
];

const formatMatchReasonExport = (matchedOn) => {
  if (!Array.isArray(matchedOn) || matchedOn.length === 0) return "";
  const hasEmail = matchedOn.includes("email");
  const hasPhone = matchedOn.includes("phone");
  if (hasEmail && hasPhone) return "Email & Phone";
  if (hasEmail) return "Email";
  if (hasPhone) return "Phone";
  return "";
};

const sanitizeFormulaCell = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
};

const csvEscape = (v) => {
  const t = sanitizeFormulaCell(v);
  if (/[",\r\n]/.test(t)) return '"' + t.replace(/"/g, '""') + '"';
  return t;
};

const csvRow = (values) => values.map(csvEscape).join(",");

const isoOrBlank = (d) => {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

const exportFiltersSummary = (query, filter) => ({
  status: filter.status || null,
  sourceChannel: filter["source.channel"] || null,
  dateFrom: filter.createdAt && filter.createdAt.$gte ? filter.createdAt.$gte : null,
  dateTo: filter.createdAt && filter.createdAt.$lte ? filter.createdAt.$lte : null,
  followUpDue: filter.nextFollowUpDate ? Boolean(filter.nextFollowUpDate.$lte) : null,
  isDuplicate: filter.isDuplicate || null,
  qPresent: Boolean(query.q),
});

const fireAudit = (req, action, resourceId, oldValues, newValues) => {
  AuditService.logAudit({
    collegeId: req.college_id,
    userId: req.user.id,
    userEmail: req.user.email,
    userRole: req.user.role,
    action,
    resourceType: "CollegeEnquiry",
    resourceId,
    ipAddress: AuditService.getClientIP(req),
    userAgent: typeof req?.get === "function" ? req.get("user-agent") : "unknown",
    endpoint: req?.originalUrl,
    method: req?.method,
    statusCode: 200,
    oldValues: oldValues || null,
    newValues: newValues || null,
  }).catch((err) =>
    logger.logError(`Audit log failed for ${action}`, { error: err.message })
  );
};

exports.listEnquiries = async (req, res, next) => {
  try {
    const { enquiries, pagination } = await EnquiryService.listEnquiries(
      req.college_id,
      req.query
    );
    ApiResponse.paginate(res, enquiries, pagination, "Enquiries retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.getStats = async (req, res, next) => {
  try {
    const stats = await EnquiryService.getStats(req.college_id);
    ApiResponse.success(res, stats, "Enquiry stats retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.getStaffOptions = async (req, res, next) => {
  try {
    const options = await EnquiryService.getStaffOptions(req.college_id);
    ApiResponse.success(res, options, "Staff options retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.getEnquiry = async (req, res, next) => {
  try {
    const enquiry = await EnquiryService.getEnquiryDetail(req.college_id, req.params.id);
    ApiResponse.success(res, enquiry, "Enquiry retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.updateStatus = async (req, res, next) => {
  try {
    const result = await EnquiryService.updateStatus(
      req.college_id,
      req.params.id,
      req.body.status,
      req.user.id
    );
    if (result.changed) {
      fireAudit(
        req,
        "ENQUIRY_STATUS_UPDATED",
        result.enquiry._id,
        { status: result.oldValue },
        { status: result.newValue }
      );
    }
    ApiResponse.success(res, result.enquiry, "Enquiry status updated successfully");
  } catch (error) {
    next(error);
  }
};

exports.assignEnquiry = async (req, res, next) => {
  try {
    const result = await EnquiryService.assignEnquiry(
      req.college_id,
      req.params.id,
      req.body,
      req.user.id
    );
    if (result.changed) {
      fireAudit(
        req,
        "ENQUIRY_ASSIGNED",
        result.enquiry._id,
        { assignedTo: result.oldValue },
        { assignedTo: result.newValue, assignedAt: result.enquiry.assignedAt }
      );
    }
    ApiResponse.success(res, result.enquiry, "Enquiry assigned successfully");
  } catch (error) {
    next(error);
  }
};

exports.updateFollowUp = async (req, res, next) => {
  try {
    const result = await EnquiryService.updateFollowUp(
      req.college_id,
      req.params.id,
      req.body,
      req.user.id
    );
    if (result.changed) {
      fireAudit(
        req,
        "ENQUIRY_FOLLOW_UP_UPDATED",
        result.enquiry._id,
        { nextFollowUpDate: result.oldValue },
        { nextFollowUpDate: result.newValue }
      );
    }
    ApiResponse.success(res, result.enquiry, "Enquiry follow-up updated successfully");
  } catch (error) {
    next(error);
  }
};

exports.addNote = async (req, res, next) => {
  try {
    const result = await EnquiryService.addNote(
      req.college_id,
      req.params.id,
      req.body,
      req.user.id
    );
    fireAudit(
      req,
      "ENQUIRY_NOTE_ADDED",
      result.enquiry._id,
      null,
      {
        noteId: result.note._id,
        followUpDate: result.note.followUpDate || null,
      }
    );
    ApiResponse.created(res, result.note, "Enquiry note added successfully");
  } catch (error) {
    next(error);
  }
};

const buildExportRowValues = (doc, lookups, customLabels) => {
  const snapByLabel = new Map();
  (doc.fieldSnapshots || []).forEach((snap) => {
    if (snap && snap.label && !snapByLabel.has(String(snap.label))) {
      snapByLabel.set(String(snap.label), snap.value);
    }
  });
  const deptName = doc.departmentId ? lookups.deptNames.get(String(doc.departmentId)) || "" : "";
  const courseName = doc.courseId ? lookups.courseNames.get(String(doc.courseId)) || "" : "";
  const values = [
    doc.enquiryNumber || "",
    isoOrBlank(doc.createdAt),
    doc.status || "",
    doc.fullName || "",
    doc.email || "",
    doc.phone || "",
    [deptName, courseName].filter(Boolean).join(" / "),
    doc.city || "",
    doc.state || "",
    (doc.source && doc.source.channel) || "",
    (doc.source && doc.source.utmSource) || "",
    (doc.source && doc.source.utmMedium) || "",
    (doc.source && doc.source.utmCampaign) || "",
    doc.assignedTo ? lookups.assignedNames.get(String(doc.assignedTo)) || "" : "",
    isoOrBlank(doc.nextFollowUpDate),
    doc.isDuplicate ? "Yes" : "No",
    doc.duplicateOfId ? lookups.dupOfNumbers.get(String(doc.duplicateOfId)) || "" : "",
    formatMatchReasonExport(doc.duplicateMatchedOn),
  ];
  for (const label of customLabels) {
    const v = snapByLabel.get(label);
    values.push(v !== undefined && v !== null ? v : "");
  }
  return values;
};

exports.exportEnquiries = async (req, res, next) => {
  let cursor;
  try {
    const format = String(req.query.format || "csv").toLowerCase();
    if (format !== "csv" && format !== "xlsx") {
      return res.status(400).json({
        success: false,
        code: "ENQUIRY_EXPORT_INVALID_FORMAT",
        message: "format must be csv or xlsx",
      });
    }

    const collegeId = req.college_id;
    const query = req.query;
    const filter = EnquiryService.buildListFilter(collegeId, query);

    const total = await CollegeEnquiry.countDocuments(filter);
    if (total > MAX_EXPORT_ROWS) {
      return res.status(400).json({
        success: false,
        code: "ENQUIRY_EXPORT_TOO_LARGE",
        message: `Export limited to ${MAX_EXPORT_ROWS} rows. Narrow your filters and try again.`,
      });
    }

    const customLabels = [];
    const deptIds = new Set();
    const courseIds = new Set();
    const assignedIds = new Set();
    const dupOfIds = new Set();

    // Pass 1 (streamed): discover custom field labels (cap 30) + reference ids
    cursor = CollegeEnquiry.find(filter).select(EXPORT_SELECT).lean().cursor({ batchSize: 500 });
    for await (const doc of cursor) {
      if (doc.departmentId) deptIds.add(String(doc.departmentId));
      if (doc.courseId) courseIds.add(String(doc.courseId));
      if (doc.assignedTo) assignedIds.add(String(doc.assignedTo));
      if (doc.duplicateOfId) dupOfIds.add(String(doc.duplicateOfId));
      const snaps = doc.fieldSnapshots || [];
      for (const snap of snaps) {
        const label = snap && snap.label ? String(snap.label) : "";
        if (!label || customLabels.includes(label)) continue;
        if (customLabels.length >= MAX_CUSTOM_COLUMNS) break;
        customLabels.push(label);
      }
    }
    await cursor.close();
    cursor = null;

    const [depts, courses, assignees, dupOfDocs] = await Promise.all([
      deptIds.size
        ? Department.find({ _id: { $in: [...deptIds] }, college_id: collegeId }).select("name").lean()
        : [],
      courseIds.size
        ? Course.find({ _id: { $in: [...courseIds] }, college_id: collegeId }).select("name").lean()
        : [],
      assignedIds.size
        ? User.find({ _id: { $in: [...assignedIds] }, college_id: collegeId }).select("name").lean()
        : [],
      dupOfIds.size
        ? CollegeEnquiry.find({ _id: { $in: [...dupOfIds] }, college_id: collegeId }).select("enquiryNumber").lean()
        : [],
    ]);
    const lookups = {
      deptNames: new Map(depts.map((d) => [String(d._id), d.name || ""])),
      courseNames: new Map(courses.map((c) => [String(c._id), c.name || ""])),
      assignedNames: new Map(assignees.map((u) => [String(u._id), u.name || ""])),
      dupOfNumbers: new Map(dupOfDocs.map((e) => [String(e._id), e.enquiryNumber || ""])),
    };

    const allHeaders = [...BASE_EXPORT_HEADERS, ...customLabels];
    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `enquiries-${req.collegeCode || "college"}-${dateStamp}.${format}`;
    let rowCount = 0;

    if (format === "xlsx") {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet("Enquiries");
      const headerRow = worksheet.addRow(allHeaders.map(sanitizeFormulaCell));
      headerRow.font = { bold: true };
      worksheet.columns = allHeaders.map((h) => ({ width: Math.max(16, Math.min(35, String(h).length + 6)) }));

      cursor = CollegeEnquiry.find(filter).select(EXPORT_SELECT).lean().cursor({ batchSize: 500 });
      for await (const doc of cursor) {
        const values = buildExportRowValues(doc, lookups, customLabels);
        worksheet.addRow(values.map(sanitizeFormulaCell));
        rowCount += 1;
      }
      await cursor.close();
      cursor = null;

      const xlsxBuffer = await workbook.xlsx.writeBuffer();
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(Buffer.from(xlsxBuffer));
    } else {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("Cache-Control", "no-store");

      res.write(Buffer.from("\uFEFF", "utf8"));
      res.write(csvRow(allHeaders) + "\n");

      // Pass 2 (streamed): write rows
      cursor = CollegeEnquiry.find(filter).select(EXPORT_SELECT).lean().cursor({ batchSize: 500 });
      for await (const doc of cursor) {
        const values = buildExportRowValues(doc, lookups, customLabels);
        res.write(csvRow(values) + "\n");
        rowCount += 1;
      }
      await cursor.close();
      cursor = null;

      res.end();
    }

    AuditService.logAudit({
      collegeId: req.college_id,
      userId: req.user.id,
      userEmail: req.user.email,
      userRole: req.user.role,
      action: "ENQUIRY_EXPORTED",
      resourceType: "CollegeEnquiry",
      resourceId: req.college_id,
      ipAddress: AuditService.getClientIP(req),
      userAgent: typeof req?.get === "function" ? req.get("user-agent") : "unknown",
      endpoint: req?.originalUrl,
      method: req?.method,
      statusCode: 200,
      metadata: { format, filters: exportFiltersSummary(query, filter), rowCount },
    }).catch((err) =>
      logger.logError("Enquiry export audit log failed", { error: err.message })
    );
  } catch (error) {
    if (!res.headersSent) next(error);
    else logger.logError("Enquiry export stream failed", { error: error.message });
  } finally {
    if (cursor) {
      cursor.close().catch(() => {});
    }
  }
};
