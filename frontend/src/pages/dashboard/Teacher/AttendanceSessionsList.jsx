import React, { useContext, useEffect, useState } from "react";
import api from "../../../api/axios";
import { AuthContext } from "../../../auth/AuthContext";
import CreateSessionModal from "./CreateSessionModal";
import { useNavigate } from "react-router-dom";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import ActionIconButton from "../../../components/common/ActionIconButton";
import {
  FaClipboardList,
  FaCheckCircle,
  FaTimesCircle,
  FaEye,
  FaCalendarAlt,
  FaChalkboardTeacher,
  FaUsers,
  FaSyncAlt,
  FaPlus,
  FaInfoCircle,
  FaQrcode,
  FaClock,
  FaSearch,
  FaTimes,
} from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";

// Brand Color Palette
const BRAND_COLORS = {
  primary: { main: '#1a4b6d', gradient: 'linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%)' },
  success: { main: '#28a745', gradient: 'linear-gradient(135deg, #28a745 0%, #218838 100%)' },
  info: { main: '#17a2b8', gradient: 'linear-gradient(135deg, #17a2b8 0%, #138496 100%)' },
  warning: { main: '#ffc107', gradient: 'linear-gradient(135deg, #ffc107 0%, #e0a800 100%)' },
  danger: { main: '#dc3545', gradient: 'linear-gradient(135deg, #dc3545 0%, #c82333 100%)' },
  secondary: { main: '#6c757d', gradient: 'linear-gradient(135deg, #6c757d 0%, #545b62 100%)' }
};

// Animation Variants
const fadeInVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: (i) => ({
    opacity: 1,
    y: 0,
    transition: { delay: i * 0.05, duration: 0.6, ease: "easeOut" }
  })
};

const ITEMS_PER_PAGE = 10;
const SESSIONS_FETCH_LIMIT = 500;

