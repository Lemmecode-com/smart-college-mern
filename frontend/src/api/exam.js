import api from "./axios";

const EXAM_BASE_URL = "/exam";

/**
 * Get all exams for the authenticated user's college
 * @param {Object} [params] - Query parameters (e.g. { status: 'PUBLISHED' })
 * @returns {Promise}
 */
export const getExams = async (params = {}) => {
  const response = await api.get(EXAM_BASE_URL, { params });
  return response.data;
};

/**
 * Get a single exam by ID
 * @param {string} examId - Exam ID
 * @returns {Promise}
 */
export const getExamById = async (examId) => {
  const response = await api.get(`${EXAM_BASE_URL}/${examId}`);
  return response.data;
};

/**
 * Create a new exam
 * @param {Object} data - Exam data
 * @param {string} data.name - Exam name
 * @param {string} [data.exam_type="REGULAR"] - Exam type (REGULAR | SUPPLEMENTARY | RE_EXAM)
 * @param {string} data.course_id - Course ID
 * @param {number} data.semester - Semester number
 * @param {string} data.academicYear - Academic year
 * @param {Array<string|Object>} data.subjects - Array of subject IDs or subject config objects
 * @returns {Promise}
 */
export const createExam = async (data) => {
  const response = await api.post(EXAM_BASE_URL, data);
  return response.data;
};

/**
 * Update an existing exam
 * @param {string} examId - Exam ID
 * @param {Object} data - Updated exam data
 * @returns {Promise}
 */
export const updateExam = async (examId, data) => {
  const response = await api.put(`${EXAM_BASE_URL}/${examId}`, data);
  return response.data;
};

/**
 * Publish an exam (DRAFT -> PUBLISHED)
 * @param {string} examId - Exam ID
 * @returns {Promise}
 */
export const publishExam = async (examId) => {
  const response = await api.put(`${EXAM_BASE_URL}/${examId}/publish`);
  return response.data;
};

/**
 * Get published exams for the authenticated user's role
 * (Student: course/semester scoped, Teacher: subject/course scoped, HOD: department scoped)
 * @returns {Promise}
 */
export const getPublishedExams = async () => {
  const response = await api.get(`${EXAM_BASE_URL}/published`);
  return response.data;
};

/**
 * Get a single published exam by ID (role-scoped).
 * Returns null if the exam is not visible to the current user.
 * @param {string} examId - Exam ID
 * @returns {Promise}
 */
export const getPublishedExamById = async (examId) => {
  const response = await api.get(`${EXAM_BASE_URL}/published/${examId}`);
  return response.data;
};

/**
 * Get eligible backlog subjects for a course and semester
 * @param {string} courseId - Course ID
 * @param {number} semester - Semester number
 * @returns {Promise}
 */
export const getEligibleBacklogSubjects = async (courseId, semester) => {
  const response = await api.get(`${EXAM_BASE_URL}/eligible-backlog-subjects`, {
    params: { course_id: courseId, semester },
  });
  return response.data;
};

