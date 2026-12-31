import React from "react";
import { FaExclamationTriangle, FaLock, FaSlidersH } from "react-icons/fa";

export const EXAM_TYPE_OPTIONS = [
  { value: "REGULAR", label: "Regular" },
];

const LEGACY_EXAM_TYPE_LABELS = {
  REGULAR: "Regular",
  SUPPLEMENTARY: "Supplementary",
  RE_EXAM: "Re-exam",
};

export const getEditableExamTypeOptions = (currentExamType) => {
  const normalized = currentExamType
    ? String(currentExamType).trim().toUpperCase()
    : "REGULAR";
  if (
    normalized &&
    normalized !== "REGULAR" &&
    LEGACY_EXAM_TYPE_LABELS[normalized]
  ) {
    return [
      { value: normalized, label: LEGACY_EXAM_TYPE_LABELS[normalized] },
      ...EXAM_TYPE_OPTIONS,
    ];
  }
  return EXAM_TYPE_OPTIONS;
};

export const SUBJECT_TYPE_OPTIONS = [
  { value: "THEORY", label: "Theory" },
  { value: "PRACTICAL", label: "Practical" },
  { value: "COMPOSITE", label: "Theory & Practical (Composite)" },
];

const toInputStr = (val) =>
  val === undefined || val === null || val === "" ? "" : String(val);

export const createInitialSubjectConfig = (source = {}) => {
  const subjectType = source.subjectType || "";
  return {
    subjectType,
    originalSubjectType: subjectType,
    internalMaxMarks: toInputStr(source.internalMaxMarks),
    externalMaxMarks: toInputStr(source.externalMaxMarks),
    internalPassMarks: toInputStr(source.internalPassMarks),
    externalPassMarks: toInputStr(source.externalPassMarks),
    passMarks: toInputStr(source.passMarks),
    hadCustomComponents:
      Array.isArray(source.markComponents) && source.markComponents.length > 0,
    marksEdited: false,
  };
};

const parseNonNegativeNumber = (raw, label) => {
  if (raw === "" || raw === null || raw === undefined) {
    return { error: `${label} is required` };
  }
  const num = Number(raw);
  if (Number.isNaN(num)) {
    return { error: `${label} must be a valid number` };
  }
  if (num < 0) {
    return { error: `${label} cannot be negative` };
  }
  return { value: num };
};

export const validateSubjectConfigs = (selectedIds = [], subjectConfigs = {}) => {
  const errors = {};
  let isValid = true;

  for (const rawId of selectedIds) {
    const subId = String(rawId);
    const cfg = subjectConfigs[subId];
    if (!cfg) continue;

    const st = cfg.subjectType || "";
    const orig = cfg.originalSubjectType || "";
    const isOverridden = Boolean(st && st !== orig);

    if (!isOverridden && !cfg.marksEdited) continue;

    if (!st) {
      errors[subId] = { subjectType: "Select a valid subject type" };
      isValid = false;
      continue;
    }

    const subErrors = {};
    if (st === "THEORY") {
      const iMax = parseNonNegativeNumber(cfg.internalMaxMarks, "Internal Max");
      const eMax = parseNonNegativeNumber(cfg.externalMaxMarks, "External Max");
      const iPass = parseNonNegativeNumber(cfg.internalPassMarks, "Internal Pass");
      const ePass = parseNonNegativeNumber(cfg.externalPassMarks, "External Pass");

      if (iMax.error) subErrors.internalMaxMarks = iMax.error;
      if (eMax.error) subErrors.externalMaxMarks = eMax.error;
      if (iPass.error) subErrors.internalPassMarks = iPass.error;
      if (ePass.error) subErrors.externalPassMarks = ePass.error;

      if (!iMax.error && !iPass.error && iPass.value > iMax.value) {
        subErrors.internalPassMarks = "Cannot exceed Internal Max Marks";
      }
      if (!eMax.error && !ePass.error && ePass.value > eMax.value) {
        subErrors.externalPassMarks = "Cannot exceed External Max Marks";
      }
    } else if (st === "PRACTICAL") {
      const iMax = parseNonNegativeNumber(
        cfg.internalMaxMarks,
        "Applicable Max Marks",
      );
      const pPass = parseNonNegativeNumber(cfg.passMarks, "Pass Marks");

      if (iMax.error) subErrors.internalMaxMarks = iMax.error;
      if (pPass.error) subErrors.passMarks = pPass.error;

      if (!iMax.error && !pPass.error && pPass.value > iMax.value) {
        subErrors.passMarks = "Cannot exceed Applicable Max Marks";
      }
    } else if (st === "COMPOSITE") {
      const iMax = parseNonNegativeNumber(cfg.internalMaxMarks, "Internal Max");
      const eMax = parseNonNegativeNumber(cfg.externalMaxMarks, "External Max");
      const pPass = parseNonNegativeNumber(cfg.passMarks, "Pass Marks");

      if (iMax.error) subErrors.internalMaxMarks = iMax.error;
      if (eMax.error) subErrors.externalMaxMarks = eMax.error;
      if (pPass.error) subErrors.passMarks = pPass.error;

      if (
        !iMax.error &&
        !eMax.error &&
        !pPass.error &&
        pPass.value > iMax.value + eMax.value
      ) {
        subErrors.passMarks = "Cannot exceed combined Max Marks";
      }
    }

    if (Object.keys(subErrors).length > 0) {
      errors[subId] = subErrors;
      isValid = false;
    }
  }

  return { isValid, errors };
};

