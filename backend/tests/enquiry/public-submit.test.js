const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createDepartment,
  createCourse,
} = require("../helpers/factories");
const EnquiryFormConfig = require("../../src/models/enquiryFormConfig.model");
const CollegeEnquiry = require("../../src/models/collegeEnquiry.model");
const Student = require("../../src/models/student.model");
const SecurityAudit = require("../../src/models/securityAudit.model");
const {
  generateFormToken,
} = require("../../src/services/enquirySubmission.service");
const {
  ENQUIRY_HONEYPOT_FIELD,
} = require("../../src/constants/enquiry.constants");
const { enquirySubmitLimiter } = require("../../src/middlewares/rateLimit.middleware");
const app = require("../../app");

const createPublishedConfig = async (college, fieldOverrides = []) => {
  const defaultFields = [
    {
      key: "fullName",
      source: "LIBRARY",
      type: "text",
      label: "Full Name",
      placeholder: "Name",
      required: true,
      enabled: true,
      order: 0,
      validation: { minLength: 2, maxLength: 100 },
    },
    {
      key: "email",
      source: "LIBRARY",
      type: "email",
      label: "Email Address",
      placeholder: "Email",
      required: true,
      enabled: true,
      order: 1,
    },
    {
      key: "phone",
      source: "LIBRARY",
      type: "phone",
      label: "Phone Number",
      placeholder: "Phone",
      required: false,
      enabled: true,
      order: 2,
    },
    {
      key: "department",
      source: "LIBRARY",
      type: "department",
      label: "Department",
      required: false,
      enabled: true,
      order: 3,
    },
    {
      key: "course",
      source: "LIBRARY",
      type: "course",
      label: "Course Interested In",
      required: false,
      enabled: true,
      order: 4,
    },
    {
      key: "mode_abcd",
      source: "CUSTOM",
      type: "dropdown",
      label: "Preferred Mode",
      required: false,
      enabled: true,
      order: 5,
      options: [
        { label: "Full Time", value: "full_time" },
        { label: "Part Time", value: "part_time" },
      ],
    },
    {
      key: "city",
      source: "LIBRARY",
      type: "text",
      label: "City",
      required: false,
      enabled: false,
      order: 6,
    },
  ];

  return EnquiryFormConfig.create({
    college_id: college._id,
    collegeCode: college.code.toLowerCase(),
    isEnabled: true,
    isPublished: true,
    publishedAt: new Date(),
    version: 1,
    title: `${college.name} Enquiry`,
    description: "Public enquiry",
    fields: fieldOverrides.length > 0 ? fieldOverrides : defaultFields,
    allowedEmbedDomains: ["https://college.edu"],
    notifications: {
      notifyStaffOnNew: true,
      staffEmails: ["admissions@college.edu"],
    },
    duplicatePolicy: {
      enabled: true,
      windowDays: 7,
      matchOn: ["email", "phone"],
    },
    spamProtection: {
      honeypotEnabled: true,
      captchaEnabled: false,
    },
  });
};

