import { createContext, useEffect, useState, useRef, useCallback } from "react";
import api, { onTokenRefreshed, resetAuthInvalidationGuard } from "../api/axios";
import { logger } from "../utils/logger";
import { listenForAuthInvalidation, broadcastAuthInvalidation } from "../utils/authSync";
import { clearStudentDashboardCache } from "../utils/studentDashboardCache";

const ACCESS_TOKEN_EXPIRY_MS = 2 * 60 * 60 * 1000;
const TOKEN_EXPIRY_BUFFER_MS = 30 * 1000;

const PUBLIC_EXACT_ROUTES = new Set([
  "/",
  "/login",
  "/forgot-password",
  "/verify-otp",
  "/register",
  "/registration-payment/success",
  "/registration-payment/cancel",
]);
const PUBLIC_PREFIX_ROUTES = ["/register/", "/reupload-document/", "/enquiry/", "/embed/enquiry/"];

/**
 * Determine whether a pathname belongs to a standalone public route that should
 * not trigger /auth/me session restoration or redirect to /login on 401.
 */
export function isPublicRoutePath(pathname) {
  if (!pathname || typeof pathname !== "string") return false;
  return (
    PUBLIC_EXACT_ROUTES.has(pathname) ||
    PUBLIC_PREFIX_ROUTES.some((prefix) => pathname.startsWith(prefix))
  );
}

/**
 * Safely wipe sessionStorage and app-specific localStorage caches on logout/invalidation
 * to prevent cross-user data leakage on shared devices.
 */
const clearClientStorageCaches = () => {
  clearStudentDashboardCache();
  if (typeof window === "undefined") return;
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  try {
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith("activeSessions_") ||
          key.includes("_activeSessions_") ||
          key.startsWith("attendanceSessions_") ||
          key.includes("_attendanceSessions_") ||
          key.startsWith("todaySlots_") ||
          key.includes("_todaySlots_") ||
          key === "subjectListFilters" ||
          key.startsWith("college_logo_") ||
          key.includes("_college_logo_"))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
};

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionInvalidReason, setSessionInvalidReason] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [sessionExpiryRedirectInProgress, setSessionExpiryRedirectInProgress] = useState(false);
  const userRef = useRef(user);
  userRef.current = user;

  // Guard to prevent concurrent or duplicate session invalidation
  const isInvalidatingRef = useRef(false);
  const performSessionInvalidationCallCountRef = useRef(0);

  // Timer for proactive token refresh / expiry detection
  const tokenExpiryTimerRef = useRef(null);

   const clearTokenExpiryTimer = useCallback(() => {
     if (tokenExpiryTimerRef.current) {
       clearTimeout(tokenExpiryTimerRef.current);
       tokenExpiryTimerRef.current = null;
     }
   }, []);

