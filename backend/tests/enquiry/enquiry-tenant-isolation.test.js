const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
} = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const Notification = require("../../src/models/notification.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");
const {
  generateFormToken,
} = require("../../src/services/enquirySubmission.service");
const { enquirySubmitLimiter } = require("../../src/middlewares/rateLimit.middleware");
const app = require("../../app");

const futureDateStr = () => {
  const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
};

describe("Enquiry Cross-Tenant Isolation (#615 Step 9B)", () => {
  let collegeA, collegeB;
  let adminA, officerA, adminB, officerB;
  let agentAdminA, agentOfficerA, agentAdminB;
  let deptA, courseA, deptB, courseB;
  let configA, configB, enquiryA, enquiryB;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    for (const ip of ["127.0.0.1", "::1", "unknown"]) {
      for (const code of ["isoa", "isob"]) {
        enquirySubmitLimiter.resetKey(`ip:${ip}:college:${code}`);
      }
    }

    collegeA = await createCollege({ name: "College A", code: "ISOA", email: "isoa@test.com" });
    collegeB = await createCollege({ name: "College B", code: "ISOB", email: "isob@test.com" });

    adminA = await createUser({
      name: "Admin A",
      email: "admin.a@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeA._id,
    });
    officerA = await createUser({
      name: "Officer A",
      email: "officer.a@test.com",
      password: "Test@123",
      role: ROLE.ADMISSION_OFFICER,
      college_id: collegeA._id,
    });
    adminB = await createUser({
      name: "Admin B",
      email: "admin.b@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: collegeB._id,
    });
    officerB = await createUser({
      name: "Officer B",
      email: "officer.b@test.com",
      password: "Test@123",
      role: ROLE.ADMISSION_OFFICER,
      college_id: collegeB._id,
    });
    await permService.initializeDefaultPermissions();

    deptA = await createDepartment({ college_id: collegeA._id, name: "CS A" });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "BTech A",
    });
    deptB = await createDepartment({ college_id: collegeB._id, name: "ME B" });
    courseB = await createCourse({
      college_id: collegeB._id,
      department_id: deptB._id,
      name: "BTech B",
    });

    const baseFields = (prefix) => [
      {
        key: "fullName",
        source: "LIBRARY",
        type: "text",
        label: `${prefix} Full Name`,
        required: true,
        enabled: true,
        order: 0,
      },
      {
        key: "email",
        source: "LIBRARY",
        type: "email",
        label: "Email",
        required: true,
        enabled: true,
        order: 1,
      },
      {
        key: "department",
        source: "LIBRARY",
        type: "department",
        label: "Department",
        required: false,
        enabled: true,
        order: 2,
      },
      {
        key: "course",
        source: "LIBRARY",
        type: "course",
        label: "Course",
        required: false,
        enabled: true,
        order: 3,
      },
    ];

    configA = await EnquiryFormConfig.create({
      college_id: collegeA._id,
      collegeCode: "isoa",
      isEnabled: true,
      isPublished: true,
      publishedAt: new Date(),
      version: 1,
      title: "Form A",
      fields: baseFields("A"),
      allowedEmbedDomains: ["https://admissions.college-a.edu"],
      notifications: { notifyStaffOnNew: true, staffEmails: [] },
    });

    configB = await EnquiryFormConfig.create({
      college_id: collegeB._id,
      collegeCode: "isob",
      isEnabled: true,
      isPublished: true,
      publishedAt: new Date(),
      version: 1,
      title: "Form B",
      fields: baseFields("B"),
      allowedEmbedDomains: ["https://admissions.college-b.edu"],
      notifications: { notifyStaffOnNew: true, staffEmails: [] },
    });

    enquiryA = await CollegeEnquiry.create({
      college_id: collegeA._id,
      enquiryNumber: "ENQ-202612-0001",
      formConfigId: configA._id,
      status: "NEW",
      fullName: "Student Alpha",
      email: "alpha@test.com",
      source: { channel: "NOVAA_LINK" },
    });

    enquiryB = await CollegeEnquiry.create({
      college_id: collegeB._id,
      enquiryNumber: "ENQ-202612-0001",
      formConfigId: configB._id,
      status: "CONTACTED",
      fullName: "Student Beta",
      email: "beta@test.com",
      source: { channel: "NOVAA_LINK" },
    });

    agentAdminA = request.agent(app);
    await agentAdminA
      .post("/api/auth/login")
      .send({ email: "admin.a@test.com", password: "Test@123" })
      .expect(200);

    agentOfficerA = request.agent(app);
    await agentOfficerA
      .post("/api/auth/login")
      .send({ email: "officer.a@test.com", password: "Test@123" })
      .expect(200);

    agentAdminB = request.agent(app);
    await agentAdminB
      .post("/api/auth/login")
      .send({ email: "admin.b@test.com", password: "Test@123" })
      .expect(200);
  });

  it("blocks College A admin and admission officer from GET/PATCH/POST on College B enquiry (404)", async () => {
    for (const agent of [agentAdminA, agentOfficerA]) {
      await agent.get(`/api/enquiries/${enquiryB._id}`).expect(404);
      await agent
        .patch(`/api/enquiries/${enquiryB._id}/status`)
        .send({ status: "FOLLOW_UP" })
        .expect(404);
      await agent
        .patch(`/api/enquiries/${enquiryB._id}/assign`)
        .send({ assignedTo: officerA._id.toString() })
        .expect(404);
      await agent
        .patch(`/api/enquiries/${enquiryB._id}/follow-up`)
        .send({ nextFollowUpDate: futureDateStr() })
        .expect(404);
      await agent
        .post(`/api/enquiries/${enquiryB._id}/notes`)
        .send({ note: "Cross-tenant note attempt" })
        .expect(404);
    }
  });

  it("scopes list, stats, export, staff-options, and assignment strictly to College A", async () => {
    const listRes = await agentOfficerA.get("/api/enquiries").expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0]._id).toBe(enquiryA._id.toString());

    const statsRes = await agentOfficerA.get("/api/enquiries/stats").expect(200);
    expect(statsRes.body.data.total).toBe(1);
    expect(statsRes.body.data.byStatus.CONTACTED).toBe(0);

    const exportRes = await agentAdminA.get("/api/enquiries/export").expect(200);
    expect(exportRes.text).toContain("Student Alpha");
    expect(exportRes.text).not.toContain("Student Beta");

    const staffRes = await agentAdminA.get("/api/enquiries/staff-options").expect(200);
    const staffIds = staffRes.body.data.map((u) => String(u.id));
    expect(staffIds).toContain(adminA._id.toString());
    expect(staffIds).toContain(officerA._id.toString());
    expect(staffIds).not.toContain(adminB._id.toString());
    expect(staffIds).not.toContain(officerB._id.toString());

    await agentAdminA
      .patch(`/api/enquiries/${enquiryA._id}/assign`)
      .send({ assignedTo: officerB._id.toString() })
      .expect(400);
    await agentAdminA
      .patch(`/api/enquiries/${enquiryA._id}/assign`)
      .send({ assignedTo: adminB._id.toString() })
      .expect(400);
  });

  it("public submit on collegeCode A stores college_id A even with college B body spoof, and rejects B department/course", async () => {
    const tokenA = generateFormToken("isoa", Date.now() - 5000);

    const okRes = await request(app)
      .post("/api/public/enquiry/ISOA/submit")
      .send({
        formToken: tokenA,
        college_id: collegeB._id.toString(),
        collegeCode: "ISOB",
        fullName: "Spoofed Body Applicant",
        email: "spoof@test.com",
      })
      .expect(201);

    const saved = await CollegeEnquiry.findOne({
      college_id: collegeA._id,
      enquiryNumber: okRes.body.data.enquiryNumber,
    }).lean();
    expect(saved).toBeTruthy();
    expect(saved.college_id.toString()).toBe(collegeA._id.toString());

    const badDept = await request(app)
      .post("/api/public/enquiry/ISOA/submit")
      .send({
        formToken: tokenA,
        fullName: "Cross Dept",
        email: "crossdept@test.com",
        department: deptB._id.toString(),
      })
      .expect(422);
    expect(badDept.body.error.data.errors.department).toBeDefined();

    const badCourse = await request(app)
      .post("/api/public/enquiry/ISOA/submit")
      .send({
        formToken: tokenA,
        fullName: "Cross Course",
        email: "crosscourse@test.com",
        department: deptA._id.toString(),
        course: courseB._id.toString(),
      })
      .expect(422);
    expect(badCourse.body.error.data.errors.course).toBeDefined();
  });

  it("isolates frame-policy, notifications, disabled state, and config updates across colleges", async () => {
    // Frame policy isolation
    const fpA = await request(app)
      .get("/api/public/enquiry/isoa/frame-policy")
      .expect(204);
    expect(fpA.headers["content-security-policy"]).toContain("admissions.college-a.edu");
    expect(fpA.headers["content-security-policy"]).not.toContain("college-b");

    // Notification isolation: submit on A, check B never sees notifications
    await request(app)
      .post("/api/public/enquiry/ISOA/submit")
      .send({
        formToken: generateFormToken("isoa", Date.now() - 5000),
        fullName: "Notify Prospect",
        email: "notify.prospect@test.com",
      })
      .expect(201);

    await new Promise((r) => setTimeout(r, 80));
    const bNotifsDb = await Notification.find({ college_id: collegeB._id }).lean();
    expect(bNotifsDb).toHaveLength(0);
    const bNotifsApi = await agentAdminB.get("/api/notifications/admin/read").expect(200);
    expect(bNotifsApi.body.data.enquiryNotifications).toHaveLength(0);

    // Disabling A does not affect B's public form
    await EnquiryFormConfig.updateOne({ _id: configA._id }, { isEnabled: false });
    await request(app).get("/api/public/enquiry/ISOA/form").expect(403);
    await request(app).get("/api/public/enquiry/ISOB/form").expect(200);

    // A's config PUT with B's fieldId never mutates B's config
    const fieldFromB = configB.fields[0];
    await agentAdminA
      .put("/api/enquiries/config")
      .send({
        title: "Updated A",
        fields: [
          {
            fieldId: fieldFromB.fieldId,
            source: "CUSTOM",
            type: "text",
            label: "Hijack Attempt",
            required: false,
            enabled: true,
          },
          {
            key: "email",
            source: "LIBRARY",
            type: "email",
            label: "Email",
            required: true,
            enabled: true,
          },
        ],
      })
      .expect(200);

    const freshB = await EnquiryFormConfig.findById(configB._id).lean();
    expect(freshB.title).toBe("Form B");
    expect(freshB.fields[0].label).toBe("B Full Name");
    expect(freshB.fields[0].fieldId).toBe(fieldFromB.fieldId);
  });
});
