const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const Notification = require("../../src/models/notification.model");
const collegeEmailService = require("../../src/services/collegeEmail.service");
const { notifyNewEnquiry } = require("../../src/services/enquiryNotification.service");
const { generateFormToken } = require("../../src/services/enquirySubmission.service");
const { ENQUIRY_HONEYPOT_FIELD } = require("../../src/constants/enquiry.constants");
const { enquirySubmitLimiter } = require("../../src/middlewares/rateLimit.middleware");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

describe("Enquiry notifications (#615 Step 8A)", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });

  let collegeA, collegeB, adminA, officerA, officerInactive, teacherA, officerB;
  let agentAdminA, agentOfficerA, agentTeacherA, agentOfficerB;
  let sentMails, smtpFails;

  const login = async (email) => {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: "Test@123" }).expect(200);
    return agent;
  };

  const createConfig = (college, notifications = {}) =>
    EnquiryFormConfig.create({
      college_id: college._id,
      collegeCode: college.code.toLowerCase(),
      isEnabled: true,
      isPublished: true,
      publishedAt: new Date(),
      version: 1,
      title: "Enquiry Form",
      description: "",
      fields: [
        { key: "fullName", source: "LIBRARY", type: "text", label: "Full Name", required: true, enabled: true, order: 0, validation: { minLength: 2, maxLength: 100 } },
        { key: "email", source: "LIBRARY", type: "email", label: "Email", required: true, enabled: true, order: 1 },
      ],
      notifications: {
        notifyStaffOnNew: true,
        staffEmails: [],
        sendProspectAck: false,
        ackSubject: "",
        ackMessage: "",
        ...notifications,
      },
      duplicatePolicy: { enabled: true, windowDays: 7, matchOn: ["email", "phone"] },
      spamProtection: { honeypotEnabled: true, captchaEnabled: false },
    });

  const submit = (code, overrides = {}) =>
    request(app)
      .post(`/api/public/enquiry/${code}/submit`)
      .send({
        formToken: generateFormToken(code.toLowerCase(), Date.now() - 5000),
        fullName: "Alice",
        email: "alice@test.com",
        ...overrides,
      });

  const waitFor = async (fn, tries = 40) => {
    for (let i = 0; i < tries; i += 1) {
      const value = await fn();
      if (value) return value;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  };

  const enquiryByNumber = (n) => CollegeEnquiry.findOne({ enquiryNumber: n }).lean();

  beforeEach(async () => {
    await clearTestDb();
    for (const ip of ["127.0.0.1", "::1", "unknown"]) {
      for (const code of ["cola", "colb"]) {
        enquirySubmitLimiter.resetKey(`ip:${ip}:college:${code}`);
      }
    }
    collegeA = await createCollege({ name: "Alpha College", code: "COLA", email: "cola@test.com" });
    collegeB = await createCollege({ name: "Beta College", code: "COLB", email: "colb@test.com" });
    adminA = await createUser({ email: "admina@test.com", password: "Test@123", role: ROLE.COLLEGE_ADMIN, college_id: collegeA._id });
    officerA = await createUser({ email: "officera@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeA._id });
    officerInactive = await createUser({ email: "inactivea@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeA._id, isActive: false });
    teacherA = await createUser({ email: "teachera@test.com", password: "Test@123", role: ROLE.TEACHER, college_id: collegeA._id });
    officerB = await createUser({ email: "officerb@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeB._id });
    await permService.initializeDefaultPermissions();

    sentMails = [];
    smtpFails = false;
    jest.spyOn(collegeEmailService, "getCollegeTransporter").mockResolvedValue({
      transporter: {
        sendMail: async (opts) => {
          sentMails.push(opts);
          if (smtpFails) throw new Error(`SMTP rejected ${opts.to}`);
          return { messageId: "mock-1" };
        },
      },
      fromName: "Alpha College",
      fromEmail: "noreply@college.edu",
      isCollegeConfig: false,
    });

    agentAdminA = await login("admina@test.com");
    agentOfficerA = await login("officera@test.com");
    agentTeacherA = await login("teachera@test.com");
    agentOfficerB = await login("officerb@test.com");
  });

  afterEach(() => { jest.restoreAllMocks(); });

  it("creates in-app notifications only for active same-college COLLEGE_ADMIN + ADMISSION_OFFICER", async () => {
    await createConfig(collegeA, { notifyStaffOnNew: true, staffEmails: [], sendProspectAck: false });
    const res = await submit("COLA").expect(201);
    const enquiry = await enquiryByNumber(res.body.data.enquiryNumber);
    const notes = await waitFor(async () => {
      const found = await Notification.find({ relatedCollegeEnquiryId: enquiry._id }).lean();
      return found.length === 2 ? found : null;
    });
    expect(notes).toHaveLength(2);
    const targeted = notes.flatMap((n) => n.target_users.map(String)).sort();
    expect(targeted).toEqual([String(adminA._id), String(officerA._id)].sort());
    notes.forEach((n) => {
      expect(n.type).toBe("ENQUIRY");
      expect(n.createdByRole).toBe("SYSTEM");
      expect(n.target).toBe("INDIVIDUAL");
      expect(String(n.college_id)).toBe(String(collegeA._id));
      expect(n.message).toContain(enquiry.enquiryNumber);
    });
    expect(await Notification.countDocuments({ target_users: officerInactive._id })).toBe(0);
    expect(await Notification.countDocuments({ target_users: officerB._id })).toBe(0);
    expect(await Notification.countDocuments({ target_users: teacherA._id })).toBe(0);
  });

  it("COLLEGE_ADMIN/ADMISSION_OFFICER list, count, bell and mark-read via notification routes; TEACHER and other-college staff cannot", async () => {
    await createConfig(collegeA, { notifyStaffOnNew: true, staffEmails: [], sendProspectAck: false });
    const res = await submit("COLA").expect(201);
    const enquiry = await enquiryByNumber(res.body.data.enquiryNumber);
    await waitFor(async () => (await Notification.countDocuments({ relatedCollegeEnquiryId: enquiry._id })) === 2);
    const adminNote = await Notification.findOne({ relatedCollegeEnquiryId: enquiry._id, target_users: adminA._id }).lean();
    const officerNote = await Notification.findOne({ relatedCollegeEnquiryId: enquiry._id, target_users: officerA._id }).lean();

    const adminList = await agentAdminA.get("/api/notifications/admin/read").expect(200);
    expect(JSON.stringify(adminList.body)).toContain(String(adminNote._id));

    const officerList = await agentOfficerA.get("/api/notifications/admin/read").expect(200);
    expect(JSON.stringify(officerList.body)).toContain(String(officerNote._id));
    expect(JSON.stringify(officerList.body)).not.toContain(String(adminNote._id));

    const officerCount = await agentOfficerA.get("/api/notifications/count/admin").expect(200);
    expect(officerCount.body.data.total).toBeGreaterThanOrEqual(1);

    const bell = await agentOfficerA.get("/api/notifications/unread/bell").expect(200);
    expect(bell.body.data.map((n) => String(n._id))).toContain(String(officerNote._id));

    await agentOfficerA.post(`/api/notifications/${officerNote._id}/mark-read`).expect(200);
    const bellAfter = await agentOfficerA.get("/api/notifications/unread/bell").expect(200);
    expect(bellAfter.body.data.map((n) => String(n._id))).not.toContain(String(officerNote._id));
    const countAfter = await agentOfficerA.get("/api/notifications/count/admin").expect(200);
    expect(countAfter.body.data.total).toBe(0);

    const teacherBell = await agentTeacherA.get("/api/notifications/unread/bell").expect(200);
    expect(JSON.stringify(teacherBell.body)).not.toContain(String(officerNote._id));
    await agentTeacherA.post(`/api/notifications/${officerNote._id}/mark-read`).expect(404);

    const otherBell = await agentOfficerB.get("/api/notifications/unread/bell").expect(200);
    expect(JSON.stringify(otherBell.body)).not.toContain(String(adminNote._id));
    expect(JSON.stringify(otherBell.body)).not.toContain(String(officerNote._id));
  });

  it("SMTP failure still returns 201, saves enquiry and creates in-app notifications", async () => {
    smtpFails = true;
    await createConfig(collegeA, {
      notifyStaffOnNew: true,
      staffEmails: ["staff@college.edu"],
      sendProspectAck: true,
    });
    const res = await submit("COLA").expect(201);
    expect(Object.keys(res.body.data).sort()).toEqual(["enquiryNumber", "message"]);
    const enquiry = await enquiryByNumber(res.body.data.enquiryNumber);
    expect(enquiry).toBeTruthy();
    await waitFor(async () => sentMails.length >= 1);
    const notes = await waitFor(async () => {
      const found = await Notification.find({ relatedCollegeEnquiryId: enquiry._id }).lean();
      return found.length === 2 ? found : null;
    });
    expect(notes).toHaveLength(2);
  });

  it("sends staff email and prospect ack (ack only when enabled) with enquiry details and college sender", async () => {
    await createConfig(collegeA, {
      notifyStaffOnNew: true,
      staffEmails: ["staff@college.edu"],
      sendProspectAck: true,
      ackSubject: "Thanks!",
      ackMessage: "Hello {name}, we got it.",
    });
    const res = await submit("COLA", { source: { channel: "NOVAA_LINK" } }).expect(201);
    const enquiry = await enquiryByNumber(res.body.data.enquiryNumber);
    await waitFor(async () => sentMails.length >= 2);

    const staffMail = sentMails.find((m) => String(m.to).includes("staff@college.edu"));
    expect(staffMail).toBeTruthy();
    expect(staffMail.subject).toContain(enquiry.enquiryNumber);
    expect(staffMail.html).toContain(enquiry.enquiryNumber);
    expect(staffMail.html).toContain("Alice");
    expect(staffMail.html).toContain("NOVAA_LINK");
    expect(staffMail.html).toContain(`/enquiries/${enquiry._id}`);
    expect(staffMail.html).not.toContain("alice@test.com");

    const ackMail = sentMails.find((m) => m.to === "alice@test.com");
    expect(ackMail).toBeTruthy();
    expect(ackMail.subject).toBe("Thanks!");
    expect(ackMail.html).toContain("Hello Alice, we got it.");
    expect(ackMail.html).toContain(enquiry.enquiryNumber);
    expect(ackMail.from).toContain("Alpha College");
  });

  it("does not send prospect ack when sendProspectAck is false", async () => {
    await createConfig(collegeA, {
      notifyStaffOnNew: true,
      staffEmails: ["staff@college.edu"],
      sendProspectAck: false,
    });
    await submit("COLA").expect(201);
    await waitFor(async () => sentMails.some((m) => String(m.to).includes("staff@college.edu")));
    await new Promise((r) => setTimeout(r, 200));
    expect(sentMails.some((m) => m.to === "alice@test.com")).toBe(false);
  });

  it("escapes HTML in ack values and strips CR/LF from ack subject", async () => {
    const enquiry = {
      _id: new mongoose.Types.ObjectId(),
      college_id: collegeA._id,
      enquiryNumber: "ENQ-TESTESCAPE",
      fullName: "<script>alert(2)</script>Eve",
      email: "eve@test.com",
      isDuplicate: false,
      source: { channel: "NOVAA_LINK" },
      createdAt: new Date(),
    };
    await notifyNewEnquiry({
      enquiry,
      college: collegeA,
      config: {
        college_id: collegeA._id,
        notifications: {
          notifyStaffOnNew: false,
          staffEmails: [],
          sendProspectAck: true,
          ackSubject: "Hi\r\nBcc: evil@test.com",
          ackMessage: "<b>Welcome</b> {name} <script>alert(1)</script>",
        },
      },
    });
    const ackMail = sentMails.find((m) => m.to === "eve@test.com");
    expect(ackMail).toBeTruthy();
    expect(ackMail.subject).not.toMatch(/[\r\n]/);
    expect(ackMail.html).not.toContain("<script>alert(1)</script>");
    expect(ackMail.html).not.toContain("<script>alert(2)</script>");
    expect(ackMail.html).not.toContain("<b>Welcome</b>");
    expect(ackMail.html).toContain("&lt;script&gt;");
  });

  it("honeypot fake success sends nothing and saves nothing", async () => {
    await createConfig(collegeA, {
      notifyStaffOnNew: true,
      staffEmails: ["staff@college.edu"],
      sendProspectAck: true,
    });
    await submit("COLA", { [ENQUIRY_HONEYPOT_FIELD]: "spam" }).expect(201);
    await new Promise((r) => setTimeout(r, 300));
    expect(await CollegeEnquiry.countDocuments({})).toBe(0);
    expect(await Notification.countDocuments({})).toBe(0);
    expect(sentMails).toHaveLength(0);
  });

  it("duplicate submission notification mentions possible duplicate", async () => {
    await createConfig(collegeA, { notifyStaffOnNew: true, staffEmails: [], sendProspectAck: false });
    const first = await submit("COLA", { email: "dup@test.com" }).expect(201);
    const firstEnquiry = await enquiryByNumber(first.body.data.enquiryNumber);
    await waitFor(async () => (await Notification.countDocuments({ relatedCollegeEnquiryId: firstEnquiry._id })) === 2);
    const second = await submit("COLA", { fullName: "Alice Again", email: "dup@test.com" }).expect(201);
    const secondEnquiry = await enquiryByNumber(second.body.data.enquiryNumber);
    expect(secondEnquiry.isDuplicate).toBe(true);
    const note = await waitFor(async () =>
      Notification.findOne({ relatedCollegeEnquiryId: secondEnquiry._id }).lean()
    );
    expect(note.message).toContain("possible duplicate");
  });

  it("no in-app notification or staff email when notifyStaffOnNew is false", async () => {
    await createConfig(collegeA, {
      notifyStaffOnNew: false,
      staffEmails: ["staff@college.edu"],
      sendProspectAck: false,
    });
    const res = await submit("COLA").expect(201);
    const enquiry = await enquiryByNumber(res.body.data.enquiryNumber);
    expect(enquiry).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(await Notification.countDocuments({})).toBe(0);
    expect(sentMails).toHaveLength(0);
  });
});
