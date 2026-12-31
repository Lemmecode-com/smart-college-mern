import { useMemo, useState } from "react";
import {
  FaBook,
  FaCheckCircle,
  FaExclamationTriangle,
  FaTimesCircle,
  FaSearch,
  FaTrash,
  FaLock,
} from "react-icons/fa";
import {
  conflictingSubjectKeys,
  dateKey,
  toMinutes,
} from "../utils/examScheduleOverlap";
import { formatConfiguredSubjectType } from "../utils/examTimetable.util";

const STATUS = {
  SCHEDULED: "SCHEDULED",
  MISSING_DATE: "MISSING_DATE",
  MISSING_TIME: "MISSING_TIME",
  INVALID_RANGE: "INVALID_RANGE",
};

const toDateInputValue = (value) => dateKey(value) || "";

const computeRowStatus = (entry) => {
  if (!entry) return;
  const hasDate = Boolean(entry.examDate);
  const hasStart = Boolean(entry.startTime);
  const hasEnd = Boolean(entry.endTime);

  if (!hasDate) return STATUS.MISSING_DATE;
  if (!hasStart || !hasEnd) return STATUS.MISSING_TIME;

  const startMin = toMinutes(entry.startTime);
  const endMin = toMinutes(entry.endTime);
  if (startMin === null || endMin === null) return STATUS.MISSING_TIME;
  if (startMin >= endMin) return STATUS.INVALID_RANGE;

  return STATUS.SCHEDULED;
};

const STATUS_META = {
  [STATUS.SCHEDULED]: {
    label: "Scheduled",
    icon: FaCheckCircle,
    className: "success",
  },
  [STATUS.MISSING_DATE]: {
    label: "Missing date",
    title: "Add an exam date",
    icon: FaExclamationTriangle,
    className: "warning",
  },
  [STATUS.MISSING_TIME]: {
    label: "Missing time",
    title: "Add the missing start or end time",
    icon: FaExclamationTriangle,
    className: "warning",
  },
  [STATUS.INVALID_RANGE]: {
    label: "Invalid range",
    title: "Start time must be earlier than end time",
    icon: FaTimesCircle,
    className: "danger",
  },
};

const SESSION_LABEL = {
  FORENOON: "Morning",
  AFTERNOON: "Afternoon",
};

const getSessionFromStartTime = (startTime) => {
  if (!startTime) return "";
  const [hours] = startTime.split(":").map(Number);
  if (Number.isNaN(hours)) return "";
  return hours < 12 ? "FORENOON" : "AFTERNOON";
};

const sessionLabel = (startTime) => {
  const session = getSessionFromStartTime(startTime);
  return session ? SESSION_LABEL[session] : "";
};

