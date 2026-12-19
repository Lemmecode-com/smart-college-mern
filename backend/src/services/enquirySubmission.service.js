const crypto = require("crypto");
const mongoose = require("mongoose");
const College = require("../models/college.model");
const Department = require("../models/department.model");
const Course = require("../models/course.model");
const EnquiryFormConfig = require("../models/enquiryFormConfig.model");
const EnquiryCounter = require("../models/enquiryCounter.model");
const CollegeEnquiry = require("../models/collegeEnquiry.model");
const EnquiryHistory = require("../models/enquiryHistory.model");
const SecurityAudit = require("../models/securityAudit.model");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const { validateEmail } = require("../utils/validators");
const normalizeEmail = require("../utils/normalizeEmail");
const normalizePhone = require("../utils/normalizePhone");
const { sanitizeText } = require("../constants/enquiryFieldLibrary");
const { notifyNewEnquiry } = require("./enquiryNotification.service");
const {
  ENQUIRY_PUBLIC_CHANNELS,
  ENQUIRY_HONEYPOT_FIELD,
  ENQUIRY_FORM_TOKEN_MIN_AGE_MS,
  ENQUIRY_FORM_TOKEN_MAX_AGE_MS,
  ENQUIRY_SUBMIT_MAX_BODY_BYTES,
} = require("../constants/enquiry.constants");

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_COUNTER_RETRIES = 5;

const getRequiredEnvSecret = (envName) => {
  const val = process.env[envName];
  if (!val || typeof val !== "string" || !val.trim()) {
    throw new AppError(
      `Server configuration missing: ${envName}`,
      500,
      "ENQUIRY_CONFIG_ERROR"
    );
  }
  return val;
};

const isPlainObject = (val) => {
  if (!val || typeof val !== "object" || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
};

const assertSafeKeysRecursive = (node) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) {
      assertSafeKeysRecursive(item);
    }
    return;
  }
  for (const key of Object.getOwnPropertyNames(node)) {
    if (
      FORBIDDEN_KEYS.has(key) ||
      key.startsWith("$") ||
      key.includes(".")
    ) {
      throw new AppError(
        "Invalid payload key detected",
        400,
        "INVALID_PAYLOAD_KEY"
      );
    }
    assertSafeKeysRecursive(node[key]);
  }
};

const assertPublicEnquiryBodySafe = (
  body,
  { rawBodyLength = 0, contentLength = 0 } = {}
) => {
  if (!isPlainObject(body)) {
    throw new AppError(
      "Request body must be a JSON object",
      400,
      "INVALID_PAYLOAD"
    );
  }

  const parsedContentLen = Number(contentLength);
  if (
    rawBodyLength > ENQUIRY_SUBMIT_MAX_BODY_BYTES ||
    (Number.isFinite(parsedContentLen) &&
      parsedContentLen > ENQUIRY_SUBMIT_MAX_BODY_BYTES) ||
    Buffer.byteLength(JSON.stringify(body), "utf8") >
      ENQUIRY_SUBMIT_MAX_BODY_BYTES
  ) {
    throw new AppError(
      "Request payload exceeds maximum allowed size",
      413,
      "PAYLOAD_TOO_LARGE"
    );
  }

  assertSafeKeysRecursive(body);
};

