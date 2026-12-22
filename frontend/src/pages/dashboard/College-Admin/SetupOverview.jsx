import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FaBuilding,
  FaCheckCircle,
  FaChevronRight,
  FaChevronDown,
  FaClock,
  FaCoins,
  FaCopy,
  FaCreditCard,
  FaEnvelope,
  FaExclamationTriangle,
  FaFileAlt,
  FaFileInvoiceDollar,
  FaGraduationCap,
  FaInfoCircle,
  FaRedoAlt,
  FaShareAlt,
  FaUsers,
} from "react-icons/fa";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import { logger } from "../../../utils/logger";

const OVERVIEW_CSS = `
/* Setup overview (shown when college setup is complete).
   Self-contained: tokens fall back to sensible defaults and pick up the
   sidebar theme variables when they exist. */

.setup-overview {
  --so-bg: #f4f7fa;
  --so-surface: #ffffff;
  --so-surface-subtle: #f8fafc;
  --so-text: #0f172a;
  --so-muted: #475569;
  --so-border: #e2e8f0;
  --so-border-strong: #cbd5e1;
  --so-primary: var(--sidebar-bg-gradient-start, #0f3a4a);
  --so-primary-dark: var(--sidebar-bg-gradient-end, #0c2d3a);
  --so-accent: var(--sidebar-accent, #3db5e6);
  --so-accent-strong: #0369a1;
  --so-accent-tint: rgba(61, 181, 230, 0.14);

  --so-success: #15803d;
  --so-success-bg: #dcfce7;
  --so-success-border: #bbf7d0;
  --so-warning: #92400e;
  --so-warning-bg: #fef3c7;
  --so-warning-border: #fde68a;
  --so-danger: #b91c1c;
  --so-danger-bg: #fef2f2;
  --so-danger-border: #fecaca;
  --so-info: #0369a1;
  --so-info-bg: #e0f2fe;
  --so-info-border: #bae6fd;

  --so-radius-card: 16px;
  --so-radius-btn: 10px;
  --so-shadow: 0 12px 32px rgba(12, 45, 58, 0.08), 0 2px 8px rgba(15, 23, 42, 0.04);

  width: 100%;
  min-height: calc(100vh - 64px);
  padding: 16px 16px 28px;
  background: var(--so-bg);
  color: var(--so-text);
  font-family: "Inter", system-ui, sans-serif;
  box-sizing: border-box;
  overflow-x: hidden;
}

.setup-overview *,
.setup-overview *::before,
.setup-overview *::after {
  box-sizing: border-box;
}

.so-card {
  max-width: 960px;
  margin: 0 auto;
  background: var(--so-surface);
  border-radius: var(--so-radius-card);
  box-shadow: var(--so-shadow);
  overflow: hidden;
}

/* Header ------------------------------------------------------------ */

.so-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding: 18px 20px;
  color: #ffffff;
  background: linear-gradient(135deg, var(--so-primary-dark) 0%, var(--so-primary) 100%);
}

.so-header__main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.so-header__title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.25;
}

.so-live {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  border-radius: 9999px;
  font-size: 13px;
  font-weight: 600;
  color: #dcfce7;
  background: rgba(21, 128, 61, 0.25);
  border: 1px solid rgba(134, 239, 172, 0.45);
}

.so-live__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #4ade80;
  animation: so-pulse 2s ease-in-out infinite;
}

@keyframes so-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.45;
  }
}

/* Buttons ----------------------------------------------------------- */

.so-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 18px;
  border-radius: var(--so-radius-btn);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background 200ms ease, border-color 200ms ease, transform 200ms ease;
}

.so-btn--primary {
  color: var(--so-primary-dark);
  background: #ffffff;
  border: 1px solid #ffffff;
}

.so-btn--primary:hover {
  transform: translateY(-1px);
  background: #f1f5f9;
}

.so-btn--ghost {
  color: var(--so-primary-dark);
  background: var(--so-surface);
  border: 1.5px solid var(--so-border-strong);
}

.so-btn--ghost:hover {
  background: var(--so-surface-subtle);
  border-color: var(--so-primary);
}

/* Attention banner -------------------------------------------------- */

.so-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  font-size: 14px;
  font-weight: 600;
  color: var(--so-danger);
  background: var(--so-danger-bg);
  border-bottom: 1px solid var(--so-danger-border);
  border-left: 4px solid var(--so-danger);
}

/* Sections ---------------------------------------------------------- */

.so-section {
  padding: 20px;
  border-bottom: 1px solid var(--so-border);
}

.so-section:last-child {
  border-bottom: none;
}

.so-section__title {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--so-muted);
}

.so-muted {
  margin: 0;
  font-size: 14px;
  color: var(--so-muted);
}

/* Registration link ------------------------------------------------- */

.so-link-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}

.so-link-box__url {
  flex: 1 1 240px;
  min-width: 0;
  padding: 10px 14px;
  border-radius: var(--so-radius-btn);
  background: var(--so-surface-subtle);
  border: 1px solid var(--so-border);
  font-family: "SF Mono", "Fira Code", Consolas, monospace;
  font-size: 13px;
  color: var(--so-text);
  word-break: break-all;
}

.so-link-box__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.so-inline-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 14px;
  color: var(--so-muted);
}

/* Rows -------------------------------------------------------------- */

.so-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.so-row {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 12px 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--so-border);
}

.so-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.so-row__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: var(--so-radius-btn);
  font-size: 16px;
}

.so-row__icon--teal {
  color: var(--so-primary);
  background: var(--so-accent-tint);
}

.so-row__icon--blue {
  color: var(--so-info);
  background: var(--so-info-bg);
}

.so-row__icon--amber {
  color: var(--so-warning);
  background: var(--so-warning-bg);
}

.so-row__icon--green {
  color: var(--so-success);
  background: var(--so-success-bg);
}

.so-row__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.so-row__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--so-text);
}

.so-row__detail {
  font-size: 13px;
  line-height: 1.4;
  color: var(--so-muted);
}

/* Badges ------------------------------------------------------------ */

.so-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 9999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.so-badge--green {
  color: var(--so-success);
  background: var(--so-success-bg);
  border: 1px solid var(--so-success-border);
}

.so-badge--amber {
  color: var(--so-warning);
  background: var(--so-warning-bg);
  border: 1px solid var(--so-warning-border);
}

.so-badge--red {
  color: var(--so-danger);
  background: var(--so-danger-bg);
  border: 1px solid var(--so-danger-border);
}

.so-badge--neutral {
  color: var(--so-info);
  background: var(--so-info-bg);
  border: 1px solid var(--so-info-border);
}

/* Row action link --------------------------------------------------- */

.so-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: var(--so-radius-btn);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--so-accent-strong);
  text-decoration: none;
  background: transparent;
  border: none;
  cursor: pointer;
  transition: background 200ms ease;
}

.so-link:hover {
  background: var(--so-accent-tint);
}

/* Loading skeletons ------------------------------------------------- */

.so-skel {
  display: block;
  border-radius: 6px;
  background: linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%);
  background-size: 200% 100%;
  animation: so-shimmer 1.4s linear infinite;
}

.so-skel--text {
  width: 60%;
  height: 14px;
  margin-top: 4px;
}

.so-skel--box {
  width: 100%;
  height: 44px;
  border-radius: var(--so-radius-btn);
}

@keyframes so-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.so-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Focus ------------------------------------------------------------- */

.so-btn:focus-visible,
.so-link:focus-visible {
  outline: 3px solid var(--so-accent-strong);
  outline-offset: 2px;
}

.so-header .so-btn:focus-visible {
  outline-color: #ffffff;
}

/* Mobile ------------------------------------------------------------ */

@media (max-width: 640px) {
  .setup-overview {
    padding: 12px 12px 24px;
  }

  .so-header {
    flex-direction: column;
    align-items: stretch;
  }

  .so-header .so-btn {
    width: 100%;
  }

  .so-row {
    grid-template-columns: 40px minmax(0, 1fr);
    grid-template-areas:
      "icon text"
      "badge badge"
      "action action";
  }

  .so-row__icon {
    grid-area: icon;
  }

  .so-row__text {
    grid-area: text;
  }

  .so-row .so-badge {
    grid-area: badge;
    justify-self: start;
  }

  .so-row .so-link {
    grid-area: action;
    width: 100%;
    border: 1px solid var(--so-border);
  }

  .so-link-box__actions {
    width: 100%;
  }

  .so-link-box__actions .so-btn {
    flex: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .so-live__dot,
  .so-skel {
    animation: none;
  }

  .so-btn,
  .so-link {
    transition: none;
  }

  .so-disclosure__list {
    transition: none;
  }
}

/* Fee structures disclosure ------------------------------------------ */
.so-disclosure {
  grid-column: 1 / -1;
  padding-top: 8px;
  animation: so-disclosure-slide 200ms ease-out;
}

@keyframes so-disclosure-slide {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.so-disclosure__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--so-radius-btn);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--so-warning);
  background: var(--so-warning-bg);
  border: 1.5px solid var(--so-warning-border);
  cursor: pointer;
  transition: background 200ms ease, border-color 200ms ease, color 200ms ease;
}

.so-disclosure__btn:hover {
  background: var(--so-warning);
  color: #fff;
  border-color: var(--so-warning);
}

.so-disclosure__btn:focus-visible {
  outline: 3px solid var(--so-accent-strong);
  outline-offset: 2px;
}

.so-disclosure__btn .fa-chevron-down {
  transition: transform 200ms ease;
}

.so-disclosure__btn[aria-expanded="true"] .fa-chevron-down {
  transform: rotate(180deg);
}

.so-disclosure__list {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid var(--so-border);
  border-radius: var(--so-radius-btn);
  background: var(--so-surface);
}

.so-disclosure__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--so-border);
}

.so-disclosure__item:last-child {
  border-bottom: none;
}

.so-disclosure__course {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.so-disclosure__name {
  font-size: 14px;
  font-weight: 600;
  color: var(--so-text);
  word-break: break-word;
}

.so-disclosure__code {
  font-size: 12px;
  color: var(--so-muted);
  font-family: "SF Mono", "Fira Code", Consolas, monospace;
}

.so-disclosure__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  min-width: 44px;
  padding: 0 14px;
  border-radius: var(--so-radius-btn);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  color: var(--so-primary-dark);
  background: var(--so-surface);
  border: 1.5px solid var(--so-border-strong);
  text-decoration: none;
  cursor: pointer;
  transition: background 200ms ease, border-color 200ms ease;
  flex-shrink: 0;
}

.so-disclosure__add:hover {
  background: var(--so-surface-subtle);
  border-color: var(--so-primary);
}

.so-disclosure__add:focus-visible {
  outline: 3px solid var(--so-accent-strong);
  outline-offset: 2px;
}

.so-disclosure__note {
  grid-column: 1 / -1;
  margin: 10px 0 0;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--so-muted);
  background: var(--so-surface-subtle);
  border: 1px solid var(--so-border);
  border-radius: var(--so-radius-btn);
}

@media (max-width: 640px) {
  .so-disclosure__list {
    max-height: 220px;
  }

  .so-disclosure__item {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .so-disclosure__add {
    width: 100%;
    justify-content: center;
  }
}
`;