export default function AttendanceSessionsList() {
  const [sessions, setSessions] = useState([]);
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const navigate = useNavigate();
  const authContext = useContext(AuthContext);
  const isHOD = authContext?.user?.role === "HOD";
  const dashboardPath = isHOD ? "/hod/dashboard" : "/teacher/dashboard";
  const sessionsLabel = isHOD ? "Department Sessions" : "My Sessions";

  const fetchSessions = async () => {
    try {
      setLoading(true);
      const res = await api.get("/attendance/sessions", { params: { limit: SESSIONS_FETCH_LIMIT } });
      setSessions(res.data || []);
    } catch (err) {
      setError("Failed to load attendance sessions. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // ✅ Fetch today's slots for modal dropdown
  const fetchSlots = async () => {
    try {
      const res = await api.get("/attendance/today-slots");
      const slotsData = res.data?.slots || (Array.isArray(res.data) ? res.data : []);
      setSlots(slotsData);
    } catch (err) {
      console.error("Failed to load today's slots:", err);
      setSlots([]);
    }
  };

  useEffect(() => {
    fetchSessions();
    fetchSlots();  // ✅ Fetch slots for modal
  }, []);

  // Calculate stats
  const totalSessions = sessions.length;
  const openSessions = sessions.filter(s => s.status === "OPEN").length;
  const closedSessions = sessions.filter(s => s.status === "CLOSED").length;
  const totalStudents = sessions.reduce((sum, s) => sum + (s.totalStudents || 0), 0);

  const filteredSessions = sessions.filter((s) => {
    const term = searchTerm.trim().toLowerCase();
    if (term) {
      const subjectName = (s.subject?.name || s.slotSnapshot?.subject_name || s.subject_id?.name || "").toLowerCase();
      const teacherName = (s.slotSnapshot?.teacher_name || s.teacher_id?.name || "").toLowerCase();
      if (!subjectName.includes(term) && !teacherName.includes(term)) return false;
    }
    if (statusFilter !== "ALL" && s.status !== statusFilter) return false;
    const lectureTime = new Date(s.lectureDate).getTime();
    if (fromDate && lectureTime < new Date(`${fromDate}T00:00:00`).getTime()) return false;
    if (toDate && lectureTime > new Date(`${toDate}T23:59:59.999`).getTime()) return false;
    return true;
  });

  const hasActiveFilters = Boolean(searchTerm.trim() || statusFilter !== "ALL" || fromDate || toDate);

  const handleClearFilters = () => {
    setSearchTerm("");
    setStatusFilter("ALL");
    setFromDate("");
    setToDate("");
  };

  const totalPages = Math.ceil(filteredSessions.length / ITEMS_PER_PAGE);
  const paginatedSessions = filteredSessions.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  useEffect(() => {
    if (currentPage > 1 && currentPage > totalPages) {
      setCurrentPage(Math.max(1, totalPages));
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, fromDate, toDate]);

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
            text="Loading Attendance Sessions..."
          />
        </div>
      </div>
    );
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="erp-page erp-viewport-min-100"
        style={{
          background: 'linear-gradient(135deg, #f8fafc 0%, #e0f2fe 100%)',
          paddingTop: '0.5rem',
          paddingBottom: '2rem',
          paddingLeft: '1rem',
          paddingRight: '1rem'
        }}
      >
        <div className="teacher-attendance-sessions" style={{ maxWidth: '100%', margin: '0 auto' }}>
          <style>{`
            .teacher-attendance-sessions .attendance-stats-grid {
              display: grid;
              grid-template-columns: repeat(4, minmax(0, 1fr));
              gap: 1rem;
            }
            .teacher-attendance-sessions .sessions-table-wrap {
              width: 100%;
              overflow-x: auto;
              -webkit-overflow-scrolling: touch;
            }
            .teacher-attendance-sessions .sessions-table-wrap th,
            .teacher-attendance-sessions .sessions-table-wrap td {
              white-space: nowrap;
            }
            .teacher-attendance-sessions .sessions-table-wrap td:nth-child(3) {
              white-space: normal;
              min-width: 260px;
            }
            .teacher-attendance-sessions .sessions-header-actions {
              display: flex;
              flex-wrap: wrap;
              gap: 0.65rem;
            }
            .teacher-attendance-sessions .sessions-header-actions button {
              min-height: 42px;
              padding: 0 15px;
              border: 1px solid rgba(255,255,255,.35);
              border-radius: 10px;
              background: rgba(255,255,255,.12);
              color: white;
              display: inline-flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
              font-size: .9rem;
              font-weight: 600;
              cursor: pointer;
              transition: background .2s ease, transform .2s ease;
            }
            .teacher-attendance-sessions .sessions-header-actions button:first-child {
              background: white;
              color: #0f3a4a;
            }
            .teacher-attendance-sessions .sessions-header-actions button:hover {
              transform: translateY(-1px);
              background: rgba(255,255,255,.22);
            }
            .teacher-attendance-sessions .sessions-header-actions button:first-child:hover {
              background: #f1f5f9;
            }
            .teacher-attendance-sessions .sessions-filter-bar { padding: 0.9rem 1.25rem; border-bottom: 1px solid #e2e8f0; background: #fbfcfd; }
            .teacher-attendance-sessions .sessions-filter-row { display: grid; grid-template-columns: minmax(220px, 2fr) repeat(3, minmax(140px, 1fr)) auto; gap: 0.65rem; align-items: end; }
            .teacher-attendance-sessions .sessions-filter-field label { display: block; font-size: 0.72rem; font-weight: 600; color: #526579; margin-bottom: 4px; }
            .teacher-attendance-sessions .sessions-filter-field input,
            .teacher-attendance-sessions .sessions-filter-field select { width: 100%; box-sizing: border-box; min-height: 38px; padding: 0.45rem 0.7rem; border: 1px solid #dce6eb; border-radius: 9px; font-size: 0.85rem; color: #1e293b; background: #fff; }
            .teacher-attendance-sessions .sessions-filter-field input:focus,
            .teacher-attendance-sessions .sessions-filter-field select:focus { outline: none; border-color: #4a91a6; box-shadow: 0 0 0 3px rgba(23, 99, 123, 0.11); }
            .teacher-attendance-sessions .sessions-filter-input-wrap { position: relative; }
            .teacher-attendance-sessions .sessions-filter-input-wrap svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: #718493; font-size: 0.8rem; pointer-events: none; }
            .teacher-attendance-sessions .sessions-filter-input-wrap input { padding-left: 2rem; }
            .teacher-attendance-sessions .sessions-filter-clear { min-height: 38px; padding: 0 14px; border: 1px solid #cbd5e1; border-radius: 9px; background: #fff; color: #334155; font-size: 0.82rem; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
            .teacher-attendance-sessions .sessions-filter-clear:disabled { opacity: 0.5; cursor: not-allowed; }
            .teacher-attendance-sessions .sessions-filter-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 0.7rem; font-size: 0.78rem; color: #526579; }
            .teacher-attendance-sessions .sessions-chip { display: inline-flex; align-items: center; gap: 6px; background: #e7f4f8; color: #14566b; border-radius: 12px; padding: 2px 4px 2px 10px; font-weight: 600; }
            .teacher-attendance-sessions .sessions-chip button { border: none; background: transparent; color: #14566b; cursor: pointer; display: inline-flex; padding: 2px; font-size: 0.7rem; }
            .teacher-attendance-sessions .sessions-results-line { padding: 0.7rem 1.25rem; border-top: 1px solid #e2e8f0; font-size: 0.8rem; color: #526579; }
            @media (max-width: 900px) {
              .teacher-attendance-sessions .attendance-stats-grid {
                grid-template-columns: repeat(2, minmax(0, 1fr));
              }
              .teacher-attendance-sessions .sessions-filter-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
              .teacher-attendance-sessions .sessions-filter-search { grid-column: 1 / -1; }
            }
            @media (max-width: 520px) {
              .teacher-attendance-sessions .attendance-stats-grid {
                gap: .65rem;
              }
              .teacher-attendance-sessions .sessions-filter-row { grid-template-columns: 1fr; }
            }
          `}</style>
          {/* ================= BREADCRUMB ================= */}
          <Breadcrumb
            items={[
              { label: "Dashboard", path: dashboardPath },
              { label: sessionsLabel },
            ]}
          />

          <PageHeader
            icon={FaClipboardList}
            title={isHOD ? "Department Attendance Sessions" : "Attendance Sessions"}
            subtitle={
              isHOD
                ? "Manage and monitor all attendance sessions in your department"
                : "Manage and monitor all your attendance sessions"
            }
            actions={
              <div className="sessions-header-actions">
                <button
                  type="button"
                  onClick={() => {
                    fetchSlots();
                    setShowModal(true);
                  }}
                >
                  <FaPlus /> Create Session
                </button>
                <button type="button" onClick={fetchSessions}>
                  <FaSyncAlt /> Refresh
                </button>
              </div>
            }
          />

          <section aria-label="Attendance session summary" style={{ marginBottom: '1.25rem' }}>
            <div className="attendance-stats-grid">
              <StatItem icon={<FaClipboardList />} label="Total Sessions" value={totalSessions} color={BRAND_COLORS.primary.main} />
              <StatItem icon={<FaCheckCircle />} label="Open Sessions" value={openSessions} color={BRAND_COLORS.success.main} />
              <StatItem icon={<FaTimesCircle />} label="Closed Sessions" value={closedSessions} color={BRAND_COLORS.secondary.main} />
              <StatItem icon={<FaUsers />} label="Total Students" value={totalStudents} color={BRAND_COLORS.info.main} />
            </div>
          </section>


          {/* ================= ERROR STATE ================= */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              style={{
                marginBottom: '1.5rem',
                padding: '1rem',
                borderRadius: '12px',
                backgroundColor: `${BRAND_COLORS.danger.main}0a`,
                border: `1px solid ${BRAND_COLORS.danger.main}`,
                color: BRAND_COLORS.danger.main,
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem'
              }}
            >
              <FaTimesCircle size={20} />
              <span>{error}</span>
            </motion.div>
          )}

          {/* ================= SESSIONS TABLE ================= */}
          <motion.div
            variants={fadeInVariants}
            custom={0}
            initial="hidden"
            animate="visible"
            style={{
              backgroundColor: 'white',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              boxShadow: '0 4px 16px rgba(15, 58, 74, 0.06)',
              overflow: 'hidden'
            }}
          >
            <div style={{
              padding: '1.1rem 1.25rem',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div>
                <h2 style={{
                  margin: 0,
                  fontSize: '1.15rem',
                  fontWeight: 650,
                  color: '#173b50',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem'
                }}>
                  <FaClipboardList style={{ color: BRAND_COLORS.primary.main }} />
                  Session List
                </h2>
                <p style={{ margin: '0.3rem 0 0', fontSize: '0.8rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <FaInfoCircle aria-hidden="true" style={{ color: BRAND_COLORS.primary.main }} />
                  Click the eye icon to view and manage attendance
                </p>
              </div>
              <div style={{ 
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                backgroundColor: '#fff8e8',
                color: '#8a5a10',
                padding: '0.4rem 0.7rem',
                border: '1px solid #f3dfb2',
                borderRadius: '8px',
                fontSize: '0.8rem',
                fontWeight: 500
              }}>
                <FaInfoCircle aria-hidden="true" />
                Open sessions require attendance marking
              </div>
            </div>

            <div className="sessions-filter-bar">
              <div className="sessions-filter-row">
                <div className="sessions-filter-field sessions-filter-search">
                  <label htmlFor="sessions-search">Search</label>
                  <div className="sessions-filter-input-wrap">
                    <FaSearch aria-hidden="true" />
                    <input
                      id="sessions-search"
                      type="text"
                      placeholder="Subject or teacher..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>
                </div>
                <div className="sessions-filter-field">
                  <label htmlFor="sessions-status">Status</label>
                  <select id="sessions-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="ALL">All status</option>
                    <option value="OPEN">Open</option>
                    <option value="CLOSED">Closed</option>
                  </select>
                </div>
                <div className="sessions-filter-field">
                  <label htmlFor="sessions-from">From date</label>
                  <input id="sessions-from" type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} />
                </div>
                <div className="sessions-filter-field">
                  <label htmlFor="sessions-to">To date</label>
                  <input id="sessions-to" type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} />
                </div>
                <button type="button" className="sessions-filter-clear" onClick={handleClearFilters} disabled={!hasActiveFilters}>
                  <FaTimes /> Clear
                </button>
              </div>
              {hasActiveFilters && (
                <div className="sessions-filter-chips">
                  <span>Active filters:</span>
                  {searchTerm.trim() && (
                    <span className="sessions-chip">Search: "{searchTerm.trim()}"
                      <button type="button" aria-label="Remove search filter" onClick={() => setSearchTerm("")}><FaTimes /></button>
                    </span>
                  )}
                  {statusFilter !== "ALL" && (
                    <span className="sessions-chip">Status: {statusFilter === "OPEN" ? "Open" : "Closed"}
                      <button type="button" aria-label="Remove status filter" onClick={() => setStatusFilter("ALL")}><FaTimes /></button>
                    </span>
                  )}
                  {fromDate && (
                    <span className="sessions-chip">From: {fromDate}
                      <button type="button" aria-label="Remove from date" onClick={() => setFromDate("")}><FaTimes /></button>
                    </span>
                  )}
                  {toDate && (
                    <span className="sessions-chip">To: {toDate}
                      <button type="button" aria-label="Remove to date" onClick={() => setToDate("")}><FaTimes /></button>
                    </span>
                  )}
                </div>
              )}
            </div>
            
            <div className="sessions-table-wrap">
              <table style={{
                width: '100%',
                borderCollapse: 'collapse',
                minWidth: '760px'
              }}>
                <thead>
                  <tr style={{ backgroundColor: '#f5f8fa', borderBottom: '1px solid #dfe7ed' }}>
                    <th style={headerCellStyle}>Date</th>
                    <th style={headerCellStyle}>Lecture No.</th>
                    <th style={headerCellStyle}>Subject</th>
                    <th style={headerCellStyle}>Status</th>
                    <th style={headerCellStyle}>Students</th>
                    <th style={headerCellStyle}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSessions.length > 0 ? (
                    paginatedSessions.map((session, idx) => (
                      <SessionRow 
                        key={session._id} 
                        session={session} 
                        delay={idx * 0.05}
                        onView={() => navigate(`/attendance/session/${session._id}`)}
                      />
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" style={{ padding: '2.5rem 1rem', textAlign: 'center', color: '#64748b' }}>
                        <div style={{ fontSize: '2.5rem', marginBottom: '0.75rem', opacity: 0.35 }}>
                          <FaClipboardList />
                        </div>
                        <h3 style={{ margin: '0 0 0.4rem', fontWeight: 600, color: '#1e293b', fontSize: '1rem' }}>
                          {sessions.length === 0 ? "No Attendance Sessions Found" : "No Sessions Match Your Filters"}
                        </h3>
                        <p style={{ margin: 0, color: '#64748b' }}>
                          {sessions.length === 0 ? "Create your first session to start tracking attendance" : "Try changing or clearing the filters."}
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {sessions.length > 0 && (
              <div className="sessions-results-line">
                Showing {paginatedSessions.length} of {filteredSessions.length} sessions
                {hasActiveFilters && ` (filtered from ${sessions.length})`}
              </div>
            )}
          </motion.div>

          {filteredSessions.length > 0 && totalPages > 1 && (
            <div style={{ marginTop: "16px", marginBottom: "8px" }}>
              <Pagination
                page={currentPage}
                totalPages={totalPages}
                setPage={setCurrentPage}
              />
            </div>
          )}

          {/* ================= MODAL ================= */}
          {showModal && (
            <CreateSessionModal
              slots={slots}
              onClose={() => setShowModal(false)}
              onSuccess={() => {
                fetchSessions();
                fetchSlots();
                setShowModal(false);
              }}
            />
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/* ================= STAT ITEM ================= */
function StatItem({ icon, label, value, color }) {
  return (
    <div style={{
      minWidth: 0,
      minHeight: '88px',
      display: 'flex',
      alignItems: 'center',
      gap: '0.8rem',
      padding: '0.9rem 1rem',
      background: '#fff',
      border: '1px solid #e2e8f0',
      borderRadius: '12px',
      boxShadow: '0 2px 8px rgba(15, 58, 74, 0.045)',
    }}>
      <div style={{
        width: '42px',
        height: '42px',
        borderRadius: '10px',
        backgroundColor: `${color}15`,
        color: color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '1.15rem',
        flexShrink: 0
      }}>
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 500, lineHeight: 1.3 }}>{label}</div>
        <div style={{ fontSize: '1.45rem', fontWeight: 700, color: '#173b50', lineHeight: 1.2 }}>{value}</div>
      </div>
    </div>
  );
}

/* ================= SESSION ROW ================= */
function SessionRow({ session, delay, onView }) {
  const getStatusColor = (status) => {
    switch (status) {
      case "OPEN":
        return BRAND_COLORS.success.main;
      case "CLOSED":
        return BRAND_COLORS.secondary.main;
      default:
        return BRAND_COLORS.warning.main;
    }
  };

  const statusColor = getStatusColor(session.status);
  const isToday = new Date(session.lectureDate).toDateString() === new Date().toDateString();
  const slot = session.slotSnapshot || {};
  const schedule = [slot.day, slot.startTime && slot.endTime ? `${slot.startTime} - ${slot.endTime}` : null, slot.room ? `Room ${slot.room}` : null]
    .filter(Boolean);

  return (
    <motion.tr
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: delay, duration: 0.5 }}
      whileHover={{ backgroundColor: '#f8fafc' }}
      style={{
        borderBottom: '1px solid #e2e8f0',
        transition: 'background-color 0.15s ease',
        backgroundColor: isToday ? '#dbeafe' : 'white'
      }}
    >
      <td style={{ ...cellStyle, fontWeight: isToday ? 650 : 500, color: isToday ? BRAND_COLORS.primary.main : '#1e293b' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FaCalendarAlt size={14} style={{ color: BRAND_COLORS.primary.main, flexShrink: 0 }} />
          {new Date(session.lectureDate).toLocaleDateString("en-IN", {
            weekday: "short",
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}
          {isToday && (
            <span style={{ 
              backgroundColor: `${BRAND_COLORS.success.main}15`,
              color: BRAND_COLORS.success.main,
              padding: '0.125rem 0.5rem',
              borderRadius: '20px',
              fontSize: '0.75rem',
              fontWeight: 600,
              marginLeft: '0.25rem'
            }}>
              Today
            </span>
          )}
        </div>
      </td>
      <td style={cellStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <FaChalkboardTeacher size={15} style={{ color: BRAND_COLORS.info.main }} />
          Lecture {session.lectureNumber}
        </div>
      </td>
      <td style={cellStyle}>
        <div style={{ fontWeight: 600, color: '#1e293b' }}>
          {session.subject?.name || session.slotSnapshot?.subject_name || session.subject_id?.name || 'N/A'}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: '#64748b', marginTop: '0.3rem' }}>
          <FaChalkboardTeacher size={12} aria-hidden="true" />
          {session.slotSnapshot?.teacher_name || session.teacher_id?.name || 'N/A'}
        </div>
        {schedule.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: '#8493a3', marginTop: '0.25rem' }}>
            <FaClock size={11} aria-hidden="true" />
            {schedule.join(' · ')}
          </div>
        )}
      </td>
      <td style={cellStyle}>
        <motion.span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.375rem',
            padding: '0.3rem 0.65rem',
            borderRadius: '999px',
            backgroundColor: `${statusColor}15`,
            color: statusColor,
            fontSize: '0.78rem',
            fontWeight: 600,
            border: `1px solid ${statusColor}30`
          }}
        >
          {session.status === "OPEN" && <FaQrcode size={12} />}
          {session.status === "CLOSED" && <FaCheckCircle size={12} />}
          {session.status}
        </motion.span>
      </td>
      <td style={cellStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <FaUsers size={14} style={{ color: BRAND_COLORS.info.main }} />
          <span style={{ fontWeight: 600 }}>{session.totalStudents || 0}</span>
        </div>
        {session.presentCount !== undefined && (
          <div style={{ color: BRAND_COLORS.success.main, fontSize: '0.75rem', marginTop: '0.2rem' }}>
            {session.presentCount} present
          </div>
        )}
      </td>
      <td style={cellStyle}>
        <ActionIconButton
          icon={FaEye}
          ariaLabel="View attendance session"
          tooltip="View attendance session"
          onClick={onView}
          style={{
            width: '36px',
            height: '36px',
            padding: 0,
            borderRadius: '10px',
            backgroundColor: BRAND_COLORS.primary.main,
            color: 'white',
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            flexShrink: 0,
            boxShadow: '0 2px 8px rgba(26, 75, 109, 0.3)'
          }}
        />
      </td>
    </motion.tr>
  );
}

/* ================= STYLES ================= */
const headerCellStyle = {
  padding: '0.8rem 1rem',
  textAlign: 'left',
  fontWeight: 650,
  color: '#526579',
  fontSize: '0.72rem',
  textTransform: 'uppercase',
  letterSpacing: '0.045em',
  backgroundColor: '#f5f8fa'
};

const cellStyle = {
  padding: '0.85rem 1rem',
  fontSize: '0.85rem',
  color: '#1e293b',
  borderBottom: '1px solid #e2e8f0',
  verticalAlign: 'middle',
};