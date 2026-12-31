const mongoose = require('mongoose');
const request = require('supertest');
const { connectTestDb, clearTestDb, closeTestDb } = require('../setup/testDb');
const { createCollege, createUser, createTeacher, createStudent, createDepartment, createCourse } = require('../helpers/factories');
const AuthSession = require('../../src/models/authSession.model');
const Student = require('../../src/models/student.model');
const app = require('../../app');

describe('Auth - Login', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

describe('successful login', () => {
    it('SUPER_ADMIN ? 200 with id, role, college_id', async () => {
      const college = await createCollege({ code: 'SUP001' });
      await createUser({
        email: 'superadmin@test.com',
        password: 'Test@123',
        role: 'SUPER_ADMIN',
        isActive: true,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'superadmin@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toBeDefined();
      expect(res.body.data.user.role).toBe('SUPER_ADMIN');
      expect(res.body.data.user.id).toBeDefined();
    });

    it('COLLEGE_ADMIN ? 200 with id, role, college_id', async () => {
      const college = await createCollege({ code: 'CADM001' });
      await createUser({
        email: 'collegeadmin@test.com',
        password: 'Test@123',
        role: 'COLLEGE_ADMIN',
        college_id: college._id,
        isActive: true,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'collegeadmin@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('COLLEGE_ADMIN');
      expect(res.body.data.user.college_id).toBeDefined();
    });

    it('TEACHER ? 200 (linked User + Teacher record)', async () => {
      const college = await createCollege({ code: 'TCH001' });
      const user = await createUser({
        email: 'teacher@test.com',
        password: 'Test@123',
        role: 'TEACHER',
        college_id: college._id,
        isActive: true,
      });

      await createTeacher({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        email: 'teacher@test.com',
        createdBy: user._id,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'teacher@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('TEACHER');
      expect(res.body.data.user.id).toBeDefined();
    });

    it('STUDENT (APPROVED) ? 200 (linked User + Student record)', async () => {
      const college = await createCollege({ code: 'STU001' });
      const user = await createUser({
        email: 'student@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'student@test.com',
        status: 'APPROVED',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'student@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('STUDENT');
      expect(res.body.data.user.id).toBeDefined();
    });

    it('STUDENT (ENROLLED) ? 200', async () => {
      const college = await createCollege({ code: 'STU002' });
      const user = await createUser({
        email: 'enrolled@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'enrolled@test.com',
        status: 'ENROLLED',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'enrolled@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('STUDENT');
    });

    it('STUDENT (OFFER_MADE) ? 200', async () => {
      const college = await createCollege({ code: 'STU003' });
      const user = await createUser({
        email: 'offered@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'offered@test.com',
        status: 'OFFER_MADE',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'offered@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('STUDENT');
    });

    it('STUDENT (SEAT_CONFIRMED) ? 200', async () => {
      const college = await createCollege({ code: 'STU004' });
      const user = await createUser({
        email: 'seatconfirmed@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'seatconfirmed@test.com',
        status: 'SEAT_CONFIRMED',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'seatconfirmed@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('STUDENT');
    });

    it('STUDENT (ALUMNI) ? 200', async () => {
      const college = await createCollege({ code: 'STU005' });
      const user = await createUser({
        email: 'alumni.login@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'alumni.login@test.com',
        status: 'ALUMNI',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'alumni.login@test.com', password: 'Test@123' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.role).toBe('STUDENT');
    });
  });

  describe('failed login', () => {
    it('wrong password ? 401 INVALID_CREDENTIALS', async () => {
      const college = await createCollege({ code: 'ERR001' });
      await createUser({
        email: 'user@test.com',
        password: 'Test@123',
        role: 'SUPER_ADMIN',
        college_id: college._id,
        isActive: true,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'user@test.com', password: 'WrongPassword!' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.body.error.message).toBe('Invalid credentials');
    });

    it('non-existent email ? 404 USER_NOT_FOUND', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'ghost@test.com', password: 'Test@123' });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('USER_NOT_FOUND');
    });

    it('missing email ? 400 validation error', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ password: 'Test@123' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errors).toBeDefined();
      expect(res.body.errors.some((e) => e.field === 'email')).toBe(true);
    });

    it('missing password ? 400 validation error', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'user@test.com' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errors.some((e) => e.field === 'password')).toBe(true);
    });

    it('deactivated account ? 403 ACCOUNT_DEACTIVATED', async () => {
      const college = await createCollege({ code: 'DEACT001' });
      await createUser({
        email: 'deactivated@test.com',
        password: 'Test@123',
        role: 'SUPER_ADMIN',
        college_id: college._id,
        isActive: false,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'deactivated@test.com', password: 'Test@123' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });

it('lockout after 5 failed attempts ? 423 ACCOUNT_LOCKED', async () => {
      const college = await createCollege({ code: 'LOCK001' });
      const user = await createUser({
        email: 'lockme@test.com',
        password: 'Test@123',
        role: 'SUPER_ADMIN',
        college_id: college._id,
        isActive: true,
      });

      // Directly set lockout state in DB to test lockout in isolation from rate limiter
      const LOCKOUT_DURATION_MS = (parseInt(process.env.LOGIN_LOCKOUT_MINUTES, 10) || 1) * 60 * 1000;
      await require('../../src/models/user.model').findByIdAndUpdate(user._id, {
        loginAttempts: 5,
        lockedUntil: new Date(Date.now() + LOCKOUT_DURATION_MS),
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'lockme@test.com', password: 'Test@123' });

      expect(res.status).toBe(423);
      expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
    });

    it('mustChangePassword non-STUDENT ? 403 MUST_CHANGE_PASSWORD', async () => {
      const college = await createCollege({ code: 'MCP001' });
      await createUser({
        email: 'mustchange@test.com',
        password: 'Temp@123',
        role: 'PRINCIPAL',
        college_id: college._id,
        isActive: true,
        mustChangePassword: true,
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'mustchange@test.com', password: 'Temp@123' });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MUST_CHANGE_PASSWORD');
    });
  });

  describe('student status gate (#604)', () => {
    it('STUDENT (PENDING with active User) ? 403 ACCOUNT_PENDING_APPROVAL with no cookies or AuthSession', async () => {
      const college = await createCollege({ code: 'PEND001' });
      const user = await createUser({
        email: 'pending.student@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'pending.student@test.com',
        status: 'PENDING',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'pending.student@test.com', password: 'Test@123' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');
      expect(res.body.error.message).toContain('awaiting admin approval');
      expect(res.headers['set-cookie']).toBeUndefined();

      const sessionCount = await AuthSession.countDocuments({ user_id: user._id });
      expect(sessionCount).toBe(0);
    });

    it('STUDENT (PENDING with wrong password) ? 401 INVALID_CREDENTIALS without status leak', async () => {
      const college = await createCollege({ code: 'PEND002' });
      const user = await createUser({
        email: 'pending.wrongpwd@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'pending.wrongpwd@test.com',
        status: 'PENDING',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'pending.wrongpwd@test.com', password: 'WrongPassword!' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('STUDENT (REJECTED with active User) ? 403 ACCOUNT_REJECTED with no cookies', async () => {
      const college = await createCollege({ code: 'REJ001' });
      const user = await createUser({
        email: 'rejected.student@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'rejected.student@test.com',
        status: 'REJECTED',
        rejectionReason: 'Incomplete documents',
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'rejected.student@test.com', password: 'Test@123' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_REJECTED');
      expect(res.body.error.message).toContain('Incomplete documents');
      expect(res.headers['set-cookie']).toBeUndefined();

      const sessionCount = await AuthSession.countDocuments({ user_id: user._id });
      expect(sessionCount).toBe(0);
    });

    it.each(['DEACTIVATED', 'DELETED', 'INACTIVE'])(
      'STUDENT (%s with active User) ? 403 ACCOUNT_DEACTIVATED with no cookies',
      async (blockedStatus) => {
        const college = await createCollege({ code: `BLK-${blockedStatus}` });
        const email = `${blockedStatus.toLowerCase()}.student@test.com`;
        const user = await createUser({
          email,
          password: 'Test@123',
          role: 'STUDENT',
          college_id: college._id,
          isActive: true,
        });

        await createStudent({
          college_id: college._id,
          user_id: user._id,
          department_id: new mongoose.Types.ObjectId(),
          course_id: new mongoose.Types.ObjectId(),
          email,
          status: blockedStatus,
        });

        const res = await request(app)
          .post('/api/auth/login')
          .send({ email, password: 'Test@123' });

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('ACCOUNT_DEACTIVATED');
        expect(res.headers['set-cookie']).toBeUndefined();

        const sessionCount = await AuthSession.countDocuments({ user_id: user._id });
        expect(sessionCount).toBe(0);
      }
    );

    it('blocks token refresh when approved student is later soft-deleted or deactivated', async () => {
      const college = await createCollege({ code: 'REF001' });
      const user = await createUser({
        email: 'refresh.blocked@test.com',
        password: 'Test@123',
        role: 'STUDENT',
        college_id: college._id,
        isActive: true,
      });

      const student = await createStudent({
        college_id: college._id,
        user_id: user._id,
        department_id: new mongoose.Types.ObjectId(),
        course_id: new mongoose.Types.ObjectId(),
        email: 'refresh.blocked@test.com',
        status: 'APPROVED',
      });

      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'refresh.blocked@test.com', password: 'Test@123' });
      expect(loginRes.status).toBe(200);

      const cookies = (loginRes.headers['set-cookie'] || []).map((c) => c.split(';')[0]).join('; ');

      await Student.findByIdAndUpdate(student._id, { status: 'DELETED' });

      const refreshRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', cookies);

      expect(refreshRes.status).toBe(403);
      expect(refreshRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });

    it('blocks login right after public registration until student is approved', async () => {
      const college = await createCollege({ code: 'E2EREG01', setupCompleted: true });
      const dept = await createDepartment({ college_id: college._id });
      const course = await createCourse({ college_id: college._id, department_id: dept._id });

      const regRes = await request(app)
        .post(`/api/students/register/${college.code}`)
        .field('fullName', 'Registered Applicant')
        .field('email', 'registered.applicant@test.com')
        .field('password', 'Pass@123456')
        .field('mobileNumber', '9876543210')
        .field('gender', 'Male')
        .field('dateOfBirth', '2005-01-01')
        .field('addressLine', '123 Main St')
        .field('city', 'Pune')
        .field('state', 'Maharashtra')
        .field('pincode', '411001')
        .field('department_id', dept._id.toString())
        .field('course_id', course._id.toString())
        .field('admissionYear', 2026)
        .field('currentSemester', 1)
        .field('category', 'GEN');

      expect(regRes.status).toBe(201);

      const pendingLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'registered.applicant@test.com', password: 'Pass@123456' });

      expect(pendingLogin.status).toBe(403);
      expect(pendingLogin.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');
      expect(pendingLogin.headers['set-cookie']).toBeUndefined();

      await Student.findOneAndUpdate(
        { email: 'registered.applicant@test.com', college_id: college._id },
        { status: 'APPROVED' }
      );

      const approvedLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'registered.applicant@test.com', password: 'Pass@123456' });

      expect(approvedLogin.status).toBe(200);
      expect(approvedLogin.body.data.user.role).toBe('STUDENT');
      expect(approvedLogin.headers['set-cookie']).toBeDefined();
    });
  });
});
