const mongoose = require("mongoose");
const CollegeEnquiry = require("../models/collegeEnquiry.model");
const EnquiryNote = require("../models/enquiryNote.model");
const EnquiryHistory = require("../models/enquiryHistory.model");
const User = require("../models/user.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const AppError = require("../utils/AppError");
const { ROLE } = require("../utils/constants");
const {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
  isPastDay,
} = require("../constants/enquiry.constants");

const ASSIGNABLE_ROLES = [ROLE.COLLEGE_ADMIN, ROLE.ADMISSION_OFFICER];
const SORT_FIELDS = ["createdAt", "fullName", "enquiryNumber", "status", "nextFollowUpDate"];
const TERMINAL_STATUSES = ["CONVERTED", "NOT_INTERESTED", "INVALID"];

const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const stripHtml = (s) =>
  String(s)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .trim();

const assertObjectId = (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError("Invalid enquiry id", 400, "INVALID_ENQUIRY_ID");
  }
};

const parseFollowUpDate = (value) => {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new AppError("Invalid follow-up date", 400, "VALIDATION_ERROR");
  }
  if (isPastDay(d)) {
    throw new AppError("Follow-up date must be today or in the future", 400, "VALIDATION_ERROR");
  }
  return d;
};

const parseBool = (v) => {
  if (v === true || v === "true") return true;
  if (v === false || v === "false") return false;
  return null;
};

const parseSort = (sort) => {
  if (!sort) return { createdAt: -1 };
  let s = String(sort).trim();
  let dir = 1;
  if (s.startsWith("-")) { dir = -1; s = s.slice(1); }
  else if (s.startsWith("+")) { s = s.slice(1); }
  if (s.includes(":")) {
    const [f, d] = s.split(":");
    s = f;
    dir = d === "desc" ? -1 : 1;
  }
  if (!SORT_FIELDS.includes(s)) {
    throw new AppError("Invalid sort", 400, "VALIDATION_ERROR");
  }
  return { [s]: dir };
};

const findEnquiryDoc = async (collegeId, id) => {
  assertObjectId(id);
  const doc = await CollegeEnquiry.findOne({ _id: id, college_id: collegeId });
  if (!doc) throw new AppError("Enquiry not found", 404, "ENQUIRY_NOT_FOUND");
  return doc;
};

const addHistory = async (collegeId, enquiryId, eventType, oldValue, newValue, performedBy) => {
  await EnquiryHistory.create({
    college_id: collegeId,
    enquiryId,
    eventType,
    oldValue: oldValue === undefined ? null : oldValue,
    newValue: newValue === undefined ? null : newValue,
    performedBy: performedBy || null,
  });
};

const toPublic = (item) => {
  if (!item) return item;
  const obj = { ...item };
  delete obj.ipHash;
  return obj;
};

const toListItem = (item) => {
  const obj = toPublic(item);
  delete obj.fieldSnapshots;
  delete obj.userAgent;
  return obj;
};

const namesById = async (collegeId, ids, Model = User) => {
  const map = new Map();
  const uniq = [...new Set((ids || []).filter(Boolean).map(String))].filter((i) =>
    mongoose.Types.ObjectId.isValid(i)
  );
  if (!uniq.length) return map;
  const docs = await Model.find({ _id: { $in: uniq }, college_id: collegeId })
    .select("name")
    .lean();
  docs.forEach((doc) => map.set(String(doc._id), doc.name || ""));
  return map;
};

const enrichAssigned = async (collegeId, items) => {
  const names = await namesById(collegeId, items.map((i) => i.assignedTo), User);
  return items.map((i) => ({
    ...i,
    assignedToName: i.assignedTo ? names.get(String(i.assignedTo)) || null : null,
  }));
};