describe("Public Enquiry Submission API (#615 Step 4)", () => {
  let collegeA, collegeB, deptA, courseA, deptB;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    for (const ip of ["127.0.0.1", "::1", "unknown"]) {
      for (const code of ["cola", "colb", "limitcol"]) {
        enquirySubmitLimiter.resetKey(`ip:${ip}:college:${code}`);
      }
    }
    collegeA = await createCollege({
      name: "Alpha College",
      code: "COLA",
      email: "cola@test.com",
      setupCompleted: false,
    });
    collegeB = await createCollege({
      name: "Beta College",
      code: "COLB",
      email: "colb@test.com",
      setupCompleted: true,
    });
    deptA = await createDepartment({ college_id: collegeA._id, name: "CS" });
    courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: "BTech CS",
    });
    deptB = await createDepartment({ college_id: collegeB._id, name: "ME" });
  });

  it("rejects disabled, unpublished, or inactive college; allows active college even if setupCompleted is false", async () => {
    await request(app).get("/api/public/enquiry/unknown/form").expect(404);

    // No config yet -> 403 ENQUIRY_FORM_DISABLED
    const noCfg = await request(app)
      .get("/api/public/enquiry/COLA/form")
      .expect(403);
    expect(noCfg.body.error.code).toBe("ENQUIRY_FORM_DISABLED");

    const cfg = await createPublishedConfig(collegeA);

    // Disabled
    await EnquiryFormConfig.updateOne({ _id: cfg._id }, { isEnabled: false });
    await request(app).get("/api/public/enquiry/COLA/form").expect(403);

    // Unpublished
    await EnquiryFormConfig.updateOne(
      { _id: cfg._id },
      { isEnabled: true, isPublished: false }
    );
    await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        fullName: "Alice",
        email: "alice@test.com",
      })
      .expect(403);

    // Inactive college
    await EnquiryFormConfig.updateOne({ _id: cfg._id }, { isPublished: true });
    await collegeA.updateOne({ isActive: false });
    await request(app).get("/api/public/enquiry/COLA/form").expect(403);

    // Active college with setupCompleted=false + enabled & published succeeds
    await collegeA.updateOne({ isActive: true, setupCompleted: false });
    const okRes = await request(app)
      .get("/api/public/enquiry/COLA/form")
      .expect(200);
    expect(okRes.headers["cache-control"]).toBe("no-store");
    expect(okRes.body.data.collegeName).toBe("Alpha College");
    expect(okRes.body.data.departments).toHaveLength(1);
    expect(okRes.body.data.formToken).toBeTruthy();
    expect(okRes.body.data.notifications).toBeUndefined();
    expect(okRes.body.data.allowedEmbedDomains).toBeUndefined();
    expect(okRes.body.data.duplicatePolicy).toBeUndefined();
  });

  it("drops unknown/disabled keys and rejects $, dotted, and __proto__ keys", async () => {
    await createPublishedConfig(collegeA);
    const token = generateFormToken("cola", Date.now() - 5000);

    await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({ formToken: token, $where: "1==1", fullName: "Alice", email: "a@test.com" })
      .expect(400);

    await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({ formToken: token, "user.role": "ADMIN", fullName: "Alice", email: "a@test.com" })
      .expect(400);

    await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .set("Content-Type", "application/json")
      .send(
        JSON.stringify({ formToken: token, fullName: "Alice", email: "a@test.com" }).replace(
          "{",
          '{"__proto__":{"polluted":true},'
        )
      )
      .expect(400);

    // Unknown + disabled keys dropped on valid submit
    const res = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: token,
        fullName: "Alice",
        email: "alice@test.com",
        city: "DisabledCity",
        unknownHackField: "evil",
        isDuplicate: true,
      })
      .expect(201);

    const saved = await CollegeEnquiry.findOne({
      enquiryNumber: res.body.data.enquiryNumber,
    }).lean();
    expect(saved.city).toBe("");
    expect(saved.isDuplicate).toBe(false);
    expect(saved.responses || {}).toEqual({});
  });

  it("validates required vs optional fields and rejects tampered dropdown options", async () => {
    await createPublishedConfig(collegeA);
    const token = generateFormToken("cola", Date.now() - 5000);

    const missingReq = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({ formToken: token, phone: "9876543210" })
      .expect(422);
    expect(missingReq.body.error.data.errors.fullName).toBeDefined();
    expect(missingReq.body.error.data.errors.email).toBeDefined();
    expect(missingReq.body.error.data.errors.phone).toBeUndefined();

    const badDropdown = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: token,
        fullName: "Bob",
        email: "bob@test.com",
        mode_abcd: "tampered_option",
      })
      .expect(422);
    expect(badDropdown.body.error.data.errors.mode_abcd).toBeDefined();
    expect(badDropdown.body.error.data.errors.mode_abcd).not.toContain("tampered_option");
  });

  it("rejects foreign-college department in courses lookup and submission", async () => {
    await createPublishedConfig(collegeA);
    await request(app)
      .get(`/api/public/enquiry/COLA/courses/${deptB._id}`)
      .expect(404);

    const okCourses = await request(app)
      .get(`/api/public/enquiry/COLA/courses/${deptA._id}`)
      .expect(200);
    expect(okCourses.body.data).toHaveLength(1);

    const allCourses = await request(app)
      .get("/api/public/enquiry/COLA/courses")
      .expect(200);
    expect(allCourses.body.data).toHaveLength(1);
    expect(allCourses.body.data[0]._id).toBeDefined();

    const res = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        fullName: "Carol",
        email: "carol@test.com",
        department: deptB._id.toString(),
      })
      .expect(422);
    expect(res.body.error.data.errors.department).toBeDefined();
  });

  it("keeps fieldSnapshots unchanged after config label is edited later", async () => {
    const cfg = await createPublishedConfig(collegeA);
    const token = generateFormToken("cola", Date.now() - 5000);

    const res = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: token,
        fullName: "<b>Dave</b>",
        email: "DAVE@Test.com",
        mode_abcd: "full_time",
      })
      .expect(201);

    // Edit label in config afterward
    await EnquiryFormConfig.updateOne(
      { _id: cfg._id, "fields.key": "fullName" },
      { $set: { "fields.$.label": "Applicant Name Edited" } }
    );

    const saved = await CollegeEnquiry.findOne({
      enquiryNumber: res.body.data.enquiryNumber,
    }).lean();
    const snap = saved.fieldSnapshots.find((s) => s.key === "fullName");
    expect(snap.label).toBe("Full Name");
    expect(snap.value).toBe("Dave");
    expect(saved.email).toBe("dave@test.com");
  });

  it("flags duplicates within the same college without rejecting and ignores other colleges", async () => {
    await createPublishedConfig(collegeA);
    await createPublishedConfig(collegeB);

    const firstA = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        fullName: "Eve",
        email: "eve@test.com",
        department: deptA._id.toString(),
        course: courseA._id.toString(),
      })
      .expect(201);

    // Same email on College B must NOT be duplicate
    const firstB = await request(app)
      .post("/api/public/enquiry/COLB/submit")
      .send({
        formToken: generateFormToken("colb", Date.now() - 5000),
        fullName: "Eve B",
        email: "eve@test.com",
      })
      .expect(201);

    // Second submission on College A -> accepted (201) and flagged as duplicate
    const secondA = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        fullName: "Eve Again",
        email: "eve@test.com",
      })
      .expect(201);

    const doc1A = await CollegeEnquiry.findOne({
      enquiryNumber: firstA.body.data.enquiryNumber,
    }).lean();
    const doc1B = await CollegeEnquiry.findOne({
      enquiryNumber: firstB.body.data.enquiryNumber,
    }).lean();
    const doc2A = await CollegeEnquiry.findOne({
      enquiryNumber: secondA.body.data.enquiryNumber,
    }).lean();

    expect(doc1A.isDuplicate).toBe(false);
    expect(doc1B.isDuplicate).toBe(false);
    expect(doc2A.isDuplicate).toBe(true);
    expect(doc2A.duplicateOfId.toString()).toBe(doc1A._id.toString());
  });

  it("honeypot returns fake success and saves nothing; fast or invalid formToken rejected", async () => {
    await createPublishedConfig(collegeA);

    const hpRes = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        [ENQUIRY_HONEYPOT_FIELD]: "http://spam-bot.example",
        fullName: "Bot",
        email: "bot@test.com",
      })
      .expect(201);
    expect(hpRes.body.data.enquiryNumber).toBeTruthy();
    expect(await CollegeEnquiry.countDocuments({})).toBe(0);

    // Fast formToken (< 3s) from real GET /form rejected
    const formRes = await request(app)
      .get("/api/public/enquiry/COLA/form")
      .expect(200);
    const fastRes = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: formRes.body.data.formToken,
        fullName: "Too Fast",
        email: "fast@test.com",
      })
      .expect(400);
    expect(fastRes.body.error.code).toBe("ENQUIRY_SPAM_SUSPECTED");

    // Wrong college formToken rejected
    await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .send({
        formToken: generateFormToken("colb", Date.now() - 5000),
        fullName: "Wrong College",
        email: "wrong@test.com",
      })
      .expect(400);

    expect(await CollegeEnquiry.countDocuments({})).toBe(0);
    // SecurityAudit logged without storing PII
    await new Promise((r) => setTimeout(r, 50));
    const audits = await SecurityAudit.findDecrypted({});
    expect(audits.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(audits)).not.toContain("fast@test.com");
    expect(JSON.stringify(audits)).not.toContain("127.0.0.1");
  });

  it("response exposes only { enquiryNumber, message }, stores hashed IP only, and never creates a Student", async () => {
    await createPublishedConfig(collegeA);

    const res = await request(app)
      .post("/api/public/enquiry/COLA/submit")
      .set("User-Agent", "TestBrowser/1.0")
      .send({
        formToken: generateFormToken("cola", Date.now() - 5000),
        fullName: "Frank",
        email: "frank@test.com",
        source: {
          channel: "EXTERNAL_EMBED",
          utmSource: "website",
          referrer: "https://college.edu/admissions",
        },
      })
      .expect(201);

    expect(Object.keys(res.body.data).sort()).toEqual([
      "enquiryNumber",
      "message",
    ]);
    expect(res.body.data.enquiryNumber).toMatch(/^ENQ-\d{6}-\d{4}$/);

    const saved = await CollegeEnquiry.findOne({
      enquiryNumber: res.body.data.enquiryNumber,
    }).lean();
    expect(saved.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(saved)).not.toContain("127.0.0.1");
    expect(JSON.stringify(saved)).not.toContain("::ffff:127.0.0.1");
    expect(await Student.countDocuments({})).toBe(0);
  });

  it("enforces 429 rate limit after 10 submissions per IP + collegeCode", async () => {
    const limitCol = await createCollege({
      name: "Limit College",
      code: "LIMITCOL",
      email: "limit@test.com",
    });
    await createPublishedConfig(limitCol);
    const token = generateFormToken("limitcol", Date.now() - 5000);

    for (let i = 0; i < 10; i++) {
      await request(app)
        .post("/api/public/enquiry/LIMITCOL/submit")
        .send({
          formToken: token,
          fullName: `User ${i}`,
          email: `user${i}@test.com`,
        })
        .expect(201);
    }

    const blocked = await request(app)
      .post("/api/public/enquiry/LIMITCOL/submit")
      .send({
        formToken: token,
        fullName: "Blocked User",
        email: "blocked@test.com",
      })
      .expect(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
