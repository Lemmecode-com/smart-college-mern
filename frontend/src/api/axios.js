import axios from "axios";
import { broadcastAuthInvalidation } from "../utils/authSync";

const baseURL = import.meta.env.VITE_API_BASE_URL;

if (!baseURL) {
  console.error(
    "VITE_API_BASE_URL is not defined. Please set it in your .env file.",
  );
}

const api = axios.create({
  baseURL,
  withCredentials: true, // Enable sending cookies with requests
});

const AUTH_ERROR_CODES = new Set([
  "SESSION_INVALIDATED",
  "SESSION_TERMINATED",
  "TOKEN_INVALIDATED",
  "TOKEN_BLACKLISTED",
  "TOKEN_MISSING",
  "INVALID_TOKEN",
  "TOKEN_EXPIRED",
  "UNAUTHORIZED",
]);

let responseInterceptor401CallCount = 0;

// In-flight guard to deduplicate auth invalidation broadcasts when
// multiple API requests return 401 simultaneously. Prevents N
// broadcastAuthInvalidation() calls and N AuthContext listener
// executions for a single session-expiry event.
let authInvalidationInProgress = false;
let authInvalidationTimeoutId = null;
let refreshPromise = null;
const tokenRefreshedListeners = new Set();

const AUTH_INVALIDATION_TIMEOUT_MS = 30000;

export function onTokenRefreshed(callback) {
  tokenRefreshedListeners.add(callback);
  return () => {
    tokenRefreshedListeners.delete(callback);
  };
}

function notifyTokenRefreshed() {
  tokenRefreshedListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function resetAuthInvalidationGuard() {
  authInvalidationInProgress = false;
  refreshPromise = null;
  if (authInvalidationTimeoutId) {
    clearTimeout(authInvalidationTimeoutId);
    authInvalidationTimeoutId = null;
  }
}

// Request interceptor - ensure credentials are always sent
api.interceptors.request.use(
  (config) => {
    // Mark logout requests so the response interceptor can skip broadcasting
    // auth errors for them. This prevents infinite broadcast loops when
    // performSessionInvalidation calls /auth/logout on other tabs.
    if (config.url === "/auth/logout") {
      config._skipAuthBroadcast = true;
    }

    // No need to manually add Authorization header with httpOnly cookies
    // The browser automatically sends cookies with requests
    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

// 🔒 RESPONSE INTERCEPTOR - Standardize API Response Format
// This unwraps the new standardized format so frontend code doesn't break
// Backend sends: { success: true, data: {...}, message: "..." }
// Frontend receives: Depends on the data type
api.interceptors.response.use(
  (response) => {
    // Check if response has standardized format
    if (response.data && response.data.success !== undefined) {
      const { success, data, message, pagination, error } = response.data;

      // Case 1: Response has array data - return array directly for backward compatibility
      if (Array.isArray(data)) {
        response.data = data; // Return: [...]
        response.data.pagination = pagination;
        response.data.success = success;
        response.data.message = message;
        response.data.error = error;
      }
      // Case 2: Response has nested 'data' object
      else if (data && typeof data === "object") {
        // Check if data object contains a single key with array data
        const keys = Object.keys(data);
        if (keys.length === 1 && Array.isArray(data[keys[0]])) {
          // Extract array from nested object (e.g., { departments: [...] })
          response.data = data[keys[0]];
        } else {
          // Keep the object structure for single object responses
          // Preserve data.message if the entity itself contains a message property (e.g. Inquiry, Notification)
          response.data = {
            ...data,
            success,
            message: data.message !== undefined ? data.message : message,
            apiMessage: message,
            pagination,
            error,
          };
        }
      }
      // Case 3: No 'data' field - response is already flat
      else {
        response.data = {
          ...response.data,
          message: message || response.data.message,
          pagination: pagination || response.data.pagination,
          error: error || response.data.error,
        };
      }
    }
    return response;
  },
  (error) => {
    // 🔒 STANDARDIZE ERROR FORMAT
    // Backend sends: { success: false, error: { code, message, details, data } }
    // Transform to: { success: false, message, code, details, data }
    if (error.response?.data?.error) {
      const { error: errorObj } = error.response.data;
      error.response.data.message = errorObj.message;
      error.response.data.code = errorObj.code;
      error.response.data.details = errorObj.details;
      error.response.data.data = errorObj.data;
    }

    // Handle 401 errors globally
    if (error.response?.status === 401) {
      responseInterceptor401CallCount++;
      const errorCode = error.response?.data?.code;
      const now = new Date().toISOString();
      const requestUrl = error.config?.url || "unknown";
      const originalRequest = error.config;

      console.log(
        `[AxiosResponseInterceptor] Time=${now} | URL=${requestUrl} | Status=401 | ErrorCode=${errorCode || "NONE"} | CallCount=${responseInterceptor401CallCount} | SkipBroadcast=${originalRequest?._skipAuthBroadcast || false}`
      );

      const triggerAuthInvalidation = (codeToBroadcast) => {
        if (!codeToBroadcast || !AUTH_ERROR_CODES.has(codeToBroadcast) || originalRequest?._skipAuthBroadcast) {
          return;
        }
        if (authInvalidationInProgress) {
          console.log(
            `[AxiosResponseInterceptor] 401 deduplicated | URL=${requestUrl} | ErrorCode=${codeToBroadcast} | InFlightGuard=true`
          );
        } else {
          authInvalidationInProgress = true;
          authInvalidationTimeoutId = setTimeout(() => {
            authInvalidationInProgress = false;
            authInvalidationTimeoutId = null;
          }, AUTH_INVALIDATION_TIMEOUT_MS);
          broadcastAuthInvalidation(codeToBroadcast);
        }
      };

      const canAttemptSilentRefresh =
        errorCode === "TOKEN_EXPIRED" &&
        originalRequest &&
        !originalRequest._retry &&
        !originalRequest._skipAuthRefresh &&
        requestUrl !== "/auth/refresh" &&
        requestUrl !== "/auth/logout" &&
        requestUrl !== "/auth/login";

      if (canAttemptSilentRefresh) {
        originalRequest._retry = true;
        if (!refreshPromise) {
          refreshPromise = api
            .post("/auth/refresh", null, {
              _skipAuthBroadcast: true,
              _skipAuthRefresh: true,
            })
            .then(() => {
              notifyTokenRefreshed();
            })
            .finally(() => {
              refreshPromise = null;
            });
        }

        return refreshPromise
          .then(() => api(originalRequest))
          .catch((refreshError) => {
            const refreshCode = refreshError?.response?.data?.code;
            triggerAuthInvalidation(
              refreshCode && AUTH_ERROR_CODES.has(refreshCode)
                ? refreshCode
                : errorCode,
            );
            return Promise.reject(error);
          });
      }

      if (errorCode && AUTH_ERROR_CODES.has(errorCode) && !originalRequest?._skipAuthBroadcast) {
        triggerAuthInvalidation(errorCode);
      }
    }

    return Promise.reject(error);
  },
);

export default api;
