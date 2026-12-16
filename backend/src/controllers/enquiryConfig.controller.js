const EnquiryConfigService = require("../services/enquiryConfig.service");
const AuditService = require("../services/auditLog.service");
const ApiResponse = require("../utils/ApiResponse");
const logger = require("../utils/logger");

exports.getFieldLibrary = async (req, res, next) => {
  try {
    const library = EnquiryConfigService.getFieldLibrary();
    ApiResponse.success(res, library, "Field library retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.getConfig = async (req, res, next) => {
  try {
    const config = await EnquiryConfigService.getOrCreateConfig(
      req.college_id,
      req.collegeCode
    );
    ApiResponse.success(res, config, "Enquiry form config retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.getPreviewConfig = async (req, res, next) => {
  try {
    const config = await EnquiryConfigService.getPreviewConfig(
      req.college_id,
      req.collegeCode
    );
    ApiResponse.success(res, config, "Enquiry form preview config retrieved successfully");
  } catch (error) {
    next(error);
  }
};

exports.updateConfig = async (req, res, next) => {
  try {
    const { config, oldValues, newValues } = await EnquiryConfigService.updateConfig(
      req.college_id,
      req.body,
      req.user.id,
      req.collegeCode
    );

    AuditService.logEnquiryConfigUpdated(
      req.user,
      req.college_id,
      config._id,
      oldValues,
      newValues,
      req
    ).catch((err) =>
      logger.logError("Audit log failed for ENQUIRY_CONFIG_UPDATED", {
        error: err.message,
      })
    );

    ApiResponse.success(res, config, "Enquiry form config updated successfully");
  } catch (error) {
    next(error);
  }
};

exports.publishConfig = async (req, res, next) => {
  try {
    const config = await EnquiryConfigService.publishConfig(
      req.college_id,
      req.user.id,
      req.collegeCode
    );

    AuditService.logEnquiryFormPublished(req.user, req.college_id, config, req).catch(
      (err) =>
        logger.logError("Audit log failed for ENQUIRY_FORM_PUBLISHED", {
          error: err.message,
        })
    );

    ApiResponse.success(res, config, "Enquiry form published successfully");
  } catch (error) {
    next(error);
  }
};

exports.unpublishConfig = async (req, res, next) => {
  try {
    const config = await EnquiryConfigService.unpublishConfig(
      req.college_id,
      req.user.id,
      req.collegeCode
    );

    AuditService.logEnquiryFormUnpublished(
      req.user,
      req.college_id,
      config,
      req
    ).catch((err) =>
      logger.logError("Audit log failed for ENQUIRY_FORM_UNPUBLISHED", {
        error: err.message,
      })
    );

    ApiResponse.success(res, config, "Enquiry form unpublished successfully");
  } catch (error) {
    next(error);
  }
};