export const buildSubjectPayloadEntry = (subId, meta, cfg) => {
  const entry = {
    subject: subId,
    category: meta.category || "REGULAR",
    originalSemester: meta.originalSemester,
  };

  if (!cfg || !cfg.subjectType) {
    return entry;
  }

  entry.subjectType = cfg.subjectType;
  const isOverridden = cfg.subjectType !== (cfg.originalSubjectType || "");

  if (!isOverridden && !cfg.marksEdited) {
    return entry;
  }

  if (cfg.subjectType === "THEORY") {
    if (cfg.internalMaxMarks !== "")
      entry.internalMaxMarks = Number(cfg.internalMaxMarks);
    if (cfg.externalMaxMarks !== "")
      entry.externalMaxMarks = Number(cfg.externalMaxMarks);
    if (cfg.internalPassMarks !== "")
      entry.internalPassMarks = Number(cfg.internalPassMarks);
    if (cfg.externalPassMarks !== "")
      entry.externalPassMarks = Number(cfg.externalPassMarks);
  } else if (cfg.subjectType === "PRACTICAL") {
    if (cfg.internalMaxMarks !== "")
      entry.internalMaxMarks = Number(cfg.internalMaxMarks);
    if (cfg.passMarks !== "") entry.passMarks = Number(cfg.passMarks);
  } else if (cfg.subjectType === "COMPOSITE") {
    if (cfg.internalMaxMarks !== "")
      entry.internalMaxMarks = Number(cfg.internalMaxMarks);
    if (cfg.externalMaxMarks !== "")
      entry.externalMaxMarks = Number(cfg.externalMaxMarks);
    if (cfg.passMarks !== "") entry.passMarks = Number(cfg.passMarks);
  }

  return entry;
};

