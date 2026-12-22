import React from "react";
import { FaPlus, FaTrash, FaSlidersH } from "react-icons/fa";

export const slugifyComponentKey = (label, idx) => {
  const slug = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || `component_${idx + 1}`;
};

export const buildStarterComponents = (subjectType) => {
  if (subjectType === "PRACTICAL") {
    return [
      {
        key: "lab_evaluation",
        label: "Lab Evaluation",
        bucket: "INTERNAL",
        maxMarks: "100",
        passMarks: "",
      },
    ];
  }
  if (subjectType === "COMPOSITE") {
    return [
      {
        key: "internal_assessment",
        label: "Internal Assessment",
        bucket: "INTERNAL",
        maxMarks: "30",
        passMarks: "",
      },
      {
        key: "practical_exam",
        label: "Practical Exam",
        bucket: "INTERNAL",
        maxMarks: "20",
        passMarks: "",
      },
      {
        key: "theory_exam",
        label: "Theory Exam",
        bucket: "EXTERNAL",
        maxMarks: "50",
        passMarks: "",
      },
    ];
  }
  return [
    {
      key: "internal_assessment",
      label: "Internal Assessment",
      bucket: "INTERNAL",
      maxMarks: "30",
      passMarks: "",
    },
    {
      key: "end_semester_exam",
      label: "End Semester Exam",
      bucket: "EXTERNAL",
      maxMarks: "70",
      passMarks: "",
    },
  ];
};

export const normalizeComponentsForSubmit = (components = [], subjectType) => {
  const used = new Set();
  return components.map((c, idx) => {
    const baseKey = c.key ? String(c.key).trim() : slugifyComponentKey(c.label, idx);
    let key = baseKey || `component_${idx + 1}`;
    let suffix = 2;
    while (used.has(key)) {
      key = `${baseKey}_${suffix}`;
      suffix += 1;
    }
    used.add(key);

    return {
      key,
      label: String(c.label || "").trim(),
      bucket: subjectType === "PRACTICAL" ? "INTERNAL" : c.bucket || "INTERNAL",
      maxMarks: Number(c.maxMarks),
      passMarks:
        c.passMarks !== "" && c.passMarks !== null && c.passMarks !== undefined
          ? Number(c.passMarks)
          : null,
    };
  });
};

export const computeComponentTotals = (components = [], subjectType) => {
  let internalMax = 0;
  let externalMax = 0;
  for (const c of components) {
    const val = Number(c.maxMarks);
    if (Number.isNaN(val) || val < 0) continue;
    const bucket = subjectType === "PRACTICAL" ? "INTERNAL" : c.bucket;
    if (bucket === "INTERNAL") internalMax += val;
    else if (bucket === "EXTERNAL") externalMax += val;
  }
  return {
    internalMax,
    externalMax: subjectType === "PRACTICAL" ? 0 : externalMax,
    totalMax: internalMax + (subjectType === "PRACTICAL" ? 0 : externalMax),
  };
};

