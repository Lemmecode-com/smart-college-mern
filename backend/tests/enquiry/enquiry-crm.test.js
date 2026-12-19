const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser, createDepartment, createCourse } = require("../helpers/factories");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const EnquiryHistory = require("../../src/models/enquiryHistory.model");
const AuditLog = require("../../src/models/auditLog.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const app = require("../../app");

const day = (offset) => new Date(Date.now() + offset * 24 * 60 * 60 * 1000);

describe("Enquiry CRM API", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });

  let collegeA, collegeB, adminA, officerA, principalA, teacherA, studentA, officerB;
  let agentA, agentOfficer, agentPrincipal, agentTeacher, agentStudent, agentB;

  const login = async (email) => {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: "Test@123" }).expect(200);
    return agent;
  };

  const seed = (overrides = {}) =>
    CollegeEnquiry.create({
      college_id: collegeA._id,
      enquiryNumber: `ENQ-TEST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      fullName: "Alice (Test)",
      email: "alice@example.com",
      phone: "9999999999",
      status: "NEW",
      source: { channel: "NOVAA_LINK" },
      ipHash: "topsecret-hash",
      fieldSnapshots: [
        { fieldId: "f1", key: "fullName", label: "Full Name", type: "text", value: "Alice (Test)" },
      ],
      ...overrides,
    });

  const waitForAudit = async (action, resourceId) => {
    for (let i = 0; i < 30; i += 1) {
      const count = await AuditLog.countDocuments({ action, resourceId });
      if (count > 0) return count;
      await new Promise((r) => setTimeout(r, 50));
    }
    return 0;
  };

  beforeEach(async () => {
    await clearTestDb();
    collegeA = await createCollege({ code: "CRMA", email: "crma@test.com" });
    collegeB = await createCollege({ code: "CRMB", email: "crmb@test.com" });
    adminA = await createUser({ email: "admina@test.com", password: "Test@123", role: ROLE.COLLEGE_ADMIN, college_id: collegeA._id });
    officerA = await createUser({ email: "officera@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeA._id });
    officerA.name = "Officer A"; await officerA.save();
    principalA = await createUser({ email: "principala@test.com", password: "Test@123", role: ROLE.PRINCIPAL, college_id: collegeA._id });
    teacherA = await createUser({ email: "teachera@test.com", password: "Test@123", role: ROLE.TEACHER, college_id: collegeA._id });
    studentA = await createUser({ email: "studenta@test.com", password: "Test@123", role: ROLE.STUDENT, college_id: collegeA._id });
    officerB = await createUser({ email: "officerb@test.com", password: "Test@123", role: ROLE.ADMISSION_OFFICER, college_id: collegeB._id });
    await createUser({ email: "adminb@test.com", password: "Test@123", role: ROLE.COLLEGE_ADMIN, college_id: collegeB._id });
    await permService.initializeDefaultPermissions();
    agentA = await login("admina@test.com");
    agentOfficer = await login("officera@test.com");
    agentPrincipal = await login("principala@test.com");
    agentTeacher = await login("teachera@test.com");
    agentStudent = await login("studenta@test.com");
    agentB = await login("adminb@test.com");
  });

  it("College A cannot read or update College B's enquiry (404)", async () => {
    const bEnquiry = await seed({ college_id: collegeB._id, fullName: "B Person" });
    await agentA.get(`/api/enquiries/${bEnquiry._id}`).expect(404);
    await agentA.patch(`/api/enquiries/${bEnquiry._id}/status`).send({ status: "CONTACTED" }).expect(404);
    await agentA.patch(`/api/enquiries/${bEnquiry._id}/assign`).send({ assignedTo: officerA._id.toString() }).expect(404);
    await agentA.post(`/api/enquiries/${bEnquiry._id}/notes`).send({ note: "hi" }).expect(404);
    const list = await agentA.get("/api/enquiries").expect(200);
    expect(list.body.data.map((e) => e._id)).not.toContain(bEnquiry._id.toString());
    await agentB.get(`/api/enquiries/${bEnquiry._id}`).expect(200);
  });

  it("role matrix: PRINCIPAL read-only, TEACHER/STUDENT/unauthenticated rejected, officer can write", async () => {
    const enq = await seed();
    await agentPrincipal.get("/api/enquiries").expect(200);
    await agentPrincipal.get(`/api/enquiries/${enq._id}`).expect(200);
    await agentPrincipal.get("/api/enquiries/stats").expect(200);
    await agentPrincipal.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONTACTED" }).expect(403);
    await agentPrincipal.post(`/api/enquiries/${enq._id}/notes`).send({ note: "x" }).expect(403);
    await agentTeacher.get("/api/enquiries").expect(403);
    await agentStudent.get("/api/enquiries").expect(403);
    await agentTeacher.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONTACTED" }).expect(403);
    await request(app).get("/api/enquiries").expect(401);
    await agentOfficer.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONTACTED" }).expect(200);
    await agentA.get("/api/enquiries/not-an-id").expect(400);
  });

  it("list: filters, pagination, stats and regex-escaped search; no fieldSnapshots in list", async () => {
    await seed({ fullName: "Alice (Test)", email: "alice@example.com", status: "NEW", source: { channel: "NOVAA_LINK" } });
    await seed({ fullName: "Bob Ray", email: "bob@example.com", status: "CONTACTED", source: { channel: "EXTERNAL_EMBED" }, isDuplicate: true });
    await seed({ fullName: "Carol Due", email: "carol@example.com", status: "FOLLOW_UP", nextFollowUpDate: day(-1) });
    await seed({ fullName: "Dave Future", email: "dave@example.com", status: "NEW", nextFollowUpDate: day(7) });

    const page1 = await agentA.get("/api/enquiries?page=1&limit=2").expect(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.pagination).toMatchObject({ total: 4, page: 1, limit: 2, pages: 2 });
    expect(page1.body.data[0]).not.toHaveProperty("fieldSnapshots");
    const page2 = await agentA.get("/api/enquiries?page=2&limit=2").expect(200);
    expect(page2.body.data).toHaveLength(2);

    const byStatus = await agentA.get("/api/enquiries?status=CONTACTED").expect(200);
    expect(byStatus.body.data).toHaveLength(1);
    expect(byStatus.body.data[0].fullName).toBe("Bob Ray");

    const bySource = await agentA.get("/api/enquiries?source=EXTERNAL_EMBED").expect(200);
    expect(bySource.body.data.map((e) => e.fullName)).toEqual(["Bob Ray"]);

    const byDup = await agentA.get("/api/enquiries?isDuplicate=true").expect(200);
    expect(byDup.body.data.map((e) => e.fullName)).toEqual(["Bob Ray"]);

    const due = await agentA.get("/api/enquiries?followUpDue=true").expect(200);
    expect(due.body.data.map((e) => e.fullName)).toEqual(["Carol Due"]);

    const byDate = await agentA.get("/api/enquiries?dateFrom=2999-01-01").expect(200);
    expect(byDate.body.data).toHaveLength(0);

    const escaped = await agentA.get(`/api/enquiries?q=${encodeURIComponent("Alice (Test)")}`).expect(200);
    expect(escaped.body.data.map((e) => e.fullName)).toEqual(["Alice (Test)"]);
    const wildcard = await agentA.get(`/api/enquiries?q=${encodeURIComponent("Alice.*")}`).expect(200);
    expect(wildcard.body.data).toHaveLength(0);
    await agentA.get("/api/enquiries?q=" + "x".repeat(101)).expect(400);
    await agentA.get("/api/enquiries?status=BOGUS").expect(400);
    await agentA.get("/api/enquiries?limit=101").expect(400);

    const stats = await agentA.get("/api/enquiries/stats").expect(200);
    expect(stats.body.data.total).toBe(4);
    expect(stats.body.data.byStatus.NEW).toBe(2);
    expect(stats.body.data.byStatus.CONTACTED).toBe(1);
    expect(stats.body.data.byStatus.FOLLOW_UP).toBe(1);
    expect(stats.body.data.followUpDueCount).toBe(1);
  });

  it("list: enriches departmentName and courseName scoped to collegeId", async () => {
    const deptA = await createDepartment({ college_id: collegeA._id, name: "Computer Engineering" });
    const courseA = await createCourse({ college_id: collegeA._id, department_id: deptA._id, name: "B.Tech CS" });
    const deptB = await createDepartment({ college_id: collegeB._id, name: "Foreign Dept" });
    const courseB = await createCourse({ college_id: collegeB._id, department_id: deptB._id, name: "Foreign Course" });

    await seed({ fullName: "Enriched Student", departmentId: deptA._id, courseId: courseA._id });
    await seed({ fullName: "Unlinked Student" });
    await seed({ fullName: "Cross College Ref", departmentId: deptB._id, courseId: courseB._id });

    const res = await agentA.get("/api/enquiries?limit=10").expect(200);
    const byName = new Map(res.body.data.map((e) => [e.fullName, e]));

    expect(byName.get("Enriched Student").departmentName).toBe("Computer Engineering");
    expect(byName.get("Enriched Student").courseName).toBe("B.Tech CS");
    expect(byName.get("Unlinked Student").departmentName).toBeNull();
    expect(byName.get("Unlinked Student").courseName).toBeNull();
    expect(byName.get("Cross College Ref").departmentName).toBeNull();
    expect(byName.get("Cross College Ref").courseName).toBeNull();
  });

  it("status: CONVERTED rejected, valid change writes history+audit, same status is no-op", async () => {
    const enq = await seed();
    const bad = await agentA.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONVERTED" }).expect(400);
    expect(bad.body.error.code).toBe("ENQUIRY_STATUS_NOT_ALLOWED");

    await agentA.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONTACTED" }).expect(200);
    const hist = await EnquiryHistory.find({ enquiryId: enq._id, eventType: "STATUS_CHANGED" });
    expect(hist).toHaveLength(1);
    expect(hist[0].oldValue).toBe("NEW");
    expect(hist[0].newValue).toBe("CONTACTED");
    expect(String(hist[0].performedBy)).toBe(String(adminA._id));
    expect(await waitForAudit("ENQUIRY_STATUS_UPDATED", enq._id)).toBeGreaterThan(0);

    await agentA.patch(`/api/enquiries/${enq._id}/status`).send({ status: "CONTACTED" }).expect(200);
    expect(await EnquiryHistory.countDocuments({ enquiryId: enq._id, eventType: "STATUS_CHANGED" })).toBe(1);
  });

  it("assign: own-college officer ok, other-college staff and TEACHER rejected, unassign ok", async () => {
    const enq = await seed();
    const ok = await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: officerA._id.toString() }).expect(200);
    expect(String(ok.body.data.assignedTo)).toBe(String(officerA._id));
    expect(ok.body.data.assignedAt).toBeTruthy();
    expect(await EnquiryHistory.countDocuments({ enquiryId: enq._id, eventType: "ASSIGNED" })).toBe(1);
    expect(await waitForAudit("ENQUIRY_ASSIGNED", enq._id)).toBeGreaterThan(0);

    await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: officerB._id.toString() }).expect(400);
    await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: teacherA._id.toString() }).expect(400);
    await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: studentA._id.toString() }).expect(400);

    const un = await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: null }).expect(200);
    expect(un.body.data.assignedTo).toBeNull();
  });

  it("follow-up + notes: past date rejected, note strips HTML, history+audit created, detail hides ipHash", async () => {
    const enq = await seed();
    await agentA.patch(`/api/enquiries/${enq._id}/follow-up`).send({ nextFollowUpDate: day(-1).toISOString() }).expect(400);
    const future = day(3).toISOString();
    await agentA.patch(`/api/enquiries/${enq._id}/follow-up`).send({ nextFollowUpDate: future }).expect(200);
    expect(await EnquiryHistory.countDocuments({ enquiryId: enq._id, eventType: "FOLLOW_UP_UPDATED" })).toBe(1);
    expect(await waitForAudit("ENQUIRY_FOLLOW_UP_UPDATED", enq._id)).toBeGreaterThan(0);

    const noteRes = await agentOfficer.post(`/api/enquiries/${enq._id}/notes`)
      .send({ note: "<b>Called</b> twice", followUpDate: day(5).toISOString() }).expect(201);
    expect(noteRes.body.data.note).toBe("Called twice");
    expect(await waitForAudit("ENQUIRY_NOTE_ADDED", enq._id)).toBeGreaterThan(0);
    await agentOfficer.post(`/api/enquiries/${enq._id}/notes`).send({ note: "   " }).expect(400);

    const detail = await agentA.get(`/api/enquiries/${enq._id}`).expect(200);
    expect(detail.body.data).not.toHaveProperty("ipHash");
    expect(JSON.stringify(detail.body)).not.toContain("topsecret-hash");
    expect(detail.body.data.fieldSnapshots).toHaveLength(1);
    expect(detail.body.data.notes).toHaveLength(1);
    expect(detail.body.data.notes[0].note).toBe("Called twice");
    expect(detail.body.data.history.length).toBeGreaterThanOrEqual(2);
    expect(new Date(detail.body.data.nextFollowUpDate).getTime()).toBeGreaterThan(Date.now());
  });

  it("detail: enriches departmentName, courseName, and ASSIGNED history names scoped to college", async () => {
    const deptA = await createDepartment({ college_id: collegeA._id, name: "Social Sciences" });
    const courseA = await createCourse({ college_id: collegeA._id, department_id: deptA._id, name: "Bachelor of Arts (B.A.)" });
    const enq = await seed({ departmentId: deptA._id, courseId: courseA._id });

    await agentA.patch(`/api/enquiries/${enq._id}/assign`).send({ assignedTo: officerA._id.toString() }).expect(200);
    const detail = await agentA.get(`/api/enquiries/${enq._id}`).expect(200);

    expect(detail.body.data.departmentName).toBe("Social Sciences");
    expect(detail.body.data.courseName).toBe("Bachelor of Arts (B.A.)");
    const assignHist = detail.body.data.history.find((h) => h.eventType === "ASSIGNED");
    expect(assignHist).toBeTruthy();
    expect(assignHist.newValueName).toBe("Officer A");
  });

  it("staff-options: only own-college active COLLEGE_ADMIN/ADMISSION_OFFICER with {id,name,role}", async () => {
    const res = await agentA.get("/api/enquiries/staff-options").expect(200);
    const ids = res.body.data.map((s) => String(s.id));
    expect(ids).toContain(String(adminA._id));
    expect(ids).toContain(String(officerA._id));
    expect(ids).not.toContain(String(officerB._id));
    expect(ids).not.toContain(String(teacherA._id));
    expect(ids).not.toContain(String(principalA._id));
    res.body.data.forEach((s) => {
      expect(Object.keys(s).sort()).toEqual(["id", "name", "role"]);
    });
    await agentPrincipal.get("/api/enquiries/staff-options").expect(200);
    await agentTeacher.get("/api/enquiries/staff-options").expect(403);
  });

  it("enforces dynamic Permission records via requirePermission", async () => {
    const enq = await seed();
    await agentOfficer.get(`/api/enquiries/${enq._id}`).expect(200);

    // Revoking enquiry:READ for ADMISSION_OFFICER blocks access immediately (403)
    await permService.setPermission(ROLE.ADMISSION_OFFICER, "enquiry", "READ", null, false);
    const denied = await agentOfficer.get(`/api/enquiries/${enq._id}`).expect(403);
    expect(denied.body.error.code).toBe("FORBIDDEN_PERMISSION");

    // Restoring permission restores access
    await permService.setPermission(ROLE.ADMISSION_OFFICER, "enquiry", "READ", null, true);
    await agentOfficer.get(`/api/enquiries/${enq._id}`).expect(200);
  });
});