/* ------------------------------------------------------------------ */
/* Helpers (module level so they are stable and testable)              */
/* ------------------------------------------------------------------ */

const idOf = (value) => {
  if (value == null) return "";
  if (typeof value === "object") return String(value._id ?? value.id ?? "");
  return String(value);
};

// One definition of "active" used for counts, coverage and labels.
const isActive = (item) => {
  if (!item) return false;
  if (typeof item.status === "string") return item.status.toUpperCase() === "ACTIVE";
  if (typeof item.isActive === "boolean") return item.isActive;
  return true;
};

const firstString = (...values) =>
  values.find((v) => typeof v === "string" && v.trim()) || "";

// Throws when the response does not contain a list, so the row shows an
// error state instead of silently treating a bad shape as "0 items" (red).
const pickList = (data, keys) => {
  if (Array.isArray(data)) return data;
  for (const holder of [data, data?.data]) {
    if (Array.isArray(holder)) return holder;
    for (const key of keys) {
      if (Array.isArray(holder?.[key])) return holder[key];
    }
  }
  throw new Error("UNEXPECTED_RESPONSE");
};

const formatDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const titleCase = (text) =>
  String(text || "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ */
/* Fetchers (module level -> stable references)                        */
/* Each one normalises its response and throws on an unexpected shape. */
/* ------------------------------------------------------------------ */

const fetchRegistrationUrl = async () => {
  const { data } = await api.get("/college/my-college");
  return firstString(data?.registrationUrl, data?.college?.registrationUrl);
};

const fetchEmail = async () => {
  const { data } = await api.get("/admin/email/config");
  const config = data?.config || {};
  return {
    configured: typeof data?.configured === "boolean" ? data.configured : !!data?.config,
    host: firstString(config.smtp?.host, config.host, config.smtpHost),
    sender: firstString(
      config.senderEmail,
      config.fromEmail,
      config.senderAddress,
      config.sender?.email,
      config.sender?.address
    ),
    verifiedAt: config.lastVerifiedAt || null,
  };
};

const fetchDepartments = async () => {
  const { data } = await api.get("/departments?includeInactive=true");
  return pickList(data, ["departments"]);
};

const fetchCourses = async () => {
  const { data } = await api.get("/courses?includeInactive=true");
  return pickList(data, ["courses"]);
};

const fetchFeeStructures = async () => {
  const { data } = await api.get("/fees/structure");
  return pickList(data, ["fees", "feeStructures", "structures"]);
};

// Endpoint returns only active configs, so every entry counts as active
// unless it is explicitly marked enabled === false.
const fetchGateways = async () => {
  const { data } = await api.get("/admin/payment/gateways");
  const list = pickList(data, ["gateways"]);
  return list.filter((g) => g && g.enabled !== false && g.code).map((g) => String(g.code));
};

const fetchRegistrationFee = async () => {
  const { data } = await api.get("/college/registration-fee-settings");
  if (!data || typeof data !== "object") throw new Error("UNEXPECTED_RESPONSE");
  // Use the raw switch so "enabled but no gateway" is still detected.
  const requested =
    typeof data.enabled === "boolean" ? data.enabled : data.effectiveEnabled === true;
  return {
    requested,
    amount: data.amount ?? data.registrationFeeAmount ?? null,
    currency: data.currency || "INR",
  };
};

const fetchStaff = async () => {
  const { data } = await api.get("/college/staff");
  return pickList(data, ["staff", "data"]);
};

/* ------------------------------------------------------------------ */
/* useRemote: independent loading / error / retry state per request    */
/* ------------------------------------------------------------------ */

function useRemote(fetcher, enabled) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setState((prev) => ({ ...prev, status: "loading", error: null }));
    try {
      const data = await fetcher();
      if (alive.current) setState({ status: "success", data, error: null });
    } catch (err) {
      logger.error("Setup overview request failed:", err?.response?.status, err?.message);
      if (alive.current) {
        setState({
          status: "error",
          data: null,
          error: { statusCode: err?.response?.status || null },
        });
      }
    }
  }, [fetcher]);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  return { ...state, reload: load };
}