const generateFormToken = (collegeCode, issuedAt = Date.now()) => {
  const secret = getRequiredEnvSecret("ENQUIRY_FORM_TOKEN_SECRET");
  const normalizedCode = String(collegeCode || "").trim().toLowerCase();
  const issuedAtStr = String(issuedAt);
  const codeB64 = Buffer.from(normalizedCode, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${normalizedCode}:${issuedAtStr}`)
    .digest("hex");
  return `${codeB64}.${issuedAtStr}.${sig}`;
};

const verifyFormToken = (token, expectedCollegeCode, now = Date.now()) => {
  if (typeof token !== "string" || !token.trim()) {
    return { valid: false, reason: "TOKEN_MISSING" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, reason: "TOKEN_MALFORMED" };
  }

  const [codeB64, issuedAtStr, sigHex] = parts;
  if (!/^\d+$/.test(issuedAtStr) || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return { valid: false, reason: "TOKEN_MALFORMED" };
  }

  let tokenCode;
  try {
    tokenCode = Buffer.from(codeB64, "base64url").toString("utf8");
  } catch {
    return { valid: false, reason: "TOKEN_MALFORMED" };
  }

  const normalizedExpected = String(expectedCollegeCode || "")
    .trim()
    .toLowerCase();
  if (tokenCode !== normalizedExpected) {
    return { valid: false, reason: "TOKEN_COLLEGE_MISMATCH" };
  }

  const secret = getRequiredEnvSecret("ENQUIRY_FORM_TOKEN_SECRET");
  const expectedSigHex = crypto
    .createHmac("sha256", secret)
    .update(`${tokenCode}:${issuedAtStr}`)
    .digest("hex");

  const actualBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedSigHex, "hex");
  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    return { valid: false, reason: "TOKEN_INVALID_SIGNATURE" };
  }

  const issuedAt = Number(issuedAtStr);
  const age = now - issuedAt;
  if (age < ENQUIRY_FORM_TOKEN_MIN_AGE_MS) {
    return { valid: false, reason: "TOKEN_TOO_FAST" };
  }
  if (age > ENQUIRY_FORM_TOKEN_MAX_AGE_MS) {
    return { valid: false, reason: "TOKEN_EXPIRED" };
  }

  return { valid: true, issuedAt };
};

const hashClientIp = (rawIp) => {
  const secret = getRequiredEnvSecret("ENQUIRY_IP_HASH_SECRET");
  return crypto
    .createHmac("sha256", secret)
    .update(String(rawIp || "unknown"))
    .digest("hex");
};

const logSpamAttempt = ({
  collegeId,
  collegeCode,
  ipHash,
  userAgent,
  reason,
  statusCode,
}) => {
  SecurityAudit.logEvent({
    eventType: "SECURITY_POLICY_VIOLATION",
    category: "SYSTEM",
    severity: "MEDIUM",
    collegeId: collegeId || null,
    ipAddress: ipHash || "hashed-unavailable",
    userAgent: userAgent || "",
    endpoint: "/api/public/enquiry/:collegeCode/submit",
    method: "POST",
    statusCode,
    metadata: {
      reason,
      collegeCode,
    },
  }).catch((err) => {
    logger.logError("Failed to log enquiry spam security audit", err, {
      collegeCode,
      reason,
    });
  });
};

const getActiveCollege = async (collegeCode) => {
  const normalizedCode = String(collegeCode || "").trim().toLowerCase();
  if (!normalizedCode) {
    throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
  }

  const college = await College.findOne({ code: normalizedCode })
    .select("_id name code isActive")
    .lean();

  if (!college) {
    throw new AppError("College not found", 404, "COLLEGE_NOT_FOUND");
  }

  if (college.isActive === false) {
    throw new AppError("College is currently inactive", 403, "COLLEGE_INACTIVE");
  }

  return college;
};

const getActiveCollegeAndPublishedConfig = async (collegeCode) => {
  const college = await getActiveCollege(collegeCode);
  const config = await EnquiryFormConfig.findOne({
    college_id: college._id,
  }).lean();

  if (!config || !config.isEnabled || !config.isPublished) {
    throw new AppError(
      "Enquiry form is currently disabled",
      403,
      "ENQUIRY_FORM_DISABLED"
    );
  }

  return { college, config };
};

const getPublicForm = async (collegeCode) => {
  const { college, config } = await getActiveCollegeAndPublishedConfig(collegeCode);

  const enabledFields = [...(config.fields || [])]
    .filter((f) => f.enabled === true)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const fields = enabledFields.map((f) => ({
    fieldId: f.fieldId,
    key: f.key,
    type: f.type,
    label: f.label,
    placeholder: f.placeholder || "",
    required: Boolean(f.required),
    options: (f.options || []).map((o) => ({
      label: o.label,
      value: o.value,
    })),
  }));

  const needsDepartments = enabledFields.some(
    (f) => f.type === "department" || f.type === "course"
  );

  let departments;
  if (needsDepartments) {
    departments = await Department.find({
      college_id: college._id,
      status: "ACTIVE",
      isActive: { $ne: false },
    })
      .select("_id name code")
      .sort({ name: 1 })
      .lean();
  }

  const honeypotFieldName =
    config.spamProtection?.honeypotEnabled === false
      ? null
      : ENQUIRY_HONEYPOT_FIELD;

  const formToken = generateFormToken(college.code);

  const payload = {
    collegeName: college.name,
    title: config.title,
    description: config.description || "",
    fields,
    honeypotFieldName,
    formToken,
  };

  if (needsDepartments) {
    payload.departments = departments;
  }

  return payload;
};

const getPublicDepartmentCourses = async (collegeCode, departmentId) => {
  const college = await getActiveCollege(collegeCode);

  if (!mongoose.Types.ObjectId.isValid(departmentId)) {
    throw new AppError("Department not found", 404, "DEPARTMENT_NOT_FOUND");
  }

  const department = await Department.findOne({
    _id: departmentId,
    college_id: college._id,
    status: "ACTIVE",
    isActive: { $ne: false },
  })
    .select("_id")
    .lean();

  if (!department) {
    throw new AppError("Department not found", 404, "DEPARTMENT_NOT_FOUND");
  }

  const courses = await Course.find({
    department_id: department._id,
    college_id: college._id,
    status: "ACTIVE",
    isActive: { $ne: false },
  })
    .select("_id name code")
    .sort({ name: 1 })
    .lean();

  return courses;
};

const getPublicCollegeCourses = async (collegeCode) => {
  const college = await getActiveCollege(collegeCode);

  const activeDepts = await Department.find({
    college_id: college._id,
    status: "ACTIVE",
    isActive: { $ne: false },
  })
    .select("_id")
    .lean();

  if (activeDepts.length === 0) {
    return [];
  }

  return Course.find({
    college_id: college._id,
    department_id: { $in: activeDepts.map((d) => d._id) },
    status: "ACTIVE",
    isActive: { $ne: false },
  })
    .select("_id name code")
    .sort({ name: 1 })
    .lean();
};

const isPrimitive = (val) =>
  typeof val === "string" || typeof val === "number" || typeof val === "boolean";

const parseStrictDate = (str) => {
  const trimmed = String(str || "").trim();
  if (!trimmed) return null;

  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() + 1 !== month ||
      dt.getUTCDate() !== day
    ) {
      return null;
    }
    return dt;
  }

  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
};

const validateSubmittedFields = async (enabledFields, body, collegeId) => {
  const fieldErrors = {};
  const cleanedValues = new Map();
  let selectedDepartmentId = null;
  let selectedCourseId = null;

  for (const field of enabledFields) {
    const hasProp = Object.prototype.hasOwnProperty.call(body, field.key);
    const rawVal = hasProp ? body[field.key] : undefined;

    if (rawVal === undefined || rawVal === null) {
      if (field.required) {
        fieldErrors[field.key] = "This field is required";
      }
      continue;
    }

    if (!isPrimitive(rawVal)) {
      fieldErrors[field.key] = "Invalid value type";
      continue;
    }

    if (field.type === "number") {
      const strNum = typeof rawVal === "number" ? String(rawVal) : sanitizeText(rawVal);
      if (strNum === "") {
        if (field.required) {
          fieldErrors[field.key] = "This field is required";
        }
        continue;
      }
      const num = Number(strNum);
      if (!Number.isFinite(num)) {
        fieldErrors[field.key] = "Please enter a valid number";
        continue;
      }
      if (
        field.validation?.min !== undefined &&
        num < field.validation.min
      ) {
        fieldErrors[field.key] = `Value must be at least ${field.validation.min}`;
        continue;
      }
      if (
        field.validation?.max !== undefined &&
        num > field.validation.max
      ) {
        fieldErrors[field.key] = `Value must be at most ${field.validation.max}`;
        continue;
      }
      cleanedValues.set(field.fieldId, num);
      continue;
    }

    const cleaned = sanitizeText(String(rawVal));
    if (cleaned === "") {
      if (field.required) {
        fieldErrors[field.key] = "This field is required";
      }
      continue;
    }

    switch (field.type) {
      case "text":
      case "textarea": {
        const minLen = field.validation?.minLength;
        const maxLen =
          field.validation?.maxLength ??
          (field.type === "textarea" ? 2000 : 500);
        if (minLen !== undefined && cleaned.length < minLen) {
          fieldErrors[field.key] = `Must be at least ${minLen} characters`;
          break;
        }
        if (cleaned.length > maxLen) {
          fieldErrors[field.key] = `Must not exceed ${maxLen} characters`;
          break;
        }
        cleanedValues.set(field.fieldId, cleaned);
        break;
      }

      case "email": {
        const lower = normalizeEmail(cleaned);
        const maxLen = field.validation?.maxLength ?? 254;
        if (lower.length > maxLen) {
          fieldErrors[field.key] = `Must not exceed ${maxLen} characters`;
          break;
        }
        if (!validateEmail(lower)) {
          fieldErrors[field.key] = "Please enter a valid email address";
          break;
        }
        cleanedValues.set(field.fieldId, lower);
        break;
      }

      case "phone": {
        const digits = cleaned.replace(/\D/g, "");
        if (digits.length < 7 || digits.length > 15 || cleaned.length > 25) {
          fieldErrors[field.key] = "Phone number must contain 7 to 15 digits";
          break;
        }
        cleanedValues.set(field.fieldId, cleaned);
        break;
      }

      case "dropdown": {
        const validValues = new Set((field.options || []).map((o) => o.value));
        if (!validValues.has(cleaned)) {
          fieldErrors[field.key] = "Please select a valid option";
          break;
        }
        cleanedValues.set(field.fieldId, cleaned);
        break;
      }

      case "date": {
        const dt = parseStrictDate(cleaned);
        if (!dt) {
          fieldErrors[field.key] = "Please enter a valid date";
          break;
        }
        if (field.key === "dateOfBirth") {
          const now = new Date();
          if (dt.getTime() > now.getTime()) {
            fieldErrors[field.key] = "Date of birth cannot be in the future";
            break;
          }
          if (dt.getUTCFullYear() < 1900) {
            fieldErrors[field.key] = "Please enter a valid date of birth";
            break;
          }
        }
        cleanedValues.set(field.fieldId, dt);
        break;
      }

      case "department": {
        if (!mongoose.Types.ObjectId.isValid(cleaned)) {
          fieldErrors[field.key] = "Selected department is invalid or inactive";
          break;
        }
        const dept = await Department.findOne({
          _id: cleaned,
          college_id: collegeId,
          status: "ACTIVE",
          isActive: { $ne: false },
        })
          .select("_id")
          .lean();
        if (!dept) {
          fieldErrors[field.key] = "Selected department is invalid or inactive";
          break;
        }
        selectedDepartmentId = dept._id;
        cleanedValues.set(field.fieldId, dept._id);
        break;
      }

      case "course": {
        if (!mongoose.Types.ObjectId.isValid(cleaned)) {
          fieldErrors[field.key] = "Selected course is invalid or inactive";
          break;
        }
        selectedCourseId = cleaned;
        cleanedValues.set(field.fieldId, cleaned);
        break;
      }

      default:
        fieldErrors[field.key] = "Unsupported field type";
    }
  }

  // Validate course membership in college & department after all fields are parsed
  const courseField = enabledFields.find((f) => f.type === "course");
  if (courseField && selectedCourseId && !fieldErrors[courseField.key]) {
    const course = await Course.findOne({
      _id: selectedCourseId,
      college_id: collegeId,
      status: "ACTIVE",
      isActive: { $ne: false },
    })
      .select("_id department_id")
      .lean();

    if (!course) {
      fieldErrors[courseField.key] = "Selected course is invalid or inactive";
    } else if (selectedDepartmentId) {
      if (String(course.department_id) !== String(selectedDepartmentId)) {
        fieldErrors[courseField.key] =
          "Selected course does not belong to the selected department";
      } else {
        cleanedValues.set(courseField.fieldId, course._id);
      }
    } else {
      const activeCourseDept = await Department.exists({
        _id: course.department_id,
        college_id: collegeId,
        status: "ACTIVE",
        isActive: { $ne: false },
      });
      if (!activeCourseDept) {
        fieldErrors[courseField.key] = "Selected course is invalid or inactive";
      } else {
        cleanedValues.set(courseField.fieldId, course._id);
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AppError(
      "Validation failed. Please check your form inputs.",
      422,
      "VALIDATION_ERROR",
      { errors: fieldErrors }
    );
  }

  return cleanedValues;
};

const sanitizeSourceText = (val, maxLen = 100) => {
  if (typeof val !== "string") return "";
  return sanitizeText(val).slice(0, maxLen);
};

const validateHttpUrl = (val, maxLen = 500) => {
  if (typeof val !== "string") return "";
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return trimmed;
  } catch {
    return "";
  }
};

const buildSourceMetadata = (rawSource) => {
  const src = isPlainObject(rawSource) ? rawSource : {};
  const channel = ENQUIRY_PUBLIC_CHANNELS.includes(src.channel)
    ? src.channel
    : "NOVAA_LINK";

  let embedDomain = "";
  if (typeof src.embedDomain === "string" && src.embedDomain.trim()) {
    const trimmed = src.embedDomain.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        embedDomain = `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`
          .toLowerCase()
          .slice(0, 200);
      }
    } catch {
      embedDomain = "";
    }
  }

  return {
    channel,
    utmSource: sanitizeSourceText(src.utmSource, 100),
    utmMedium: sanitizeSourceText(src.utmMedium, 100),
    utmCampaign: sanitizeSourceText(src.utmCampaign, 100),
    utmTerm: sanitizeSourceText(src.utmTerm, 100),
    utmContent: sanitizeSourceText(src.utmContent, 100),
    referrer: validateHttpUrl(src.referrer, 500),
    landingUrl: validateHttpUrl(src.landingUrl, 500),
    embedDomain,
  };
};

const getYearMonth = (date = new Date()) => {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}${month}`;
};

const submitPublicEnquiry = async (collegeCode, body, reqMeta = {}) => {
  // 3a. Body safety checks
  assertPublicEnquiryBodySafe(body, reqMeta);

  // 3b. Enforce college active + form enabled & published
  const { college, config } = await getActiveCollegeAndPublishedConfig(collegeCode);

  const ipHash = hashClientIp(reqMeta.ip);
  const userAgent = String(reqMeta.userAgent || "").slice(0, 200);

  // 3c. Spam checks: honeypot + formToken
  if (config.spamProtection?.honeypotEnabled !== false) {
    const hasHp = Object.prototype.hasOwnProperty.call(
      body,
      ENQUIRY_HONEYPOT_FIELD
    );
    const hpVal = hasHp ? body[ENQUIRY_HONEYPOT_FIELD] : "";
    if (hasHp && String(hpVal ?? "").trim() !== "") {
      logSpamAttempt({
        collegeId: college._id,
        collegeCode: college.code,
        ipHash,
        userAgent,
        reason: "HONEYPOT_TRIGGERED",
        statusCode: 201,
      });
      return {
        enquiryNumber: `ENQ-${getYearMonth()}-0000`,
        message: "Thank you. Your enquiry has been submitted.",
      };
    }
  }

  const tokenCheck = verifyFormToken(body.formToken, college.code);
  if (!tokenCheck.valid) {
    logSpamAttempt({
      collegeId: college._id,
      collegeCode: college.code,
      ipHash,
      userAgent,
      reason: tokenCheck.reason,
      statusCode: 400,
    });
    throw new AppError(
      "Submission could not be verified. Please refresh the form and try again.",
      400,
      "ENQUIRY_SPAM_SUSPECTED"
    );
  }

  // 3d. Validate strictly against enabled fields only (unknown keys dropped)
  const enabledFields = [...(config.fields || [])]
    .filter((f) => f.enabled === true)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const cleanedValues = await validateSubmittedFields(
    enabledFields,
    body,
    college._id
  );

  // 3e. Map canonical fields, custom responses, and immutable snapshots
  const canonical = {
    fullName: "",
    email: "",
    phone: "",
    phoneNormalized: "",
    departmentId: null,
    courseId: null,
    city: "",
    state: "",
    dateOfBirth: null,
    qualification: "",
    message: "",
  };
  const responses = {};
  const fieldSnapshots = [];

  for (const field of enabledFields) {
    const hasValue = cleanedValues.has(field.fieldId);
    const value = hasValue ? cleanedValues.get(field.fieldId) : null;

    fieldSnapshots.push({
      fieldId: field.fieldId,
      key: field.key,
      label: field.label,
      type: field.type,
      value,
    });

    if (!hasValue) continue;

    if (field.source === "LIBRARY") {
      switch (field.key) {
        case "email":
          canonical.email = normalizeEmail(value);
          break;
        case "phone":
          canonical.phone = value;
          canonical.phoneNormalized = normalizePhone(value);
          break;
        case "fullName":
        case "city":
        case "state":
        case "qualification":
        case "message":
        case "dateOfBirth":
          canonical[field.key] = value;
          break;
        case "department":
          canonical.departmentId = value;
          break;
        case "course":
          canonical.courseId = value;
          break;
        default:
          responses[field.fieldId] = value;
      }
    } else {
      responses[field.fieldId] = value;
    }
  }

  // 3f. Source & privacy metadata
  const source = buildSourceMetadata(body.source);

  // 3g. Duplicate detection (accept & flag, scoped to same college)
  let isDuplicate = false;
  let duplicateOfId = null;
  let duplicateMatchedOn = [];
  if (config.duplicatePolicy?.enabled !== false) {
    const windowDays = Math.min(
      365,
      Math.max(1, Number(config.duplicatePolicy?.windowDays) || 7)
    );
    const matchOn = Array.isArray(config.duplicatePolicy?.matchOn)
      ? config.duplicatePolicy.matchOn
      : ["email", "phone"];

    const normalizedEmail = canonical.email ? normalizeEmail(canonical.email) : "";
    const normalizedPhone = canonical.phoneNormalized || normalizePhone(canonical.phone);

    const orClauses = [];
    if (matchOn.includes("email") && normalizedEmail) {
      orClauses.push({ email: normalizedEmail });
    }
    if (matchOn.includes("phone") && normalizedPhone) {
      orClauses.push({ phoneNormalized: normalizedPhone });
    }

    if (orClauses.length > 0) {
      const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
      const existing = await CollegeEnquiry.findOne({
        college_id: college._id,
        status: { $ne: "INVALID" },
        createdAt: { $gte: cutoff },
        $or: orClauses,
      })
        .sort({ createdAt: 1 })
        .select("_id email phoneNormalized")
        .lean();

      if (existing) {
        isDuplicate = true;
        duplicateOfId = existing._id;
        if (
          matchOn.includes("email") &&
          normalizedEmail &&
          existing.email &&
          normalizeEmail(existing.email) === normalizedEmail
        ) {
          duplicateMatchedOn.push("email");
        }
        if (
          matchOn.includes("phone") &&
          normalizedPhone &&
          existing.phoneNormalized &&
          existing.phoneNormalized === normalizedPhone
        ) {
          duplicateMatchedOn.push("phone");
        }
      }
    }
  }

  // 3h & 3i. Generate atomic enquiryNumber & save CollegeEnquiry (retry on duplicate key)
  const yearMonth = getYearMonth();
  let savedEnquiry = null;
  let lastErr = null;

  for (let attempt = 0; attempt < MAX_COUNTER_RETRIES; attempt++) {
    try {
      const counter = await EnquiryCounter.findOneAndUpdate(
        { college_id: college._id, yearMonth },
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
      );
      const enquiryNumber = `ENQ-${yearMonth}-${String(counter.seq).padStart(
        4,
        "0"
      )}`;

      savedEnquiry = await CollegeEnquiry.create({
        college_id: college._id,
        enquiryNumber,
        formConfigId: config._id,
        formVersion: config.version || 1,
        status: "NEW",
        ...canonical,
        responses,
        fieldSnapshots,
        source,
        isDuplicate,
        duplicateOfId,
        duplicateMatchedOn,
        ipHash,
        userAgent,
      });
      break;
    } catch (err) {
      if (err && err.code === 11000) {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }

  if (!savedEnquiry) {
    throw (
      lastErr ||
      new AppError("Failed to generate enquiry number", 500, "ENQUIRY_SAVE_FAILED")
    );
  }

  // Record EnquiryHistory CREATED without failing the submission if history write fails
  try {
    await EnquiryHistory.create({
      college_id: college._id,
      enquiryId: savedEnquiry._id,
      eventType: "CREATED",
      oldValue: null,
      newValue: {
        status: "NEW",
        channel: source.channel,
        isDuplicate,
      },
      performedBy: null,
    });
  } catch (histErr) {
    logger.logError("Failed to create EnquiryHistory entry", histErr, {
      collegeId: college._id.toString(),
      enquiryId: savedEnquiry._id.toString(),
    });
  }

  // 3j. Non-blocking notifications (Step 8A) — after save, never awaited,
  // never for honeypot fake successes (which return above before saving).
  try {
    notifyNewEnquiry({ enquiry: savedEnquiry, config, college }).catch((err) => {
      logger.logError("Enquiry notification dispatch failed", {
        error: String(err?.message || err).replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "***@***"),
        enquiryNumber: savedEnquiry.enquiryNumber,
      });
    });
  } catch (err) {
    logger.logError("Enquiry notification dispatch failed", {
      error: String(err?.message || err).replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "***@***"),
      enquiryNumber: savedEnquiry.enquiryNumber,
    });
  }

  // 3k. Minimal public response
  return {
    enquiryNumber: savedEnquiry.enquiryNumber,
    message: "Thank you. Your enquiry has been submitted.",
  };
};

module.exports = {
  generateFormToken,
  verifyFormToken,
  hashClientIp,
  assertPublicEnquiryBodySafe,
  getPublicForm,
  getPublicDepartmentCourses,
  getPublicCollegeCourses,
  submitPublicEnquiry,
};