function ExamTimetableTable({
  rows,
  readOnly,
  onRowChange,
  onRemoveRow,
  getRowLock,
  validationErrors,
  statusAnnouncement,
}) {
  const showRemoveAction = !readOnly && typeof onRemoveRow === "function";
  const [searchTerm, setSearchTerm] = useState("");
  const subjectTypePill = (type) => {
    const label = formatConfiguredSubjectType(type);
    if (!label) {
      return <span style={{ color: "var(--edx-slate-400)" }}>—</span>;
    }
    const normalized = String(type).trim().toUpperCase();
    const variants = {
      THEORY: "type-theory",
      PRACTICAL: "type-practical",
      COMPOSITE: "type-composite",
    };
    const cls = variants[normalized] || "type-default";
    return (
      <span className={`exam-schedule-pill type ${cls}`}>{label}</span>
    );
  };

  const statusPill = (entry) => {
    const status = computeRowStatus(entry);
    const meta = STATUS_META[status] || STATUS_META[STATUS.MISSING_DATE];
    const Icon = meta.icon;
    return (
      <span
        className={`exam-schedule-pill ${meta.className}`}
        title={meta.title}
      >
        <Icon className="exam-schedule-pill-icon" aria-hidden="true" />
        <span className="exam-schedule-pill-dot" />
        {meta.label}
      </span>
    );
  };

  const summary = useMemo(() => {
    let scheduled = 0;
    let unscheduled = 0;
    for (const row of rows) {
      if (computeRowStatus(row) === STATUS.SCHEDULED) scheduled += 1;
      else unscheduled += 1;
    }
    return { scheduled, unscheduled, total: rows.length };
  }, [rows]);

  const conflictKeys = useMemo(() => conflictingSubjectKeys(rows), [rows]);

    const filteredRows = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();

    if (!query) return rows;

    return rows.filter((row) =>
      [
        row.subjectName,
        row.subjectCode,
        row.subjectType,
        row.session,
        row.room,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [rows, searchTerm]);

  if (!rows.length) {
    return (
      <div className="exam-schedule-table-card">
        <div className="exam-schedule-empty">
          <div className="exam-schedule-empty-icon">
            <FaBook />
          </div>
          <h5 className="exam-schedule-empty-title">
            No subjects in this exam
          </h5>
          <p className="exam-schedule-empty-text">
            Add subjects to the exam before creating a timetable.
          </p>
        </div>
      </div>
    );
  }

  const containerProps = readOnly ? { "aria-readonly": true } : {};

  return (
    <div
      className={`exam-schedule-table-card${readOnly ? " is-readonly" : ""}`}
      aria-busy="false"
      {...containerProps}
    >
      <div
        className={`exam-schedule-banner ${
          readOnly ? "is-readonly" : "is-editing"
        }`}
        role="status"
      >
        {readOnly ? (
          <>
            <FaCheckCircle
              className="exam-schedule-banner-icon"
              aria-hidden="true"
            />
            <span>
              This timetable is <strong>published</strong> and read-only.
            </span>
          </>
        ) : (
          <>
            <FaExclamationTriangle
              className="exam-schedule-banner-icon"
              aria-hidden="true"
            />
            <span>
              Schedule each subject with an exam date, start time, end time,
              and room. Session is derived automatically from the start time.
            </span>
          </>
        )}
      </div>

      <div className="exam-schedule-controls">
        <div className="exam-schedule-summary-strip">
          <span className="exam-schedule-summary-strip-item scheduled">
            <FaCheckCircle
              className="exam-schedule-summary-strip-icon success"
              aria-hidden="true"
            />
            <span>Scheduled</span>
            <strong>
              {summary.scheduled}/{summary.total}
            </strong>
          </span>

          <span className="exam-schedule-summary-strip-item unscheduled">
            <FaExclamationTriangle
              className="exam-schedule-summary-strip-icon warning"
              aria-hidden="true"
            />
            <span>Unscheduled</span>
            <strong>{summary.unscheduled}</strong>
          </span>
        </div>

        <div className="exam-schedule-search">
          <FaSearch
            className="exam-schedule-search-icon"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search subjects..."
            aria-label="Search subjects"
          />
        </div>
      </div>

      <p className="exam-schedule-sr-only" role="status" aria-live="polite">
        {statusAnnouncement}
      </p>

      <div className="exam-schedule-table-wrap">
        <table className="exam-schedule-table">
          <thead>
            <tr>
              <th scope="col">Subject</th>
              <th scope="col">Code</th>
              <th scope="col">Type</th>
              <th scope="col">Exam Date</th>
              <th scope="col">Start Time</th>
              <th scope="col">End Time</th>
              <th scope="col">Session</th>
              <th scope="col">Room</th>
              <th scope="col">Status</th>
              {showRemoveAction && <th scope="col">Action</th>}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => (
              <ScheduleRow
                key={row.subject}
                row={row}
                readOnly={readOnly}
                onRowChange={onRowChange}
                onRemoveRow={showRemoveAction ? onRemoveRow : undefined}
                rowLock={showRemoveAction ? getRowLock?.(row.subject) : undefined}
                validationErrors={validationErrors}
                isConflict={conflictKeys.has(String(row.subject))}
                statusPill={statusPill}
                subjectTypePill={subjectTypePill}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="exam-schedule-mobile-list">
          {filteredRows.map((row) => (
          <ScheduleCard
            key={row.subject}
            row={row}
            readOnly={readOnly}
            onRowChange={onRowChange}
            onRemoveRow={showRemoveAction ? onRemoveRow : undefined}
            rowLock={showRemoveAction ? getRowLock?.(row.subject) : undefined}
            validationErrors={validationErrors}
            isConflict={conflictKeys.has(String(row.subject))}
            statusPill={statusPill}
            subjectTypePill={subjectTypePill}
          />
        ))}
      </div>
    </div>
  );
}

function ScheduleRow({
  row,
  readOnly,
  onRowChange,
  onRemoveRow,
  rowLock,
  validationErrors,
  isConflict,
  statusPill,
  subjectTypePill,
}) {
  const status = computeRowStatus(row);
  const fieldDisabled = readOnly;
  const invalidDate = !row.examDate;
  const invalidTime = !row.startTime || !row.endTime;
  const invalidRange = status === STATUS.INVALID_RANGE;
  const rowValidation =
    validationErrors?.get?.(String(row.subject)) ??
    validationErrors?.get?.(row.subject) ??
    null;
  const showError =
    !readOnly && (invalidDate || invalidTime || invalidRange || rowValidation);
  const startError = rowValidation?.startTime;
  const endError = rowValidation?.endTime;
  const handle = (field) => (e) => {
    const value = e.target.value;
    if (field === "startTime") {
      const session = getSessionFromStartTime(value);
      onRowChange(row.subject, "startTime", value);
      onRowChange(row.subject, "session", session);
    } else {
      onRowChange(row.subject, field, value);
    }
  };

  return (
    <tr className={showError ? "has-error" : isConflict ? "has-conflict" : ""}>
      <td>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
          <span className="exam-schedule-subject-name" title={row.subjectName}>
            {row.subjectName || "Subject"}
          </span>
          {isConflict && (
            <span
              className="exam-schedule-pill danger"
              style={{ fontSize: "0.68rem", padding: "0.12rem 0.4rem", fontWeight: 700, marginLeft: "0.3rem" }}
              title="Overlaps with another exam on the same date"
            >
              CONFLICT
            </span>
          )}
          {row.category === "BACKLOG" && (
            <span
              className="exam-schedule-pill warning"
              style={{ fontSize: "0.7rem", padding: "0.15rem 0.45rem", fontWeight: 700 }}
              title="Backlog paper"
            >
              BACKLOG{row.originalSemester ? ` (Sem ${row.originalSemester})` : ""}
            </span>
          )}
        </div>
      </td>
      <td>
        <span className="exam-schedule-subject-code">
          {row.subjectCode || "—"}
        </span>
      </td>
      <td>{subjectTypePill(row.subjectType)}</td>
      <td>
        <input
          id={`sched-${row.subject}-date`}
          type="date"
          className={`exam-schedule-field ${!readOnly && invalidDate ? "is-invalid" : ""}`}
          value={toDateInputValue(row.examDate)}
          onChange={handle("examDate")}
          disabled={fieldDisabled}
          aria-label={`Exam date for ${row.subjectName || "subject"}`}
          aria-invalid={!readOnly && invalidDate ? "true" : "false"}
          min={new Date().toISOString().split("T")[0]}
        />
      </td>
      <td>
        <input
          id={`sched-${row.subject}-start`}
          type="time"
          className={`exam-schedule-field ${!readOnly && (invalidTime || invalidRange || startError) ? "is-invalid" : ""}`}
          value={row.startTime || ""}
          onChange={handle("startTime")}
          disabled={fieldDisabled}
          aria-label={`Start time for ${row.subjectName || "subject"}`}
          aria-invalid={
            !readOnly && (invalidTime || !!startError) ? "true" : "false"
          }
          aria-describedby={
            startError ? `sched-${row.subject}-start-error` : undefined
          }
          step="900"
        />
        {startError && (
          <p
            id={`sched-${row.subject}-start-error`}
            className="exam-schedule-field-error"
            role="alert"
          >
            {startError}
          </p>
        )}
      </td>
      <td>
        <input
          id={`sched-${row.subject}-end`}
          type="time"
          className={`exam-schedule-field ${!readOnly && (invalidTime || invalidRange || endError) ? "is-invalid" : ""}`}
          value={row.endTime || ""}
          onChange={handle("endTime")}
          disabled={fieldDisabled}
          aria-label={`End time for ${row.subjectName || "subject"}`}
          aria-invalid={
            !readOnly && (invalidTime || !!endError) ? "true" : "false"
          }
          aria-describedby={
            endError ? `sched-${row.subject}-end-error` : undefined
          }
          step="900"
        />
        {endError && (
          <p
            id={`sched-${row.subject}-end-error`}
            className="exam-schedule-field-error"
            role="alert"
          >
            {endError}
          </p>
        )}
      </td>
      <td>
        <span
          className={`exam-schedule-session-badge${!sessionLabel(row.startTime) ? " is-placeholder" : ""}`}
          aria-label={`Session for ${row.subjectName || "subject"}`}
        >
          {sessionLabel(row.startTime) || (readOnly ? "—" : "Select Start Time")}
        </span>
      </td>
      <td>
        <input
          id={`sched-${row.subject}-room`}
          type="text"
          className="exam-schedule-field"
          value={row.room || ""}
          onChange={handle("room")}
          disabled={fieldDisabled}
          placeholder="Room (optional)"
          aria-label={`Room for ${row.subjectName || "subject"}`}
        />
      </td>
      <td>{statusPill(row)}</td>
      {onRemoveRow && (
        <td>
          <button
            type="button"
            className="btn btn-sm btn-outline-danger"
            onClick={() => onRemoveRow(row.subject)}
            disabled={Boolean(rowLock?.locked)}
            title={
              rowLock?.locked
                ? rowLock.reason || "Subject is locked"
                : `Remove ${row.subjectName || "subject"}`
            }
            aria-label={`Remove ${row.subjectName || "subject"}`}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
          >
            {rowLock?.locked ? <FaLock aria-hidden="true" /> : <FaTrash aria-hidden="true" />}
            <span>{rowLock?.locked ? "Locked" : "Remove"}</span>
          </button>
        </td>
      )}
    </tr>
  );
}

function ScheduleCard({
  row,
  readOnly,
  onRowChange,
  onRemoveRow,
  rowLock,
  validationErrors,
  isConflict,
  statusPill,
  subjectTypePill,
}) {
  const status = computeRowStatus(row);
  const fieldDisabled = readOnly;
  const invalidDate = !row.examDate;
  const invalidTime = !row.startTime || !row.endTime;
  const invalidRange = status === STATUS.INVALID_RANGE;
  const rowValidation =
    validationErrors?.get?.(String(row.subject)) ??
    validationErrors?.get?.(row.subject) ??
    null;
  const startError = rowValidation?.startTime;
  const endError = rowValidation?.endTime;
  const handle = (field) => (e) => {
    const value = e.target.value;
    if (field === "startTime") {
      const session = getSessionFromStartTime(value);
      onRowChange(row.subject, "startTime", value);
      onRowChange(row.subject, "session", session);
    } else {
      onRowChange(row.subject, field, value);
    }
  };

  return (
    <div className="exam-schedule-mobile-card">
      <div className="exam-schedule-mobile-card-head">
        <div className="exam-schedule-mobile-card-title">
          <span className="exam-schedule-subject-name">
            {row.subjectName || "Subject"}
          </span>
          {isConflict && (
            <span
              className="exam-schedule-pill danger"
              style={{ fontSize: "0.68rem", padding: "0.12rem 0.4rem", fontWeight: 700, marginLeft: "0.3rem" }}
              title="Overlaps with another exam on the same date"
            >
              CONFLICT
            </span>
          )}
          {row.category === "BACKLOG" && (
            <span
              className="exam-schedule-pill warning"
              style={{ fontSize: "0.68rem", padding: "0.12rem 0.4rem", fontWeight: 700 }}
              title="Backlog paper"
            >
              BACKLOG{row.originalSemester ? ` (Sem ${row.originalSemester})` : ""}
            </span>
          )}
          {row.subjectCode && (
            <span className="exam-schedule-subject-code">
              {row.subjectCode}
            </span>
          )}
        </div>
        {statusPill(row)}
      </div>

      <div className="exam-schedule-mobile-card-type">
        {subjectTypePill(row.subjectType)}
      </div>

      <div className="exam-schedule-mobile-card-fields">
        <div className="exam-schedule-mobile-field">
          <label htmlFor={`m-sched-${row.subject}-date`}>Exam Date</label>
          <input
            id={`m-sched-${row.subject}-date`}
            type="date"
            className={`exam-schedule-field ${!readOnly && invalidDate ? "is-invalid" : ""}`}
            value={toDateInputValue(row.examDate)}
            onChange={handle("examDate")}
            disabled={fieldDisabled}
            aria-invalid={!readOnly && invalidDate ? "true" : "false"}
            min={new Date().toISOString().split("T")[0]}
          />
        </div>
        <div className="exam-schedule-mobile-field-row">
          <div className="exam-schedule-mobile-field">
            <label htmlFor={`m-sched-${row.subject}-start`}>Start Time</label>
            <input
              id={`m-sched-${row.subject}-start`}
              type="time"
              className={`exam-schedule-field ${!readOnly && (invalidTime || invalidRange || startError) ? "is-invalid" : ""}`}
              value={row.startTime || ""}
              onChange={handle("startTime")}
              disabled={fieldDisabled}
              aria-invalid={
                !readOnly && (invalidTime || !!startError) ? "true" : "false"
              }
              aria-describedby={
                startError ? `m-sched-${row.subject}-start-error` : undefined
              }
              step="900"
            />
            {startError && (
              <p
                id={`m-sched-${row.subject}-start-error`}
                className="exam-schedule-field-error"
                role="alert"
              >
                {startError}
              </p>
            )}
          </div>
          <div className="exam-schedule-mobile-field">
            <label htmlFor={`m-sched-${row.subject}-end`}>End Time</label>
            <input
              id={`m-sched-${row.subject}-end`}
              type="time"
              className={`exam-schedule-field ${!readOnly && (invalidTime || invalidRange || endError) ? "is-invalid" : ""}`}
              value={row.endTime || ""}
              onChange={handle("endTime")}
              disabled={fieldDisabled}
              aria-invalid={
                !readOnly && (invalidTime || !!endError) ? "true" : "false"
              }
              aria-describedby={
                endError ? `m-sched-${row.subject}-end-error` : undefined
              }
              step="900"
            />
            {endError && (
              <p
                id={`m-sched-${row.subject}-end-error`}
                className="exam-schedule-field-error"
                role="alert"
              >
                {endError}
              </p>
            )}
          </div>
        </div>
        <div className="exam-schedule-mobile-field-row">
          <div className="exam-schedule-mobile-field">
            <label>Session</label>
            <span
              className={`exam-schedule-mobile-session-value${!sessionLabel(row.startTime) ? " is-placeholder" : ""}`}
            >
              {sessionLabel(row.startTime) || "—"}
            </span>
          </div>
          <div className="exam-schedule-mobile-field">
            <label htmlFor={`m-sched-${row.subject}-room`}>Room</label>
            <input
              id={`m-sched-${row.subject}-room`}
              type="text"
              className="exam-schedule-field"
              value={row.room || ""}
              onChange={handle("room")}
              disabled={fieldDisabled}
              placeholder="Room (optional)"
            />
          </div>
        </div>
        {onRemoveRow && (
          <div style={{ marginTop: "0.65rem", display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger"
              onClick={() => onRemoveRow(row.subject)}
              disabled={Boolean(rowLock?.locked)}
              title={
                rowLock?.locked
                  ? rowLock.reason || "Subject is locked"
                  : `Remove ${row.subjectName || "subject"}`
              }
              style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}
            >
              {rowLock?.locked ? <FaLock aria-hidden="true" /> : <FaTrash aria-hidden="true" />}
              <span>{rowLock?.locked ? "Locked" : "Remove Subject"}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default ExamTimetableTable;