const enrichListMetadata = async (collegeId, items) => {
  const dupOfIds = [
    ...new Set(
      items
        .map((i) => i.duplicateOfId)
        .filter(Boolean)
        .map(String)
    ),
  ].filter((id) => mongoose.Types.ObjectId.isValid(id));

  const [userNames, deptNames, courseNames, dupOfDocs] = await Promise.all([
    namesById(collegeId, items.map((i) => i.assignedTo), User),
    namesById(collegeId, items.map((i) => i.departmentId), Department),
    namesById(collegeId, items.map((i) => i.courseId), Course),
    dupOfIds.length
      ? CollegeEnquiry.find({ _id: { $in: dupOfIds }, college_id: collegeId })
          .select("enquiryNumber")
          .lean()
      : Promise.resolve([]),
  ]);

  const dupOfNumberById = new Map(
    dupOfDocs.map((d) => [String(d._id), d.enquiryNumber || null])
  );

  return items.map((i) => ({
    ...i,
    assignedToName: i.assignedTo ? userNames.get(String(i.assignedTo)) || null : null,
    departmentName: i.departmentId ? deptNames.get(String(i.departmentId)) || null : null,
    courseName: i.courseId ? courseNames.get(String(i.courseId)) || null : null,
    duplicateOfEnquiryNumber: i.duplicateOfId
      ? dupOfNumberById.get(String(i.duplicateOfId)) || null
      : null,
    duplicateMatchedOn: Array.isArray(i.duplicateMatchedOn)
      ? i.duplicateMatchedOn
      : [],
  }));
};

const buildListFilter = (collegeId, query = {}) => {
  const filter = { college_id: collegeId };

  if (query.q !== undefined && query.q !== null && String(query.q).trim() !== "") {
    const q = String(query.q).trim();
    if (q.length > 100) throw new AppError("q must not exceed 100 characters", 400, "VALIDATION_ERROR");
    const rx = new RegExp(escapeRegExp(q), "i");
    filter.$or = [
      { fullName: rx },
      { email: rx },
      { phone: rx },
      { phoneNormalized: rx },
      { enquiryNumber: rx },
    ];
  }

  if (query.status !== undefined && query.status !== null && query.status !== "") {
    if (!ENQUIRY_STATUSES.includes(query.status)) {
      throw new AppError("Invalid status filter", 400, "VALIDATION_ERROR");
    }
    filter.status = query.status;
  }

  const channel = query.sourceChannel || query.channel || query.source;
  if (channel) {
    if (!ENQUIRY_CHANNELS.includes(channel)) {
      throw new AppError("Invalid source channel filter", 400, "VALIDATION_ERROR");
    }
    filter["source.channel"] = channel;
  }

  if (query.assignedTo !== undefined && query.assignedTo !== null && query.assignedTo !== "") {
    if (query.assignedTo === "unassigned" || query.assignedTo === "null") {
      filter.assignedTo = null;
    } else {
      if (!mongoose.Types.ObjectId.isValid(query.assignedTo)) {
        throw new AppError("assignedTo must be a valid id", 400, "VALIDATION_ERROR");
      }
      filter.assignedTo = query.assignedTo;
    }
  }

  let dateFrom = null;
  let dateTo = null;
  if (query.dateFrom) {
    const rawFrom = String(query.dateFrom);
    dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)
      ? new Date(`${rawFrom}T00:00:00.000`)
      : new Date(query.dateFrom);
    if (Number.isNaN(dateFrom.getTime())) throw new AppError("Invalid dateFrom", 400, "VALIDATION_ERROR");
  }
  if (query.dateTo) {
    dateTo = new Date(query.dateTo);
    if (Number.isNaN(dateTo.getTime())) throw new AppError("Invalid dateTo", 400, "VALIDATION_ERROR");
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw new AppError("dateFrom must be before dateTo", 400, "VALIDATION_ERROR");
  }
  if (dateFrom || dateTo) {
    filter.createdAt = {};
    if (dateFrom) filter.createdAt.$gte = dateFrom;
    if (dateTo) {
      const raw = String(query.dateTo);
      const end = /^\d{4}-\d{2}-\d{2}$/.test(raw)
        ? new Date(`${raw}T23:59:59.999`)
        : dateTo;
      filter.createdAt.$lte = end;
    }
  }

  if (query.followUpDue !== undefined && query.followUpDue !== null && query.followUpDue !== "") {
    const due = parseBool(query.followUpDue);
    if (due === null) throw new AppError("followUpDue must be true or false", 400, "VALIDATION_ERROR");
    if (due) {
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);
      filter.nextFollowUpDate = { $lte: endOfToday };
      filter.status = filter.status
        ? { $in: [filter.status], $nin: TERMINAL_STATUSES }
        : { $nin: TERMINAL_STATUSES };
    }
  }

  if (query.isDuplicate !== undefined && query.isDuplicate !== null && query.isDuplicate !== "") {
    const dup = parseBool(query.isDuplicate);
    if (dup === null) throw new AppError("isDuplicate must be true or false", 400, "VALIDATION_ERROR");
    filter.isDuplicate = dup;
  }

  return filter;
};

