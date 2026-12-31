const request = require("supertest");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const app = require("../../app");
const Document = require("../../src/models/document.model");
const DocumentConfig = require("../../src/models/documentConfig.model");
const Student = require("../../src/models/student.model");

describe("Public Document Re-upload Token Flow (#603)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  async function seedRejectedDocument({ expiresAt } = {}) {
    const college = await createCollege({
      code: "REUP",
      name: "Reupload Test College",
      email: "reup@test.com",
      setupCompleted: true,
    });

    const admin = await createUser({
      email: "admin@reup.test.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    const department = await createDepartment({
      college_id: college._id,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: admin._id,
    });

    await DocumentConfig.create({
      college_id: college._id,
      collegeCode: college.code,
      isActive: true,
      documents: [
        {
          type: "10th_marksheet",
          label: "10th Marksheet",
          enabled: true,
          mandatory: true,
          allowedFormats: ["pdf"],
          maxFileSize: 5,
          order: 1,
        },
      ],
    });

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Rohan Deshmukh",
      email: "rohan@reup.test.com",
      status: "PENDING",
    });

    const token = "pub-reupload-token-603";
    const doc = await Document.create({
      ownerType: "Student",
      ownerId: student._id,
      documentType: "10th_marksheet",
      storageKey: `sk-reup-${Date.now()}`,
      provider: "gridfs",
      originalFileName: "blurry-ssc.pdf",
      mimeType: "application/pdf",
      size: 1024,
      uploadedBy: admin._id,
      status: "ACTIVE",
      verificationStatus: "REJECTED",
      rejectionReason: "Unclear scan",
      reuploadToken: token,
      reuploadTokenExpires:
        expiresAt || new Date(Date.now() + 72 * 60 * 60 * 1000),
    });

    await Student.findByIdAndUpdate(student._id, {
      documentRefs: [
        { documentId: doc.documentId, documentType: "10th_marksheet" },
      ],
    });

    return { college, student, doc, token };
  }

  it("allows unauthenticated GET info and replacement upload using secure token without returning 401", async () => {
    const { student, doc, token } = await seedRejectedDocument();

    const infoRes = await request(app)
      .get(`/api/public/documents/reupload/${token}`)
      .expect(200);

    expect(infoRes.body.success).toBe(true);
    expect(infoRes.body.data.studentName).toBe("Rohan Deshmukh");
    expect(infoRes.body.data.rejectionReason).toBe("Unclear scan");

    const uploadRes = await request(app)
      .post(`/api/public/documents/reupload/${token}`)
      .attach("file", Buffer.from("%PDF-1.4 crisp scan"), {
        filename: "crisp-ssc.pdf",
        contentType: "application/pdf",
      })
      .expect(200);

    expect(uploadRes.body.success).toBe(true);
    expect(uploadRes.body.data.verificationStatus).toBe("PENDING");

    const oldDoc = await Document.findById(doc._id).lean();
    expect(oldDoc.status).toBe("ARCHIVED");
    expect(oldDoc.reuploadToken).toBeUndefined();

    const updatedStudent = await Student.findById(student._id).lean();
    expect(updatedStudent.documentRefs).toHaveLength(1);
    expect(updatedStudent.documentRefs[0].documentId).toBe(
      uploadRes.body.data.documentId
    );

    // Single-use token cannot be reused
    const reuseRes = await request(app)
      .get(`/api/public/documents/reupload/${token}`)
      .expect(404);
    expect(reuseRes.body.error.code).toBe("LINK_INVALID");
  });

  it("rejects expired re-upload tokens with 400 LINK_EXPIRED (never 401)", async () => {
    const { token } = await seedRejectedDocument({
      expiresAt: new Date(Date.now() - 60 * 1000),
    });

    const res = await request(app)
      .get(`/api/public/documents/reupload/${token}`)
      .expect(400);

    expect(res.body.error.code).toBe("LINK_EXPIRED");
  });
});
