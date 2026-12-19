const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const EnquiryCounter = require("../../src/models/enquiryCounter.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const EnquiryNote = require("../../src/models/enquiryNote.model");
const EnquiryHistory = require("../../src/models/enquiryHistory.model");
const {
  ENQUIRY_STATUSES,
  ENQUIRY_CHANNELS,
  ENQUIRY_FIELD_TYPES,
  ENQUIRY_FIELD_SOURCES,
  ENQUIRY_HISTORY_EVENTS,
} = require("../../src/constants/enquiry.constants");

const buildCollegeId = () => new mongoose.Types.ObjectId();
const buildUserId = () => new mongoose.Types.ObjectId();

describe("Enquiry Models — validation & defaults", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  it("EnquiryFormConfig — required college_id unique; defaults isEnabled=false, isPublished=false, version=1", async () => {
    const cid = buildCollegeId();
    const cfg = await EnquiryFormConfig.create({
      college_id: cid,
      collegeCode: "TEST",
      title: "Enquiry Form",
    });

    expect(cfg.collegeCode).toBe("test");
    expect(cfg.isEnabled).toBe(false);
    expect(cfg.isPublished).toBe(false);
    expect(cfg.version).toBe(1);
    expect(cfg.title).toBe("Enquiry Form");
    expect(cfg.fields).toEqual([]);
    expect(cfg.allowedEmbedDomains).toEqual([]);
    expect(cfg.notifications.notifyStaffOnNew).toBe(true);
    expect(cfg.notifications.sendProspectAck).toBe(false);
    expect(cfg.duplicatePolicy.enabled).toBe(true);
    expect(cfg.duplicatePolicy.windowDays).toBe(7);
    expect(cfg.duplicatePolicy.matchOn).toEqual(["email", "phone"]);
    expect(cfg.spamProtection.honeypotEnabled).toBe(true);
    expect(cfg.spamProtection.captchaEnabled).toBe(false);
  });

  it("EnquiryFormConfig — duplicate college_id rejected", async () => {
    const cid = buildCollegeId();
    await EnquiryFormConfig.create({ college_id: cid, collegeCode: "a" });
    let err;
    try {
      await EnquiryFormConfig.create({ college_id: cid, collegeCode: "b" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.code).toBe(11000);
  });

  it("CollegeEnquiry — status enum default NEW; unique compound (college_id, enquiryNumber)", async () => {
    const cid = buildCollegeId();
    const e1 = await CollegeEnquiry.create({
      college_id: cid,
      enquiryNumber: "ENQ-202612-0001",
      fullName: "Alice",
      email: "ALICE@EXAMPLE.COM",
      fieldSnapshots: [
        { fieldId: "f1", key: "fullName", label: "Full Name", type: "text", value: "Alice" },
      ],
    });
    expect(e1.status).toBe("NEW");
    expect(e1.source.channel).toBe("NOVAA_LINK");
    expect(e1.email).toBe("alice@example.com");
    expect(e1.convertedStudentId).toBeNull();
    expect(e1.isDuplicate).toBe(false);

    let err;
    try {
      await CollegeEnquiry.create({ college_id: cid, enquiryNumber: "ENQ-202612-0001" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.code).toBe(11000);

    const cid2 = buildCollegeId();
    const e2 = await CollegeEnquiry.create({
      college_id: cid2,
      enquiryNumber: "ENQ-202612-0001",
    });
    expect(e2.enquiryNumber).toBe("ENQ-202612-0001");
  });

  it("CollegeEnquiry — invalid status rejected", async () => {
    const cid = buildCollegeId();
    let err;
    try {
      await CollegeEnquiry.create({
        college_id: cid,
        enquiryNumber: "X",
        status: "INVALID_STATUS",
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.name).toBe("ValidationError");
  });

  it("EnquiryCounter — unique compound (college_id, yearMonth)", async () => {
    const cid = buildCollegeId();
    await EnquiryCounter.create({ college_id: cid, yearMonth: "202612", seq: 5 });
    let err;
    try {
      await EnquiryCounter.create({ college_id: cid, yearMonth: "202612", seq: 6 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect(err.code).toBe(11000);

    const cid2 = buildCollegeId();
    const c2 = await EnquiryCounter.create({ college_id: cid2, yearMonth: "202612", seq: 1 });
    expect(c2.seq).toBe(1);
  });

  it("EnquiryNote — creates with note, enquiryId, college_id, authorId", async () => {
    const cid = buildCollegeId();
    const authorId = buildUserId();
    const e = await CollegeEnquiry.create({ college_id: cid, enquiryNumber: "ENQ-1" });
    const n = await EnquiryNote.create({
      college_id: cid,
      enquiryId: e._id,
      note: "Follow up tomorrow",
      authorId,
    });
    expect(n.note).toBe("Follow up tomorrow");
    expect(n.authorId.toString()).toBe(authorId.toString());
    expect(n.enquiryId.toString()).toBe(e._id.toString());
  });

  it("EnquiryHistory — eventType enum validation", async () => {
    const cid = buildCollegeId();
    const e = await CollegeEnquiry.create({ college_id: cid, enquiryNumber: "ENQ-1" });
    const h = await EnquiryHistory.create({
      college_id: cid,
      enquiryId: e._id,
      eventType: "CREATED",
      performedBy: buildUserId(),
    });
    expect(h.eventType).toBe("CREATED");

    let err;
    try {
      await EnquiryHistory.create({
        college_id: cid,
        enquiryId: e._id,
        eventType: "BAD_EVENT",
      });
    } catch (e2) {
      err = e2;
    }
    expect(err).toBeDefined();
    expect(err.name).toBe("ValidationError");
  });

  it("constants export expected values", () => {
    expect(ENQUIRY_STATUSES).toEqual([
      "NEW",
      "CONTACTED",
      "FOLLOW_UP",
      "CONVERTED",
      "NOT_INTERESTED",
      "INVALID",
    ]);
    expect(ENQUIRY_CHANNELS).toEqual([
      "NOVAA_LINK",
      "EXTERNAL_EMBED",
      "MANUAL",
      "OTHER",
    ]);
    expect(ENQUIRY_FIELD_TYPES).toEqual([
      "text",
      "number",
      "email",
      "phone",
      "textarea",
      "dropdown",
      "date",
      "department",
      "course",
    ]);
    expect(ENQUIRY_FIELD_SOURCES).toEqual(["LIBRARY", "CUSTOM"]);
    expect(ENQUIRY_HISTORY_EVENTS).toEqual([
      "CREATED",
      "STATUS_CHANGED",
      "ASSIGNED",
      "NOTE_ADDED",
      "FOLLOW_UP_UPDATED",
      "CONVERTED",
    ]);
  });

  it("isPastDay compares calendar dates numerically across single/double-digit months and days", () => {
    const { isPastDay } = require("../../src/constants/enquiry.constants");
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date(2026, 2, 2, 12, 0, 0)); // March 2, 2026
      expect(isPastDay("2026-03-01")).toBe(true);
      expect(isPastDay("2026-03-02")).toBe(false);
      expect(isPastDay("2026-03-10")).toBe(false);
      expect(isPastDay("2026-11-05")).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
