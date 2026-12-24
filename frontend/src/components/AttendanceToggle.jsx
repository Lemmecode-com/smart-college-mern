import { motion } from "framer-motion";
import { FaCheck, FaTimes } from "react-icons/fa";

export default function AttendanceToggle({
  studentId,
  studentName = "",
  status,
  onStatusChange,
  disabled = false
}) {
  const effectiveStatus = status === undefined ? "PRESENT" : status;
  const isPresent = effectiveStatus === "PRESENT";
  const isAbsent = effectiveStatus === "ABSENT";

  const handlePresentClick = () => {
    if (!disabled) {
      onStatusChange(studentId, "PRESENT");
    }
  };

  const handleAbsentClick = () => {
    if (!disabled) {
      onStatusChange(studentId, "ABSENT");
    }
  };

  const handleKeyDown = (e, action) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      action();
    }
  };

  return (
    <div
      className="attendance-toggle"
      style={{
        display: "flex",
        gap: "0.5rem",
        justifyContent: "center",
        alignItems: "center"
      }}
      role="group"
      aria-label={`Attendance status for ${studentName || `student ${studentId}`}`}
    >
      {/* Present Button */}
      <motion.button
        type="button"
        onClick={handlePresentClick}
        onKeyDown={(e) => handleKeyDown(e, handlePresentClick)}
        disabled={disabled}
        aria-pressed={isPresent}
        aria-label={studentName ? `Mark ${studentName} present` : "Mark present"}
        whileHover={{ scale: disabled ? 1 : 1.05 }}
        whileTap={{ scale: disabled ? 1 : 0.95 }}
        style={{
          padding: "0.5rem 1rem",
          border: isPresent ? "2px solid #28a745" : "2px solid #e2e8f0",
          borderRadius: "10px",
          background: isPresent
            ? "linear-gradient(135deg, #28a745 0%, #218838 100%)"
            : "white",
          color: isPresent ? "white" : "#64748b",
          fontWeight: 600,
          fontSize: "0.875rem",
          cursor: disabled ? "not-allowed" : "pointer",
          transition: "all 0.2s ease",
          boxShadow: isPresent ? "0 4px 12px rgba(40, 167, 69, 0.3)" : "none",
          minWidth: "92px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.375rem",
          opacity: disabled ? 0.6 : 1
        }}
        onMouseEnter={(e) => {
          if (!disabled && !isPresent) {
            e.currentTarget.style.borderColor = "#28a745";
            e.currentTarget.style.background = "#f0fdf4";
          }
        }}
        onMouseLeave={(e) => {
          if (!disabled && !isPresent) {
            e.currentTarget.style.borderColor = "#e2e8f0";
            e.currentTarget.style.background = "white";
          }
        }}
      >
        <FaCheck style={{ fontSize: "0.8rem" }} />
        <span>Present</span>
      </motion.button>

      {/* Absent Button */}
      <motion.button
        type="button"
        onClick={handleAbsentClick}
        onKeyDown={(e) => handleKeyDown(e, handleAbsentClick)}
        disabled={disabled}
        aria-pressed={isAbsent}
        aria-label={studentName ? `Mark ${studentName} absent` : "Mark absent"}
        whileHover={{ scale: disabled ? 1 : 1.05 }}
        whileTap={{ scale: disabled ? 1 : 0.95 }}
        style={{
          padding: "0.5rem 1rem",
          border: isAbsent ? "2px solid #dc3545" : "2px solid #e2e8f0",
          borderRadius: "10px",
          background: isAbsent
            ? "linear-gradient(135deg, #dc3545 0%, #c82333 100%)"
            : "white",
          color: isAbsent ? "white" : "#64748b",
          fontWeight: 600,
          fontSize: "0.875rem",
          cursor: disabled ? "not-allowed" : "pointer",
          transition: "all 0.2s ease",
          boxShadow: isAbsent ? "0 4px 12px rgba(220, 53, 69, 0.3)" : "none",
          minWidth: "92px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "0.375rem",
          opacity: disabled ? 0.6 : 1
        }}
        onMouseEnter={(e) => {
          if (!disabled && !isAbsent) {
            e.currentTarget.style.borderColor = "#dc3545";
            e.currentTarget.style.background = "#fef2f2";
          }
        }}
        onMouseLeave={(e) => {
          if (!disabled && !isAbsent) {
            e.currentTarget.style.borderColor = "#e2e8f0";
            e.currentTarget.style.background = "white";
          }
        }}
      >
        <FaTimes style={{ fontSize: "0.8rem" }} />
        <span>Absent</span>
      </motion.button>
    </div>
  );
}
