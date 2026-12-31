/**
 * Extracts a human-readable error message from an Axios error, including
 * responses requested with `responseType: "blob"` where `error.response.data`
 * is a `Blob` containing JSON.
 *
 * @param {unknown} err
 * @param {string} fallback
 * @returns {Promise<string>}
 */
export async function extractBlobErrorMessage(err, fallback = "Request failed") {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      const text = await data.text();
      const parsed = JSON.parse(text);
      return parsed?.error?.message || parsed?.message || fallback;
    } catch {
      return fallback;
    }
  }
  return data?.error?.message || data?.message || err?.message || fallback;
}
