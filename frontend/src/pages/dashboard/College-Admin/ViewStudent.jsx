import { useContext, useEffect, useState, useCallback, useMemo, useRef } from "react";
import { Navigate, useParams, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { getDocumentViewUrl } from "../../../utils/documentUrl";
import { toast } from "react-toastify";
import ConfirmModal from "../../../components/ConfirmModal";
import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import useRole from "../../../hooks/useRole";
import ApiError from "../../../components/ApiError";
import Loading from "../../../components/Loading";
import { logger } from "../../../utils/logger";
import { extractDivisionMetadata } from "../../../utils/divisionParser";
import { isRegistrationFeeBlocked } from "../../../utils/registrationFeeStatus";
import {
  FaUniversity,
  FaBook,
  FaEnvelope,
  FaPhone,
  FaMapMarkerAlt,
  FaCalendarAlt,
  FaCheckCircle,
  FaTimesCircle,
  FaArrowLeft,
  FaFileAlt,
  FaImage,
  FaUser,
  FaGraduationCap,
  FaHome,
  FaIdCard,
  FaAward,
  FaClipboardCheck,
  FaExclamationTriangle,
  FaClock,
  FaDownload,
  FaEye,
  FaArrowUp,
  FaShieldAlt,
  FaBolt,
  FaUserCheck,
  FaInfoCircle,
  FaCopy,
  FaEdit,
  FaUsers,
  FaExternalLinkAlt,
  FaUpload,
} from "react-icons/fa";

/* =========================================================
   DESIGN SYSTEM CONSTANTS
========================================================= */
const COLORS = {
  primary: {
    dark: '#0f3a4a',
    main: '#134952',
    light: '#1a5a6a',
    accent: '#4fc3f7',
    glow: 'rgba(79, 195, 247, 0.4)'
  },
  secondary: {
    teal: '#0d9488',
    cyan: '#06b6d4',
    blue: '#3b82f6'
  },
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#3b82f6',
  gray: {
    50: '#f9fafb',
    100: '#f3f4f6',
    200: '#e5e7eb',
    300: '#d1d5db',
    400: '#9ca3af',
    500: '#6b7280',
    600: '#4b5563',
    700: '#374151',
    800: '#1f2937',
    900: '#111827'
  }
};

const USER_ROLES = {
  COLLEGE_ADMIN: 'COLLEGE_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
  TEACHER: 'TEACHER',
  STUDENT: 'STUDENT',
  ADMISSION_OFFICER: 'ADMISSION_OFFICER',
  PRINCIPAL: 'PRINCIPAL'
};

const STUDENT_STATUS = {
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PENDING: 'PENDING'
};

const STATUS_CONFIG = {
  [STUDENT_STATUS.APPROVED]: { label: 'Approved', color: COLORS.success, bg: 'rgba(16, 185, 129, 0.1)', icon: FaCheckCircle },
  [STUDENT_STATUS.REJECTED]: { label: 'Rejected', color: COLORS.danger, bg: 'rgba(239, 68, 68, 0.1)', icon: FaTimesCircle },
  [STUDENT_STATUS.PENDING]: { label: 'Pending', color: COLORS.warning, bg: 'rgba(245, 158, 11, 0.1)', icon: FaClock }
};

const DOCUMENT_VERIFICATION_STATUS = {
  PENDING: "PENDING",
  VERIFIED: "VERIFIED",
  REJECTED: "REJECTED",
};

const DOC_VERIFICATION_CONFIG = {
  [DOCUMENT_VERIFICATION_STATUS.VERIFIED]: { label: "Verified", color: COLORS.success, bg: "rgba(16, 185, 129, 0.1)", icon: FaCheckCircle },
  [DOCUMENT_VERIFICATION_STATUS.REJECTED]: { label: "Rejected", color: COLORS.danger, bg: "rgba(239, 68, 68, 0.1)", icon: FaTimesCircle },
  [DOCUMENT_VERIFICATION_STATUS.PENDING]: { label: "Pending", color: COLORS.warning, bg: "rgba(245, 158, 11, 0.1)", icon: FaClock },
};

const ERROR_MESSAGES = {
  NETWORK: 'Unable to connect to server. Please check your internet connection.',
  NOT_FOUND: 'Student not found. The student ID may be invalid or the record was deleted.',
  UNAUTHORIZED: 'You do not have permission to view this student profile.',
  SERVER: 'Server error occurred. Please try again later.',
  INVALID_ID: 'Invalid student ID. Please check the URL.',
  LOAD_FAILED: 'Failed to load student profile',
  APPROVE_FAILED: 'Failed to approve student',
  REJECT_FAILED: 'Failed to reject student'
};

const HTTP_ERROR_MAP = {
  400: ERROR_MESSAGES.INVALID_ID,
  401: ERROR_MESSAGES.UNAUTHORIZED,
  403: ERROR_MESSAGES.UNAUTHORIZED,
  404: ERROR_MESSAGES.NOT_FOUND,
  500: ERROR_MESSAGES.SERVER,
  502: ERROR_MESSAGES.NETWORK,
  503: ERROR_MESSAGES.NETWORK
};

const VALIDATION_PATTERNS = {
  MONGO_OBJECT_ID: /^[0-9a-fA-F]{24}$/
};

/* =========================================================
   UTILITY FUNCTIONS
========================================================= */
const formatDate = (dateString, options = {}) => {
  if (!dateString) return 'N/A';
  const date = new Date(dateString);
  const defaultOptions = { year: 'numeric', month: 'long', day: 'numeric' };
  return date.toLocaleDateString('en-IN', { ...defaultOptions, ...options });
};

const formatDateTime = (dateString) => {
  if (!dateString) return 'N/A';
  return new Date(dateString).toLocaleString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const isValidObjectId = (id) => {
  return VALIDATION_PATTERNS.MONGO_OBJECT_ID.test(id);
};

const getFileName = (filePath) => {
  if (!filePath) return null;
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1];
};

const formatFileSize = (bytes) => {
  if (!bytes || typeof bytes !== "number") return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/* =========================================================
   REUSABLE COMPONENTS
========================================================= */

// Stat Card Component
function StatCard({ icon, label, value, subValue, color = 'primary' }) {
  const colorMap = {
    primary: { bg: 'rgba(15, 58, 74, 0.08)', color: COLORS.primary.main, icon: COLORS.primary.accent },
    success: { bg: 'rgba(16, 185, 129, 0.08)', color: COLORS.success, icon: COLORS.success },
    warning: { bg: 'rgba(245, 158, 11, 0.08)', color: COLORS.warning, icon: COLORS.warning },
    danger: { bg: 'rgba(239, 68, 68, 0.08)', color: COLORS.danger, icon: COLORS.danger },
    info: { bg: 'rgba(59, 130, 246, 0.08)', color: COLORS.info, icon: COLORS.info },
    teal: { bg: 'rgba(13, 148, 136, 0.08)', color: COLORS.secondary.teal, icon: COLORS.secondary.teal }
  };

  const theme = colorMap[color] || colorMap.primary;

  return (
    <div className="stat-card-enterprise">
      <div className="stat-card-body">
        <div className="stat-card-icon" style={{ backgroundColor: theme.bg, color: theme.icon }}>
          {icon}
        </div>
        <div className="stat-card-content">
          <div className="stat-card-label">{label}</div>
          <div className="stat-card-value" style={{ color: theme.color }}>{value}</div>
          {subValue && <div className="stat-card-sub">{subValue}</div>}
        </div>
      </div>
    </div>
  );
}

// Summary Card Component (for the four student profile summary cards)
function SummaryCard({ icon, label, value, subValue, color = 'primary', className = '' }) {
  const colorMap = {
    primary: { iconBg: 'rgba(59, 130, 246, 0.12)', iconColor: '#3B82F6', valueColor: '#0E3746' },
    success: { iconBg: 'rgba(16, 185, 129, 0.12)', iconColor: '#10B981', valueColor: '#0E3746' },
    warning: { iconBg: 'rgba(245, 158, 11, 0.12)', iconColor: '#F59E0B', valueColor: '#0E3746' },
    danger: { iconBg: 'rgba(239, 68, 68, 0.12)', iconColor: '#EF4444', valueColor: '#0E3746' },
    info: { iconBg: 'rgba(59, 130, 246, 0.12)', iconColor: '#3B82F6', valueColor: '#0E3746' },
    teal: { iconBg: 'rgba(13, 148, 136, 0.12)', iconColor: '#0D9488', valueColor: '#0E3746' }
  };

  const theme = colorMap[color] || colorMap.primary;

  return (
    <div className={`summary-card-enterprise ${className}`}>
      <div className="summary-card-top">
        <div className="summary-card-icon" style={{ backgroundColor: theme.iconBg, color: theme.iconColor }}>
          {icon}
        </div>
        <div className="summary-card-label">{label}</div>
      </div>
      <div className="summary-card-value" style={{ color: theme.valueColor }}>
        {value || '-'}
        {subValue && <div className="summary-card-sub">{subValue}</div>}
      </div>
    </div>
  );
}

// Status Badge Component
function StatusBadge({ status }) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG[STUDENT_STATUS.PENDING];
  const IconComponent = config.icon;
  
  return (
    <span 
      className="status-badge-enterprise"
      style={{ backgroundColor: config.bg, color: config.color }}
    >
      <IconComponent className="status-icon" />
      {config.label}
    </span>
  );
}

// Info Row Component
function InfoRow({ icon, label, value, iconColor = COLORS.primary.accent }) {
  return (
    <div className="info-row-enterprise">
      <div className="info-row-icon" style={{ color: iconColor, backgroundColor: `${iconColor}17` }}>
        {icon}
      </div>
      <div className="info-row-content">
        <div className="info-row-label">{label}</div>
        <div className="info-row-value">{value || '-'}</div>
      </div>
    </div>
  );
}

// Document Card Component
function DocumentCard({
  label,
  path,
  icon,
  onView,
  documentId,
  mandatory,
  isUploaded,
  originalFileName,
  size,
  mimeType,
  verificationStatus = "PENDING",
  rejectionReason,
  canAct = false,
  onVerify,
  onReject,
  isVerifying = false,
  isRejecting = false,
  type,
  onAdminUpload,
  isUploading = false,
}) {
  const fileInputRef = useRef(null);
  const rawFileName = getFileName(path);
  const displayFileName =
    originalFileName ||
    (rawFileName && rawFileName !== "download" ? rawFileName : `${label} File`);
  const formattedSize = formatFileSize(size);

  const verifyConfig =
    DOC_VERIFICATION_CONFIG[verificationStatus] || DOC_VERIFICATION_CONFIG.PENDING;
  const VerifyIcon = verifyConfig.icon;

  const canVerifyNow = canAct && isUploaded && verificationStatus !== "VERIFIED";

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file && onAdminUpload) {
      onAdminUpload(type, file);
    }
    if (e.target) e.target.value = "";
  };

  return (
    <div className={`document-card-enterprise ${!isUploaded ? "document-card-empty" : ""}`}>
      <div className="document-card-header">
        <div className="document-icon" style={{ color: COLORS.primary.accent }}>
          {icon}
        </div>
        <div className="document-label">
          {label}
          <span className={`doc-badge ${mandatory ? 'doc-badge-required' : 'doc-badge-optional'}`}>
            {mandatory ? 'Required' : 'Optional'}
          </span>
        </div>
      </div>
      <div className="document-card-body">
        <div className="document-filename-wrapper">
          <div className="document-filename" title={displayFileName}>
            {isUploaded ? displayFileName : 'Not uploaded'}
          </div>
          {isUploaded && formattedSize && (
            <span className="document-filesize-badge">{formattedSize}</span>
          )}
        </div>

        {/* 📋 Verification status badge */}
        {isUploaded && (
          <span
            className="doc-verification-badge"
            title={
              verificationStatus === "REJECTED" && rejectionReason
                ? `Rejected: ${rejectionReason}`
                : verifyConfig.label
            }
            style={{
              backgroundColor: verifyConfig.bg,
              color: verifyConfig.color,
            }}
          >
            <VerifyIcon className="doc-verification-icon" />
            {verifyConfig.label}
          </span>
        )}

        {isUploaded && (
          <div className="doc-action-row">
            <button
              className="btn-view-document"
              onClick={() =>
                onView({
                  path,
                  documentId,
                  label,
                  originalFileName: displayFileName,
                  mimeType,
                  verificationStatus,
                  type,
                })
              }
              aria-label={`View ${label}`}
            >
              <FaEye className="me-1" />
              View
            </button>
            {canVerifyNow && (
              <>
                {/* ✨ Per-document Verify / Reject actions (College Admin only, PENDING student) */}
                <button
                  className="btn-verify-document"
                  onClick={() => onVerify(documentId)}
                  disabled={isVerifying}
                  aria-label={`Verify ${label}`}
                >
                  <FaCheckCircle className="me-1" />
                  {isVerifying ? "Verifying..." : "Verify"}
                </button>
                <button
                  className="btn-reject-document"
                  onClick={() => onReject(documentId)}
                  disabled={isRejecting}
                  aria-label={`Reject ${label}`}
                >
                  <FaTimesCircle className="me-1" />
                  {isRejecting ? "Rejecting..." : "Reject"}
                </button>
              </>
            )}
          </div>
        )}

        {/* 📤 Admin Upload / Replacement action (resolves missing / rejected re-upload deadlock) */}
        {canAct && !isUploaded && (
          <div className="doc-admin-upload-wrapper" style={{ marginTop: "10px" }}>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
              style={{ display: "none" }}
            />
            <button
              type="button"
              className="btn-admin-upload"
              onClick={handleUploadClick}
              disabled={isUploading}
              aria-label={`Upload ${label}`}
            >
              <FaUpload className="me-1" />
              {isUploading ? "Uploading..." : "Upload Document"}
            </button>
          </div>
        )}

        {canAct && isUploaded && verificationStatus === "REJECTED" && (
          <div className="doc-admin-upload-wrapper" style={{ marginTop: "10px" }}>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
              style={{ display: "none" }}
            />
            <button
              type="button"
              className="btn-admin-replace"
              onClick={handleUploadClick}
              disabled={isUploading}
              aria-label={`Replace ${label}`}
            >
              <FaUpload className="me-1" />
              {isUploading ? "Uploading..." : "Upload Replacement"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Error Display Component
function ErrorDisplay({ error, onRetry }) {
  return (
    <div className="view-student-page">
      <div className="error-container-enterprise">
        <div className="error-card">
          <div className="error-icon-wrapper">
            <FaExclamationTriangle className="error-icon" />
          </div>
          <h3 className="error-title">Unable to Load Student Profile</h3>
          <p className="error-message">{error}</p>
          {onRetry && (
            <button className="btn-retry-enterprise" onClick={onRetry}>
              <FaClock className="me-2" />
              Try Again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* =========================================================
   MAIN COMPONENT
========================================================= */
export default function ViewStudent() {
  const { user } = useContext(AuthContext);
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { canEdit, isCollegeAdmin } = useRole();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [showApproveConfirm, setShowApproveConfirm] = useState(false);
  const [parentAccountDetails, setParentAccountDetails] = useState(null);
   const [showParentDetailsModal, setShowParentDetailsModal] = useState(false);
   const [documentConfig, setDocumentConfig] = useState([]);
   const [showRemoveDivisionConfirm, setShowRemoveDivisionConfirm] = useState(false);

  // 📋 Document verification (admissions workflow)
  const [verifyingDocId, setVerifyingDocId] = useState(null);
  const [rejectingDocId, setRejectingDocId] = useState(null);
  const [isSubmittingDocRejection, setIsSubmittingDocRejection] =
    useState(false);
  const docRejectionInFlightRef = useRef(false);
  const [showDocRejectModal, setShowDocRejectModal] = useState(false);
  const [docRejectReason, setDocRejectReason] = useState("");
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState(null);
  const [previewBlobType, setPreviewBlobType] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [uploadingDocType, setUploadingDocType] = useState(null);
  const previewFileInputRef = useRef(null);

  // 🎓 Division assignment workflow
  const [showDivisionModal, setShowDivisionModal] = useState(false);
  const [validDivisions, setValidDivisions] = useState([]);
  const [validDivisionMeta, setValidDivisionMeta] = useState(null);
  const [selectedDivision, setSelectedDivision] = useState("");
  const [assigningDivision, setAssigningDivision] = useState(false);
  const [loadingDivisions, setLoadingDivisions] = useState(false);

  const AUTH_ERROR_CODES = new Set([
    "TOKEN_MISSING",
    "TOKEN_EXPIRED",
    "INVALID_TOKEN",
    "TOKEN_BLACKLISTED",
    "TOKEN_INVALIDATED",
    "USER_NOT_FOUND",
    "ACCOUNT_DEACTIVATED",
    "UNAUTHORIZED",
  ]);

  /* ================= SECURITY & VALIDATION ================= */
  const shouldRedirectLogin = !user;
  const shouldRedirectRole =
    !!user &&
    user.role !== USER_ROLES.COLLEGE_ADMIN &&
    user.role !== USER_ROLES.ADMISSION_OFFICER &&
    user.role !== USER_ROLES.PRINCIPAL;

  const isIdValid = useMemo(() => {
    if (!studentId) return false;
    return isValidObjectId(studentId);
  }, [studentId]);

  /* ================= FETCH STUDENT ================= */
  const fetchStudent = useCallback(async ({ showLoading = true } = {}) => {
    if (!isIdValid) {
      setError({ message: ERROR_MESSAGES.INVALID_ID, statusCode: 400 });
      setLoading(false);
      return;
    }

    try {
      if (showLoading) setLoading(true);
      setError(null);
      const res = await api.get(`/students/registered/${studentId}`);
      const studentData = res.data?.student || res.data;
      setStudent(studentData);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const specificError = backendMessage || HTTP_ERROR_MAP[statusCode] || ERROR_MESSAGES.LOAD_FAILED;

      logger.error("Error fetching student:", statusCode, errorCode);

      setError({
        message: specificError,
        statusCode,
        errorCode,
      });
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [studentId, isIdValid]);

  useEffect(() => {
    fetchStudent();
  }, [fetchStudent]);

  useEffect(() => {
    const fetchDocumentConfig = async () => {
      if (!student?.college_id?.code) return;
      try {
        const res = await api.get(`/document-config/${student.college_id.code}`);
        setDocumentConfig(res.data?.documents || []);
      } catch (err) {
        logger.error("Error fetching document config:", err);
        setDocumentConfig([]);
      }
    };

    if (student) {
      fetchDocumentConfig();
    }
  }, [student]);

  /* ================= DOCUMENT PREVIEW BLOB EFFECT ================= */
  useEffect(() => {
    let createdBlobUrl = null;
    let isCancelled = false;

    if (!previewDoc) {
      setPreviewBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setPreviewBlobType(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    const fetchBlob = async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const endpoint = previewDoc.documentId
          ? `/documents/${previewDoc.documentId}`
          : previewDoc.path
          ? `/students/documents/${getFileName(previewDoc.path)}`
          : null;

        if (!endpoint) {
          throw new Error("Document identifier not found");
        }

        const res = await api.get(endpoint, { responseType: "blob" });
        if (isCancelled) return;

        const mime = res.data?.type || previewDoc.mimeType || "";
        const blob = new Blob([res.data], {
          type: mime || "application/octet-stream",
        });
        createdBlobUrl = URL.createObjectURL(blob);

        setPreviewBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return createdBlobUrl;
        });
        setPreviewBlobType(mime);
      } catch (err) {
        if (!isCancelled) {
          logger.error("Error loading document preview blob:", err);
          setPreviewError(
            err.response?.data?.message ||
              "Unable to load document preview directly. Please use 'New Tab'."
          );
        }
      } finally {
        if (!isCancelled) {
          setPreviewLoading(false);
        }
      }
    };

    fetchBlob();

    return () => {
      isCancelled = true;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [previewDoc?.documentId, previewDoc?.path]);

  const isPreviewPdf = useMemo(() => {
    if (!previewDoc) return false;
    const mime = (previewBlobType || previewDoc.mimeType || "").toLowerCase();
    const name = (previewDoc.originalFileName || previewDoc.path || "").toLowerCase();
    return mime === "application/pdf" || name.endsWith(".pdf");
  }, [previewDoc, previewBlobType]);

  const isPreviewImage = useMemo(() => {
    if (!previewDoc) return false;
    const mime = (previewBlobType || previewDoc.mimeType || "").toLowerCase();
    const name = (previewDoc.originalFileName || previewDoc.path || "").toLowerCase();
    return (
      mime.startsWith("image/") ||
      /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(name)
    );
  }, [previewDoc, previewBlobType]);

  /* ================= HELPER FUNCTIONS ================= */
  const has10thDetails = useMemo(() => {
    if (!student) return false;
    return !!(student.sscSchoolName?.trim() ||
              student.sscBoard?.trim() ||
              student.sscPassingYear ||
              student.sscPercentage ||
              student.sscRollNumber?.trim());
  }, [student]);

  const has12thDetails = useMemo(() => {
    if (!student) return false;
    return !!(student.hscSchoolName?.trim() ||
              student.hscBoard?.trim() ||
              student.hscStream ||
              student.hscPassingYear ||
              student.hscPercentage ||
              student.hscRollNumber?.trim());
  }, [student]);

  const uploadedDocuments = useMemo(() => {
    if (!student) return [];

    const docs = [];
    const seenTypes = new Set();

    const configDocs = documentConfig.length > 0
      ? documentConfig.filter(doc => doc.enabled)
      : [];

    configDocs.forEach(doc => {
      seenTypes.add(doc.type);
      const uploadedDoc = student.documents?.[doc.type];
      docs.push({
        label: doc.label,
        icon: <FaFileAlt />,
        type: doc.type,
        mandatory: doc.mandatory || false,
        isUploaded: !!uploadedDoc,
        documentId: uploadedDoc?.documentId || null,
        path: uploadedDoc?.downloadUrl || null,
        originalFileName: uploadedDoc?.originalFileName || null,
        size: uploadedDoc?.size || null,
        mimeType: uploadedDoc?.mimeType || null,
        verificationStatus: uploadedDoc?.verificationStatus || "PENDING",
        verifiedAt: uploadedDoc?.verifiedAt || null,
        verifiedBy: uploadedDoc?.verifiedBy?.name || null,
        rejectedAt: uploadedDoc?.rejectedAt || null,
        rejectedBy: uploadedDoc?.rejectedBy?.name || null,
        rejectionReason: uploadedDoc?.rejectionReason || null,
      });
    });

    if (configDocs.length === 0 && student.documents) {
      Object.keys(student.documents).forEach(type => {
        const uploadedDoc = student.documents[type];
        docs.push({
          label: type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
          icon: <FaFileAlt />,
          type: type,
          mandatory: false,
          isUploaded: !!uploadedDoc,
          documentId: uploadedDoc?.documentId || null,
          path: uploadedDoc?.downloadUrl || null,
          originalFileName: uploadedDoc?.originalFileName || null,
          size: uploadedDoc?.size || null,
          mimeType: uploadedDoc?.mimeType || null,
          verificationStatus: uploadedDoc?.verificationStatus || "PENDING",
          verifiedAt: uploadedDoc?.verifiedAt || null,
          verifiedBy: uploadedDoc?.verifiedBy?.name || null,
          rejectedAt: uploadedDoc?.rejectedAt || null,
          rejectedBy: uploadedDoc?.rejectedBy?.name || null,
          rejectionReason: uploadedDoc?.rejectionReason || null,
        });
      });
    } else {
      Object.keys(student.documents || {}).forEach(type => {
        if (!seenTypes.has(type)) {
          const uploadedDoc = student.documents[type];
          docs.push({
            label: type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
            icon: <FaFileAlt />,
            type: type,
            mandatory: false,
            isUploaded: !!uploadedDoc,
            documentId: uploadedDoc?.documentId || null,
            path: uploadedDoc?.downloadUrl || null,
            originalFileName: uploadedDoc?.originalFileName || null,
            size: uploadedDoc?.size || null,
            mimeType: uploadedDoc?.mimeType || null,
            verificationStatus: uploadedDoc?.verificationStatus || "PENDING",
            verifiedAt: uploadedDoc?.verifiedAt || null,
            verifiedBy: uploadedDoc?.verifiedBy?.name || null,
            rejectedAt: uploadedDoc?.rejectedAt || null,
            rejectedBy: uploadedDoc?.rejectedBy?.name || null,
            rejectionReason: uploadedDoc?.rejectionReason || null,
          });
        }
      });
    }

    return docs;
  }, [student, documentConfig]);

  /* ================= DOCUMENT VERIFICATION DERIVED STATE ================= */
  const canVerifyDocs = useMemo(
    () => canEdit('students') && student?.status === STUDENT_STATUS.PENDING,
    [student, canEdit]
  );

  // Required (enabled + mandatory) document types for this college.
  const requiredDocTypes = useMemo(
    () =>
      (documentConfig || [])
        .filter((doc) => doc.enabled && doc.mandatory)
        .map((doc) => doc.type),
    [documentConfig]
  );

  // True only when every required document has a VERIFIED upload.
  const allRequiredDocsVerified = useMemo(() => {
    if (!student) return false;
    if (requiredDocTypes.length === 0) return true;
    return requiredDocTypes.every(
      (type) => student.documents?.[type]?.verificationStatus === "VERIFIED"
    );
  }, [student, requiredDocTypes]);

  // List of required doc labels whose upload is not yet verified.
  const unverifiedRequiredDocs = useMemo(() => {
    if (!student || requiredDocTypes.length === 0) return [];
    const labelMap = new Map(
      (documentConfig || []).map((doc) => [doc.type, doc.label])
    );
    return requiredDocTypes
      .filter(
        (type) => student.documents?.[type]?.verificationStatus !== "VERIFIED"
      )
      .map((type) => labelMap.get(type) || type);
  }, [student, requiredDocTypes, documentConfig]);

  const requiredVerifiedCount = useMemo(() => {
    if (!student || requiredDocTypes.length === 0) return 0;
    return requiredDocTypes.filter(
      (type) => student.documents?.[type]?.verificationStatus === "VERIFIED"
    ).length;
  }, [student, requiredDocTypes]);

  const optionalPendingCount = useMemo(
    () =>
      uploadedDocuments.filter(
        (d) => !d.mandatory && d.isUploaded && d.verificationStatus === "PENDING"
      ).length,
    [uploadedDocuments]
  );

  // List of all uploaded documents (required + optional) still PENDING verification
  const pendingAllDocs = useMemo(() => {
    return uploadedDocuments.filter(
      (d) =>
        d.isUploaded &&
        d.documentId &&
        d.verificationStatus === "PENDING"
    );
  }, [uploadedDocuments]);

  const handleVerifyAll = useCallback(async () => {
    if (pendingAllDocs.length === 0) return;
    setVerifyingAll(true);
    try {
      for (const doc of pendingAllDocs) {
        await api.put(
          `/students/${studentId}/documents/${doc.documentId}/verify`
        );
      }
      toast.success(
        `All ${pendingAllDocs.length} pending documents verified successfully!`,
        { position: "top-right", autoClose: 3000 }
      );
      await fetchStudent({ showLoading: false });
    } catch (err) {
      toast.error(
        err.response?.data?.message || "Failed to verify some documents"
      );
      fetchStudent({ showLoading: false });
    } finally {
      setVerifyingAll(false);
    }
  }, [pendingAllDocs, studentId, fetchStudent]);

  /* ================= ACTION HANDLERS ================= */
  const handleViewDocument = useCallback((docInput, maybeDocId) => {
    let url = null;
    let documentId = null;
    let label = "Document";
    let type = null;
    let originalFileName = null;
    let mimeType = null;
    let verificationStatus = "PENDING";

    if (typeof docInput === "object" && docInput !== null) {
      documentId = docInput.documentId;
      label = docInput.label || "Document";
      type = docInput.type || null;
      originalFileName = docInput.originalFileName;
      mimeType = docInput.mimeType;
      verificationStatus = docInput.verificationStatus || "PENDING";
      if (documentId) {
        url = getDocumentViewUrl(documentId);
      } else if (docInput.path) {
        const fileName = getFileName(docInput.path);
        if (fileName) {
          url = `${api.defaults.baseURL}/students/documents/${fileName}`;
        }
      }
    } else {
      const path = docInput;
      documentId = maybeDocId;
      if (documentId) {
        url = getDocumentViewUrl(documentId);
      } else if (path) {
        const fileName = getFileName(path);
        if (fileName) {
          url = `${api.defaults.baseURL}/students/documents/${fileName}`;
        }
      }
    }

    if (!url) {
      toast.error("Document not available for viewing");
      return;
    }

    setPreviewDoc({
      url,
      documentId,
      label,
      type,
      originalFileName,
      mimeType,
      verificationStatus,
    });
  }, []);

  const handleApproveClick = useCallback(() => {
    setShowApproveConfirm(true);
  }, []);

  const handleApprove = useCallback(async () => {
    try {
      setApproving(true);
      const response = await api.put(`/students/${studentId}/approve`);

      const approvalMsg = response.data.message || "Admission offer made";
      toast.success(approvalMsg, {
        position: "top-right",
        autoClose: response.data.emailDelivered ? 3000 : 5000,
      });

      if (response.data.temporaryPassword) {
        toast.info(
          `Temporary password: ${response.data.temporaryPassword}`,
          { position: "top-right", autoClose: 8000 },
        );
      }

      if (response.data.emailError) {
        toast.warning(
          `Email delivery issue: ${response.data.emailError}`,
          { position: "top-right", autoClose: 6000 },
        );
      }

      // Show parent account creation info if any parents were created
      if (response.data.parentAccounts && response.data.parentAccounts.created > 0) {
        // Show modal with parent account details
        setParentAccountDetails(response.data.parentAccounts);
        setShowParentDetailsModal(true);
      } else {
        navigate("/students/approve", { state: { refresh: true } });
      }

      setShowApproveConfirm(false);
    } catch (err) {
      toast.error(err.response?.data?.message || ERROR_MESSAGES.APPROVE_FAILED);
    } finally {
      setApproving(false);
    }
  }, [studentId, navigate]);

  const handleRejectClick = useCallback(() => {
    setRejectionReason('');
    setShowRejectModal(true);
  }, []);

  const handleRejectSubmit = useCallback(async () => {
    if (!rejectionReason.trim()) {
      toast.warning("Please enter a rejection reason");
      return;
    }
    try {
      setRejecting(true);
      setShowRejectModal(false);
      await api.put(`/students/${studentId}/reject`, {
        reason: rejectionReason.trim()
      });
      toast.success("Student rejected successfully");
      fetchStudent();
    } catch (err) {
      toast.error(err.response?.data?.message || ERROR_MESSAGES.REJECT_FAILED);
    } finally {
      setRejecting(false);
    }
  }, [studentId, rejectionReason, fetchStudent]);

  /* ================= DOCUMENT VERIFICATION HANDLERS ================= */
  const handleVerifyDocument = useCallback(
    async (documentId) => {
      try {
        setVerifyingDocId(documentId);
        const response = await api.put(
          `/students/${studentId}/documents/${documentId}/verify`
        );
        toast.success(
          response.data.message || "Document verified successfully",
          { position: "top-right", autoClose: 3000 }
        );
        setPreviewDoc((prev) =>
          prev && prev.documentId === documentId
            ? { ...prev, verificationStatus: "VERIFIED" }
            : prev
        );
        fetchStudent({ showLoading: false });
      } catch (err) {
        toast.error(
          err.response?.data?.message || "Failed to verify document"
        );
      } finally {
        setVerifyingDocId(null);
      }
    },
    [studentId, fetchStudent]
  );

  const openDocReject = useCallback((documentId) => {
    if (docRejectionInFlightRef.current) return;
    setRejectingDocId(documentId);
    setDocRejectReason("");
    setShowDocRejectModal(true);
  }, []);

  const handleRejectDocument = useCallback(async () => {
    if (docRejectionInFlightRef.current || !rejectingDocId) return;
    if (!docRejectReason.trim()) {
      toast.warning("Please enter a rejection reason");
      return;
    }

    docRejectionInFlightRef.current = true;
    setIsSubmittingDocRejection(true);
    try {
      const res = await api.put(
        `/students/${studentId}/documents/${rejectingDocId}/reject`,
        { reason: docRejectReason.trim() }
      );
      toast.success(res.data?.message || "Document rejected & re-upload link sent to student!", {
        position: "top-right",
        autoClose: 4000,
      });
      setShowDocRejectModal(false);
      setRejectingDocId(null);
      setDocRejectReason("");
      fetchStudent({ showLoading: false });
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to reject document");
    } finally {
      docRejectionInFlightRef.current = false;
      setIsSubmittingDocRejection(false);
    }
  }, [studentId, docRejectReason, rejectingDocId, fetchStudent]);

  /* ================= ADMIN UPLOAD / REPLACE DOCUMENT ================= */
  const handleAdminUpload = useCallback(
    async (docType, file) => {
      if (!file) return;

      if (file.size > 10 * 1024 * 1024) {
        toast.error("File size exceeds 10MB limit");
        return;
      }

      try {
        setUploadingDocType(docType);
        const formData = new FormData();
        formData.append("file", file);

        const response = await api.post(
          `/students/${studentId}/documents/${docType}/admin-upload`,
          formData,
          {
            headers: {
              "Content-Type": "multipart/form-data",
            },
          }
        );

        toast.success(
          response.data?.message || "Document uploaded and verified successfully!",
          { position: "top-right", autoClose: 3500 }
        );
        fetchStudent();
      } catch (err) {
        logger.error("Admin upload failed:", err);
        toast.error(
          err.response?.data?.message || "Failed to upload document"
        );
      } finally {
        setUploadingDocType(null);
      }
    },
    [studentId, fetchStudent]
  );

  /* ================= DIVISION ASSIGNMENT HANDLERS ================= */
  const handleOpenDivisionModal = useCallback(async () => {
    setShowDivisionModal(true);
    setSelectedDivision(student?.division || "");
    setValidDivisionMeta(null);
    setLoadingDivisions(true);
    try {
      const res = await api.get(`/students/${studentId}/valid-divisions`);
      const meta = extractDivisionMetadata(res.data);
      setValidDivisions(meta.divisions);
      setValidDivisionMeta(meta);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load valid divisions");
      setValidDivisions([]);
      setValidDivisionMeta(null);
    } finally {
      setLoadingDivisions(false);
    }
  }, [studentId, student?.division]);

  const handleAssignDivision = useCallback(async () => {
    const namedDivisionsExist =
      validDivisionMeta?.divisionRequired === true || validDivisions.length > 0;

    // Clearing is blocked when named divisions exist
    if (selectedDivision === "" && namedDivisionsExist) {
      toast.error(
        "Division cannot be cleared when named divisions exist for this course and semester.",
      );
      return;
    }

    // If selecting "No Division" when no named divisions exist while a division exists, confirm removal
    if (selectedDivision === "" && student?.division) {
      setShowRemoveDivisionConfirm(true);
      return;
    }

    // If no division is selected and none exists, nothing to change
    if (selectedDivision === "" && !student?.division) {
      setShowDivisionModal(false);
      return;
    }

    try {
      setAssigningDivision(true);
      const payload = {
        division: selectedDivision || null,
      };
      await api.put(`/students/${studentId}`, payload);
      toast.success("Division assigned successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setShowDivisionModal(false);
      fetchStudent();
    } catch (err) {
      const message =
        err.response?.data?.message || "Failed to assign division";
      if (
        err.response?.data?.code === "INVALID_DIVISION" ||
        err.response?.data?.code === "DIVISION_CLEAR_NOT_ALLOWED"
      ) {
        toast.error(message, { autoClose: 6000 });
      } else {
        toast.error(message);
      }
    } finally {
      setAssigningDivision(false);
    }
  }, [studentId, selectedDivision, student?.division, validDivisionMeta, validDivisions.length, fetchStudent]);

  const handleConfirmRemoveDivision = useCallback(async () => {
    try {
      setAssigningDivision(true);
      await api.put(`/students/${studentId}`, { division: null });
      toast.success("Division removed successfully", {
        position: "top-right",
        autoClose: 3000,
      });
      setShowDivisionModal(false);
      setShowRemoveDivisionConfirm(false);
      fetchStudent();
    } catch (err) {
      const message =
        err.response?.data?.message || "Failed to remove division";
      toast.error(message);
    } finally {
      setAssigningDivision(false);
    }
  }, [studentId, fetchStudent]);

  /* ================= RENDER GUARDS (after all hooks) ================= */
  if (shouldRedirectLogin) {
    return <Navigate to="/login" replace />;
  }
  if (shouldRedirectRole) {
    return <Navigate to="/dashboard" replace />;
  }
if (loading) {
  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Loading Student Profile..."
        />
      </div>
    </div>
  );
}

  if (error) {
    return (
      <ApiError
        title="Student Profile Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={fetchStudent}
      />
    );
  }

  if (!student) {
    return (
      <ApiError
        title="Student Profile Error"
        message={ERROR_MESSAGES.NOT_FOUND}
        statusCode={404}
      />
    );
  }

  return (
    <div className="view-student-page erp-page erp-viewport-min-100">
      {/* ================= PAGE HEADER ================= */}
      <div className="page-header-enterprise">
        <div className="header-gradient-overlay"></div>
        <div className="header-content">
          <div className="header-branding">
            <div className="header-logo-wrapper">
              <img
                src="/novaa.png"
                alt="NOVAA"
                className="header-logo-image"
                // No loading="lazy" - header logo is visible on page load
              />
            </div>
            <div className="header-text">
              <h1 className="page-title">Student Profile</h1>
              <p className="page-subtitle">Complete student details with academic records</p>
            </div>
          </div>

          <div className="header-actions">
            <StatusBadge status={student.status} />
            <button
              className="btn-back-enterprise"
              onClick={() => navigate(-1)}
              aria-label="Go back to previous page"
            >
              <FaArrowLeft className="btn-icon" />
              <span>Back</span>
            </button>
          </div>
        </div>
      </div>

      {/* ================= STATS GRID ================= */}
      <div className="stats-grid-enterprise">
        <SummaryCard
          icon={<FaUser />}
          label="Student Name"
          value={student.fullName || 'N/A'}
          color="primary"
        />
        <SummaryCard
          icon={<FaEnvelope />}
          label="Email Address"
          value={student.email || 'N/A'}
          color="teal"
        />
        <SummaryCard
          icon={<FaPhone />}
          label="Mobile Number"
          value={student.mobileNumber || 'N/A'}
          color="success"
        />
        <SummaryCard
          icon={<FaCalendarAlt />}
          label="Admission Year"
          value={student.admissionYear || 'N/A'}
          subValue={student.currentSemester ? `Semester ${student.currentSemester}` : null}
          color="info"
        />
      </div>

      {/* ================= CONTENT GRID ================= */}
      <div className="content-grid-enterprise">
        {/* Left Column */}
        <div className="content-column">
          {/* Parent/Guardian Info */}
          <div className="content-card-enterprise">
            <div className="card-header-enterprise">
              <div className="card-title-wrapper">
                <FaUser className="card-title-icon" />
                <h3 className="card-title">Parent / Guardian Information</h3>
              </div>
            </div>
            
            <div className="card-body-enterprise">
              <InfoRow
                icon={<FaUser />}
                label="Father's Name"
                value={student.fatherName}
                iconColor={COLORS.primary.accent}
              />
              <InfoRow
                icon={<FaPhone />}
                label="Father's Mobile"
                value={student.fatherMobile}
                iconColor={COLORS.secondary.cyan}
              />
              <InfoRow
                icon={<FaUser />}
                label="Mother's Name"
                value={student.motherName}
                iconColor={COLORS.primary.accent}
              />
              <InfoRow
                icon={<FaPhone />}
                label="Mother's Mobile"
                value={student.motherMobile}
                iconColor={COLORS.secondary.cyan}
              />
            </div>
          </div>

          {/* 10th Academic Details */}
          {has10thDetails && (
            <div className="content-card-enterprise">
              <div className="card-header-enterprise">
                <div className="card-title-wrapper">
                  <FaGraduationCap className="card-title-icon" />
                  <h3 className="card-title">10th (SSC) Details</h3>
                </div>
              </div>
              
              <div className="card-body-enterprise">
                <InfoRow
                  icon={<FaUniversity />}
                  label="School Name"
                  value={student.sscSchoolName}
                  iconColor={COLORS.primary.accent}
                />
                <InfoRow
                  icon={<FaBook />}
                  label="Board"
                  value={student.sscBoard}
                  iconColor={COLORS.secondary.cyan}
                />
                <InfoRow
                  icon={<FaCalendarAlt />}
                  label="Passing Year"
                  value={student.sscPassingYear}
                  iconColor={COLORS.warning}
                />
                <InfoRow
                  icon={<FaAward />}
                  label="Percentage / CGPA"
                  value={student.sscPercentage ? `${student.sscPercentage}%` : '-'}
                  iconColor={COLORS.success}
                />
                <InfoRow
                  icon={<FaIdCard />}
                  label="Roll Number"
                  value={student.sscRollNumber}
                  iconColor={COLORS.info}
                />
              </div>
            </div>
          )}

          {/* 12th Academic Details */}
          {has12thDetails && (
            <div className="content-card-enterprise">
              <div className="card-header-enterprise">
                <div className="card-title-wrapper">
                  <FaGraduationCap className="card-title-icon" />
                  <h3 className="card-title">12th (HSC) Details</h3>
                </div>
              </div>
              
              <div className="card-body-enterprise">
                <InfoRow
                  icon={<FaUniversity />}
                  label="School / College Name"
                  value={student.hscSchoolName}
                  iconColor={COLORS.primary.accent}
                />
                <InfoRow
                  icon={<FaBook />}
                  label="Board"
                  value={student.hscBoard}
                  iconColor={COLORS.secondary.cyan}
                />
                <InfoRow
                  icon={<FaAward />}
                  label="Stream"
                  value={student.hscStream}
                  iconColor={COLORS.info}
                />
                <InfoRow
                  icon={<FaCalendarAlt />}
                  label="Passing Year"
                  value={student.hscPassingYear}
                  iconColor={COLORS.warning}
                />
                <InfoRow
                  icon={<FaAward />}
                  label="Percentage / CGPA"
                  value={student.hscPercentage ? `${student.hscPercentage}%` : '-'}
                  iconColor={COLORS.success}
                />
                <InfoRow
                  icon={<FaIdCard />}
                  label="Roll Number"
                  value={student.hscRollNumber}
                  iconColor={COLORS.primary.accent}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="content-column">
          {/* Basic Information */}
          <div className="content-card-enterprise">
            <div className="card-header-enterprise">
              <div className="card-title-wrapper">
                <FaUser className="card-title-icon" />
                <h3 className="card-title">Basic Information</h3>
              </div>
            </div>
            
            <div className="card-body-enterprise">
              <div className="info-grid">
                <InfoRow icon={<FaUser />} label="Gender" value={student.gender} iconColor={COLORS.primary.accent} />
                <InfoRow icon={<FaCalendarAlt />} label="Date of Birth" value={formatDate(student.dateOfBirth)} iconColor={COLORS.secondary.cyan} />
                <InfoRow icon={<FaHome />} label="Nationality" value={student.nationality} iconColor={COLORS.info} />
                <InfoRow icon={<FaAward />} label="Category" value={student.category} iconColor={COLORS.warning} />
              </div>
            </div>
          </div>

          {/* Address Details */}
          <div className="content-card-enterprise">
            <div className="card-header-enterprise">
              <div className="card-title-wrapper">
                <FaMapMarkerAlt className="card-title-icon" />
                <h3 className="card-title">Address Details</h3>
              </div>
            </div>
            
            <div className="card-body-enterprise">
              <InfoRow
                icon={<FaHome />}
                label="Address"
                value={student.addressLine}
                iconColor={COLORS.primary.accent}
              />
              <div className="info-grid-2">
                <InfoRow icon={<FaMapMarkerAlt />} label="City" value={student.city} iconColor={COLORS.secondary.cyan} />
                <InfoRow icon={<FaMapMarkerAlt />} label="State" value={student.state} iconColor={COLORS.info} />
              </div>
              <InfoRow icon={<FaIdCard />} label="Pincode" value={student.pincode} iconColor={COLORS.warning} />
            </div>
          </div>

          {/* Academic Information */}
          <div className="content-card-enterprise">
            <div className="card-header-enterprise">
              <div className="card-title-wrapper">
                <FaBook className="card-title-icon" />
                <h3 className="card-title">Academic Information</h3>
              </div>
              {(isCollegeAdmin || user?.role === "ADMISSION_OFFICER") && ["APPROVED", "OFFER_MADE", "SEAT_CONFIRMED", "ENROLLED"].includes(student.status) && (
                <button
                  className="btn-assign-division"
                  onClick={handleOpenDivisionModal}
                  title="Assign Division"
                >
                  <FaEdit /> Assign Division
                </button>
              )}
            </div>
            
            <div className="card-body-enterprise">
              <InfoRow
                icon={<FaUniversity />}
                label="College"
                value={student.college_id?.name}
                iconColor={COLORS.primary.accent}
              />
              <InfoRow
                icon={<FaIdCard />}
                label="College Code"
                value={student.college_id?.code}
                iconColor={COLORS.secondary.cyan}
              />
              <InfoRow
                icon={<FaBook />}
                label="Department"
                value={student.department_id?.name}
                iconColor={COLORS.info}
              />
              <InfoRow
                icon={<FaAward />}
                label="Course"
                value={student.course_id?.name}
                iconColor={COLORS.success}
              />
              <div className="info-row-enterprise">
                <div
                  className="info-row-icon"
                  style={{
                    color:
                      student.division || student.divisionRequired === false
                        ? COLORS.success
                        : COLORS.warning,
                    backgroundColor: `${
                      student.division || student.divisionRequired === false
                        ? COLORS.success
                        : COLORS.warning
                    }17`,
                  }}
                >
                  <FaUsers />
                </div>
                <div className="info-row-content">
                  <div className="info-row-label">Division</div>
                  {student.division ? (
                    <div className="info-row-value">{student.division}</div>
                  ) : student.divisionRequired === false ? (
                    <div className="info-row-value" style={{ color: "#64748b" }}>
                      Not Applicable (No Division)
                    </div>
                  ) : (
                    <div className="division-not-assigned-warning">
                      <FaExclamationTriangle className="division-warning-icon" />
                      <span>Not Assigned</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

           {/* Document Verification Summary */}
           {canVerifyDocs && requiredDocTypes.length > 0 && (
             <div className="content-card-enterprise doc-verification-summary">
               <div className="card-header-enterprise">
                 <div className="card-title-wrapper">
                   <FaClipboardCheck className="card-title-icon" />
                   <h3 className="card-title">Document Verification</h3>
                 </div>
                 <div className="d-flex align-items-center gap-2">
                   <span className="card-badge">
                     {requiredVerifiedCount}/{requiredDocTypes.length} Required Verified
                   </span>
                    {canVerifyDocs && pendingAllDocs.length > 0 && (
                      <button
                        type="button"
                        className="btn-verify-all-docs"
                        onClick={handleVerifyAll}
                        disabled={verifyingAll}
                        title="Verify all pending documents at once"
                      >
                        <FaCheckCircle className="me-1" />
                        {verifyingAll ? "Verifying..." : `Verify All (${pendingAllDocs.length})`}
                      </button>
                   )}
                 </div>
               </div>
               <div className="card-body-enterprise">
                  <div className="doc-verification-progress">
                    <div
                      className="doc-verification-progress-bar"
                      style={{
                        width: `${(requiredVerifiedCount / requiredDocTypes.length) * 100}%`,
                      }}
                    />
                  </div>
                  <div className="doc-verification-stats">
                    <div className="doc-verification-stat">
                      <span className="doc-verification-stat-dot doc-verification-stat-dot-verified" />
                      <span className="doc-verification-stat-label">Required verified</span>
                      <span className="doc-verification-stat-value">
                        {requiredVerifiedCount}/{requiredDocTypes.length}
                      </span>
                    </div>
                    <div className="doc-verification-stat">
                      <span className="doc-verification-stat-dot doc-verification-stat-dot-pending" />
                      <span className="doc-verification-stat-label">Required pending</span>
                      <span className="doc-verification-stat-value">
                        {unverifiedRequiredDocs.length}
                      </span>
                    </div>
                    {optionalPendingCount > 0 && (
                      <div className="doc-verification-stat">
                        <span className="doc-verification-stat-dot doc-verification-stat-dot-optional" />
                        <span className="doc-verification-stat-label">Optional pending</span>
                        <span className="doc-verification-stat-value">{optionalPendingCount}</span>
                      </div>
                    )}
                  </div>
                  {allRequiredDocsVerified ? (
                   <div className="doc-verification-ok">
                     <FaCheckCircle className="doc-verification-ok-icon" />
                     <span>All required documents verified. You may now approve this student.</span>
                   </div>
                 ) : (
                   <div className="doc-verification-warning">
                     <FaExclamationTriangle className="doc-verification-warning-icon" />
                     <span>
                       Verify the remaining {unverifiedRequiredDocs.length} required document
                       {unverifiedRequiredDocs.length !== 1 ? "s" : ""} before approval.
                     </span>
                     <ul className="doc-verification-warning-list">
                       {unverifiedRequiredDocs.map((label) => (
                         <li key={label}>{label}</li>
                       ))}
                     </ul>
                   </div>
                 )}
               </div>
             </div>
           )}

         </div>
       </div>


      <div className="documents-section-enterprise">
{/* Uploaded Documents */}
            {uploadedDocuments.length > 0 && (
             <div className="content-card-enterprise">
               <div className="card-header-enterprise">
                 <div className="card-title-wrapper">
                   <FaFileAlt className="card-title-icon" />
                   <h3 className="card-title">Uploaded Documents</h3>
                 </div>
                 <span className="card-badge">{uploadedDocuments.length} Files</span>
               </div>
               
               <div className="card-body-enterprise">
                 <div className="documents-grid">
                    {uploadedDocuments.map((doc) => (
                      <DocumentCard
                        key={doc.type}
                        label={doc.label}
                        path={doc.path}
                        icon={doc.icon}
                        documentId={doc.documentId}
                        onView={handleViewDocument}
                        mandatory={doc.mandatory}
                        isUploaded={doc.isUploaded}
                        originalFileName={doc.originalFileName}
                        size={doc.size}
                        mimeType={doc.mimeType}
                        verificationStatus={doc.verificationStatus}
                        rejectionReason={doc.rejectionReason}
                        canAct={canVerifyDocs}
                        onVerify={handleVerifyDocument}
                        onReject={openDocReject}
                        isVerifying={verifyingDocId === doc.documentId}
                        isRejecting={
                          isSubmittingDocRejection &&
                          rejectingDocId === doc.documentId
                        }
                        type={doc.type}
                        onAdminUpload={handleAdminUpload}
                        isUploading={uploadingDocType === doc.type}
                      />
                    ))}
                 </div>
               </div>

               {/* Registration Metadata Footer */}
               <div className="registration-meta-footer">
                 <div className="registration-meta-item">
                   <FaClock className="registration-meta-icon" />
                   <div className="registration-meta-content">
                     <span className="registration-meta-label">Registration date</span>
                     <span className="registration-meta-value">{formatDateTime(student.createdAt)}</span>
                   </div>
                 </div>
                 <div className="registration-meta-divider" />
                 <div className="registration-meta-item">
                   <FaShieldAlt className="registration-meta-icon" />
                   <div className="registration-meta-content">
                     <span className="registration-meta-label">Registration source</span>
                     <span className="registration-meta-value">{student.registeredVia || 'Direct'}</span>
                   </div>
                 </div>
               </div>
             </div>
           )}
      </div>
      {/* ================= MODALS ================= */}
      <ConfirmModal
        isOpen={showApproveConfirm}
        onClose={() => setShowApproveConfirm(false)}
        onConfirm={handleApprove}
        title="Approve Student"
        message={
          "Are you sure you want to approve this student? This action will grant them full access to the system and cannot be undone." +
          (optionalPendingCount > 0
            ? ` Note: ${optionalPendingCount} optional document(s) are still not verified.`
            : "")
        }
        type="success"
        confirmText="Approve"
        cancelText="Cancel"
        isLoading={approving}
      />

      <ConfirmModal
        isOpen={showRejectModal}
        onClose={() => {
          setShowRejectModal(false);
          setRejectionReason("");
        }}
        onConfirm={handleRejectSubmit}
        title="Reject Student"
        message="Please enter the reason for rejecting this student's registration:"
        type="danger"
        confirmText="Reject"
        cancelText="Cancel"
        isLoading={rejecting}
        inputValue={rejectionReason}
        onInputChange={setRejectionReason}
        inputPlaceholder="Enter rejection reason (required)..."
        inputRows={4}
        maxChars={500}
        confirmDisabled={!rejectionReason.trim()}
      />

      {/* ================= DOCUMENT REJECTION MODAL ================= */}
      <ConfirmModal
        isOpen={showDocRejectModal}
        onClose={() => {
          if (docRejectionInFlightRef.current) return;
          setShowDocRejectModal(false);
          setRejectingDocId(null);
          setDocRejectReason("");
        }}
        onConfirm={handleRejectDocument}
        title="Reject Document"
        message="Please enter the reason for rejecting this document:"
        type="danger"
        confirmText="Reject Document"
        cancelText="Cancel"
        isLoading={isSubmittingDocRejection}
        inputValue={docRejectReason}
        onInputChange={setDocRejectReason}
        inputPlaceholder="Enter rejection reason (required)..."
        inputRows={3}
        maxChars={500}
        confirmDisabled={!docRejectReason.trim()}
      />

       {/* ================= DIVISION ASSIGNMENT MODAL ================= */}
       {showDivisionModal && (
         <div className="division-modal-overlay" onClick={() => setShowDivisionModal(false)}>
           <div className="division-modal" onClick={(e) => e.stopPropagation()}>
             <div className="division-modal-header">
               <div className="division-modal-title-wrapper">
                 <FaEdit className="division-modal-icon" />
                 <h3 className="division-modal-title">Assign Division</h3>
               </div>
               <button
                 className="division-modal-close"
                 onClick={() => setShowDivisionModal(false)}
                 aria-label="Close modal"
               >
                 ×
               </button>
             </div>
             <div className="division-modal-body">
               <p className="division-modal-subtitle">
                 Select a valid division for <strong>{student?.fullName}</strong>. 
                 Only divisions matching the student's College, Department, Course, Semester, and Academic Year are shown.
               </p>
               {loadingDivisions ? (
                 <div className="division-loading">
                   <div className="division-spinner" />
                   <span>Loading valid divisions...</span>
                 </div>
               ) : (
                 <div className="division-form-group">
                   <label className="division-label" htmlFor="division-select">
                     Division
                   </label>
                   <select
                     id="division-select"
                     className="division-select"
                     value={selectedDivision}
                     onChange={(e) => setSelectedDivision(e.target.value)}
                     disabled={validDivisions.length === 0}
                   >
                     {validDivisionMeta?.divisionRequired === false &&
                     validDivisions.length === 0 ? (
                       <option value="">-- No Division --</option>
                     ) : (
                       <option value="" disabled>
                         -- Select Division --
                       </option>
                     )}
                     {validDivisions.map((div) => (
                       <option key={div} value={div}>
                         Division {div}
                       </option>
                     ))}
                   </select>
                   {validDivisions.length === 0 && (
                     <p className="division-warning">
                       {validDivisionMeta?.divisionRequired === false
                         ? "No divisions are configured for this student's course or timetable. Division assignment is not required."
                         : "No valid divisions found for this student's academic context. Ensure a timetable with a division exists for the student's Department, Course, Semester, and Academic Year."}
                     </p>
                   )}
                 </div>
               )}
             </div>
             <div className="division-modal-footer">
               <button
                 className="division-btn-cancel"
                 onClick={() => setShowDivisionModal(false)}
                 disabled={assigningDivision}
               >
                 Cancel
               </button>
               <button
                 className="division-btn-save"
                 onClick={handleAssignDivision}
                 disabled={
                   assigningDivision ||
                   loadingDivisions ||
                   ((validDivisionMeta?.divisionRequired === true ||
                     validDivisions.length > 0) &&
                     !selectedDivision)
                 }
               >
                 {assigningDivision ? "Saving..." : "Save Division"}
               </button>
             </div>
           </div>
         </div>
       )}

       {/* ================= REMOVE DIVISION CONFIRMATION MODAL ================= */}
       <ConfirmModal
         isOpen={showRemoveDivisionConfirm}
         onClose={() => setShowRemoveDivisionConfirm(false)}
         onConfirm={handleConfirmRemoveDivision}
         title="Remove Division"
         message={
           student?.divisionRequired === false
             ? "Remove Division from this student?"
             : "Remove Division from this student?\n\nEnrollment requires a division when divisions are configured for this course."
         }
         type="danger"
         confirmText="Remove Division"
         cancelText="Cancel"
         isLoading={assigningDivision}
       />

      {/* ================= PARENT ACCOUNT DETAILS MODAL ================= */}
      {showParentDetailsModal && parentAccountDetails && (
        <div
          className="parent-modal-overlay"
          onClick={() => {
            setShowParentDetailsModal(false);
            setParentAccountDetails(null);
            navigate("/students/approve", { state: { refresh: true } });
          }}
        >
          <div className="parent-modal" onClick={(e) => e.stopPropagation()}>
            <div className="parent-modal-header">
              <div className="parent-modal-title-wrapper">
                <FaUserCheck className="parent-modal-icon" />
                <h3 className="parent-modal-title">Parent Accounts Created</h3>
              </div>
              <button
                className="division-modal-close"
                onClick={() => {
                  setShowParentDetailsModal(false);
                  setParentAccountDetails(null);
                  navigate("/students/approve", { state: { refresh: true } });
                }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="parent-modal-body">
              <div className="callout callout-info">
                <FaInfoCircle className="callout-icon" />
                <p>
                  <strong>Important:</strong> Parent accounts have been created
                  with temporary passwords. Parents will receive email
                  notifications and must change their passwords on first
                  login.
                </p>
              </div>

              <div className="parent-account-grid">
                {parentAccountDetails.parents.map((parent, index) => (
                  <div key={index} className="parent-account-card">
                    <div className="parent-account-card-header">
                      <FaUser />
                      <span>
                        {parent.relation.charAt(0).toUpperCase() +
                          parent.relation.slice(1)}{" "}
                        Account
                      </span>
                    </div>
                    <div className="parent-account-card-body">
                      <div className="parent-account-row">
                        <span className="parent-account-key">Email</span>
                        <span className="parent-account-value">
                          {parent.email}
                        </span>
                      </div>
                      <div className="parent-account-row">
                        <span className="parent-account-key">
                          Temp. Password
                        </span>
                        <code className="parent-account-code">
                          {parent.tempPassword}
                        </code>
                      </div>
                      <p className="parent-account-note">
                        <FaExclamationTriangle />
                        Password must be changed on first login
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="callout callout-warning">
                <FaExclamationTriangle className="callout-icon" />
                <p>
                  <strong>Security note:</strong> Please securely communicate
                  these temporary passwords to the respective parents. The
                  passwords are also sent via email to the parent accounts.
                </p>
              </div>
            </div>
            <div className="parent-modal-footer">
              <button
                type="button"
                className="division-btn-cancel"
                onClick={() => {
                  setShowParentDetailsModal(false);
                  setParentAccountDetails(null);
                  navigate("/students/approve", { state: { refresh: true } });
                }}
              >
                Close
              </button>
              <button
                type="button"
                className="division-btn-save"
                onClick={() => {
                  // Copy all parent details to clipboard
                  const details = parentAccountDetails.parents
                    .map(p => `${p.relation.toUpperCase()}: ${p.email} - Password: ${p.tempPassword}`)
                    .join('\n');
                  navigator.clipboard.writeText(details);
                  toast.success("Parent account details copied to clipboard!");
                }}
              >
                <FaCopy /> Copy All Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= IN-PAGE DOCUMENT PREVIEW MODAL ================= */}
      {previewDoc && (
        <div
          className="doc-preview-modal-overlay"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="doc-preview-modal-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="doc-preview-modal-header">
              <div className="doc-preview-title-box">
                <FaFileAlt className="doc-preview-icon" />
                <div>
                  <h4 className="doc-preview-title">{previewDoc.label}</h4>
                  <span className="doc-preview-subtitle">
                    {previewDoc.originalFileName || previewDoc.label}
                  </span>
                </div>
              </div>
              <div className="doc-preview-header-actions">
                <a
                  href={previewBlobUrl || previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-open-external"
                  title="Open in new tab"
                >
                  <FaExternalLinkAlt className="me-1" /> New Tab
                </a>
                <button
                  type="button"
                  className="doc-preview-close"
                  onClick={() => setPreviewDoc(null)}
                  aria-label="Close Preview"
                >
                  ×
                </button>
              </div>
            </div>
            <div className="doc-preview-modal-body">
              {previewLoading ? (
                <div className="doc-preview-loading">
                  <div className="spinner-border text-primary mb-2" role="status">
                    <span className="visually-hidden">Loading...</span>
                  </div>
                  <div>Loading document preview...</div>
                </div>
              ) : previewError ? (
                <div className="doc-preview-error">
                  <FaExclamationTriangle className="doc-preview-error-icon" />
                  <p className="doc-preview-error-text">{previewError}</p>
                  <a
                    href={previewDoc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm btn-outline-primary mt-2"
                  >
                    <FaExternalLinkAlt className="me-1" /> Open in New Tab
                  </a>
                </div>
              ) : previewBlobUrl ? (
                isPreviewPdf ? (
                  <iframe
                    src={previewBlobUrl}
                    title={previewDoc.label}
                    className="doc-preview-iframe"
                  />
                ) : isPreviewImage ? (
                  <div className="doc-preview-image-wrapper">
                    <img
                      src={previewBlobUrl}
                      alt={previewDoc.label}
                      className="doc-preview-image"
                    />
                  </div>
                ) : (
                  <div className="doc-preview-unsupported">
                    <FaFileAlt size={48} className="text-secondary mb-3" />
                    <p className="mb-2">Preview is not available for this file type.</p>
                    <a
                      href={previewBlobUrl}
                      download={previewDoc.originalFileName || `${previewDoc.label}`}
                      className="btn btn-sm btn-primary"
                    >
                      <FaDownload className="me-1" /> Download File
                    </a>
                  </div>
                )
              ) : null}
            </div>
            <div className="doc-preview-modal-footer">
              <div className="doc-preview-footer-left">
                <span className="doc-preview-status-pill">
                  Status: <strong>{previewDoc.verificationStatus}</strong>
                </span>
              </div>
              <div className="doc-preview-footer-right">
                {canVerifyDocs &&
                  previewDoc.verificationStatus !== "VERIFIED" &&
                  previewDoc.documentId && (
                    <>
                      <button
                        type="button"
                        className="btn-verify-document"
                        onClick={() => {
                          handleVerifyDocument(previewDoc.documentId);
                        }}
                        disabled={verifyingDocId === previewDoc.documentId}
                      >
                        <FaCheckCircle className="me-1" />
                        {verifyingDocId === previewDoc.documentId
                          ? "Verifying..."
                          : "Verify Document"}
                      </button>
                      <button
                        type="button"
                        className="btn-reject-document"
                        onClick={() => {
                          const docId = previewDoc.documentId;
                          setPreviewDoc(null);
                          openDocReject(docId);
                        }}
                      >
                        <FaTimesCircle className="me-1" />
                        Reject
                      </button>
                    </>
                  )}
                {canVerifyDocs && previewDoc.verificationStatus === "REJECTED" && previewDoc.type && (
                  <>
                    <input
                      type="file"
                      ref={previewFileInputRef}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleAdminUpload(previewDoc.type, file);
                          setPreviewDoc(null);
                        }
                        if (e.target) e.target.value = "";
                      }}
                      accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                      style={{ display: "none" }}
                    />
                    <button
                      type="button"
                      className="btn-admin-replace"
                      onClick={() => previewFileInputRef.current?.click()}
                      disabled={uploadingDocType === previewDoc.type}
                      style={{ minWidth: "140px" }}
                    >
                      <FaUpload className="me-1" />
                      {uploadingDocType === previewDoc.type ? "Uploading..." : "Replace Document"}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn-preview-modal-close"
                  onClick={() => setPreviewDoc(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= STICKY BOTTOM ACTION BAR ================= */}
      {(student.status === STUDENT_STATUS.PENDING ||
        student.status === STUDENT_STATUS.PENDING_PAYMENT) &&
        canEdit("students") && (() => {
          const feeBlocked = isRegistrationFeeBlocked(student);
          return (
            <div className="sticky-action-bar-enterprise">
              <div className="sticky-action-content">
                <div className="sticky-action-info">
                  <div className="sticky-student-title">
                    <strong>{student.fullName}</strong>
                    <span className="sticky-badge-pill">
                      {requiredDocTypes.length === 0 ? (
                        <span className="text-warning-badge">
                          <FaExclamationTriangle className="me-1" /> No required docs
                        </span>
                      ) : allRequiredDocsVerified ? (
                        <span className="text-success-badge">
                          <FaCheckCircle className="me-1" />{" "}
                          {optionalPendingCount === 0
                            ? "All docs verified"
                            : `Required docs verified (${requiredVerifiedCount}/${requiredDocTypes.length})`}
                        </span>
                      ) : (
                        <span className="text-warning-badge">
                          <FaExclamationTriangle className="me-1" />{" "}
                          {unverifiedRequiredDocs.length} required document pending
                        </span>
                      )}
                      {optionalPendingCount > 0 && (
                        <span className="text-info-badge" style={{ marginLeft: "0.5rem" }}>
                          <FaInfoCircle className="me-1" /> {optionalPendingCount} optional document pending
                        </span>
                      )}
                    </span>
                    {feeBlocked && (
                      <span className="sticky-badge-pill">
                        <span className="text-warning-badge">
                          <FaExclamationTriangle className="me-1" /> Fee:{" "}
                          {student.registrationFeeStatus || student.registrationPayment?.status || "PENDING"}
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="sticky-sub-info">
                    {student.course_id?.name || "Course"} • Semester{" "}
                    {student.currentSemester || "1"}
                  </div>
                </div>
                <div className="sticky-action-buttons">
                  <button
                    className="btn-approve-sticky"
                    onClick={handleApproveClick}
                    disabled={
                      approving ||
                      feeBlocked ||
                      (requiredDocTypes.length > 0 && !allRequiredDocsVerified)
                    }
                    title={
                      feeBlocked
                        ? "Blocked until registration fee is paid or waived and dispute-free"
                        : requiredDocTypes.length > 0 && !allRequiredDocsVerified
                          ? `Verify ${unverifiedRequiredDocs.length} required document(s) first`
                          : "Approve Student Admission"
                    }
                  >
                    <FaCheckCircle className="me-1" />
                    {approving ? "Approving..." : "Approve Student"}
                  </button>

                  <button
                    className="btn-reject-sticky"
                    onClick={handleRejectClick}
                    disabled={rejecting}
                  >
                    <FaTimesCircle className="me-1" />
                    {rejecting ? "Rejecting..." : "Reject Student"}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* ================= DESIGN SYSTEM CSS ================= */}
      <style>
        {`
        /* =====================================================
           ENTERPRISE DESIGN SYSTEM - View Student Page
           ===================================================== */

        * { box-sizing: border-box; }

        .view-student-page {
          background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
          padding: 2rem;
          padding-bottom: 6.5rem;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
        }
        
        /* Page Header */
        .page-header-enterprise {
          position: relative;
          background: #0E3746;
          border-radius: 20px;
          padding: 1.85rem 2rem;
          margin-bottom: 1.5rem;
          box-shadow: 0 10px 32px rgba(15, 58, 74, 0.26);
          overflow: hidden;
          border: 1px solid rgba(79, 195, 247, 0.15);
        }
        
        .header-content {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1.5rem;
          flex-wrap: wrap;
          position: relative;
          z-index: 2;
        }
        
        .header-branding {
          display: flex;
          align-items: center;
          gap: 1.1rem;
          min-width: 0;
        }
        
        .header-logo-wrapper {
          flex-shrink: 0;
          width: 58px;
          height: 58px;
          border-radius: 15px;
          background: rgba(255, 255, 255, 0.95);
          display: flex;
          align-items: center;
          justify-content: center;
          backdrop-filter: blur(10px);
          border: 2px solid rgba(79, 195, 247, 0.3);
          box-shadow: 0 4px 16px rgba(79, 195, 247, 0.2);
          padding: 0.5rem;
          overflow: hidden;
        }
        
        .header-logo-image {
          width: 100%;
          height: 100%;
          object-fit: contain;
          display: block;
        }
        
        .header-text { color: #ffffff; min-width: 0; }
        
        .page-title {
          font-size: 1.55rem;
          font-weight: 700;
          margin: 0 0 0.2rem 0;
          letter-spacing: -0.02em;
          text-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
        }
        
        .page-subtitle {
          font-size: 0.9rem;
          color: rgba(230, 242, 245, 0.85);
          margin: 0;
          font-weight: 400;
        }
        
        .header-actions {
          display: flex;
          align-items: center;
          gap: 0.9rem;
          flex-shrink: 0;
          position: relative;
          z-index: 2;
        }
        
        .btn-back-enterprise {
          background: rgba(255, 255, 255, 0.14);
          color: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.22);
          padding: 0.65rem 1.15rem;
          border-radius: 11px;
          font-weight: 600;
          font-size: 0.85rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          backdrop-filter: blur(10px);
        }
        
        .btn-back-enterprise:hover {
          background: rgba(255, 255, 255, 0.24);
          border-color: rgba(255, 255, 255, 0.32);
          transform: translateY(-2px);
        }
        
        .btn-icon { font-size: 0.875rem; }
        
        .header-gradient-overlay {
          position: absolute;
          inset: 0;
          background: 
            radial-gradient(circle at 18% 40%, rgba(79, 195, 247, 0.14) 0%, transparent 50%),
            radial-gradient(circle at 85% 90%, rgba(79, 195, 247, 0.1) 0%, transparent 55%);
          pointer-events: none;
        }
        
        /* Status Badge */
        .status-badge-enterprise {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.5rem 1rem;
          border-radius: 9999px;
          font-size: 0.8rem;
          font-weight: 700;
          letter-spacing: 0.02em;
          background: rgba(255, 255, 255, 0.92) !important;
        }
        
        .status-icon { font-size: 0.85rem; }
        
        /* Stats Grid */
        .stats-grid-enterprise {
          display: grid;
          grid-template-columns: 1fr 1.3fr 1fr 1fr;
          gap: 14px;
          margin-bottom: 1.5rem;
          animation: enterFade 0.35s ease both;
        }
        
        /* Summary Card (Student Profile Summary) */
        .summary-card-enterprise {
          background: #ffffff;
          border-radius: 13px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
          border: 1px solid #E5EAF0;
          padding: 16px 18px;
          min-height: 115px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: all 0.2s ease;
        }
        
        .summary-card-enterprise:hover {
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
          border-color: #D1D9E0;
        }
        
        .summary-card-top {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        
        .summary-card-icon {
          width: 38px;
          height: 38px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.1rem;
          flex-shrink: 0;
        }
        
        .summary-card-label {
          font-size: 0.72rem;
          color: #6B7280;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        
        .summary-card-value {
          font-size: 1rem;
          font-weight: 600;
          line-height: 1.4;
          word-break: break-word;
          overflow-wrap: anywhere;
        }
        
        .summary-card-sub {
          font-size: 0.75rem;
          color: #9CA3AF;
          font-weight: 500;
          margin-top: 4px;
          line-height: 1.3;
        }
        
        .stat-card-enterprise {
          background: #ffffff;
          border-radius: 16px;
          overflow: hidden;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
          border: 1px solid rgba(0, 0, 0, 0.05);
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        
        .stat-card-enterprise:hover {
          transform: translateY(-3px);
          box-shadow: 0 12px 28px rgba(0, 0, 0, 0.1);
        }
        
        .stat-card-body {
          padding: 1.3rem 1.4rem;
          display: flex;
          gap: 1rem;
          align-items: center;
        }
        
        .stat-card-icon {
          width: 50px;
          height: 50px;
          border-radius: 13px;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.35rem;
          flex-shrink: 0;
          transition: all 0.3s ease;
        }
        
        .stat-card-enterprise:hover .stat-card-icon { transform: scale(1.08); }
        
        .stat-card-content { flex: 1; min-width: 0; }
        
        .stat-card-label {
          font-size: 0.75rem;
          color: #6b7280;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 0.35rem;
        }
        
        .stat-card-value {
          font-size: 1.05rem;
          font-weight: 700;
          letter-spacing: -0.01em;
          line-height: 1.3;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        
        .stat-card-sub {
          font-size: 0.78rem;
          color: #9ca3af;
          font-weight: 500;
          margin-top: 0.2rem;
        }
        
        /* Content Grid */
        .content-grid-enterprise {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 1.5rem;
          align-items: stretch;
        }
        
        .content-column {
          min-width: 0;
          display: flex;
          flex-direction: column;
        }

        .content-column:first-child > .content-card-enterprise:last-child { flex: 1; }
        
        /* Content Card */
        .content-card-enterprise {
          background: #ffffff;
          border-radius: 16px;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
          border: 1px solid rgba(0, 0, 0, 0.05);
          overflow: hidden;
          margin-bottom: 1.5rem;
        }
        
        .card-header-enterprise {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 0.75rem;
          padding: 1.1rem 1.4rem;
          border-bottom: 1px solid #f3f4f6;
          background: linear-gradient(135deg, rgba(15, 58, 74, 0.025) 0%, rgba(19, 73, 82, 0.025) 100%);
          flex-wrap: wrap;
        }
        
        .card-title-wrapper { display: flex; align-items: center; gap: 0.7rem; }
        
        .card-title-icon {
          font-size: 1.05rem;
          color: #0f3a4a;
          width: 32px;
          height: 32px;
          border-radius: 9px;
          background: rgba(79, 195, 247, 0.12);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        
        .card-title {
          font-size: 1rem;
          font-weight: 700;
          color: #111827;
          margin: 0;
        }
        
        .card-badge {
          background: linear-gradient(135deg, #0f3a4a 0%, #134952 100%);
          color: #ffffff;
          padding: 0.32rem 0.8rem;
          border-radius: 9999px;
          font-size: 0.75rem;
          font-weight: 700;
          white-space: nowrap;
        }
        
        .card-body-enterprise { padding: 0.25rem 1.4rem 0.75rem; }
        
        /* Info Row */
        .info-row-enterprise {
          display: flex;
          align-items: flex-start;
          gap: 0.85rem;
          padding: 0.85rem 0;
          border-bottom: 1px solid #f3f4f6;
        }
        
        .info-row-enterprise:last-child { border-bottom: none; }
        
        .info-row-icon {
          font-size: 1rem;
          flex-shrink: 0;
          width: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 10px;
        }
        
        .info-row-content { flex: 1; min-width: 0; }
        
        .info-row-label {
          font-size: 0.76rem;
          color: #6b7280;
          font-weight: 600;
          margin-bottom: 0.2rem;
        }
        
         .info-row-value {
           font-size: 0.9rem;
           color: #111827;
           font-weight: 600;
           word-break: break-word;
         }

         .division-not-assigned-warning {
           display: inline-flex;
           align-items: center;
           gap: 0.4rem;
           font-size: 0.85rem;
           color: #c2410c;
           font-weight: 600;
           background: #fff7ed;
           padding: 0.35rem 0.75rem;
           border-radius: 6px;
           border: 1px solid #fed7aa;
         }

         .division-warning-icon {
           font-size: 0.85rem;
           color: #f59e0b;
         }
        
        .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 1.25rem; }
        .info-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 1.25rem; }
        
        /* Document Card */
        .documents-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          align-items: stretch;
          gap: 1rem;
          padding-bottom: 0.5rem;
        }
        
        .document-card-enterprise {
          display: flex;
          flex-direction: column;
          background: linear-gradient(135deg, #f9fafb 0%, #f3f4f6 100%);
          border: 1px solid #e5e7eb;
          border-radius: 13px;
          overflow: hidden;
          transition: all 0.2s ease;
        }
        
        .document-card-enterprise:hover {
          border-color: #0f3a4a;
          transform: translateY(-2px);
          box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08);
        }

        .document-card-empty { opacity: 0.7; }
        
        .document-card-header {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 0.9rem 1rem;
          border-bottom: 1px solid #e5e7eb;
        }
        
        .document-icon {
          font-size: 1.1rem;
          width: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(79, 195, 247, 0.12);
          border-radius: 10px;
          flex-shrink: 0;
        }
        
        .document-label {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 4px;
          font-size: 0.8rem;
          font-weight: 700;
          color: #374151;
          line-height: 1.4;
        }
        
        .document-card-body {
          padding: 0.9rem 1rem 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.65rem;
          flex: 1;
          min-width: 0;
        }
        
        .document-filename {
          font-size: 0.8rem;
          color: #6b7280;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        
        .btn-view-document {
          background: #ffffff;
          color: #0f3a4a;
          border: 1px solid #cbd5e1;
          padding: 0.5rem 1rem;
          border-radius: 8px;
          font-size: 0.8rem;
          font-weight: 600;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.375rem;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        
        .btn-view-document:hover {
          background: #f8fafc;
          transform: translateY(-1px);
          box-shadow: 0 2px 8px rgba(15, 58, 74, 0.12);
        }
        
        .doc-badge {
          display: inline-block;
          font-size: 0.64rem;
          font-weight: 700;
          padding: 0.14rem 0.5rem;
          border-radius: 9999px;
          margin-left: 0;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }

        .doc-badge-required { background: rgba(239, 68, 68, 0.1); color: #dc2626; }
        .doc-badge-optional { background: rgba(107, 114, 128, 0.1); color: #6b7280; }

         /* Document Verification Summary */
         .doc-verification-summary {
           margin-bottom: 1.5rem;
           flex: 1;
           display: flex;
           flex-direction: column;
         }

         .doc-verification-summary .card-body-enterprise {
           flex: 1;
           display: flex;
           flex-direction: column;
           justify-content: space-between;
         }

         .doc-verification-progress {
           width: 100%;
           height: 8px;
           background: #e5e7eb;
           border-radius: 4px;
           overflow: hidden;
           margin: 0.5rem 0 0.85rem;
         }

         .doc-verification-progress-bar {
           height: 100%;
           background: linear-gradient(90deg, #10b981 0%, #059669 100%);
           border-radius: 4px;
           transition: width 0.3s ease;
         }

         .doc-verification-stats {
           display: flex;
           flex-direction: column;
           gap: 0.45rem;
           padding: 0.65rem 0.8rem;
           border: 1px solid rgba(15, 58, 74, 0.12);
           border-radius: 9px;
           background: #f8fafc;
         }

         .doc-verification-stat {
           display: flex;
           align-items: center;
           gap: 0.5rem;
           font-size: 0.8rem;
           color: #334155;
         }

         .doc-verification-stat-dot {
           width: 8px;
           height: 8px;
           border-radius: 50%;
           flex-shrink: 0;
         }

         .doc-verification-stat-dot-verified { background: #10b981; }
         .doc-verification-stat-dot-pending { background: #f59e0b; }
         .doc-verification-stat-dot-optional { background: #0ea5e9; }

         .doc-verification-stat-label { flex: 1; }

         .doc-verification-stat-value {
           font-weight: 700;
           color: #0f3a4a;
           white-space: nowrap;
         }

         .doc-verification-ok, .doc-verification-warning {
           display: flex;
           align-items: flex-start;
           gap: 0.5rem;
           font-size: 0.83rem;
           margin-bottom: 0.75rem;
         }

         .doc-verification-ok-icon, .doc-verification-warning-icon {
           font-size: 1.1rem;
           margin-top: 0.1rem;
           flex-shrink: 0;
         }

         .doc-verification-ok { color: #064e3b; }
         .doc-verification-ok-icon { color: #10b981; }

         .doc-verification-warning {
           color: #78350f;
           background: rgba(245, 158, 11, 0.08);
           padding: 0.65rem 0.8rem;
           border: 1px solid rgba(245, 158, 11, 0.2);
           border-radius: 9px;
           flex-direction: row;
           flex-wrap: wrap;
           align-items: center;
           gap: 0.5rem;
           row-gap: 0.3rem;
         }

         .doc-verification-warning > span {
           flex: 1 1 auto;
           min-width: 0;
         }

         .doc-verification-warning-icon { color: #f59e0b; margin-top: 0; }

         .doc-verification-warning-list {
           flex: 1 1 100%;
           list-style: disc inside;
           margin: 0.3rem 0 0 0.25rem;
           padding-left: 0;
         }

         /* Per-document verification badge + actions */
         .doc-verification-badge {
           display: inline-flex;
           align-items: center;
           gap: 0.25rem;
           font-size: 0.68rem;
           font-weight: 700;
           padding: 0.2rem 0.5rem;
           border-radius: 9999px;
           text-transform: uppercase;
           letter-spacing: 0.03em;
           width: fit-content;
         }

         .doc-verification-icon { font-size: 0.78rem; }

         .doc-verification-actions { display: flex; gap: 0.5rem; margin-top: auto; }

         .doc-action-row {
           display: flex;
           flex-wrap: wrap;
           gap: 0.5rem;
           width: 100%;
         }
         .doc-action-row .btn-view-document {
           flex: 1 1 100%;
         }
         .doc-action-row .btn-verify-document,
         .doc-action-row .btn-reject-document {
           flex: 1 1 calc(50% - 0.25rem);
           min-width: 0;
           white-space: nowrap;
           justify-content: center;
         }

         .document-card-body .doc-admin-upload-wrapper {
           width: 100%;
         }

         .documents-section-enterprise {
           width: 100%;
         }

         .doc-verification-optional {
           display: flex;
           align-items: flex-start;
           gap: 0.5rem;
           font-size: 0.83rem;
           color: #075985;
           background: rgba(14, 165, 233, 0.08);
           padding: 0.65rem 0.8rem;
           border: 1px solid rgba(14, 165, 233, 0.2);
           border-radius: 9px;
         }

         .btn-verify-document, .btn-reject-document {
           flex: 1 1 auto;
           border: 1px solid transparent;
           padding: 0.4rem 0.6rem;
           border-radius: 8px;
           font-size: 0.75rem;
           font-weight: 700;
           display: flex;
           align-items: center;
           justify-content: center;
           gap: 0.25rem;
           cursor: pointer;
           transition: all 0.2s ease;
         }

         .btn-verify-document { background: #10b981; color: #ffffff; }
         .btn-verify-document:hover:not(:disabled) { background: #059669; }
         .btn-reject-document { background: #ffffff; color: #e11d48; border-color: #fecdd3; }
         .btn-reject-document:hover:not(:disabled) { background: #fff1f2; }

         .btn-admin-upload, .btn-admin-replace {
           width: 100%;
           border: none;
           padding: 0.45rem 0.65rem;
           border-radius: 8px;
           font-size: 0.75rem;
           font-weight: 700;
           display: flex;
           align-items: center;
           justify-content: center;
           gap: 0.35rem;
           cursor: pointer;
           transition: all 0.2s ease;
         }

         .btn-admin-upload {
           background: rgba(37, 99, 235, 0.12);
           color: #1e40af;
         }
         .btn-admin-upload:hover:not(:disabled) {
           background: rgba(37, 99, 235, 0.22);
         }

         .btn-admin-replace {
           background: rgba(234, 88, 12, 0.12);
           color: #9a3412;
         }
         .btn-admin-replace:hover:not(:disabled) {
           background: rgba(234, 88, 12, 0.22);
         }

         /* Approval gate warning */
         .doc-verification-gate-warning {
           display: flex;
           align-items: flex-start;
           gap: 0.5rem;
           color: #78350f;
           background: rgba(245, 158, 11, 0.08);
           border: 1px solid rgba(245, 158, 11, 0.2);
           border-radius: 9px;
           padding: 0.65rem 0.8rem;
           margin-bottom: 1rem;
           font-size: 0.83rem;
           max-width: 640px;
         }

         .doc-verification-gate-icon { font-size: 1.1rem; color: #f59e0b; margin-top: 0.1rem; flex-shrink: 0; }

         .inline-assign-division-btn {
           background: none;
           border: none;
           color: #0f3a4a;
           font-weight: 700;
           text-decoration: underline;
           cursor: pointer;
           padding: 0;
           font-size: inherit;
           margin-left: 0.25rem;
         }

         .inline-assign-division-btn:hover {
           color: #1a5263;
         }

         /* Action Card */
         .action-card-enterprise {
           background: #ffffff;
           border-radius: 16px;
           box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
           border: 2px solid rgba(15, 58, 74, 0.1);
           overflow: hidden;
           margin-bottom: 1.5rem;
           position: sticky;
           top: 1rem;
           z-index: 10;
         }
        
        .action-card-header {
          padding: 1.35rem 1.5rem;
          background: linear-gradient(135deg, rgba(15, 58, 74, 0.05) 0%, rgba(19, 73, 82, 0.05) 100%);
          border-bottom: 1px solid #f3f4f6;
        }
        
        .action-card-title-wrapper { display: flex; align-items: center; gap: 0.7rem; margin-bottom: 0.4rem; }
        .action-card-icon { font-size: 1.15rem; color: #0f3a4a; }
        .action-card-title { font-size: 1.05rem; font-weight: 700; color: #111827; margin: 0; }
        .action-card-subtitle { font-size: 0.85rem; color: #6b7280; margin: 0; }
        
        .action-card-body { padding: 1.35rem 1.5rem; }

        .action-card-buttons {
          display: flex;
          gap: 1rem;
          justify-content: center;
        }
        
        .btn-approve-enterprise {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: #ffffff;
          border: none;
          padding: 0.8rem 1.9rem;
          border-radius: 12px;
          font-weight: 700;
          font-size: 0.9rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 4px 16px rgba(16, 185, 129, 0.28);
        }
        
        .btn-approve-enterprise:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 22px rgba(16, 185, 129, 0.38);
        }
        
        .btn-reject-enterprise {
          background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
          color: #ffffff;
          border: none;
          padding: 0.8rem 1.9rem;
          border-radius: 12px;
          font-weight: 700;
          font-size: 0.9rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 4px 16px rgba(239, 68, 68, 0.28);
        }
        
        .btn-reject-enterprise:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 8px 22px rgba(239, 68, 68, 0.38);
        }
        
        .btn-approve-enterprise:disabled, .btn-reject-enterprise:disabled {
          opacity: 0.6;
          cursor: not-allowed;
          transform: none;
        }
        
        /* Registration Metadata Footer */
        .registration-meta-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1.5rem;
          padding: 0.75rem 1.4rem;
          background: linear-gradient(135deg, rgba(15, 58, 74, 0.02) 0%, rgba(19, 73, 82, 0.02) 100%);
          border-top: 1px solid rgba(0, 0, 0, 0.04);
          margin-top: 0.5rem;
          flex-wrap: wrap;
        }
        
        .registration-meta-item {
          display: flex;
          align-items: center;
          gap: 0.6rem;
          flex: 1;
          min-width: 0;
        }
        
        .registration-meta-icon {
          font-size: 1rem;
          color: #0f3a4a;
          flex-shrink: 0;
          width: 32px;
          height: 32px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(79, 195, 247, 0.1);
          border-radius: 8px;
        }
        
        .registration-meta-content {
          display: flex;
          flex-direction: column;
          gap: 0.1rem;
          min-width: 0;
        }
        
        .registration-meta-label {
          font-size: 0.7rem;
          color: #6b7280;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        
        .registration-meta-value {
          font-size: 0.82rem;
          color: #111827;
          font-weight: 500;
          word-break: break-word;
        }
        
        .registration-meta-divider {
          width: 1px;
          height: 1.5rem;
          background: rgba(0, 0, 0, 0.08);
          flex-shrink: 0;
        }
        
        /* Legacy modal shell kept for compatibility (unused visually now) */
        .modal-message { font-size: 0.9375rem; color: #374151; margin: 0 0 1rem 0; }
        
        .reject-reason-textarea {
          width: 100%;
          padding: 0.875rem;
          border: 1px solid #d1d5db;
          border-radius: 10px;
          font-size: 0.9375rem;
          font-family: inherit;
          resize: vertical;
          transition: all 0.2s ease;
        }
        
        .reject-reason-textarea:focus {
          outline: none;
          border-color: #0f3a4a;
          box-shadow: 0 0 0 3px rgba(15, 58, 74, 0.1);
        }
        
        /* Skeleton Loader */
        @keyframes skeleton-loading {
          0% { background-position: -200px 0; }
          100% { background-position: calc(200px + 100%) 0; }
        }
        
        .skeleton {
          background: linear-gradient(90deg, #f0f0f0 0%, #e0e0e0 50%, #f0f0f0 100%);
          background-size: 200px 100%;
          animation: skeleton-loading 1.5s ease-in-out infinite;
          border-radius: 12px;
        }
        
        .skeleton-card {
          background: linear-gradient(90deg, #ffffff 0%, #f5f5f5 50%, #ffffff 100%);
          background-size: 200px 100%;
          animation: skeleton-loading 1.5s ease-in-out infinite;
          border-radius: 16px;
          border: 1px solid #e5e7eb;
        }
        
        /* Error Container */
        .error-container-enterprise {
          min-height: 60vh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 2rem;
        }
        
        .error-card {
          background: #ffffff;
          border-radius: 20px;
          padding: 3rem 2rem;
          max-width: 480px;
          text-align: center;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.12);
          border: 1px solid #e5e7eb;
        }
        
        .error-icon-wrapper {
          width: 80px;
          height: 80px;
          margin: 0 auto 1.5rem;
          border-radius: 50%;
          background: linear-gradient(135deg, rgba(239, 68, 68, 0.1) 0%, rgba(239, 68, 68, 0.15) 100%);
          display: flex;
          align-items: center;
          justify-content: center;
        }
        
        .error-icon { font-size: 2.5rem; color: #ef4444; }
        .error-title { font-size: 1.5rem; font-weight: 700; color: #111827; margin-bottom: 0.75rem; }
        .error-message { color: #6b7280; font-size: 0.9375rem; line-height: 1.6; margin-bottom: 1.5rem; }
        
        .btn-retry-enterprise {
          background: linear-gradient(135deg, #0f3a4a 0%, #134952 100%);
          color: #ffffff;
          border: none;
          padding: 0.875rem 2rem;
          border-radius: 12px;
          font-weight: 600;
          font-size: 0.9375rem;
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 4px 16px rgba(15, 58, 74, 0.3);
        }
        
        .btn-retry-enterprise:hover {
          transform: translateY(-2px);
          box-shadow: 0 8px 24px rgba(15, 58, 74, 0.4);
        }

        @keyframes enterFade {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        
        /* Responsive */
        @media (max-width: 1024px) {
          .content-grid-enterprise { grid-template-columns: 1fr; }
          .stats-grid-enterprise { grid-template-columns: 1fr 1fr; }
        }
        
        @media (max-width: 768px) {
          .view-student-page { padding: 1rem; }
          .page-header-enterprise { padding: 1.4rem; }
          .header-content { flex-direction: column; align-items: flex-start; gap: 1.1rem; }
          .header-branding { width: 100%; }
          .header-actions { width: 100%; justify-content: space-between; }
          .page-title { font-size: 1.35rem; }
          .stats-grid-enterprise { grid-template-columns: 1fr 1fr; }
          .action-card-buttons { flex-direction: column; }
          .btn-approve-enterprise, .btn-reject-enterprise { width: 100%; justify-content: center; }
          .info-grid, .info-grid-2 { grid-template-columns: 1fr; }
          .documents-grid { grid-template-columns: 1fr; }
          .registration-meta-footer { flex-direction: column; gap: 0.75rem; align-items: stretch; }
          .registration-meta-divider { width: 100%; height: 1px; margin: 0.5rem 0; }
          .registration-meta-item { width: 100%; }
        }
        
        /* Print Styles */
        @media print {
          .page-header-enterprise, .action-card-enterprise, .btn-back-enterprise, .no-print {
            display: none !important;
          }
          .view-student-page { background: white; padding: 0; }
          .content-card-enterprise { box-shadow: none; border: 1px solid #ddd; page-break-inside: avoid; }
        }

        /* ================= DIVISION ASSIGNMENT ================= */
        .btn-assign-division {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.5rem 1rem;
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          border: none;
          border-radius: 8px;
          font-size: 0.8rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.25s ease;
        }

        .btn-assign-division:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(61, 181, 230, 0.4);
        }

        /* ================= SHARED CUSTOM MODAL SHELL ================= */
        .division-modal-overlay, .parent-modal-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 2000;
          padding: 16px;
          animation: enterFade 0.2s ease both;
        }

        .division-modal, .parent-modal {
          background: #fff;
          border-radius: 16px;
          width: 100%;
          max-width: 520px;
          max-height: 90vh;
          overflow-y: auto;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.25);
        }

        .parent-modal { max-width: 780px; }

        .division-modal-header, .parent-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1.2rem 1.5rem;
          background: linear-gradient(135deg, #0f3a4a 0%, #1a5263 100%);
          color: white;
          position: sticky;
          top: 0;
          z-index: 1;
        }

        .division-modal-title-wrapper, .parent-modal-title-wrapper {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .division-modal-icon, .parent-modal-icon { font-size: 1.2rem; color: #3db5e6; }

        .division-modal-title, .parent-modal-title {
          margin: 0;
          font-size: 1.08rem;
          font-weight: 700;
        }

        .division-modal-close {
          background: rgba(255, 255, 255, 0.12);
          border: none;
          color: white;
          width: 30px;
          height: 30px;
          border-radius: 8px;
          font-size: 1.4rem;
          line-height: 1;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.2s ease;
        }

        .division-modal-close:hover { background: rgba(255, 255, 255, 0.22); }

        .division-modal-body, .parent-modal-body { padding: 1.5rem; }

        .division-modal-subtitle {
          margin: 0 0 1.2rem 0;
          font-size: 0.9rem;
          color: #475569;
          line-height: 1.6;
        }

        .division-loading {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 1rem;
          color: #64748b;
          font-size: 0.9rem;
        }

        .division-spinner {
          width: 20px;
          height: 20px;
          border: 2px solid #e2e8f0;
          border-top-color: #3db5e6;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        .division-form-group { display: flex; flex-direction: column; gap: 0.5rem; }

        .division-label { font-size: 0.85rem; font-weight: 700; color: #0f3a4a; }

        .division-select {
          width: 100%;
          padding: 0.7rem 1rem;
          border: 2px solid #e2e8f0;
          border-radius: 10px;
          font-size: 0.9rem;
          background: white;
          transition: all 0.2s ease;
          appearance: none;
          background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%2364748b' d='M6 8L1 3h10z'/%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 1rem center;
          padding-right: 2.5rem;
        }

        .division-select:focus {
          outline: none;
          border-color: #3db5e6;
          box-shadow: 0 0 0 0.25rem rgba(61, 181, 230, 0.15);
        }

        .division-warning {
          margin: 0.75rem 0 0 0;
          padding: 0.7rem 1rem;
          background: #fff7ed;
          border: 1px solid #fed7aa;
          border-radius: 8px;
          color: #c2410c;
          font-size: 0.85rem;
          line-height: 1.5;
        }

        .division-modal-footer, .parent-modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 0.75rem;
          padding: 1rem 1.5rem;
          background: #f8fafc;
          border-top: 1px solid #e2e8f0;
          position: sticky;
          bottom: 0;
        }

        .division-btn-cancel {
          padding: 0.6rem 1.2rem;
          border: 2px solid #e2e8f0;
          background: white;
          color: #475569;
          border-radius: 8px;
          font-size: 0.85rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .division-btn-cancel:hover:not(:disabled) { background: #f1f5f9; border-color: #cbd5e1; }
        .division-btn-cancel:disabled { opacity: 0.5; cursor: not-allowed; }

        .division-btn-save {
          padding: 0.6rem 1.2rem;
          border: none;
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          border-radius: 8px;
          font-size: 0.85rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.2s ease;
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
        }

        .division-btn-save:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(61, 181, 230, 0.4);
        }

        .division-btn-save:disabled { opacity: 0.6; cursor: not-allowed; }

        /* ================= PARENT ACCOUNT DETAILS ================= */
        .callout {
          display: flex;
          gap: 0.7rem;
          padding: 0.85rem 1rem;
          border-radius: 10px;
          font-size: 0.84rem;
          line-height: 1.5;
          margin-bottom: 1.1rem;
        }

        .callout p { margin: 0; }
        .callout-icon { flex-shrink: 0; margin-top: 2px; }
        .callout-info { background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; }
        .callout-warning { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; margin-bottom: 0; }

        .parent-account-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
          gap: 1rem;
          margin-bottom: 1.1rem;
        }

        .parent-account-card { border: 1.5px solid #e2e8f0; border-radius: 12px; overflow: hidden; }

        .parent-account-card-header {
          background: linear-gradient(135deg, #0f3a4a 0%, #134952 100%);
          color: white;
          padding: 0.65rem 1rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-weight: 700;
          font-size: 0.83rem;
        }

        .parent-account-card-body { padding: 0.85rem 1rem; }

        .parent-account-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          padding: 0.35rem 0;
          font-size: 0.83rem;
        }

        .parent-account-key { color: #64748b; font-weight: 600; }
        .parent-account-value { color: #111827; font-weight: 600; text-align: right; word-break: break-all; }

        .parent-account-code {
          background: #f1f5f9;
          border: 1px solid #e2e8f0;
          padding: 3px 9px;
          border-radius: 6px;
          font-weight: 700;
          color: #0f3a4a;
        }

        .parent-account-note {
          margin: 0.55rem 0 0;
          display: flex;
          align-items: center;
          gap: 0.4rem;
          font-size: 0.74rem;
          color: #64748b;
        }

        /* =====================================================
           UX UPGRADE STYLES: FILENAME, PREVIEW MODAL, VERIFY ALL, STICKY BAR
           ===================================================== */
        .document-filename-wrapper {
          display: flex;
          flex-direction: column;
          gap: 2px;
          margin-bottom: 0.5rem;
        }

        .document-filesize-badge {
          display: inline-block;
          align-self: flex-start;
          font-size: 0.72rem;
          color: #64748b;
          background: #f1f5f9;
          padding: 1px 6px;
          border-radius: 4px;
          border: 1px solid #e2e8f0;
          font-weight: 500;
        }

        /* Verify All Button in Summary Header */
        .btn-verify-all-docs {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: #ffffff;
          border: none;
          border-radius: 8px;
          padding: 0.35rem 0.75rem;
          font-size: 0.8rem;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          transition: all 0.2s ease;
          box-shadow: 0 2px 6px rgba(16, 185, 129, 0.25);
        }

        .btn-verify-all-docs:hover:not(:disabled) {
          background: linear-gradient(135deg, #059669 0%, #047857 100%);
          transform: translateY(-1px);
        }

        .btn-verify-all-docs:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        /* Document Preview Modal */
        .doc-preview-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(15, 23, 42, 0.75);
          backdrop-filter: blur(4px);
          z-index: 1050;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 1.5rem;
          animation: fadeIn 0.2s ease-out;
        }

        .doc-preview-modal-dialog {
          background: #ffffff;
          border-radius: 16px;
          width: 100%;
          max-width: 900px;
          max-height: 90vh;
          display: flex;
          flex-direction: column;
          box-shadow: 0 20px 45px rgba(0, 0, 0, 0.3);
          overflow: hidden;
          border: 1px solid rgba(255, 255, 255, 0.1);
        }

        .doc-preview-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1rem 1.5rem;
          background: #0E3746;
          color: #ffffff;
          border-bottom: 1px solid rgba(79, 195, 247, 0.2);
        }

        .doc-preview-title-box {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .doc-preview-icon {
          font-size: 1.5rem;
          color: #4fc3f7;
        }

        .doc-preview-title {
          margin: 0;
          font-size: 1.1rem;
          font-weight: 700;
          color: #ffffff;
        }

        .doc-preview-subtitle {
          font-size: 0.8rem;
          color: #94a3b8;
        }

        .doc-preview-header-actions {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .btn-open-external {
          color: #e2e8f0;
          background: rgba(255, 255, 255, 0.1);
          padding: 0.35rem 0.75rem;
          border-radius: 6px;
          font-size: 0.82rem;
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          transition: background 0.2s;
        }

        .btn-open-external:hover {
          background: rgba(255, 255, 255, 0.2);
          color: #ffffff;
        }

        .doc-preview-close {
          background: transparent;
          border: none;
          color: #cbd5e1;
          font-size: 1.75rem;
          cursor: pointer;
          line-height: 1;
        }

        .doc-preview-close:hover {
          color: #ffffff;
        }

        .doc-preview-modal-body {
          padding: 1rem;
          flex: 1;
          overflow: auto;
          min-height: 480px;
          max-height: 60vh;
          background: #f8fafc;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .doc-preview-loading {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          color: #64748b;
          font-size: 0.95rem;
          padding: 2rem;
        }

        .doc-preview-error {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 2rem;
          text-align: center;
        }

        .doc-preview-error-icon {
          color: #f59e0b;
          font-size: 2.5rem;
          margin-bottom: 0.75rem;
        }

        .doc-preview-error-text {
          color: #475569;
          font-size: 0.925rem;
          max-width: 400px;
          margin-bottom: 0.5rem;
        }

        .doc-preview-unsupported {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 2rem;
          text-align: center;
          color: #475569;
        }

        .doc-preview-iframe {
          width: 100%;
          height: 520px;
          border: none;
          border-radius: 8px;
          background: #ffffff;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        }

        .doc-preview-image-wrapper {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .doc-preview-image {
          max-width: 100%;
          max-height: 500px;
          object-fit: contain;
          border-radius: 8px;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
        }

        .doc-preview-modal-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0.85rem 1.5rem;
          background: #ffffff;
          border-top: 1px solid #e2e8f0;
        }

        .doc-preview-status-pill {
          font-size: 0.85rem;
          color: #475569;
        }

        .doc-preview-footer-right {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .btn-preview-modal-close {
          background: #f1f5f9;
          color: #475569;
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 0.45rem 1rem;
          font-size: 0.85rem;
          font-weight: 600;
          cursor: pointer;
        }

        /* Sticky Action Bar at Bottom - Sidebar Aware */
        .sticky-action-bar-enterprise {
          position: fixed;
          bottom: 0;
          left: 0;
          right: 0;
          width: 100%;
          background: #ffffff;
          border-top: 1px solid #e2e8f0;
          box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.12);
          padding: 0.75rem 2rem;
          z-index: 1000;
          animation: slideUp 0.3s ease-out;
          transition: left var(--sidebar-transition-duration, 0.3s) var(--sidebar-transition-timing, cubic-bezier(0.4, 0, 0.2, 1)),
                      width var(--sidebar-transition-duration, 0.3s) var(--sidebar-transition-timing, cubic-bezier(0.4, 0, 0.2, 1));
        }

        @media (min-width: 768px) {
          .sticky-action-bar-enterprise {
            left: var(--erp-sidebar-width, 250px);
            width: calc(100% - var(--erp-sidebar-width, 250px));
          }

          body.sidebar-collapsed .sticky-action-bar-enterprise,
          .layout-wrapper.layout-collapsed .sticky-action-bar-enterprise {
            left: var(--erp-sidebar-collapsed-width, 80px);
            width: calc(100% - var(--erp-sidebar-collapsed-width, 80px));
          }
        }

        @media (max-width: 767.98px) {
          .sticky-action-bar-enterprise {
            left: 0 !important;
            width: 100% !important;
            padding: 0.65rem 1rem;
          }

          .sticky-action-content {
            gap: 0.75rem;
          }

          .sticky-student-title {
            font-size: 0.9rem;
          }
        }

        .sticky-action-content {
          max-width: 1400px;
          margin: 0 auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1.5rem;
          flex-wrap: wrap;
        }

        .sticky-action-info {
          display: flex;
          flex-direction: column;
        }

        .sticky-student-title {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          font-size: 1rem;
          color: #0f3a4a;
        }

        .sticky-badge-pill {
          font-size: 0.8rem;
          font-weight: 600;
        }

        .text-success-badge {
          color: #10b981;
          background: rgba(16, 185, 129, 0.1);
          padding: 2px 8px;
          border-radius: 12px;
        }

        .text-warning-badge {
          color: #d97706;
          background: rgba(245, 158, 11, 0.1);
          padding: 2px 8px;
          border-radius: 12px;
        }

        .text-info-badge {
          color: #475569;
          background: #f1f5f9;
          padding: 2px 8px;
          border-radius: 12px;
        }

        .sticky-sub-info {
          font-size: 0.8rem;
          color: #64748b;
        }

        .sticky-action-buttons {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .btn-approve-sticky {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
          color: #ffffff;
          border: none;
          border-radius: 8px;
          padding: 0.55rem 1.25rem;
          font-size: 0.9rem;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          transition: all 0.2s ease;
          box-shadow: 0 2px 8px rgba(16, 185, 129, 0.3);
        }

        .btn-approve-sticky:hover:not(:disabled) {
          background: linear-gradient(135deg, #059669 0%, #047857 100%);
          transform: translateY(-1px);
        }

        .btn-approve-sticky:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          box-shadow: none;
        }

        .btn-reject-sticky {
          background: #fff1f2;
          color: #e11d48;
          border: 1px solid #fecdd3;
          border-radius: 8px;
          padding: 0.55rem 1.25rem;
          font-size: 0.9rem;
          font-weight: 700;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          transition: all 0.2s ease;
        }

        .btn-reject-sticky:hover:not(:disabled) {
          background: #ffe4e6;
        }

        @keyframes slideUp {
          from { transform: translateY(100%); }
          to { transform: translateY(0); }
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        `}
      </style>
    </div>
  );
}