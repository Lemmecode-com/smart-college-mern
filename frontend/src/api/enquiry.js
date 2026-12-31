import api from "./axios";
import publicApi from "./publicAxios";

export const ENQUIRY_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "CONVERTED",
  "NOT_INTERESTED",
  "INVALID",
];

export const EDITABLE_ENQUIRY_STATUSES = [
  "NEW",
  "CONTACTED",
  "FOLLOW_UP",
  "NOT_INTERESTED",
  "INVALID",
];

export const ENQUIRY_CHANNELS = [
  "NOVAA_LINK",
  "EXTERNAL_EMBED",
  "MANUAL",
  "OTHER",
];

export const list = async (params = {}) => {
  const cleanParams = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      cleanParams[k] = v;
    }
  });
  const res = await api.get("/enquiries", { params: cleanParams });
  const payload = res.data;
  const enquiries = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.enquiries)
      ? payload.enquiries
      : Array.isArray(payload?.data)
        ? payload.data
        : [];
  const pagination = payload?.pagination || {
    total: enquiries.length,
    page: Number(cleanParams.page) || 1,
    limit: Number(cleanParams.limit) || 20,
    pages: 1,
  };
  return { enquiries, pagination };
};

export const stats = async () => {
  const res = await api.get("/enquiries/stats");
  const payload = res.data || {};
  const total = payload.total ?? 0;
  const duplicateCount = payload.duplicateCount ?? 0;
  const uniqueCount =
    payload.uniqueCount !== undefined
      ? payload.uniqueCount
      : Math.max(0, total - duplicateCount);
  return {
    total,
    duplicateCount,
    uniqueCount,
    followUpDueCount: payload.followUpDueCount ?? 0,
    byStatus: payload.byStatus || payload.counts || {},
  };
};

export const staffOptions = async () => {
  const res = await api.get("/enquiries/staff-options");
  const payload = res.data;
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

export const getEnquiry = async (id) => {
  const res = await api.get(`/enquiries/${id}`);
  return res.data;
};

export const updateStatus = async (id, status) => {
  const res = await api.patch(`/enquiries/${id}/status`, { status });
  return res.data;
};

export const assign = async (id, assignedTo) => {
  const res = await api.patch(`/enquiries/${id}/assign`, {
    assignedTo: assignedTo || null,
  });
  return res.data;
};

export const setFollowUp = async (id, nextFollowUpDate) => {
  const res = await api.patch(`/enquiries/${id}/follow-up`, {
    nextFollowUpDate: nextFollowUpDate || null,
  });
  return res.data;
};

export const addNote = async (id, { note, followUpDate } = {}) => {
  const body = { note };
  if (followUpDate) {
    body.followUpDate = followUpDate;
  }
  const res = await api.post(`/enquiries/${id}/notes`, body);
  return res.data;
};

export const exportEnquiries = async (params = {}, format = "csv") => {
  const cleanParams = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      cleanParams[k] = v;
    }
  });
  const res = await api.get("/enquiries/export", {
    params: { ...cleanParams, format },
    responseType: "blob",
  });
  return res;
};

export const CUSTOM_FIELD_TYPES = [
  "text",
  "number",
  "email",
  "phone",
  "textarea",
  "dropdown",
  "date",
];

// --- Config Builder API (Admin) ---
export const getConfig = async () => {
  const res = await api.get("/enquiries/config");
  return res.data;
};

export const getConfigLibrary = async () => {
  const res = await api.get("/enquiries/config/library");
  return res.data;
};

export const getConfigPreview = async () => {
  const res = await api.get("/enquiries/config/preview");
  return res.data;
};

export const saveConfig = async (payload) => {
  const res = await api.put("/enquiries/config", payload);
  return res.data;
};

export const publishConfig = async () => {
  const res = await api.post("/enquiries/config/publish");
  return res.data;
};

export const unpublishConfig = async () => {
  const res = await api.post("/enquiries/config/unpublish");
  return res.data;
};

// --- Public Enquiry API (Step 5: unauthenticated publicApi) ---
export const getPublicForm = async (collegeCode) => {
  const res = await publicApi.get(
    `/public/enquiry/${encodeURIComponent(collegeCode)}/form`
  );
  return res.data?.data ?? res.data;
};

export const getPublicCourses = async (collegeCode, departmentId) => {
  const encodedCode = encodeURIComponent(collegeCode);
  const url = departmentId
    ? `/public/enquiry/${encodedCode}/courses/${encodeURIComponent(departmentId)}`
    : `/public/enquiry/${encodedCode}/courses`;
  const res = await publicApi.get(url);
  return res.data?.data ?? res.data;
};

export const submitPublicEnquiry = async (collegeCode, payload) => {
  const res = await publicApi.post(
    `/public/enquiry/${encodeURIComponent(collegeCode)}/submit`,
    payload
  );
  return res.data?.data ?? res.data;
};

export default {
  list,
  stats,
  staffOptions,
  getEnquiry,
  updateStatus,
  assign,
  setFollowUp,
  addNote,
  exportEnquiries,
  getConfig,
  getConfigLibrary,
  getConfigPreview,
  saveConfig,
  publishConfig,
  unpublishConfig,
  getPublicForm,
  getPublicCourses,
  submitPublicEnquiry,
};
