const ApiResponse = require("../utils/ApiResponse");
const enquirySubmissionService = require("../services/enquirySubmission.service");
const College = require("../models/college.model");
const EnquiryFormConfig = require("../models/enquiryFormConfig.model");
const logger = require("../utils/logger");

const extractClientIp = (req) => {
  const raw = req.ip || req.connection?.remoteAddress || "unknown";
  return raw.startsWith("::ffff:") ? raw.substring(7) : raw;
};

const getPublicForm = async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    const data = await enquirySubmissionService.getPublicForm(
      req.params.collegeCode
    );
    return ApiResponse.success(
      res,
      data,
      "Public enquiry form fetched successfully"
    );
  } catch (err) {
    return next(err);
  }
};

const getPublicCourses = async (req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const data = req.params.departmentId
      ? await enquirySubmissionService.getPublicDepartmentCourses(
          req.params.collegeCode,
          req.params.departmentId
        )
      : await enquirySubmissionService.getPublicCollegeCourses(
          req.params.collegeCode
        );
    return ApiResponse.success(
      res,
      data,
      "Courses fetched successfully"
    );
  } catch (err) {
    return next(err);
  }
};

const submitPublicEnquiry = async (req, res, next) => {
  try {
    const result = await enquirySubmissionService.submitPublicEnquiry(
      req.params.collegeCode,
      req.body,
      {
        ip: extractClientIp(req),
        userAgent: req.headers["user-agent"] || "",
        rawBodyLength: req.rawBody ? req.rawBody.length : 0,
        contentLength: req.headers["content-length"] || 0,
      }
    );
    return ApiResponse.success(
      res,
      result,
      "Enquiry submitted successfully",
      201
    );
  } catch (err) {
    return next(err);
  }
};

const getFramePolicy = async (req, res, next) => {
  try {
    const collegeCode = req.params.collegeCode;

    // Get college (normalized and active check)
    const college = await College.findOne({ code: collegeCode })
      .select("_id isActive")
      .lean();

    if (!college || college.isActive === false) {
      // Return strict policy but 204 to not leak existence
      res.setHeader(
        "Content-Security-Policy",
        "frame-ancestors 'none'"
      );
      res.removeHeader("X-Frame-Options");
      res.setHeader("Cache-Control", "no-store");
      return res.status(204).end();
    }

    // Get published config
    const config = await EnquiryFormConfig.findOne({
      college_id: college._id,
      isEnabled: true,
      isPublished: true,
    })
      .select("allowedEmbedDomains")
      .lean();

    const normalizedDomains = [];
    const seenDomains = new Set();
    for (const rawDomain of config?.allowedEmbedDomains || []) {
      if (typeof rawDomain !== "string") continue;
      const trimmed = rawDomain.trim();
      if (!trimmed || trimmed.includes("*") || /[\r\n;\s]/.test(trimmed)) {
        continue;
      }
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
          continue;
        }
        const origin = `${parsed.protocol}//${parsed.hostname}${
          parsed.port ? `:${parsed.port}` : ""
        }`.toLowerCase();
        if (!seenDomains.has(origin)) {
          seenDomains.add(origin);
          normalizedDomains.push(origin);
        }
      } catch {
        // Skip invalid domain entries
      }
    }

    if (normalizedDomains.length === 0) {
      // No allowed domains - strict policy
      res.setHeader(
        "Content-Security-Policy",
        "frame-ancestors 'none'"
      );
      res.removeHeader("X-Frame-Options");
      res.setHeader("Cache-Control", "no-store");
      return res.status(204).end();
    }

    // Build frame-ancestors with 'self' + normalised allowed domains
    const ancestors = ["'self'", ...normalizedDomains];
    res.setHeader(
      "Content-Security-Policy",
      `frame-ancestors ${ancestors.join(" ")}`
    );
    // Explicitly remove X-Frame-Options for this route (CSP frame-ancestors takes precedence)
    res.removeHeader("X-Frame-Options");
    res.setHeader("Cache-Control", "no-store");
    return res.status(204).end();
  } catch (err) {
    logger.logError("Frame policy error", { error: err.message });
    // On error, return strict policy to be safe
    res.setHeader(
      "Content-Security-Policy",
      "frame-ancestors 'none'"
    );
    res.removeHeader("X-Frame-Options");
    res.setHeader("Cache-Control", "no-store");
    return res.status(204).end();
  }
};

module.exports = {
  getPublicForm,
  getPublicCourses,
  submitPublicEnquiry,
  getFramePolicy,
};