/* ------------------------------------------------------------------ */
/* Health model: tone is computed ONLY from requests that succeeded.   */
/* ------------------------------------------------------------------ */

const ready = (r) => r.status === "success";

function baseRow(request) {
  return {
    status: request.status,
    error: request.error,
    retry: request.reload,
    tone: "neutral",
    badge: "",
    detail: "",
  };
}

function buildModel(req, adminId) {
  const model = {};

  // Email
  model.email = baseRow(req.email);
  if (ready(req.email)) {
    const e = req.email.data;
    const where = [e.host, e.sender].filter(Boolean).join(" · ");
    if (!e.configured) {
      Object.assign(model.email, {
        tone: "red",
        badge: "Needs attention",
        detail: "Email is not configured. Admission emails and OTPs cannot be sent.",
      });
    } else if (!e.verifiedAt) {
      Object.assign(model.email, {
        tone: "amber",
        badge: "Not verified",
        detail: [where, "Configured, not verified"].filter(Boolean).join(" · "),
      });
    } else {
      Object.assign(model.email, {
        tone: "green",
        badge: "OK",
        detail: [where, `Verified ${formatDate(e.verifiedAt)}`].filter(Boolean).join(" · "),
      });
    }
  }

  // Departments
  model.departments = baseRow(req.departments);
  if (ready(req.departments)) {
    const active = req.departments.data.filter(isActive).length;
    const inactive = req.departments.data.length - active;
    Object.assign(model.departments, {
      tone: active === 0 ? "red" : "green",
      badge: active === 0 ? "Needs attention" : "OK",
      detail:
        active === 0
          ? "No active departments"
          : `${active} active${inactive ? ` · ${inactive} inactive` : ""}`,
    });
  }

  // Courses
  model.courses = baseRow(req.courses);
  if (ready(req.courses)) {
    const active = req.courses.data.filter(isActive).length;
    const inactive = req.courses.data.length - active;
    Object.assign(model.courses, {
      tone: active === 0 ? "red" : "green",
      badge: active === 0 ? "Needs attention" : "OK",
      detail:
        active === 0
          ? "No active courses"
          : `${active} active${inactive ? ` · ${inactive} inactive` : ""}`,
    });
  }

  // Fee structures (+ coverage when courses also loaded)
  model.fees = baseRow(req.fees);
  if (ready(req.fees)) {
    const fees = req.fees.data;
    const activeCourses = ready(req.courses) ? req.courses.data.filter(isActive) : null;
    const coveredIds = new Set(
      fees.map((f) => idOf(f.course_id ?? f.courseId ?? f.course)).filter(Boolean)
    );
    const uncovered = activeCourses
      ? activeCourses.filter((c) => !coveredIds.has(idOf(c._id ?? c.id)))
      : [];
    const coverage =
      activeCourses && activeCourses.length > 0
        ? `${activeCourses.length - uncovered.length} of ${activeCourses.length} active courses covered`
        : "";

    if (fees.length === 0) {
      Object.assign(model.fees, {
        tone: "red",
        badge: "Needs attention",
        detail: "No fee structures yet",
        uncovered: [],
      });
    } else if (uncovered.length > 0) {
      Object.assign(model.fees, {
        tone: "amber",
        badge: "Partial coverage",
        detail: [plural(fees.length, "structure"), coverage].filter(Boolean).join(" · "),
        uncovered: uncovered.map((c) => ({
          id: idOf(c._id ?? c.id),
          name: c.name,
          code: c.code,
        })),
      });
    } else {
      Object.assign(model.fees, {
        tone: "green",
        badge: "OK",
        detail: [plural(fees.length, "structure"), coverage].filter(Boolean).join(" · "),
        uncovered: [],
      });
    }
  }

  // Payment gateway + registration fee (conflict only if BOTH loaded)
  model.gateway = baseRow(req.gateways);
  model.registrationFee = baseRow(req.registrationFee);

  const activeGateways = ready(req.gateways) ? req.gateways.data : [];
  const feeRequested = ready(req.registrationFee) && req.registrationFee.data.requested;
  const conflict =
    ready(req.gateways) && ready(req.registrationFee) && feeRequested && activeGateways.length === 0;

  if (ready(req.gateways)) {
    if (conflict) {
      Object.assign(model.gateway, {
        tone: "red",
        badge: "Needs attention",
        detail: "Registration fee is on but no gateway is active. Students cannot pay.",
      });
    } else if (activeGateways.length > 0) {
      Object.assign(model.gateway, {
        tone: "green",
        badge: "Active",
        detail: `${activeGateways.map(titleCase).join(", ")} active`,
      });
    } else {
      Object.assign(model.gateway, {
        tone: "neutral",
        badge: "Optional",
        detail: "No gateway configured",
      });
    }
  }

  if (ready(req.registrationFee)) {
    const fee = req.registrationFee.data;
    if (conflict) {
      Object.assign(model.registrationFee, {
        tone: "red",
        badge: "Needs attention",
        detail: "On, but no active payment gateway",
      });
    } else if (fee.requested) {
      const amount = fee.amount != null ? ` · ${fee.amount} ${fee.currency}` : "";
      Object.assign(model.registrationFee, { tone: "green", badge: "On", detail: `On${amount}` });
    } else {
      Object.assign(model.registrationFee, { tone: "neutral", badge: "Off", detail: "Off" });
    }
  }

  // Staff (never red; count only active, track inactive separately)
  model.staff = baseRow(req.staff);
  model.staffCount = 0;
  if (ready(req.staff)) {
    const others = req.staff.data.filter(
      (s) => idOf(s.id ?? s._id ?? s.userId) !== adminId
    );
    const active = others.filter((s) => s.isActive !== false);
    const inactiveCount = others.length - active.length;
    model.staffCount = active.length;
    const byRole = active.reduce((acc, s) => {
      const role = titleCase(s.role || "Staff");
      acc[role] = (acc[role] || 0) + 1;
      return acc;
    }, {});
    const roles = Object.entries(byRole)
      .map(([role, count]) => `${count} ${role}`)
      .join(", ");
    const inactiveSuffix = inactiveCount > 0 ? ` · ${inactiveCount} inactive` : "";
    let detail;
    if (active.length === 0 && inactiveCount === 0) {
      detail = "No staff added yet";
    } else if (active.length === 0) {
      detail = `No active staff · ${inactiveCount} inactive`;
    } else {
      detail = `${plural(active.length, "staff member")} (${roles})${inactiveSuffix}`;
    }
    Object.assign(model.staff, {
      tone: "neutral",
      badge: "Optional",
      detail,
    });
  }

  return model;
}

