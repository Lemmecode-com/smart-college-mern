import React from "react";

export default function SubjectMultiSelect({
  subjects = [],
  selectedSubjects = [],
  onChange,
  currentTeacherId = null,
  disabled = false,
  emptyMessage = "No subjects available for this course.",
}) {
  if (subjects.length === 0) {
    return (
      <p style={{ color: "#6c757d", fontSize: "0.9rem", margin: 0 }}>
        {emptyMessage}
      </p>
    );
  }

  const handleToggle = (subjectId, checked) => {
    if (disabled || typeof onChange !== "function") return;
    if (checked) {
      if (selectedSubjects.some((id) => String(id) === subjectId)) return;
      onChange([...selectedSubjects, subjectId]);
    } else {
      onChange(selectedSubjects.filter((sid) => String(sid) !== subjectId));
    }
  };

  return (
    <div
      style={{
        maxHeight: "240px",
        overflowY: "auto",
        border: "1px solid #ced4da",
        borderRadius: "0.375rem",
        padding: "0.5rem",
        backgroundColor: "#f8f9fa",
      }}
    >
      {subjects.map((s) => {
        const subjectId = String(s._id);
        const isChecked = selectedSubjects.some((id) => String(id) === subjectId);
        const assignedTeacherId = s.teacher_id?._id || s.teacher_id || null;
        const assignedTeacherName = s.teacher_id?.name;
        const isAssignedToCurrent =
          Boolean(assignedTeacherId) &&
          Boolean(currentTeacherId) &&
          String(assignedTeacherId) === String(currentTeacherId);
        const isAssignedToOther =
          Boolean(assignedTeacherId) && !isAssignedToCurrent;
        const isDisabled = disabled || isAssignedToOther;

        return (
          <label
            key={subjectId}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              padding: "0.4rem 0.6rem",
              borderRadius: "0.25rem",
              backgroundColor: isChecked ? "#e3f2fd" : "transparent",
              cursor: isDisabled ? "not-allowed" : "pointer",
              opacity: isAssignedToOther ? 0.7 : 1,
            }}
            title={
              isAssignedToOther
                ? `Already assigned${assignedTeacherName ? ` to ${assignedTeacherName}` : ""}`
                : undefined
            }
          >
            <input
              type="checkbox"
              name="subjectIds"
              value={subjectId}
              checked={isChecked}
              disabled={isDisabled}
              onChange={(e) => handleToggle(subjectId, e.target.checked)}
              style={{ cursor: isDisabled ? "not-allowed" : "pointer" }}
            />
            <span style={{ fontSize: "0.9rem" }}>
              {s.name} <strong>({s.code})</strong>
              {s.semester && (
                <span style={{ color: "#6c757d", marginLeft: "0.4rem" }}>
                  Sem {s.semester}
                </span>
              )}
              {isAssignedToOther && (
                <span
                  style={{
                    color: "#b45309",
                    marginLeft: "0.5rem",
                    fontWeight: 600,
                  }}
                >
                  Already assigned
                  {assignedTeacherName ? ` to ${assignedTeacherName}` : ""}
                </span>
              )}
              {isAssignedToCurrent && (
                <span
                  style={{
                    color: "#0f766e",
                    marginLeft: "0.5rem",
                    fontWeight: 600,
                  }}
                >
                  Assigned to this HOD
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
