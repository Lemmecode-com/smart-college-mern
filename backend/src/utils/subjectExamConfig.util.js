const AppError = require("./AppError");

const SUBJECT_TYPES = ["THEORY", "PRACTICAL", "COMPOSITE"];
const COMPONENT_BUCKETS = ["INTERNAL", "EXTERNAL"];

const slugifyComponentKey = (label) =>
  String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const normalizeAndValidateMarkComponents = (rawComponents, subjectType) => {
  if (rawComponents === undefined || rawComponents === null) {
    return undefined;
  }
  if (!Array.isArray(rawComponents)) {
    throw new AppError(
      "markComponents must be an array",
      400,
      "INVALID_MARK_COMPONENT",
    );
  }
  if (rawComponents.length === 0) {
    return [];
  }

  const seenKeys = new Set();
  const normalized = [];

  for (let i = 0; i < rawComponents.length; i++) {
    const comp = rawComponents[i];
    if (!comp || typeof comp !== "object") {
      throw new AppError(
        `Mark component at index ${i} is invalid`,
        400,
        "INVALID_MARK_COMPONENT",
      );
    }

    const label = String(comp.label || "").trim();
    if (!label) {
      throw new AppError(
        `Component label is required at index ${i}`,
        400,
        "INVALID_MARK_COMPONENT",
      );
    }

    const rawKey =
      comp.key !== undefined && comp.key !== null
        ? String(comp.key).trim()
        : slugifyComponentKey(label);
    const key = rawKey || `component_${i + 1}`;

    if (seenKeys.has(key)) {
      throw new AppError(
        `Duplicate mark component key "${key}"`,
        400,
        "DUPLICATE_COMPONENT_KEY",
      );
    }
    seenKeys.add(key);

    const bucket = String(
      comp.bucket || (subjectType === "PRACTICAL" ? "INTERNAL" : ""),
    )
      .toUpperCase()
      .trim();
    if (!COMPONENT_BUCKETS.includes(bucket)) {
      throw new AppError(
        `Component "${label}" bucket must be INTERNAL or EXTERNAL`,
        400,
        "INVALID_COMPONENT_BUCKET",
      );
    }
    if (subjectType === "PRACTICAL" && bucket !== "INTERNAL") {
      throw new AppError(
        "PRACTICAL subjects can only have INTERNAL components",
        400,
        "INVALID_COMPONENT_BUCKET",
      );
    }

    const rawMax =
      comp.maxMarks === "" ||
      comp.maxMarks === null ||
      comp.maxMarks === undefined
        ? undefined
        : Number(comp.maxMarks);
    if (rawMax === undefined || Number.isNaN(rawMax)) {
      throw new AppError(
        `maxMarks is required for component "${label}"`,
        400,
        "MISSING_EXAM_CONFIG",
      );
    }
    if (rawMax < 0) {
      throw new AppError(
        `maxMarks cannot be negative for component "${label}"`,
        400,
        "NEGATIVE_MARKS",
      );
    }

    let passMarks = null;
    if (
      comp.passMarks !== undefined &&
      comp.passMarks !== null &&
      comp.passMarks !== ""
    ) {
      const parsedPass = Number(comp.passMarks);
      if (Number.isNaN(parsedPass)) {
        throw new AppError(
          `passMarks must be a valid number for component "${label}"`,
          400,
          "INVALID_MARK_COMPONENT",
        );
      }
      if (parsedPass < 0) {
        throw new AppError(
          `passMarks cannot be negative for component "${label}"`,
          400,
          "NEGATIVE_MARKS",
        );
      }
      if (parsedPass > rawMax) {
        throw new AppError(
          `passMarks cannot exceed maxMarks for component "${label}"`,
          400,
          "PASS_EXCEEDS_MAX",
        );
      }
      passMarks = parsedPass;
    }

    normalized.push({
      key,
      label,
      bucket,
      maxMarks: rawMax,
      passMarks,
    });
  }

  return normalized;
};

const computeComponentBucketTotals = (components = []) => {
  let internalMaxMarks = 0;
  let externalMaxMarks = 0;
  for (const c of components) {
    if (c.bucket === "INTERNAL") internalMaxMarks += Number(c.maxMarks);
    else if (c.bucket === "EXTERNAL") externalMaxMarks += Number(c.maxMarks);
  }
  return { internalMaxMarks, externalMaxMarks };
};

/**
 * Validate the optional exam / marks configuration block.
 *
 * Rules:
 * - If no exam configuration keys are supplied at all, validation is skipped
 *   (backward compatibility with legacy subjects that have no exam config).
 * - subjectType must be one of THEORY / PRACTICAL / COMPOSITE.
 * - Optional markComponents[] defines custom mark fields rolled up into INTERNAL / EXTERNAL buckets.
 * - THEORY requires internalMaxMarks, externalMaxMarks, internalPassMarks,
 *   externalPassMarks; internal pass <= internal max; external pass <= external max.
 * - PRACTICAL requires internalMaxMarks (applicable maximum) and passMarks;
 *   passMarks <= internalMaxMarks. External/internalPass/externalPass not required.
 * - COMPOSITE ("Both: Theory & Practical") requires internalMaxMarks,
 *   externalMaxMarks, and passMarks (combined); passMarks <= internalMax + externalMax.
 * - No marks value may be negative.
 */
