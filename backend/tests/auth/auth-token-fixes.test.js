const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createTeacher,
} = require("../helpers/factories");
const RefreshToken = require("../../src/models/refreshToken.model");
const AuthSession = require("../../src/models/authSession.model");
const User = require("../../src/models/user.model");
const app = require("../../app");

const parseCookies = (res) => {
  const setCookies = res.headers["set-cookie"] || [];
  const cookies = {};
  for (const cookieStr of setCookies) {
    const [pair] = cookieStr.split(";");
    const eqIdx = pair.indexOf("=");
    if (eqIdx > -1) {
      cookies[pair.slice(0, eqIdx).trim()] = pair.slice(eqIdx + 1).trim();
    }
  }
  return cookies;
};

describe("Auth token, logout revocation, refresh verification & HOD /auth/me fixes", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("hashes refreshToken on logout, revokes RefreshToken & deactivates AuthSession even without access token", async () => {
    const college = await createCollege({ code: "LOGOUT1" });
    const user = await createUser({
      email: "logout.test@example.com",
      password: "Password@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
    });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "logout.test@example.com", password: "Password@123" });

    expect(loginRes.status).toBe(200);
    const { refreshToken } = parseCookies(loginRes);
    expect(refreshToken).toBeDefined();

    const refreshTokenHash = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    const storedBefore = await RefreshToken.findOne({ token: refreshTokenHash });
    expect(storedBefore).not.toBeNull();
    expect(storedBefore.isRevoked).toBe(false);

    // Send logout with ONLY refreshToken cookie (simulating expired/missing access token)
    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", `refreshToken=${refreshToken}`);

    expect(logoutRes.status).toBe(200);

    const storedAfter = await RefreshToken.findOne({ token: refreshTokenHash });
    expect(storedAfter.isRevoked).toBe(true);

    const sessionAfter = await AuthSession.findOne({
      user_id: user._id,
      refreshTokenHash,
    });
    expect(sessionAfter).not.toBeNull();
    expect(sessionAfter.isActive).toBe(false);

    // Refresh must now fail
    const refreshAfterLogout = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);

    expect(refreshAfterLogout.status).toBe(401);
  });

  it("returns 401 TOKEN_EXPIRED from auth middleware when access token JWT is expired", async () => {
    const college = await createCollege({ code: "EXP01" });
    const user = await createUser({
      email: "expired.jwt@example.com",
      password: "Password@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
    });

    const expiredToken = jwt.sign(
      {
        id: user._id,
        role: user.role,
        college_id: college._id,
        tokenVersion: user.tokenVersion,
      },
      process.env.JWT_SECRET,
      { expiresIn: -10 }
    );

    const res = await request(app)
      .get("/api/auth/me")
      .set("Cookie", `token=${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });

  it("rejects invalid refresh JWT signature and rejects stale tokenVersion on refresh", async () => {
    const college = await createCollege({ code: "REFSEC1" });
    const user = await createUser({
      email: "refresh.sec@example.com",
      password: "Password@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
    });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "refresh.sec@example.com", password: "Password@123" });

    expect(loginRes.status).toBe(200);
    const { refreshToken } = parseCookies(loginRes);

    // 1. Tampered JWT signed with wrong secret (even if raw DB hash wouldn't match, must reject cleanly with 401)
    const tamperedJwt = jwt.sign(
      { id: user._id, tokenVersion: 0 },
      "wrong-secret-key",
      { expiresIn: "7d" }
    );
    const tamperedRes = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", `refreshToken=${tamperedJwt}`);

    expect(tamperedRes.status).toBe(401);
    expect(tamperedRes.body.error.code).toBe("INVALID_REFRESH_TOKEN");

    // 2. Bump user.tokenVersion -> existing refreshToken becomes stale
    await User.findByIdAndUpdate(user._id, { $inc: { tokenVersion: 1 } });

    const staleRes = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`);

    expect(staleRes.status).toBe(401);
    expect(staleRes.body.error.code).toBe("TOKEN_INVALIDATED");
  });

  it("returns tokenExpiresAt and resolves HOD display name from Teacher profile on /api/auth/me", async () => {
    const college = await createCollege({ code: "HODME1" });
    const department = await createDepartment({ college_id: college._id });
    const hodUser = await createUser({
      name: "Fallback User Name",
      email: "hod.profile@example.com",
      password: "Password@123",
      role: "HOD",
      college_id: college._id,
    });

    await createTeacher({
      user_id: hodUser._id,
      college_id: college._id,
      department_id: department._id,
      name: "Prof. HOD Teacher Name",
      email: "hod.profile@example.com",
      designation: "HOD",
      createdBy: hodUser._id,
    });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: "hod.profile@example.com", password: "Password@123" });

    expect(loginRes.status).toBe(200);
    const { token } = parseCookies(loginRes);

    const meRes = await request(app)
      .get("/api/auth/me")
      .set("Cookie", `token=${token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.name).toBe("Prof. HOD Teacher Name");
    expect(typeof meRes.body.tokenExpiresAt).toBe("number");
    expect(meRes.body.tokenExpiresAt).toBeGreaterThan(Date.now());
  });
});