const listEnquiries = async (collegeId, query = {}) => {
  const pageRaw = query.page === undefined || query.page === "" ? 1 : Number(query.page);
  const limitRaw = query.limit === undefined || query.limit === "" ? 20 : Number(query.limit);
  if (!Number.isInteger(pageRaw) || pageRaw < 1) {
    throw new AppError("page must be a positive integer", 400, "VALIDATION_ERROR");
  }
  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 100) {
    throw new AppError("limit must be between 1 and 100", 400, "VALIDATION_ERROR");
  }
  const filter = buildListFilter(collegeId, query);
  const sort = parseSort(query.sort);
  const skip = (pageRaw - 1) * limitRaw;

  const [items, total] = await Promise.all([
    CollegeEnquiry.find(filter)
      .select("-fieldSnapshots -ipHash -userAgent")
      .sort(sort)
      .skip(skip)
      .limit(limitRaw)
      .lean(),
    CollegeEnquiry.countDocuments(filter),
  ]);

  const enquiries = await enrichListMetadata(collegeId, items.map(toListItem));
  return {
    enquiries,
    pagination: {
      total,
      page: pageRaw,
      limit: limitRaw,
      pages: Math.ceil(total / limitRaw),
    },
  };
};

const getStats = async (collegeId) => {
  const collegeObjectId =
    collegeId instanceof mongoose.Types.ObjectId
      ? collegeId
      : new mongoose.Types.ObjectId(collegeId);
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const [rows, followUpDueCount] = await Promise.all([
    CollegeEnquiry.aggregate([
      { $match: { college_id: collegeObjectId } },
      {
        $group: {
          _id: { status: "$status", isDuplicate: "$isDuplicate" },
          count: { $sum: 1 },
        },
      },
    ]),
    CollegeEnquiry.countDocuments({
      college_id: collegeObjectId,
      status: { $nin: TERMINAL_STATUSES },
      nextFollowUpDate: { $lte: endOfToday },
    }),
  ]);
  const byStatus = {};
  ENQUIRY_STATUSES.forEach((s) => { byStatus[s] = 0; });
  let total = 0;
  let duplicateCount = 0;
  rows.forEach((r) => {
    const status = r._id && r._id.status;
    const isDup = Boolean(r._id && r._id.isDuplicate);
    if (ENQUIRY_STATUSES.includes(status)) {
      byStatus[status] = (byStatus[status] || 0) + r.count;
    }
    if (isDup) duplicateCount += r.count;
    total += r.count;
  });
  const uniqueCount = Math.max(0, total - duplicateCount);
  return { total, duplicateCount, uniqueCount, byStatus, counts: byStatus, followUpDueCount };
};

const getStaffOptions = async (collegeId) => {
  const users = await User.find({
    college_id: collegeId,
    isActive: true,
    role: { $in: ASSIGNABLE_ROLES },
  })
    .select("name role")
    .sort({ name: 1 })
    .lean();
  return users.map((u) => ({ id: u._id, name: u.name || "", role: u.role }));
};

