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
  const [coursesError, setCoursesError] = useState(false);
  const [hasLoadedCourses, setHasLoadedCourses] = useState(false);
  const [coursesRetryTick, setCoursesRetryTick] = useState(0);
  const [localErrors, setLocalErrors] = useState({});
  const formRef = useRef(null);
  const prevExternalErrorKeysRef = useRef("");

  const todayIso = useMemo(() => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }, []);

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
  const hasDepartmentField = Boolean(departmentField);
  const hasCourseField = Boolean(courseField);
  const selectedDepartmentId = departmentField
    ? values[departmentField.key] || ""
    : "";

  useEffect(() => {
    let active = true;
    if (!hasCourseField || !loadCourses || previewMode) {
      setCourses([]);
      setCoursesError(false);
      setHasLoadedCourses(false);
      return undefined;
    }
    if (hasDepartmentField && !selectedDepartmentId) {
      setCourses([]);
      setCoursesError(false);
      setHasLoadedCourses(false);
      return undefined;
    }

    setCoursesLoading(true);
    setCoursesError(false);
    Promise.resolve(loadCourses(hasDepartmentField ? selectedDepartmentId : ""))
      .then((list) => {
        if (active) {
          setCourses(Array.isArray(list) ? list : []);
          setHasLoadedCourses(true);
        }
      })
      .catch(() => {
        if (active) {
          setCourses([]);
          setCoursesError(true);
          setHasLoadedCourses(false);
        }
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [hasCourseField, hasDepartmentField, loadCourses, selectedDepartmentId, previewMode, coursesRetryTick]);

  useEffect(() => {
    const externalKeys = Object.keys(errors || {}).filter((k) => Boolean(errors[k]));
    const signature = externalKeys.join("|");
    if (externalKeys.length > 0 && signature !== prevExternalErrorKeysRef.current) {
      const firstOrderedField = enabledFields.find((f) => Boolean(errors[f.key]));
      const targetKey = firstOrderedField?.key || externalKeys[0];
      const firstInvalid = formRef.current?.querySelector(`[name="${targetKey}"]`);
      firstInvalid?.focus();
      firstInvalid?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    }
    prevExternalErrorKeysRef.current = signature;
  }, [errors, enabledFields]);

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

  const handleFieldBlur = (field) => {
    if (previewMode) return;
    const rawVal = values[field.key];
    if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") {
      return;
    }
    const check = validateEnquiryFields([field], values);
    if (check[field.key]) {
      setLocalErrors((prev) => ({ ...prev, [field.key]: check[field.key] }));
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
      firstInvalid?.scrollIntoView?.({ block: "center", behavior: "smooth" });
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
      case "textarea": {
        const textareaMaxLen = field.validation?.maxLength ?? 2000;
        const currentLen = String(val).length;
        return (
          <>
            <Form.Control
              {...commonProps}
              as="textarea"
              rows={3}
              maxLength={textareaMaxLen}
              onChange={(e) => handleFieldChange(field, e.target.value)}
              onBlur={() => handleFieldBlur(field)}
            />
            <div
              className="text-muted text-end mt-1"
              style={{ fontSize: "0.75rem" }}
              data-testid={`char-counter-${field.key}`}
            >
              {currentLen} / {textareaMaxLen}
            </div>
          </>
        );
      }

      case "number":
        return (
          <Form.Control
            {...commonProps}
            type="number"
            min={field.validation?.min}
            max={field.validation?.max}
            onChange={(e) => handleFieldChange(field, e.target.value)}
            onBlur={() => handleFieldBlur(field)}
          />
        );

      case "email":
        return (
          <Form.Control
            {...commonProps}
            type="email"
            maxLength={field.validation?.maxLength ?? 254}
            onChange={(e) => handleFieldChange(field, e.target.value)}
            onBlur={() => handleFieldBlur(field)}
          />
        );

      case "phone":
        return (
          <Form.Control
            {...commonProps}
            placeholder={field.placeholder || "e.g. +91 98765 43210"}
            type="tel"
            inputMode="tel"
            maxLength={field.validation?.maxLength ?? 25}
            onChange={(e) => handleFieldChange(field, e.target.value)}
            onBlur={() => handleFieldBlur(field)}
          />
        );

      case "date":
        return (
          <Form.Control
            {...commonProps}
            type="date"
            min={field.key === "dateOfBirth" ? "1900-01-01" : undefined}
            max={field.key === "dateOfBirth" ? todayIso : undefined}
            onChange={(e) => handleFieldChange(field, e.target.value)}
            onBlur={() => handleFieldBlur(field)}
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

      case "course": {
        const needsDepartment = Boolean(
          departmentField && !selectedDepartmentId && !previewMode
        );
        const coursePlaceholder = coursesLoading
          ? "Loading courses..."
          : coursesError
            ? "Could not load courses"
            : needsDepartment
              ? "Select a department first"
              : hasLoadedCourses && !previewMode && courses.length === 0
                ? hasDepartmentField
                  ? "No active courses available for this department"
                  : "No active courses available"
                : field.placeholder || "Select course";
        return (
          <>
            <Form.Select
              {...commonProps}
              aria-busy={coursesLoading}
              disabled={
                disabled ||
                submitting ||
                coursesLoading ||
                coursesError ||
                needsDepartment
              }
              onChange={(e) => handleFieldChange(field, e.target.value)}
            >
              <option value="">{coursePlaceholder}</option>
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
            {coursesError && !coursesLoading && (!hasDepartmentField || selectedDepartmentId) && (
              <div className="small text-danger mt-1 d-flex align-items-center gap-2">
                <span>Could not load courses.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="p-0"
                  onClick={() => setCoursesRetryTick((t) => t + 1)}
                  data-testid="retry-courses-btn"
                >
                  Retry
                </Button>
              </div>
            )}
          </>
        );
      }

      case "text":
      default:
        return (
          <Form.Control
            {...commonProps}
            type="text"
            maxLength={field.validation?.maxLength ?? 500}
            onChange={(e) => handleFieldChange(field, e.target.value)}
            onBlur={() => handleFieldBlur(field)}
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
