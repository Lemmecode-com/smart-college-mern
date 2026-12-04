/**
 * Normalize division lists returned by /students/:id/valid-divisions and
 * /students/college-divisions regardless of whether Axios unwrapping produced
 * an array, a flattened object ({ divisions: [...] }), or a raw ApiResponse
 * envelope ({ data: { divisions: [...] } }).
 */
export function extractDivisionsList(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.divisions)
      ? payload.divisions
      : Array.isArray(payload?.data?.divisions)
        ? payload.data.divisions
        : [];

  const seen = new Set();
  const normalized = [];

  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
}