const performSessionInvalidation = useCallback(async (reason = "TOKEN_EXPIRED", currentPathname = null) => {
        if (isInvalidatingRef.current) {
          console.log(
            `[performSessionInvalidation] BLOCKED by guard | CallCount=${performSessionInvalidationCallCountRef.current}`
          );
          return;
        }
        isInvalidatingRef.current = true;
        performSessionInvalidationCallCountRef.current += 1;

        // Mark that a session-expiry hard navigation is about to happen.
        // ProtectedRoute uses this state to suppress its own <Navigate>
        // while the hard redirect is in flight, preventing double navigation.
        setSessionExpiryRedirectInProgress(true);

        const now = new Date().toISOString();
        console.log(
          `[performSessionInvalidation] Time=${now} | URL=/auth/logout | CallCount=${performSessionInvalidationCallCountRef.current} | Guard=${isInvalidatingRef.current} | Reason=${reason}`
        );

        clearTokenExpiryTimer();
        setSessionInvalidReason(reason);

        try {
          await api.post("/auth/logout");
        } catch (error) {
          const errorCode = error?.response?.data?.code || error?.response?.status || "UNKNOWN";
          console.log(
            `[performSessionInvalidation] Time=${now} | URL=/auth/logout | ErrorCode=${errorCode} | CallCount=${performSessionInvalidationCallCountRef.current} | Reason=${reason}`
          );
          logger.error("Logout error:", error);
       } finally {
            resetAuthInvalidationGuard();
            setUser(null);
            clearClientStorageCaches();
            const activePathname =
              currentPathname ??
              (typeof window !== "undefined" ? window.location.pathname : null);
            const onPublicRoute = isPublicRoutePath(activePathname);
            if (!onPublicRoute) {
              window.location.href = `/login?session=expired&reason=${encodeURIComponent(reason)}`;
            }
        }
      }, [clearTokenExpiryTimer]);

   const scheduleTokenExpiryCheck = useCallback((expiresAtMs = null) => {
     clearTokenExpiryTimer();
     const remainingMs =
       typeof expiresAtMs === "number" && Number.isFinite(expiresAtMs)
         ? Math.max(0, expiresAtMs - Date.now())
         : ACCESS_TOKEN_EXPIRY_MS;
     const delayMs = Math.max(0, remainingMs - TOKEN_EXPIRY_BUFFER_MS);
     tokenExpiryTimerRef.current = setTimeout(async () => {
       if (!userRef.current) return;
       try {
         await api.post("/auth/refresh", null, {
           _skipAuthBroadcast: true,
           _skipAuthRefresh: true,
         });
         scheduleTokenExpiryCheck();
       } catch (err) {
         const errCode = err?.response?.data?.code || "TOKEN_EXPIRED";
         performSessionInvalidation(errCode);
       }
     }, delayMs);
    }, [clearTokenExpiryTimer, performSessionInvalidation]);

   useEffect(() => {
      const unsubscribeInvalidation = listenForAuthInvalidation((data) => {
        const now = new Date().toISOString();
        console.log(
          `[listenForAuthInvalidation] Time=${now} | ReceivedBroadcast | Type=${data.type} | Reason=${data.reason} | userRef.current=${!!userRef.current}`
        );
        if (userRef.current) {
          const currentPath = window.location.pathname;
          performSessionInvalidation(data.reason || "SESSION_INVALIDATED", currentPath);
        }
      });

      const unsubscribeRefresh = onTokenRefreshed(() => {
        if (userRef.current) {
          scheduleTokenExpiryCheck();
        }
      });

      return () => {
        unsubscribeInvalidation();
        unsubscribeRefresh();
        clearTokenExpiryTimer();
      };
    }, [performSessionInvalidation, clearTokenExpiryTimer, scheduleTokenExpiryCheck]);

  /* ========== LOGIN ========== */
  const login = async (credentials) => {
      // Clear any stale session-expiry guard so a fresh login session
      // can handle subsequent authentication failures normally.
      resetAuthInvalidationGuard();
      clearStudentDashboardCache();
      try {
        // Note: With httpOnly cookies, the token will be stored in the cookie automatically
        const res = await api.post("/auth/login", credentials);

// Get user info from the response (interceptor unwraps it)
        const userInfo = res.data.user || {
          id: res.data.id,
          realId: res.data.realId,
          role: res.data.role,
          college_id: res.data.college_id,
        };

// Fetch complete user data immediately after login
        let tokenExpiresAt = null;
        try {
          const profileRes = await api.get("/auth/me");
          tokenExpiresAt = profileRes.data?.tokenExpiresAt || null;
          // Store complete user data from backend
          setUser({
            id: profileRes.data.id,
            realId: profileRes.data.realId,
            role: profileRes.data.role,
            college_id: profileRes.data.college_id || null,
            email: profileRes.data.email || null,
            name: profileRes.data.name || null,
            permissions: profileRes.data.permissions || [],
          });
        } catch (profileError) {
          // Fallback to basic info if profile fetch fails
          logger.warn("Profile fetch after login failed, using basic info");
          setUser({
            id: userInfo.id,
            realId: userInfo.realId,
            role: userInfo.role,
            college_id: userInfo.college_id || null,
            email: null,
            name: null,
            permissions: [],
          });
        }

        // Return success and user data for first-login handling
        setSessionInvalidReason(null);
        setAuthError(null);
        setSessionExpiryRedirectInProgress(false);
        scheduleTokenExpiryCheck(tokenExpiresAt);
        return {
          success: true,
          user: userInfo
        };
      } catch (error) {
    const errorData = error?.response?.data || {};
    const userId = errorData?.user?.id;
    const realId = errorData?.user?.realId;
    const user = userId ? { id: userId, realId } : undefined;

    return {
      success: false,
      message:
        errorData.message ||
        errorData.error?.message ||
        "Login failed",
      code:
        errorData.code ||
        errorData.error?.code ||
        null,
      user,
      lockedUntil:
        errorData.data?.lockedUntil ||
        errorData.error?.data?.lockedUntil ||
        errorData.details?.lockedUntil ||
        errorData.lockedUntil,
      attemptsRemaining:
        errorData.data?.attemptsRemaining ??
        errorData.details?.attemptsRemaining ??
        errorData.error?.data?.attemptsRemaining ??
        errorData.attemptsRemaining,
      retryAfter:
        errorData.retryAfter ??
        errorData.data?.retryAfter ??
        errorData.details?.retryAfter ??
        errorData.error?.data?.retryAfter,
    };
  }
  };

  /* ========== LOGOUT ========== */
  const logout = async () => {
    clearTokenExpiryTimer();
    setAuthError(null);
    clearStudentDashboardCache();
    try {
      await api.post("/auth/logout");
    } catch (error) {
      logger.error("Logout error:", error);
    } finally {
      setUser(null);
      clearClientStorageCaches();
    }
  };

