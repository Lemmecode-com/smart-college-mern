const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser } = require("../helpers/factories");
const app = require("../../app");
const Permission = require("../../src/models/permission.model");
const { ROLE } = require("../../src/utils/constants");
const permService = require("../../src/services/permission.service");

describe("AUTH-ME — /api/auth/me returns resolved permissions", () => {
  beforeAll(async () => { await connectTestDb(); });
  afterAll(async () => { await closeTestDb(); });
  beforeEach(async () => { await clearTestDb(); });

  let college, adminUser, cookie;

  it("includes permissions array for COLLEGE_ADMIN after login", async () => {
    college = await createCollege({ code: "AUTHME" });
    adminUser = await createUser({
      email: "admin_me@test.com",
      password: "Test@123",
      role: ROLE.COLLEGE_ADMIN,
      college_id: college._id,
    });
    // Initialize default permissions (includes new enquiry permissions)
    await permService.initializeDefaultPermissions();

    // Login
    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "admin_me@test.com", password: "Test@123" });
    expect(loginRes.status).toBe(200);
    cookie = loginRes.headers["set-cookie"];

    // Call /auth/me
    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body).toHaveProperty("permissions");
    expect(Array.isArray(meRes.body.permissions)).toBe(true);
    // Expect at least the new enquiry permissions
    const hasEnquiryConfigRead = meRes.body.permissions.some(
      (p) => p.resource === "enquiry-config" && p.action === "READ"
    );
    expect(hasEnquiryConfigRead).toBe(true);
    const hasEnquiryManage = meRes.body.permissions.some(
      (p) => p.resource === "enquiry" && p.action === "MANAGE"
    );
    expect(hasEnquiryManage).toBe(true);
  });

  it("ADMISSION_OFFICER has enquiry full + enquiry-config READ", async () => {
    college = await createCollege({ code: "AO1" });
    const user = await createUser({
      email: "ao@test.com",
      password: "Test@123",
      role: ROLE.ADMISSION_OFFICER,
      college_id: college._id,
    });
    await permService.initializeDefaultPermissions();

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "ao@test.com", password: "Test@123" });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers["set-cookie"];

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookie);
    expect(meRes.status).toBe(200);
    const perms = meRes.body.permissions;
    expect(perms.some((p) => p.resource === "enquiry-config" && p.action === "READ")).toBe(true);
    expect(perms.some((p) => p.resource === "enquiry" && p.action === "MANAGE")).toBe(true);
    // Should NOT have enquiry-config UPDATE
    expect(perms.some((p) => p.resource === "enquiry-config" && p.action === "UPDATE")).toBe(false);
  });

  it("PRINCIPAL has READ on both", async () => {
    college = await createCollege({ code: "PR1" });
    const user = await createUser({
      email: "principal@test.com",
      password: "Test@123",
      role: ROLE.PRINCIPAL,
      college_id: college._id,
    });
    await permService.initializeDefaultPermissions();

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "principal@test.com", password: "Test@123" });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers["set-cookie"];

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookie);
    expect(meRes.status).toBe(200);
    const perms = meRes.body.permissions;
    expect(perms.some((p) => p.resource === "enquiry-config" && p.action === "READ")).toBe(true);
    expect(perms.some((p) => p.resource === "enquiry" && p.action === "READ")).toBe(true);
    expect(perms.some((p) => p.resource === "enquiry" && p.action === "UPDATE")).toBe(false);
  });
});