/* ------------------------------------------------------------------ */
/* Presentational components (module level: no remount per render)     */
/* ------------------------------------------------------------------ */

const TONE_ICON = {
  green: FaCheckCircle,
  amber: FaClock,
  red: FaExclamationTriangle,
  neutral: FaInfoCircle,
};

function StatusBadge({ tone, label }) {
  const Icon = TONE_ICON[tone] || FaInfoCircle;
  return (
    <span className={`so-badge so-badge--${tone}`}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

function errorMessage(error) {
  if (error?.statusCode === 403) return "You don't have access to this information.";
  return "Couldn't load this. Check your connection and try again.";
}

function OverviewRow({ icon, iconTone, title, row, to, actionLabel = "Manage", ariaLabel }) {
  const Icon = icon;
  const [expanded, setExpanded] = useState(false);
  const hasUncovered = Array.isArray(row.uncovered) && row.uncovered.length > 0;
  if (row.status === "loading") {
    return (
      <li className="so-row" aria-busy="true">
        <div className={`so-row__icon so-row__icon--${iconTone}`}>
          <Icon aria-hidden="true" />
        </div>
        <div className="so-row__text">
          <strong className="so-row__title">{title}</strong>
          <span className="so-skel so-skel--text" />
          <span className="so-sr-only">Loading {title}</span>
        </div>
      </li>
    );
  }

  if (row.status === "error") {
    return (
      <li className="so-row so-row--error">
        <div className={`so-row__icon so-row__icon--${iconTone}`}>
          <Icon aria-hidden="true" />
        </div>
        <div className="so-row__text">
          <strong className="so-row__title">{title}</strong>
          <span className="so-row__detail">{errorMessage(row.error)}</span>
        </div>
        {row.error?.statusCode !== 403 && (
          <button type="button" className="so-link so-link--button" onClick={row.retry}>
            <FaRedoAlt aria-hidden="true" />
            Retry
          </button>
        )}
      </li>
    );
  }

  return (
    <>
      <li className="so-row">
        <div className={`so-row__icon so-row__icon--${iconTone}`}>
          <Icon aria-hidden="true" />
        </div>
        <div className="so-row__text">
          <strong className="so-row__title">{title}</strong>
          <span className="so-row__detail">{row.detail}</span>
        </div>
        <StatusBadge tone={row.tone} label={row.badge} />
        <Link to={to} className="so-link" aria-label={ariaLabel ?? `${actionLabel} ${title}`}>
          {actionLabel}
          <FaChevronRight aria-hidden="true" />
        </Link>
      </li>
      {hasUncovered && (
        <li className="so-disclosure" role="region" aria-label={`${row.uncovered.length} courses need a fee structure`}>
          <button
            type="button"
            className="so-disclosure__btn"
            aria-expanded={expanded}
            aria-controls={`uncovered-courses-${title.replace(/\s+/g, '-').toLowerCase()}`}
            onClick={() => setExpanded(!expanded)}
          >
            {row.uncovered.length} course{row.uncovered.length === 1 ? "" : "s"} need a fee structure
            <FaChevronDown aria-hidden="true" className="fa-chevron-down" />
          </button>
          <ul
            id={`uncovered-courses-${title.replace(/\s+/g, '-').toLowerCase()}`}
            className="so-disclosure__list"
            role="list"
            hidden={!expanded}
          >
            {row.uncovered.map((course) => (
              <li key={course.id} className="so-disclosure__item">
                <div className="so-disclosure__course">
                  <span className="so-disclosure__name">{course.name}</span>
                  <span className="so-disclosure__code">{course.code}</span>
                </div>
                <Link
                  to="/fees/create"
                  className="so-disclosure__add"
                  aria-label={`Add fee for ${course.name}`}
                >
                  Add fee
                  <FaChevronRight aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          <p className="so-disclosure__note">
            Students applying to these courses cannot be approved until a fee structure exists.
            Coverage is checked per course; approval also matches category and academic year.
          </p>
        </li>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function SetupOverview() {
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const isAdmin = user?.role === "COLLEGE_ADMIN";
  const adminId = idOf(user?.id ?? user?._id);

  useEffect(() => {
    if (!user) navigate("/login");
    else if (!isAdmin) navigate("/dashboard");
  }, [user, isAdmin, navigate]);

  const link = useRemote(fetchRegistrationUrl, isAdmin);
  const email = useRemote(fetchEmail, isAdmin);
  const departments = useRemote(fetchDepartments, isAdmin);
  const courses = useRemote(fetchCourses, isAdmin);
  const fees = useRemote(fetchFeeStructures, isAdmin);
  const gateways = useRemote(fetchGateways, isAdmin);
  const registrationFee = useRemote(fetchRegistrationFee, isAdmin);
  const staff = useRemote(fetchStaff, isAdmin);

  const model = useMemo(
    () => buildModel({ email, departments, courses, fees, gateways, registrationFee, staff }, adminId),
    [email, departments, courses, fees, gateways, registrationFee, staff, adminId]
  );

  const attention = useMemo(() => {
    const labels = [
      ["email", "Email"],
      ["departments", "Departments"],
      ["courses", "Courses"],
      ["fees", "Fee structures"],
      ["gateway", "Payment gateway"],
      ["registrationFee", "Registration fee"],
    ];
    return labels
      .filter(([key]) => model[key].status === "success" && model[key].tone === "red")
      .map(([, label]) => label);
  }, [model]);

  const headerStatus = useMemo(() => {
    const gatewayBlocked =
      model.gateway.status === "success" &&
      model.gateway.tone === "red" &&
      model.registrationFee.status === "success" &&
      model.registrationFee.tone === "red";
    if (gatewayBlocked) return "Paid registrations are blocked";
    if (attention.length > 0) return "Registrations open, attention needed";
    return "Registrations are open";
  }, [model, attention]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link.data);
      toast.success("Registration link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };

  const shareLink = async () => {
    try {
      await navigator.share({
        title: "Student registration",
        text: "Register for admission",
        url: link.data,
      });
    } catch {
      // Cancelled by the user or unsupported: nothing to do.
    }
  };

  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  if (!isAdmin) return null;

  return (
    <div className="setup-overview">
      <style>{OVERVIEW_CSS}</style>
      <div className="so-card">
        <header className="so-header">
          <div className="so-header__main">
            <h1 className="so-header__title">College setup</h1>
            <span className="so-live">
              <span className="so-live__dot" aria-hidden="true" />
              {headerStatus}
            </span>
          </div>
          <button type="button" className="so-btn so-btn--primary" onClick={() => navigate("/dashboard")}>
            Go to Dashboard
            <FaChevronRight aria-hidden="true" />
          </button>
        </header>

        {attention.length > 0 && (
          <div className="so-banner" role="alert">
            <FaExclamationTriangle aria-hidden="true" />
            <span>Attention needed: {attention.join(", ")}</span>
          </div>
        )}

        <section className="so-section so-link-card" aria-labelledby="so-link-heading">
          <h2 id="so-link-heading" className="so-section__title">
            Student registration link
          </h2>
          {link.status === "loading" && <span className="so-skel so-skel--box" aria-busy="true" />}
          {link.status === "error" && (
            <div className="so-inline-error">
              <span>{errorMessage(link.error)}</span>
              {link.error?.statusCode !== 403 && (
                <button type="button" className="so-btn so-btn--ghost" onClick={link.reload}>
                  <FaRedoAlt aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}
          {link.status === "success" && !link.data && (
            <p className="so-muted">The registration link is not available yet.</p>
          )}
          {link.status === "success" && link.data && (
            <div className="so-link-box">
              <code className="so-link-box__url">{link.data}</code>
              <div className="so-link-box__actions">
                <button type="button" className="so-btn so-btn--ghost" onClick={copyLink}>
                  <FaCopy aria-hidden="true" />
                  Copy
                </button>
                {canShare && (
                  <button type="button" className="so-btn so-btn--ghost" onClick={shareLink}>
                    <FaShareAlt aria-hidden="true" />
                    Share
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="so-section" aria-labelledby="so-required-heading">
          <h2 id="so-required-heading" className="so-section__title">
            Required
          </h2>
          <ul className="so-list">
            <OverviewRow
              icon={FaEnvelope}
              iconTone="blue"
              title="Email (SMTP)"
              row={model.email}
              to="/system-settings/email-configuration"
            />
            <OverviewRow
              icon={FaBuilding}
              iconTone="teal"
              title="Departments"
              row={model.departments}
              to="/departments"
            />
            <OverviewRow
              icon={FaGraduationCap}
              iconTone="blue"
              title="Courses"
              row={model.courses}
              to="/courses"
            />
            <OverviewRow
              icon={FaFileInvoiceDollar}
              iconTone="amber"
              title="Fee structures"
              row={model.fees}
              to="/fees/list"
            />
          </ul>
        </section>

        <section className="so-section" aria-labelledby="so-recommended-heading">
          <h2 id="so-recommended-heading" className="so-section__title">
            Recommended
          </h2>
          <ul className="so-list">
            <OverviewRow
              icon={FaCreditCard}
              iconTone="green"
              title="Payment gateway"
              row={model.gateway}
              to="/system-settings/fees"
            />
            <OverviewRow
              icon={FaCoins}
              iconTone="amber"
              title="Registration fee"
              row={model.registrationFee}
              to="/system-settings/fees"
            />
            <OverviewRow
              icon={FaFileAlt}
              iconTone="blue"
              title="Document settings"
              row={{
                status: "success",
                tone: "neutral",
                badge: "Review",
                detail: "Review required and optional documents for student registration",
              }}
              to="/college/document-settings"
              actionLabel="Review"
            />
            <OverviewRow
              icon={FaUsers}
              iconTone="teal"
              title="Staff"
              row={model.staff}
              to="/college/staff"
              actionLabel={model.staff.status === "success" && model.staffCount === 0 ? "Add staff" : "Manage"}
              ariaLabel={model.staff.status === "success" && model.staffCount === 0 ? "Add staff" : "Manage Staff"}

            />
          </ul>
        </section>
      </div>
    </div>
  );
}