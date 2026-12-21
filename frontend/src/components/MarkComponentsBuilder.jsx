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

          <div className="d-flex flex-column gap-2">
            {components.map((comp, idx) => (
              <div
                key={idx}
                className="row g-2 align-items-end p-2 bg-white rounded border"
                data-testid={`mark-component-row-${idx}`}
              >
                <div className="col-12 col-md-4">
                  <label className="form-label small fw-semibold mb-1">
                    Field Name <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="e.g. Unit Test 1"
                    value={comp.label}
                    onChange={(e) => handleRowChange(idx, "label", e.target.value)}
                  />
                </div>

                {!isPractical && (
                  <div className="col-6 col-md-3">
                    <label className="form-label small fw-semibold mb-1">
                      Category (Bucket)
                    </label>
                    <select
                      className="form-select form-select-sm"
                      value={comp.bucket || "INTERNAL"}
                      onChange={(e) => handleRowChange(idx, "bucket", e.target.value)}
                    >
                      <option value="INTERNAL">Internal</option>
                      <option value="EXTERNAL">External</option>
                    </select>
                  </div>
                )}

                <div className={isPractical ? "col-6 col-md-3" : "col-6 col-md-2"}>
                  <label className="form-label small fw-semibold mb-1">
                    Max Marks <span className="text-danger">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    className="form-control form-control-sm"
                    placeholder="20"
                    value={comp.maxMarks}
                    onChange={(e) => handleRowChange(idx, "maxMarks", e.target.value)}
                  />
                </div>

                <div className={isPractical ? "col-6 col-md-3" : "col-6 col-md-2"}>
                  <label className="form-label small fw-semibold mb-1">
                    Min Pass (Opt.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    className="form-control form-control-sm"
                    placeholder="Optional"
                    value={comp.passMarks ?? ""}
                    onChange={(e) => handleRowChange(idx, "passMarks", e.target.value)}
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
                  >
                    <FaTrash />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3">
            <button
              type="button"
              className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
              onClick={handleAddRow}
            >
              <FaPlus />
              Add Mark Field
            </button>

            <div className="d-flex flex-wrap gap-3 small fw-semibold" style={{ color: "#1a4b6d" }}>
              <span>Internal Max: {totals.internalMax}</span>
              {!isPractical && <span>External Max: {totals.externalMax}</span>}
              <span>Total Max: {totals.totalMax}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