const validateExamMarksConfig = (body = {}) => {
  const {
    subjectType,
    internalMaxMarks,
    externalMaxMarks,
    internalPassMarks,
    externalPassMarks,
    passMarks,
    markComponents,
  } = body;

  const hasExamConfig =
    subjectType !== undefined ||
    internalMaxMarks !== undefined ||
    externalMaxMarks !== undefined ||
    internalPassMarks !== undefined ||
    externalPassMarks !== undefined ||
    passMarks !== undefined ||
    markComponents !== undefined;

  if (!hasExamConfig) return;

  if (!subjectType || !SUBJECT_TYPES.includes(subjectType)) {
    throw new AppError(
      "subjectType must be one of THEORY, PRACTICAL, or COMPOSITE",
      400,
      "INVALID_SUBJECT_TYPE",
    );
  }

  const normalizedComponents = normalizeAndValidateMarkComponents(
    markComponents,
    subjectType,
  );
  const usingCustomComponents =
    Array.isArray(normalizedComponents) && normalizedComponents.length > 0;
  const bucketTotals = usingCustomComponents
    ? computeComponentBucketTotals(normalizedComponents)
    : null;

  const requireNonNegative = (fieldName, value) => {
    const num =
      value === "" || value === null || value === undefined
        ? undefined
        : Number(value);

    if (num === undefined || Number.isNaN(num)) {
      throw new AppError(
        `${fieldName} is required for ${subjectType} subject configuration`,
        400,
        "MISSING_EXAM_CONFIG",
      );
    }
    if (num < 0) {
      throw new AppError(
        `${fieldName} cannot be negative`,
        400,
        "NEGATIVE_MARKS",
      );
    }
    return num;
  };

  if (subjectType === "THEORY") {
    const internalMax = usingCustomComponents
      ? bucketTotals.internalMaxMarks
      : requireNonNegative("internalMaxMarks", internalMaxMarks);
    const externalMax = usingCustomComponents
      ? bucketTotals.externalMaxMarks
      : requireNonNegative("externalMaxMarks", externalMaxMarks);
    const internalPass = requireNonNegative(
      "internalPassMarks",
      internalPassMarks,
    );
    const externalPass = requireNonNegative(
      "externalPassMarks",
      externalPassMarks,
    );

    if (internalPass > internalMax) {
      throw new AppError(
        "internalPassMarks cannot exceed internalMaxMarks",
        400,
        "PASS_EXCEEDS_MAX",
      );
    }
    if (externalPass > externalMax) {
      throw new AppError(
        "externalPassMarks cannot exceed externalMaxMarks",
        400,
        "PASS_EXCEEDS_MAX",
      );
    }
  } else if (subjectType === "PRACTICAL") {
    const internalMax = usingCustomComponents
      ? bucketTotals.internalMaxMarks
      : requireNonNegative("internalMaxMarks", internalMaxMarks);
    const pass = requireNonNegative("passMarks", passMarks);

    if (pass > internalMax) {
      throw new AppError(
        "passMarks cannot exceed the applicable maximum marks",
        400,
        "PASS_EXCEEDS_MAX",
      );
    }
  } else if (subjectType === "COMPOSITE") {
    const internalMax = usingCustomComponents
      ? bucketTotals.internalMaxMarks
      : requireNonNegative("internalMaxMarks", internalMaxMarks);
    const externalMax = usingCustomComponents
      ? bucketTotals.externalMaxMarks
      : requireNonNegative("externalMaxMarks", externalMaxMarks);
    const pass = requireNonNegative("passMarks", passMarks);

    if (pass > internalMax + externalMax) {
      throw new AppError(
        "passMarks cannot exceed combined maximum marks",
        400,
        "PASS_EXCEEDS_MAX",
      );
    }
  }
};

const buildNormalizedExamFields = (body = {}) => {
  const { subjectType } = body;
  if (!subjectType) return {};

  const normalizedComponents = normalizeAndValidateMarkComponents(
    body.markComponents,
    subjectType,
  );
  const usingCustomComponents =
    Array.isArray(normalizedComponents) && normalizedComponents.length > 0;
  const bucketTotals = usingCustomComponents
    ? computeComponentBucketTotals(normalizedComponents)
    : null;

  const componentSet = usingCustomComponents
    ? { markComponents: normalizedComponents }
    : {};
  const componentUnset = usingCustomComponents ? {} : { markComponents: 1 };

  if (subjectType === "THEORY") {
    return {
      set: {
        subjectType,
        internalMaxMarks: usingCustomComponents
          ? bucketTotals.internalMaxMarks
          : body.internalMaxMarks,
        externalMaxMarks: usingCustomComponents
          ? bucketTotals.externalMaxMarks
          : body.externalMaxMarks,
        internalPassMarks: body.internalPassMarks,
        externalPassMarks: body.externalPassMarks,
        ...componentSet,
      },
      unset: { passMarks: 1, ...componentUnset },
    };
  }
  if (subjectType === "PRACTICAL") {
    return {
      set: {
        subjectType,
        internalMaxMarks: usingCustomComponents
          ? bucketTotals.internalMaxMarks
          : body.internalMaxMarks,
        passMarks: body.passMarks,
        ...componentSet,
      },
      unset: {
        externalMaxMarks: 1,
        internalPassMarks: 1,
        externalPassMarks: 1,
        ...componentUnset,
      },
    };
  }
  if (subjectType === "COMPOSITE") {
    return {
      set: {
        subjectType,
        internalMaxMarks: usingCustomComponents
          ? bucketTotals.internalMaxMarks
          : body.internalMaxMarks,
        externalMaxMarks: usingCustomComponents
          ? bucketTotals.externalMaxMarks
          : body.externalMaxMarks,
        passMarks: body.passMarks,
        ...componentSet,
      },
      unset: { internalPassMarks: 1, externalPassMarks: 1, ...componentUnset },
    };
  }
  return {};
};

module.exports = {
  SUBJECT_TYPES,
  COMPONENT_BUCKETS,
  slugifyComponentKey,
  normalizeAndValidateMarkComponents,
  computeComponentBucketTotals,
  validateExamMarksConfig,
  buildNormalizedExamFields,
};