const getEnquiryDetail = async (collegeId, id) => {
  assertObjectId(id);
  const enquiry = await CollegeEnquiry.findOne({ _id: id, college_id: collegeId }).lean();
  if (!enquiry) throw new AppError("Enquiry not found", 404, "ENQUIRY_NOT_FOUND");

  const [notesRaw, historyRaw] = await Promise.all([
    EnquiryNote.find({ college_id: collegeId, enquiryId: enquiry._id })
      .sort({ createdAt: -1 })
      .lean(),
    EnquiryHistory.find({ college_id: collegeId, enquiryId: enquiry._id })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const assignedHistoryUserIds = historyRaw
    .filter((h) => h.eventType === "ASSIGNED")
    .flatMap((h) => [h.oldValue, h.newValue])
    .filter((v) => typeof v === "string" || (v && mongoose.Types.ObjectId.isValid(v)));

  const [assignedNames, authorNames, performerNames, deptNames, courseNames, historyUserNames, duplicateOfDoc] =
    await Promise.all([
      namesById(collegeId, [enquiry.assignedTo]),
      namesById(collegeId, notesRaw.map((n) => n.authorId)),
      namesById(collegeId, historyRaw.map((h) => h.performedBy)),
      namesById(collegeId, [enquiry.departmentId], Department),
      namesById(collegeId, [enquiry.courseId], Course),
      namesById(collegeId, assignedHistoryUserIds, User),
      enquiry.duplicateOfId && mongoose.Types.ObjectId.isValid(enquiry.duplicateOfId)
        ? CollegeEnquiry.findOne({ _id: enquiry.duplicateOfId, college_id: collegeId })
            .select("_id enquiryNumber fullName status createdAt")
            .lean()
        : Promise.resolve(null),
    ]);

  const notes = notesRaw.map((n) => ({
    ...n,
    authorName: n.authorId ? authorNames.get(String(n.authorId)) || null : null,
  }));
  const history = historyRaw.map((h) => ({
    ...h,
    performedByName: h.performedBy ? performerNames.get(String(h.performedBy)) || null : null,
    ...(h.eventType === "ASSIGNED"
      ? {
          oldValueName: h.oldValue ? historyUserNames.get(String(h.oldValue)) || null : null,
          newValueName: h.newValue ? historyUserNames.get(String(h.newValue)) || null : null,
        }
      : {}),
  }));

  return {
    ...toPublic(enquiry),
    assignedToName: enquiry.assignedTo
      ? assignedNames.get(String(enquiry.assignedTo)) || null
      : null,
    departmentName: enquiry.departmentId
      ? deptNames.get(String(enquiry.departmentId)) || null
      : null,
    courseName: enquiry.courseId
      ? courseNames.get(String(enquiry.courseId)) || null
      : null,
    duplicateMatchedOn: Array.isArray(enquiry.duplicateMatchedOn)
      ? enquiry.duplicateMatchedOn
      : [],
    duplicateOf: duplicateOfDoc
      ? {
          _id: duplicateOfDoc._id,
          enquiryNumber: duplicateOfDoc.enquiryNumber || "",
          fullName: duplicateOfDoc.fullName || "",
          status: duplicateOfDoc.status || "",
          createdAt: duplicateOfDoc.createdAt || null,
        }
      : null,
    notes,
    history,
  };
};

const publicFromDoc = async (collegeId, doc) => {
  const [enriched] = await enrichAssigned(collegeId, [toPublic(doc.toObject())]);
  return enriched;
};

const updateStatus = async (collegeId, id, status, performedBy) => {
  const doc = await findEnquiryDoc(collegeId, id);
  if (!ENQUIRY_STATUSES.includes(status)) {
    throw new AppError("Invalid status", 400, "VALIDATION_ERROR");
  }
  if (status === "CONVERTED") {
    throw new AppError(
      "CONVERTED status cannot be set through this API",
      400,
      "ENQUIRY_STATUS_NOT_ALLOWED"
    );
  }
  const oldValue = doc.status;
  if (oldValue === status) {
    return { enquiry: await publicFromDoc(collegeId, doc), changed: false, oldValue, newValue: status };
  }
  doc.status = status;
  await doc.save();
  await addHistory(collegeId, doc._id, "STATUS_CHANGED", oldValue, status, performedBy);
  return { enquiry: await publicFromDoc(collegeId, doc), changed: true, oldValue, newValue: status };
};

const ASSIGN_KEYS = ["assignedTo", "assignee", "assigneeId", "assignedToId"];
const pickAssignValue = (body = {}) => {
  const key = ASSIGN_KEYS.find((k) => Object.prototype.hasOwnProperty.call(body, k));
  if (!key) throw new AppError("assignedTo is required", 400, "VALIDATION_ERROR");
  return body[key];
};

const assignEnquiry = async (collegeId, id, body, performedBy) => {
  const doc = await findEnquiryDoc(collegeId, id);
  const value = pickAssignValue(body);
  let assigneeUser = null;
  if (value !== null) {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      throw new AppError("Invalid assignee", 400, "INVALID_ASSIGNEE");
    }
    assigneeUser = await User.findOne({
      _id: value,
      college_id: collegeId,
      isActive: true,
      role: { $in: ASSIGNABLE_ROLES },
    }).select("_id");
    if (!assigneeUser) {
      throw new AppError(
        "Assignee must be an active COLLEGE_ADMIN or ADMISSION_OFFICER of this college",
        400,
        "INVALID_ASSIGNEE"
      );
    }
  }
  const oldValue = doc.assignedTo ? String(doc.assignedTo) : null;
  const newValue = value ? String(value) : null;
  if (oldValue === newValue) {
    return { enquiry: await publicFromDoc(collegeId, doc), changed: false, oldValue, newValue };
  }
  doc.assignedTo = newValue;
  doc.assignedAt = newValue ? new Date() : null;
  await doc.save();
  await addHistory(collegeId, doc._id, "ASSIGNED", oldValue, newValue, performedBy);
  return { enquiry: await publicFromDoc(collegeId, doc), changed: true, oldValue, newValue };
};

const updateFollowUp = async (collegeId, id, body = {}, performedBy) => {
  const doc = await findEnquiryDoc(collegeId, id);
  const has = ["nextFollowUpDate", "followUpDate"].some((k) =>
    Object.prototype.hasOwnProperty.call(body, k)
  );
  if (!has) throw new AppError("nextFollowUpDate is required", 400, "VALIDATION_ERROR");
  const raw = body.nextFollowUpDate !== undefined ? body.nextFollowUpDate : body.followUpDate;
  const parsed = parseFollowUpDate(raw);
  const oldValue = doc.nextFollowUpDate ? new Date(doc.nextFollowUpDate).toISOString() : null;
  const newValue = parsed ? parsed.toISOString() : null;
  const same =
    (oldValue === null && newValue === null) ||
    (oldValue !== null && newValue !== null && new Date(oldValue).getTime() === parsed.getTime());
  if (same) {
    return { enquiry: await publicFromDoc(collegeId, doc), changed: false, oldValue, newValue };
  }
  doc.nextFollowUpDate = parsed;
  await doc.save();
  await addHistory(collegeId, doc._id, "FOLLOW_UP_UPDATED", oldValue, newValue, performedBy);
  return { enquiry: await publicFromDoc(collegeId, doc), changed: true, oldValue, newValue };
};

const addNote = async (collegeId, id, body = {}, performedBy) => {
  const doc = await findEnquiryDoc(collegeId, id);
  const raw = body.note !== undefined ? body.note : body.content !== undefined ? body.content : body.text;
  const cleaned = typeof raw === "string" ? stripHtml(raw) : "";
  if (cleaned.length < 1 || cleaned.length > 2000) {
    throw new AppError("note must be between 1 and 2000 characters", 400, "VALIDATION_ERROR");
  }

  const hasFollowUp =
    Object.prototype.hasOwnProperty.call(body, "followUpDate") ||
    Object.prototype.hasOwnProperty.call(body, "nextFollowUpDate");
  const followUpRaw = body.followUpDate !== undefined ? body.followUpDate : body.nextFollowUpDate;
  const parsedFollowUp =
    hasFollowUp && followUpRaw !== null && followUpRaw !== undefined
      ? parseFollowUpDate(followUpRaw)
      : null;

  const note = await EnquiryNote.create({
    college_id: collegeId,
    enquiryId: doc._id,
    authorId: performedBy,
    note: cleaned,
    followUpDate: parsedFollowUp,
  });

  await addHistory(
    collegeId,
    doc._id,
    "NOTE_ADDED",
    null,
    { noteId: String(note._id), followUpDate: parsedFollowUp ? parsedFollowUp.toISOString() : null },
    performedBy
  );

  let followUpChanged = false;
  let oldFollowUp = doc.nextFollowUpDate ? new Date(doc.nextFollowUpDate).toISOString() : null;
  if (parsedFollowUp) {
    const same =
      doc.nextFollowUpDate &&
      new Date(doc.nextFollowUpDate).getTime() === parsedFollowUp.getTime();
    if (!same) {
      doc.nextFollowUpDate = parsedFollowUp;
      await doc.save();
      followUpChanged = true;
      await addHistory(
        collegeId,
        doc._id,
        "FOLLOW_UP_UPDATED",
        oldFollowUp,
        parsedFollowUp.toISOString(),
        performedBy
      );
    }
  }

  const noteObj = note.toObject();
  const authorNames = await namesById(collegeId, [noteObj.authorId]);
  return {
    note: {
      ...noteObj,
      authorName: noteObj.authorId ? authorNames.get(String(noteObj.authorId)) || null : null,
    },
    enquiry: await publicFromDoc(collegeId, doc),
    followUpChanged,
    oldFollowUp,
    newFollowUp: parsedFollowUp ? parsedFollowUp.toISOString() : null,
  };
};

module.exports = {
  listEnquiries,
  getStats,
  getStaffOptions,
  getEnquiryDetail,
  updateStatus,
  assignEnquiry,
  updateFollowUp,
  addNote,
  escapeRegExp,
  stripHtml,
  buildListFilter,
};