const logoutDueToSessionInvalidation = async () => {
    // Consolidated into performSessionInvalidation().
    // This function is retained only for backward compatibility with
    // any external callers. It delegates to the single session-expiry
    // handler to avoid duplicate navigation logic.
    if (isInvalidatingRef.current) return;
    const currentPath = typeof window !== "undefined" ? window.location.pathname : null;
    await performSessionInvalidation("SESSION_INVALIDATED", currentPath);
   };

    const checkAuthStatus = useCallback(async (isCancelled) => {
      const currentPath = window.location.pathname;
      try {
        const res = await api.get("/auth/me");
        if (!isCancelled || !isCancelled()) {
          setUser({
            id: res.data.id,
            realId: res.data.realId,
            role: res.data.role,
            college_id: res.data.college_id || null,
            email: res.data.email || null,
            name: res.data.name || null,
            permissions: res.data.permissions || [],
          });
          setAuthError(null);
          setSessionExpiryRedirectInProgress(false);
          scheduleTokenExpiryCheck(res.data?.tokenExpiresAt || null);
        }
      } catch (error) {
        if (!isCancelled || !isCancelled()) {
          const isNetworkError = !error.response || error.code === "ERR_NETWORK";
          if (isNetworkError) {
            logger.error(
              "Auth check network error:",
              error.message || "No response received",
            );
            setUser(null);
            setAuthError({
              code: "NETWORK_ERROR",
              message: "Unable to connect to the server. Check your internet connection.",
            });
            return;
          }

          if (error.response?.status !== 401) {
            logger.error(
              "Auth check error:",
              error.response?.status || error.message,
            );
          }
          setUser(null);
          setAuthError(null);

          const errorCode = error.response?.data?.code;
          const now = new Date().toISOString();
          const AUTH_ERROR_CODES = new Set([
            "SESSION_INVALIDATED",
            "TOKEN_INVALIDATED",
            "TOKEN_BLACKLISTED",
            "TOKEN_MISSING",
            "INVALID_TOKEN",
            "UNAUTHORIZED",
            "TOKEN_EXPIRED",
          ]);
          if (errorCode && AUTH_ERROR_CODES.has(errorCode)) {
            console.log(
              `[checkAuthStatus] Time=${now} | URL=/auth/me | Status=401 | ErrorCode=${errorCode} | RedirectingToLogin`
            );
            if (typeof window !== "undefined") {
              const alreadyOnLoginExpired =
                currentPath === "/login" &&
                window.location.search.includes("session=expired");
              if (!alreadyOnLoginExpired) {
                // The Axios response interceptor already broadcasts auth
                // invalidation for this same 401. When userRef.current is
                // truthy (user already authenticated), the AuthContext
                // listener will call performSessionInvalidation(). Calling
                // it again from here would create a second independent
                // session-expiry entry point for the same event.
                //
                // When userRef.current is null (initial auth restore on
                // app mount), the listener skips the call because no user
                // is loaded yet. In that case we must trigger the
                // session-expiry workflow ourselves.
                if (!userRef.current) {
                  performSessionInvalidation(errorCode, currentPath);
                }
              }
            }
          }
        }
      } finally {
        if (!isCancelled || !isCancelled()) {
          setLoading(false);
        }
      }
    }, [performSessionInvalidation, scheduleTokenExpiryCheck]);

    const retryAuthCheck = useCallback(() => {
      setAuthError(null);
      checkAuthStatus();
    }, [checkAuthStatus]);

    /* ========== RESTORE SESSION ========== */
    useEffect(() => {
      let isCancelled = false;

      const run = async () => {
        if (
          typeof window !== "undefined" &&
          isPublicRoutePath(window.location.pathname)
        ) {
          setLoading(false);
          return;
        }

        await checkAuthStatus(() => isCancelled);
      };

      run();

      return () => {
        isCancelled = true;
        clearTokenExpiryTimer();
      };
    }, [checkAuthStatus, clearTokenExpiryTimer]);

   const clearSessionInvalidReason = useCallback(() => {
    setSessionInvalidReason(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionInvalidReason,
        authError,
        sessionExpiryRedirectInProgress,
        clearSessionInvalidReason,
        retryAuthCheck,
        login,
        logout,
        logoutDueToSessionInvalidation,
        hasPermission: (resource, action) => (user?.permissions || []).some((p) => p.resource === resource && p.action === action),
        isAuthenticated: Boolean(user),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
