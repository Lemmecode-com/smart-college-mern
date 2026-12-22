const mongoose = require("mongoose");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const AuditLog = require("../../src/models/auditLog.model");
const auditLogService = require("../../src/services/auditLog.service");

const buildBaseAudit = (overrides = {}) => ({
  collegeId: new mongoose.Types.ObjectId(),
  userId: new mongoose.Types.ObjectId(),
  userEmail: "audit.test@test.com",
  userRole: "COLLEGE_ADMIN",
  action: "CREATE",
  resourceType: "Student",
  resourceId: new mongoose.Types.ObjectId(),
  ipAddress: "127.0.0.1",
  method: "POST",
  ...overrides,
});

describe("AUD-TC-ENQUIRY — AuditLog Enquiry module enum foundation", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });
  beforeEach(async () => { await clearTestDb(); });

  const newActions = [
    "ENQUIRY_CONFIG_UPDATED",
    "ENQUIRY_FORM_PUBLISHED",
    "ENQUIRY_FORM_UNPUBLISHED",
    "ENQUIRY_ASSIGNED",
    "ENQUIRY_STATUS_UPDATED",
    "ENQUIRY_FOLLOW_UP_UPDATED",
    "ENQUIRY_NOTE_ADDED",
    "ENQUIRY_EXPORTED",
    "ENQUIRY_CONVERTED",
  ];

  const newResourceTypes = ["EnquiryFormConfig", "CollegeEnquiry"];

  it("accepts all new Enquiry action enum values", async () => {
    for (const action of newActions) {
      const log = await AuditLog.create(buildBaseAudit({ action }));
      expect(log.action).toBe(action);
    }
    const count = await AuditLog.countDocuments({ action: { $in: newActions } });
    expect(count).toBe(newActions.length);
  });

  it("accepts all new Enquiry resourceType enum values", async () => {
    for (const resourceType of newResourceTypes) {
      const log = await AuditLog.create(buildBaseAudit({ resourceType }));
      expect(log.resourceType).toBe(resourceType);
    }
    const count = await AuditLog.countDocuments({ resourceType: { $in: newResourceTypes } });
    expect(count).toBe(newResourceTypes.length);
  });

  it("persists new Enquiry enums through the existing AuditLog service", async () => {
    const req = {
      ip: "127.0.0.1",
      get: () => "agent",
      originalUrl: "/api/enquiry/config",
      method: "PUT",
    };

    const saved = await auditLogService.logAudit(
      buildBaseAudit({
        action: "ENQUIRY_CONFIG_UPDATED",
        resourceType: "EnquiryFormConfig",
        userRole: "COLLEGE_ADMIN",
      }),
      req,
    );

    expect(saved).not.toBeNull();
    const found = await AuditLog.findById(saved._id).lean();
    expect(found.action).toBe("ENQUIRY_CONFIG_UPDATED");
    expect(found.resourceType).toBe("EnquiryFormConfig");
  });

  it("rejects an unsupported action value (validation still enforced)", async () => {
    let error;
    try {
      await AuditLog.create(buildBaseAudit({ action: "NOT_A_REAL_ACTION" }));
    } catch (e) {
      error = e;
    }
    expect(error).toBeDefined();
    expect(error.name).toBe("ValidationError");
  });
});
