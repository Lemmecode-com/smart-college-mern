const request = require('supertest');
const mongoose = require('mongoose');
const { connectTestDb, clearTestDb, closeTestDb } = require('../setup/testDb');
const { createCollege, createUser, createTeacher, createDepartment, createCourse, createSubject } = require('../helpers/factories');
const app = require('../../app');
const User = require('../../src/models/user.model');
const Teacher = require('../../src/models/teacher.model');
const Department = require('../../src/models/department.model');
const Course = require('../../src/models/course.model');
const Subject = require('../../src/models/subject.model');

describe('HOD Course and Subject Assignment', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const loginAsAdmin = async (collegeId) => {
    const admin = await createUser({
      email: `admin.${Date.now()}@test.com`,
      password: 'Test@123',
      role: 'COLLEGE_ADMIN',
      college_id: collegeId,
      isActive: true,
    });

    const agent = request.agent(app);
    await agent
      .post('/api/auth/login')
      .send({ email: admin.email, password: 'Test@123' })
      .expect(200);

    return { agent, admin };
  };

  const hodBasePayload = (overrides = {}) => ({
    name: 'HOD Test',
    email: `hod.${Date.now()}@test.com`,
    role: 'HOD',
    qualification: 'PhD',
    ...overrides,
  });

  it('1. should create HOD without Course and Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-01', email: `college1.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({ departmentId: department._id }))
      .expect(201);

    expect(res.body.success).toBe(true);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    expect(hodUser.role).toBe('HOD');

    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher).toBeDefined();
    expect(hodTeacher.courses).toHaveLength(0);
  });

  it('2. should create HOD with Course only', async () => {
    const college = await createCollege({ code: 'HOD-CS-02', email: `college2.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
      }))
      .expect(201);

    expect(res.body.success).toBe(true);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(1);
    expect(hodTeacher.courses[0].toString()).toBe(course._id.toString());
  });

  it('3. should create HOD with Course and Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-03', email: `college3.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
        subjectId: subject._id,
      }))
      .expect(201);

    expect(res.body.success).toBe(true);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(1);
    expect(hodTeacher.courses[0].toString()).toBe(course._id.toString());

    const assignedSubject = await Subject.findOne({ teacher_id: hodTeacher._id });
    expect(assignedSubject).toBeDefined();
    expect(assignedSubject._id.toString()).toBe(subject._id.toString());
  });

  it('4. should fail to create HOD with Subject but no Course', async () => {
    const college = await createCollege({ code: 'HOD-CS-04', email: `college4.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        subjectId: subject._id,
      }))
      .expect(400);

    expect(res.body.error.code).toBe('SUBJECT_WITHOUT_COURSE');
    expect(res.body.error.message).toMatch(/Please select a course before assigning a subject/);
  });

  it('5. should fail to create HOD with unrelated Course and Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-05', email: `college5.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const otherDepartment = await createDepartment({
      college_id: college._id,
      name: 'Mechanical Engineering',
      code: 'ME',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const otherCourse = await createCourse({
      college_id: college._id,
      department_id: otherDepartment._id,
      name: 'B.Tech ME',
      code: 'BTECH-ME',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const otherSubject = await createSubject({
      college_id: college._id,
      department_id: otherDepartment._id,
      course_id: otherCourse._id,
      name: 'Thermodynamics',
      code: 'THERMO',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
        subjectId: otherSubject._id,
      }))
      .expect(400);

    expect(res.body.error.code).toBe('SUBJECT_NOT_IN_COURSE');
  });

  it('6. should create HOD with valid Course and valid Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-06', email: `college6.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
        subjectId: subject._id,
      }))
      .expect(201);

    expect(res.body.success).toBe(true);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(1);

    const assignedSubject = await Subject.findOne({ teacher_id: hodTeacher._id });
    expect(assignedSubject).toBeDefined();
  });

  it('7. should allow existing HOD without Course/Subject to still work', async () => {
    const college = await createCollege({ code: 'HOD-CS-07', email: `college7.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({ departmentId: department._id }))
      .expect(201);

    expect(res.body.success).toBe(true);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(0);

    const profileRes = await agent
      .get(`/api/college/staff/profile/${hodUser._id}`)
      .expect(200);

    expect(profileRes.body.data.role).toBe('HOD');
  });

  it('8. should allow admin to edit HOD and remove Course/Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-08', email: `college8.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const createRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
        subjectId: subject._id,
      }))
      .expect(201);

    const hodUser = await User.findOne({ email: createRes.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });

    const updateRes = await agent
      .put(`/api/college/staff/profile/${hodUser._id}`)
      .send({
        courseId: '',
        subjectId: '',
        previousSubjectId: subject._id,
      })
      .expect(200);

    expect(updateRes.body.success).toBe(true);

    const updatedTeacher = await Teacher.findById(hodTeacher._id);
    expect(updatedTeacher.courses).toHaveLength(0);

    const clearedSubject = await Subject.findById(subject._id);
    expect(clearedSubject.teacher_id).toBeUndefined();
  });

  it('9. should allow admin to edit HOD and assign Course only', async () => {
    const college = await createCollege({ code: 'HOD-CS-09', email: `college9.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const createRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({ departmentId: department._id }))
      .expect(201);

    const hodUser = await User.findOne({ email: createRes.body.data.user.email });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const updateRes = await agent
      .put(`/api/college/staff/profile/${hodUser._id}`)
      .send({
        courseId: course._id,
      })
      .expect(200);

    expect(updateRes.body.success).toBe(true);

    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(1);
    expect(hodTeacher.courses[0].toString()).toBe(course._id.toString());
  });

  it('10. should allow admin to edit HOD and assign Course + Subject', async () => {
    const college = await createCollege({ code: 'HOD-CS-10', email: `college10.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const createRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({ departmentId: department._id }))
      .expect(201);

    const hodUser = await User.findOne({ email: createRes.body.data.user.email });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const updateRes = await agent
      .put(`/api/college/staff/profile/${hodUser._id}`)
      .send({
        courseId: course._id,
        subjectId: subject._id,
      })
      .expect(200);

    expect(updateRes.body.success).toBe(true);

    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.courses).toHaveLength(1);

    const assignedSubject = await Subject.findOne({ teacher_id: hodTeacher._id });
    expect(assignedSubject).toBeDefined();
  });

  it('11. should fail to edit HOD with Subject but no Course', async () => {
    const college = await createCollege({ code: 'HOD-CS-11', email: `college11.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const createRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({ departmentId: department._id }))
      .expect(201);

    const hodUser = await User.findOne({ email: createRes.body.data.user.email });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: 'Data Structures',
      code: 'DS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const res = await agent
      .put(`/api/college/staff/profile/${hodUser._id}`)
      .send({
        subjectId: subject._id,
      })
      .expect(400);

    expect(res.body.error.code).toBe('SUBJECT_WITHOUT_COURSE');
  });

  it('12. should reject cross-college Course/Subject assignment', async () => {
    const collegeA = await createCollege({ code: 'HOD-CC-A', email: `collegeA.${Date.now()}@test.com` });
    const collegeB = await createCollege({ code: 'HOD-CC-B', email: `collegeB.${Date.now()}@test.com` });
    const { agent: agentA, admin: adminA } = await loginAsAdmin(collegeA._id);
    const { agent: agentB, admin: adminB } = await loginAsAdmin(collegeB._id);

    const deptA = await createDepartment({
      college_id: collegeA._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: adminA._id,
    });

    const deptB = await createDepartment({
      college_id: collegeB._id,
      name: 'Mechanical Engineering',
      code: 'ME',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: adminB._id,
    });

    const courseB = await createCourse({
      college_id: collegeB._id,
      department_id: deptB._id,
      name: 'B.Tech ME',
      code: 'BTECH-ME',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: adminB._id,
    });

    const subjectB = await createSubject({
      college_id: collegeB._id,
      department_id: deptB._id,
      course_id: courseB._id,
      name: 'Thermodynamics',
      code: 'THERMO',
      semester: 3,
      credits: 4,
      createdBy: adminB._id,
    });

    const res = await agentA
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: deptA._id,
        courseId: courseB._id,
      }))
      .expect(400);

    expect(res.body.error.code).toBe('COURSE_NOT_IN_DEPARTMENT');

    const courseA = await createCourse({
      college_id: collegeA._id,
      department_id: deptA._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: adminA._id,
    });

    const res2 = await agentA
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: deptA._id,
        courseId: courseA._id,
        subjectId: subjectB._id,
      }))
      .expect(400);

    expect(res2.body.error.code).toBe('SUBJECT_NOT_IN_COURSE');
  });

  it('13. should create HOD with multiple subjects via subjectIds and keep Subject.teacher_id and Teacher.subjects in sync', async () => {
    const college = await createCollege({ code: 'HOD-MS-13', email: `college13.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const [sub1, sub2, sub3] = await Promise.all([
      createSubject({
        college_id: college._id,
        department_id: department._id,
        course_id: course._id,
        name: 'Algorithms',
        code: 'ALG',
        semester: 3,
        credits: 4,
        createdBy: admin._id,
      }),
      createSubject({
        college_id: college._id,
        department_id: department._id,
        course_id: course._id,
        name: 'Operating Systems',
        code: 'OS',
        semester: 4,
        credits: 4,
        createdBy: admin._id,
      }),
      createSubject({
        college_id: college._id,
        department_id: department._id,
        course_id: course._id,
        name: 'DBMS',
        code: 'DBMS',
        semester: 4,
        credits: 4,
        createdBy: admin._id,
      }),
    ]);

    const res = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course._id,
        subjectIds: [sub1._id, sub2._id, sub3._id],
      }))
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.teacher.subjectsAssigned).toBe(3);

    const hodUser = await User.findOne({ email: res.body.data.user.email });
    const hodTeacher = await Teacher.findOne({ user_id: hodUser._id });
    expect(hodTeacher.subjects.map(String).sort()).toEqual(
      [sub1._id, sub2._id, sub3._id].map(String).sort(),
    );

    const assignedDocs = await Subject.find({ teacher_id: hodTeacher._id });
    expect(assignedDocs.map((s) => s._id.toString()).sort()).toEqual(
      [sub1._id, sub2._id, sub3._id].map(String).sort(),
    );

    const profileRes = await agent
      .get(`/api/college/staff/profile/${hodUser._id}`)
      .expect(200);
    expect(profileRes.body.data.teacher.subjects).toHaveLength(3);
  });

  it('14. should update HOD subjects with diff (add, replace, remove) and unassign old subjects on course change/clear without touching other teachers', async () => {
    const college = await createCollege({ code: 'HOD-MS-14', email: `college14.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const department = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course1 = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });
    const course2 = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: 'M.Tech CSE',
      code: 'MTECH-CSE',
      type: 'THEORY',
      programLevel: 'PG',
      durationSemesters: 4,
      credits: 80,
      maxStudents: 30,
      createdBy: admin._id,
    });

    const [s1, s2, s3, sOther, sCourse2] = await Promise.all([
      createSubject({ college_id: college._id, department_id: department._id, course_id: course1._id, name: 'Sub 1', code: 'S1', semester: 1, credits: 4, createdBy: admin._id }),
      createSubject({ college_id: college._id, department_id: department._id, course_id: course1._id, name: 'Sub 2', code: 'S2', semester: 1, credits: 4, createdBy: admin._id }),
      createSubject({ college_id: college._id, department_id: department._id, course_id: course1._id, name: 'Sub 3', code: 'S3', semester: 2, credits: 4, createdBy: admin._id }),
      createSubject({ college_id: college._id, department_id: department._id, course_id: course1._id, name: 'Other Teacher Sub', code: 'OTS', semester: 2, credits: 4, createdBy: admin._id }),
      createSubject({ college_id: college._id, department_id: department._id, course_id: course2._id, name: 'Course 2 Sub', code: 'C2S', semester: 1, credits: 4, createdBy: admin._id }),
    ]);

    const otherUser = await createUser({
      email: `other.${Date.now()}@test.com`,
      role: 'TEACHER',
      college_id: college._id,
    });
    const otherTeacher = await createTeacher({
      college_id: college._id,
      user_id: otherUser._id,
      department_id: department._id,
      courses: [course1._id],
      subjects: [sOther._id],
      email: otherUser.email,
      createdBy: admin._id,
    });
    await Subject.updateOne({ _id: sOther._id }, { $set: { teacher_id: otherTeacher._id } });

    const createRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: department._id,
        courseId: course1._id,
        subjectIds: [s1._id, s2._id],
      }))
      .expect(201);
    const hodUserId = createRes.body.data.user.id;
    const hodTeacherId = createRes.body.data.teacher.id;

    // Diff update: keep s2, remove s1, add s3
    await agent
      .put(`/api/college/staff/profile/${hodUserId}`)
      .send({
        courseId: course1._id,
        subjectIds: [s2._id, s3._id],
      })
      .expect(200);

    let hodTeacher = await Teacher.findById(hodTeacherId);
    expect(hodTeacher.subjects.map(String).sort()).toEqual([s2._id, s3._id].map(String).sort());
    expect((await Subject.findById(s1._id)).teacher_id).toBeUndefined();
    expect((await Subject.findById(s2._id)).teacher_id.toString()).toBe(hodTeacherId.toString());
    expect((await Subject.findById(s3._id)).teacher_id.toString()).toBe(hodTeacherId.toString());

    // Reject assigning subject owned by another teacher without modifying anything
    const conflictRes = await agent
      .put(`/api/college/staff/profile/${hodUserId}`)
      .send({
        courseId: course1._id,
        subjectIds: [s2._id, sOther._id],
      })
      .expect(409);
    expect(conflictRes.body.error.code).toBe('SUBJECT_ALREADY_ASSIGNED');
    expect((await Subject.findById(sOther._id)).teacher_id.toString()).toBe(otherTeacher._id.toString());

    // Changing course without passing subjectIds unassigns old course subjects
    await agent
      .put(`/api/college/staff/profile/${hodUserId}`)
      .send({
        courseId: course2._id,
      })
      .expect(200);
    hodTeacher = await Teacher.findById(hodTeacherId);
    expect(hodTeacher.courses.map(String)).toEqual([String(course2._id)]);
    expect(hodTeacher.subjects).toHaveLength(0);
    expect((await Subject.findById(s2._id)).teacher_id).toBeUndefined();
    expect((await Subject.findById(s3._id)).teacher_id).toBeUndefined();

    // Assign subject in course2, then clear course -> unassigns course2 subject
    await agent
      .put(`/api/college/staff/profile/${hodUserId}`)
      .send({
        courseId: course2._id,
        subjectIds: [sCourse2._id],
      })
      .expect(200);
    expect((await Subject.findById(sCourse2._id)).teacher_id.toString()).toBe(hodTeacherId.toString());

    await agent
      .put(`/api/college/staff/profile/${hodUserId}`)
      .send({
        courseId: '',
        subjectIds: [],
      })
      .expect(200);
    hodTeacher = await Teacher.findById(hodTeacherId);
    expect(hodTeacher.courses).toHaveLength(0);
    expect(hodTeacher.subjects).toHaveLength(0);
    expect((await Subject.findById(sCourse2._id)).teacher_id).toBeUndefined();
    // Other teacher's subject untouched throughout
    expect((await Subject.findById(sOther._id)).teacher_id.toString()).toBe(otherTeacher._id.toString());
  });

  it('15. should reject creating HOD with a subject already assigned to another teacher or from another department', async () => {
    const college = await createCollege({ code: 'HOD-MS-15', email: `college15.${Date.now()}@test.com` });
    const { agent, admin } = await loginAsAdmin(college._id);

    const dept1 = await createDepartment({
      college_id: college._id,
      name: 'Computer Science',
      code: 'CS',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });
    const dept2 = await createDepartment({
      college_id: college._id,
      name: 'IT',
      code: 'IT',
      type: 'ACADEMIC',
      programsOffered: ['UG'],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    const course1 = await createCourse({
      college_id: college._id,
      department_id: dept1._id,
      name: 'B.Tech CSE',
      code: 'BTECH-CSE',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });
    const course2 = await createCourse({
      college_id: college._id,
      department_id: dept2._id,
      name: 'B.Tech IT',
      code: 'BTECH-IT',
      type: 'THEORY',
      programLevel: 'UG',
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: admin._id,
    });

    const assignedSub = await createSubject({
      college_id: college._id,
      department_id: dept1._id,
      course_id: course1._id,
      name: 'Taken Subject',
      code: 'TKN',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });
    const otherTeacherUser = await createUser({
      email: `taken.${Date.now()}@test.com`,
      role: 'TEACHER',
      college_id: college._id,
    });
    const otherTeacher = await createTeacher({
      college_id: college._id,
      user_id: otherTeacherUser._id,
      department_id: dept1._id,
      courses: [course1._id],
      subjects: [assignedSub._id],
      email: otherTeacherUser.email,
      createdBy: admin._id,
    });
    await Subject.updateOne({ _id: assignedSub._id }, { $set: { teacher_id: otherTeacher._id } });

    const conflictRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: dept1._id,
        courseId: course1._id,
        subjectIds: [assignedSub._id],
      }))
      .expect(409);
    expect(conflictRes.body.error.code).toBe('SUBJECT_ALREADY_ASSIGNED');

    const dept2Sub = await createSubject({
      college_id: college._id,
      department_id: dept2._id,
      course_id: course2._id,
      name: 'IT Subject',
      code: 'ITS',
      semester: 3,
      credits: 4,
      createdBy: admin._id,
    });

    const crossDeptRes = await agent
      .post('/api/college/staff')
      .send(hodBasePayload({
        departmentId: dept1._id,
        courseId: course1._id,
        subjectIds: [dept2Sub._id],
      }))
      .expect(400);
    expect(crossDeptRes.body.error.code).toBe('SUBJECT_NOT_IN_COURSE');
  });
});
