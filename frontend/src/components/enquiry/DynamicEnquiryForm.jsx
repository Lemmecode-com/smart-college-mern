import React, { useState, useEffect, useMemo, useRef } from "react";
import { Form, Button, Row, Col, Spinner } from "react-bootstrap";
import { validateEnquiryFields } from "./enquiryValidation";
import "./enquiryTheme.css";

const AUTOCOMPLETE_MAP = {
  fullName: "name",
  email: "email",
  phone: "tel",
  city: "address-level2",
  state: "address-level1",
};

export default function DynamicEnquiryForm({
  fields = [],
  values = {},
  onChange,
  errors = {},
  onSubmit,
  submitting = false,
  disabled = false,
  previewMode = false,
  honeypotName = "",
  honeypotValue = "",
  onHoneypotChange,
  loadCourses,
  departments = [],
  submitLabel = "Submit Enquiry",
  title,
  description,
}) {
  const [courses, setCourses] = useState([]);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [localErrors, setLocalErrors] = useState({});
  const formRef = useRef(null);

  const enabledFields = useMemo(
    () =>
      (fields || [])
        .filter((f) => f && f.enabled !== false)
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [fields]
  );

  const departmentField = enabledFields.find((f) => f.type === "department");
  const courseField = enabledFields.find((f) => f.type === "course");
  const hasCourseField = Boolean(courseField);
  const selectedDepartmentId = departmentField
    ? values[departmentField.key] || ""
    : "";

  useEffect(() => {
    let active = true;
    if (!hasCourseField || !loadCourses || !selectedDepartmentId) {
      setCourses([]);
      return undefined;
    }

    setCoursesLoading(true);
    Promise.resolve(loadCourses(selectedDepartmentId))
      .then((list) => {
        if (active) {
          setCourses(Array.isArray(list) ? list : []);
        }
      })
      .catch(() => {
        if (active) setCourses([]);
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasCourseField, loadCourses, selectedDepartmentId]);

  const mergedErrors = { ...localErrors, ...(errors || {}) };

  const handleFieldChange = (field, nextValue) => {
    if (localErrors[field.key]) {
      setLocalErrors((prev) => {
        const copy = { ...prev };
        delete copy[field.key];
        return copy;
      });
    }
    onChange?.(field.key, nextValue);
    if (field.type === "department" && courseField && values[courseField.key]) {
      onChange?.(courseField.key, "");
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    const nextErrors = validateEnquiryFields(enabledFields, values);
    setLocalErrors(nextErrors);
    const errorKeys = Object.keys(nextErrors);
    if (errorKeys.length > 0) {
      const firstInvalid = formRef.current?.querySelector(
        `[name="${errorKeys[0]}"]`
      );
      firstInvalid?.focus();
      return;
    }
    if (onSubmit) {
      onSubmit(values);
    }
  };

  const renderInput = (field) => {
    const val = values[field.key] ?? "";
    const errMsg = mergedErrors[field.key];
    const commonProps = {
      name: field.key,
      value: val,
      placeholder: field.placeholder || "",
      disabled: disabled || submitting,
      isInvalid: Boolean(errMsg),
      autoComplete: AUTOCOMPLETE_MAP[field.key],
      "aria-invalid": Boolean(errMsg),
      "aria-required": field.required ? "true" : undefined,
      "aria-describedby": errMsg ? `enquiry-error-${field.key}` : undefined,
      "aria-label": field.label,
    };

    switch (field.type) {
      case "textarea":
        return (
          <Form.Control
            {...commonProps}
            as="textarea"
            rows={3}
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );

      case "number":
        return (
          <Form.Control
            {...commonProps}
            type="number"
            min={field.validation?.min}
            max={field.validation?.max}
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );

      case "email":
        return (
          <Form.Control
            {...commonProps}
            type="email"
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );

      case "phone":
        return (
          <Form.Control
            {...commonProps}
            type="tel"
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );

      case "date":
        return (
          <Form.Control
            {...commonProps}
            type="date"
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );

      case "dropdown":
        return (
          <Form.Select
            {...commonProps}
            onChange={(e) => handleFieldChange(field, e.target.value)}
          >
            <option value="">{field.placeholder || "Select an option"}</option>
            {(field.options || []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Form.Select>
        );

      case "department":
        return (
          <Form.Select
            {...commonProps}
            onChange={(e) => handleFieldChange(field, e.target.value)}
          >
            <option value="">
              {field.placeholder || "Select department"}
            </option>
            {previewMode && departments.length === 0 ? (
              <option value="" disabled>
                Departments loaded from college setup
              </option>
            ) : (
              departments.map((dept) => (
                <option key={dept._id || dept.id} value={dept._id || dept.id}>
                  {dept.name}
                </option>
              ))
            )}
          </Form.Select>
        );

      case "course":
        return (
          <Form.Select
            {...commonProps}
            disabled={
              disabled ||
              submitting ||
              coursesLoading ||
              Boolean(departmentField && !selectedDepartmentId && !previewMode)
            }
            onChange={(e) => handleFieldChange(field, e.target.value)}
          >
            <option value="">
              {coursesLoading
                ? "Loading courses..."
                : departmentField && !selectedDepartmentId && !previewMode
                  ? "Select a department first"
                  : field.placeholder || "Select course"}
            </option>
            {previewMode && courses.length === 0 ? (
              <option value="" disabled>
                Courses loaded dynamically
              </option>
            ) : (
              courses.map((c) => (
                <option key={c._id || c.id} value={c._id || c.id}>
                  {c.name}
                </option>
              ))
            )}
          </Form.Select>
        );

      case "text":
      default:
        return (
          <Form.Control
            {...commonProps}
            type="text"
            onChange={(e) => handleFieldChange(field, e.target.value)}
          />
        );
    }
  };

  return (
    <Form ref={formRef} noValidate onSubmit={handleFormSubmit} className="enq-page">
      {(title || description) && (
        <div
          className="mb-4 pb-3 border-bottom"
          style={{ borderColor: "#eef2f6" }}
        >
          {title && (
            <h5 className="fw-bold mb-1" style={{ color: "#0f3a4a" }}>
              {title}
            </h5>
          )}
          {description && (
            <p className="text-muted small mb-0">{description}</p>
          )}
        </div>
      )}

      {honeypotName && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: "-9999px",
            width: "1px",
            height: "1px",
            overflow: "hidden",
            opacity: 0,
            pointerEvents: "none",
          }}
        >
          <input
            type="text"
            name={honeypotName}
            value={honeypotValue}
            onChange={(e) => onHoneypotChange?.(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
          />
        </div>
      )}

      {enabledFields.length === 0 ? (
        <p className="text-muted small mb-3">No fields are currently enabled.</p>
      ) : (
        <Row className="g-3">
          {enabledFields.map((field) => {
            const errMsg = mergedErrors[field.key];
            const isFullWidth = field.type === "textarea";
            return (
              <Col
                xs={12}
                md={isFullWidth ? 12 : 6}
                key={field.fieldId || field.key}
              >
                <Form.Group controlId={`enquiry-field-${field.key}`}>
                  <Form.Label className="small fw-semibold">
                    {field.label}
                    {field.required && (
                      <>
                        <span className="text-danger ms-1" aria-hidden="true">
                          *
                        </span>
                        <span className="visually-hidden"> (required)</span>
                      </>
                    )}
                  </Form.Label>
                  {renderInput(field)}
                  {errMsg && (
                    <Form.Control.Feedback
                      id={`enquiry-error-${field.key}`}
                      type="invalid"
                      className="d-block"
                      role="alert"
                    >
                      {errMsg}
                    </Form.Control.Feedback>
                  )}
                </Form.Group>
              </Col>
            );
          })}
        </Row>
      )}

      <div className="mt-4 d-grid d-sm-flex justify-content-sm-end">
        <Button
          type="submit"
          className="enq-btn-primary px-4 py-2"
          style={{ minHeight: "44px" }}
          disabled={disabled || submitting || enabledFields.length === 0}
        >
          {submitting && <Spinner size="sm" className="me-2" aria-hidden="true" />}
          {previewMode ? `${submitLabel} (Preview)` : submitLabel}
        </Button>
      </div>
    </Form>
  );
}