export default function ExamSubjectTypeConfig({
  subjectId,
  config,
  errors = {},
  disabled = false,
  locked = false,
  onChangeType,
  onChangeField,
}) {
  const st = config?.subjectType || "";
  const orig = config?.originalSubjectType || "";
  const isOverridden = Boolean(st && st !== orig);
  const showMarksFields = Boolean(st && (isOverridden || config?.marksEdited));
  const fieldDisabled = disabled || locked;

  return (
    <div
      className="mt-2 pt-2"
      style={{ borderTop: "1px dashed var(--edx-slate-200)" }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="d-flex flex-wrap align-items-center gap-2">
        <label
          htmlFor={`subj-type-${subjectId}`}
          style={{
            fontSize: "0.78rem",
            fontWeight: 600,
            color: "var(--edx-navy-900)",
            margin: 0,
            display: "inline-flex",
            alignItems: "center",
            gap: "0.3rem",
          }}
        >
          <FaSlidersH style={{ color: "var(--edx-cyan-600)" }} />
          Subject Type:
        </label>
        <select
          id={`subj-type-${subjectId}`}
          className="field-input"
          style={{
            width: "auto",
            minWidth: "210px",
            padding: "0.32rem 0.65rem",
            fontSize: "0.8rem",
            borderRadius: "8px",
          }}
          value={st}
          disabled={fieldDisabled}
          onChange={(e) => onChangeType(subjectId, e.target.value)}
        >
          {!orig && <option value="">Not configured</option>}
          {SUBJECT_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {isOverridden && (
          <span
            className="pill pill-warning"
            style={{ fontSize: "0.7rem", marginLeft: 0 }}
          >
            Overridden for this exam
          </span>
        )}
        {locked && (
          <span
            className="pill pill-slate"
            style={{ fontSize: "0.7rem", marginLeft: 0 }}
            title="Locked because marks are entered or results are published"
          >
            <FaLock size={9} style={{ marginRight: "0.25rem" }} />
            Locked
          </span>
        )}
      </div>

      {showMarksFields && (
        <div
          className="mt-2 p-2 rounded"
          style={{
            background: "#fff",
            border: "1px solid var(--edx-slate-200)",
            borderRadius: "8px",
          }}
        >
          <div
            className="mb-2"
            style={{ fontSize: "0.75rem", color: "var(--edx-slate-600)" }}
          >
            {config?.hadCustomComponents
              ? "Overriding Subject Type replaces custom mark components for this exam. Enter the required marks configuration below:"
              : "Provide a complete marks configuration for the selected subject type (missing values are not auto-filled):"}
          </div>

          <div className="row g-2">
            <div className="col-6 col-md-3">
              <label
                style={{
                  fontSize: "0.74rem",
                  fontWeight: 600,
                  color: "var(--edx-navy-900)",
                  display: "block",
                  marginBottom: "0.2rem",
                }}
              >
                {st === "PRACTICAL" ? "Applicable Max Marks" : "Internal Max Marks"}{" "}
                <span className="required-asterisk">*</span>
              </label>
              <input
                type="number"
                min="0"
                className={`field-input ${errors.internalMaxMarks ? "is-invalid" : ""}`}
                style={{ padding: "0.3rem 0.55rem", fontSize: "0.8rem" }}
                value={config.internalMaxMarks}
                disabled={fieldDisabled}
                placeholder={st === "PRACTICAL" ? "e.g. 100" : "e.g. 30"}
                onChange={(e) =>
                  onChangeField(subjectId, "internalMaxMarks", e.target.value)
                }
              />
              {errors.internalMaxMarks && (
                <div className="field-feedback" style={{ fontSize: "0.72rem" }}>
                  <FaExclamationTriangle className="me-1" />
                  {errors.internalMaxMarks}
                </div>
              )}
            </div>

            {(st === "THEORY" || st === "COMPOSITE") && (
              <div className="col-6 col-md-3">
                <label
                  style={{
                    fontSize: "0.74rem",
                    fontWeight: 600,
                    color: "var(--edx-navy-900)",
                    display: "block",
                    marginBottom: "0.2rem",
                  }}
                >
                  External Max Marks <span className="required-asterisk">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  className={`field-input ${errors.externalMaxMarks ? "is-invalid" : ""}`}
                  style={{ padding: "0.3rem 0.55rem", fontSize: "0.8rem" }}
                  value={config.externalMaxMarks}
                  disabled={fieldDisabled}
                  placeholder="e.g. 70"
                  onChange={(e) =>
                    onChangeField(subjectId, "externalMaxMarks", e.target.value)
                  }
                />
                {errors.externalMaxMarks && (
                  <div className="field-feedback" style={{ fontSize: "0.72rem" }}>
                    <FaExclamationTriangle className="me-1" />
                    {errors.externalMaxMarks}
                  </div>
                )}
              </div>
            )}

            {st === "THEORY" && (
              <>
                <div className="col-6 col-md-3">
                  <label
                    style={{
                      fontSize: "0.74rem",
                      fontWeight: 600,
                      color: "var(--edx-navy-900)",
                      display: "block",
                      marginBottom: "0.2rem",
                    }}
                  >
                    Internal Pass Marks <span className="required-asterisk">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={`field-input ${errors.internalPassMarks ? "is-invalid" : ""}`}
                    style={{ padding: "0.3rem 0.55rem", fontSize: "0.8rem" }}
                    value={config.internalPassMarks}
                    disabled={fieldDisabled}
                    placeholder="e.g. 12"
                    onChange={(e) =>
                      onChangeField(subjectId, "internalPassMarks", e.target.value)
                    }
                  />
                  {errors.internalPassMarks && (
                    <div className="field-feedback" style={{ fontSize: "0.72rem" }}>
                      <FaExclamationTriangle className="me-1" />
                      {errors.internalPassMarks}
                    </div>
                  )}
                </div>
                <div className="col-6 col-md-3">
                  <label
                    style={{
                      fontSize: "0.74rem",
                      fontWeight: 600,
                      color: "var(--edx-navy-900)",
                      display: "block",
                      marginBottom: "0.2rem",
                    }}
                  >
                    External Pass Marks <span className="required-asterisk">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    className={`field-input ${errors.externalPassMarks ? "is-invalid" : ""}`}
                    style={{ padding: "0.3rem 0.55rem", fontSize: "0.8rem" }}
                    value={config.externalPassMarks}
                    disabled={fieldDisabled}
                    placeholder="e.g. 28"
                    onChange={(e) =>
                      onChangeField(subjectId, "externalPassMarks", e.target.value)
                    }
                  />
                  {errors.externalPassMarks && (
                    <div className="field-feedback" style={{ fontSize: "0.72rem" }}>
                      <FaExclamationTriangle className="me-1" />
                      {errors.externalPassMarks}
                    </div>
                  )}
                </div>
              </>
            )}

            {(st === "PRACTICAL" || st === "COMPOSITE") && (
              <div className="col-6 col-md-3">
                <label
                  style={{
                    fontSize: "0.74rem",
                    fontWeight: 600,
                    color: "var(--edx-navy-900)",
                    display: "block",
                    marginBottom: "0.2rem",
                  }}
                >
                  {st === "COMPOSITE" ? "Pass Marks (Combined)" : "Pass Marks"}{" "}
                  <span className="required-asterisk">*</span>
                </label>
                <input
                  type="number"
                  min="0"
                  className={`field-input ${errors.passMarks ? "is-invalid" : ""}`}
                  style={{ padding: "0.3rem 0.55rem", fontSize: "0.8rem" }}
                  value={config.passMarks}
                  disabled={fieldDisabled}
                  placeholder="e.g. 40"
                  onChange={(e) =>
                    onChangeField(subjectId, "passMarks", e.target.value)
                  }
                />
                {errors.passMarks && (
                  <div className="field-feedback" style={{ fontSize: "0.72rem" }}>
                    <FaExclamationTriangle className="me-1" />
                    {errors.passMarks}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