export default function MarkComponentsBuilder({
  subjectType,
  enabled,
  onToggle,
  components,
  onChange,
  error,
}) {
  if (!subjectType) return null;

  const totals = computeComponentTotals(components, subjectType);
  const isPractical = subjectType === "PRACTICAL";

  const handleRowChange = (index, field, value) => {
    const next = components.map((item, i) => {
      if (i !== index) return item;
      const updated = { ...item, [field]: value };
      if (field === "label" && !item._lockedKey) {
        updated.key = slugifyComponentKey(value, index);
      }
      return updated;
    });
    onChange(next);
  };

  const handleAddRow = () => {
    onChange([
      ...components,
      {
        key: "",
        label: "",
        bucket: "INTERNAL",
        maxMarks: "",
        passMarks: "",
      },
    ]);
  };

  const handleRemoveRow = (index) => {
    const next = components.filter((_, i) => i !== index);
    onChange(next);
  };

  return (
    <div
      className="mt-3 p-3 rounded"
      style={{
        background: "#f8fafc",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
      }}
    >
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div className="form-check m-0">
          <input
            id="toggle-custom-mark-components"
            type="checkbox"
            className="form-check-input"
            checked={enabled}
            onChange={(e) => onToggle(e.target.checked)}
          />
          <label
            htmlFor="toggle-custom-mark-components"
            className="form-check-label fw-semibold"
            style={{ color: "#0f3a4a", cursor: "pointer" }}
          >
            <FaSlidersH className="me-1" />
            Use Custom Mark Components
          </label>
        </div>
        <small className="text-muted">
          Define course-specific fields (e.g. Unit Test, Assignment, Viva, End Sem)
        </small>
      </div>

      {enabled && (
        <div className="mt-3">
          {error && (
            <div className="alert alert-danger py-2 px-3 mb-2" role="alert">
              {error}
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {components.map((comp, idx) => (
              <div
                key={idx}
                className="mark-component-card"
                data-testid={`mark-component-row-${idx}`}
                style={{
                  background: "#ffffff",
                  border: "1px solid #E5EAF0",
                  borderRadius: "11px",
                  padding: "1rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 600,
                        color: "#1e293b",
                        fontSize: "0.95rem",
                      }}
                    >
                      {comp.label || `Component ${idx + 1}`}
                    </span>
                    {!isPractical && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "0.125rem 0.5rem",
                          fontSize: "0.7rem",
                          fontWeight: 600,
                          borderRadius: "4px",
                          textTransform: "uppercase",
                          letterSpacing: "0.025em",
                          backgroundColor:
                            comp.bucket === "EXTERNAL"
                              ? "#fef3c7"
                              : "#dbeafe",
                          color:
                            comp.bucket === "EXTERNAL"
                              ? "#92400e"
                              : "#1e40af",
                        }}
                      >
                        {comp.bucket === "EXTERNAL" ? "External" : "Internal"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="row g-3 align-items-end">
                  <div className="col-12 col-md-4">
                    <label
                      className="form-label small fw-semibold mb-1"
                      style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}
                    >
                      Field Name <span className="text-danger" style={{ marginLeft: "0.125rem" }}>*</span>
                    </label>
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="e.g. Unit Test 1"
                      value={comp.label}
                      onChange={(e) => handleRowChange(idx, "label", e.target.value)}
                      style={{
                        padding: "0.5rem 0.75rem",
                        fontSize: "0.875rem",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>

                  {!isPractical && (
                    <div className="col-6 col-md-3">
                      <label
                        className="form-label small fw-semibold mb-1"
                        style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}
                      >
                        Category (Bucket)
                      </label>
                      <select
                        className="form-select form-select-sm"
                        value={comp.bucket || "INTERNAL"}
                        onChange={(e) => handleRowChange(idx, "bucket", e.target.value)}
                        style={{
                          padding: "0.5rem 0.75rem",
                          fontSize: "0.875rem",
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          width: "100%",
                          boxSizing: "border-box",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="INTERNAL">Internal</option>
                        <option value="EXTERNAL">External</option>
                      </select>
                    </div>
                  )}

                  <div className={isPractical ? "col-6 col-md-3" : "col-6 col-md-2"}>
                    <label
                      className="form-label small fw-semibold mb-1"
                      style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}
                    >
                      Max Marks <span className="text-danger" style={{ marginLeft: "0.125rem" }}>*</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="form-control form-control-sm"
                      placeholder="20"
                      value={comp.maxMarks}
                      onChange={(e) => handleRowChange(idx, "maxMarks", e.target.value)}
                      style={{
                        padding: "0.5rem 0.75rem",
                        fontSize: "0.875rem",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>

                  <div className={isPractical ? "col-6 col-md-3" : "col-6 col-md-2"}>
                    <label
                      className="form-label small fw-semibold mb-1"
                      style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}
                    >
                      Min Pass (Opt.)
                    </label>
                    <input
                      type="number"
                      min="0"
                      className="form-control form-control-sm"
                      placeholder="Optional"
                      value={comp.passMarks ?? ""}
                      onChange={(e) => handleRowChange(idx, "passMarks", e.target.value)}
                      style={{
                        padding: "0.5rem 0.75rem",
                        fontSize: "0.875rem",
                        borderRadius: "6px",
                        border: "1px solid #cbd5e1",
                        width: "100%",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>

                  <div className="col-auto">
                    <button
                      type="button"
                      className="btn btn-outline-danger btn-sm"
                      onClick={() => handleRemoveRow(idx)}
                      disabled={components.length <= 1}
                      title="Remove component"
                      aria-label={`Remove component ${idx + 1}`}
                      style={{
                        padding: "0.5rem",
                        border: "1px solid #fca5a5",
                        borderRadius: "6px",
                        backgroundColor: "#fff1f2",
                        color: "#dc2626",
                        cursor: components.length <= 1 ? "not-allowed" : "pointer",
                        opacity: components.length <= 1 ? 0.5 : 1,
                        minWidth: "32px",
                        height: "32px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <FaTrash />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "1rem",
              flexWrap: "wrap",
              marginTop: "1rem",
              paddingTop: "0.75rem",
              borderTop: "1px solid #e2e8f0",
            }}
          >
            <button
              type="button"
              className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
              onClick={handleAddRow}
              style={{
                padding: "0.6rem 1rem",
                fontSize: "0.875rem",
                border: "1px solid #2563eb",
                borderRadius: "6px",
                color: "#2563eb",
                backgroundColor: "#ffffff",
                cursor: "pointer",
              }}
            >
              <FaPlus />
              Add Mark Field
            </button>

            <div
              style={{
                display: "flex",
                gap: "1rem",
                fontSize: "0.85rem",
                fontWeight: 600,
                color: "#1e293b",
                flexWrap: "wrap",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                Internal Max: {totals.internalMax}
              </span>
              {!isPractical && (
                <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                  External Max: {totals.externalMax}
                </span>
              )}
              <span style={{ display: "flex", alignItems: "center", gap: "0.25rem" }}>
                Total Max: {totals.totalMax}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
