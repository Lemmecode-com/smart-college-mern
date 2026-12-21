const rateLimit = require("express-rate-limit");
const logger = require("../utils/logger");
const {
  REGISTRATION_RESUME_LINK_MESSAGE,
  hashRegistrationResumeEmail,
} = require("../utils/registrationResume.utils");
const normalizeEmail = require("../utils/normalizeEmail");

// Use environment variables for configuration (defaults for production)
const WINDOW_MS = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 5 * 60 * 1000; // 5 minutes default
const MAX_REQUESTS = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 1000;

// Development-specific settings (more relaxed for testing)
const DEV_WINDOW_MS = 60 * 1000; // 1 minute
const DEV_MAX_REQUESTS = 1000; // 1000 requests per minute in development

/**
 * Helper function to normalize IP addresses (IPv4 and IPv6)
 * Properly handles IPv6 addresses to prevent rate limit bypass
 */
const normalizeIp = (req) => {
  const ip = req.ip || req.connection.remoteAddress || "unknown";
  // Handle IPv6 mapped to IPv4 (::ffff:127.0.0.1 -> 127.0.0.1)
  if (ip.startsWith("::ffff:")) {
    return ip.substring(7);
  }
  return ip;
};

/**
 * Generate rate limit key based on user identity (authenticated) or IP (unauthenticated)
 * For authenticated users: tracks by user ID (persists across IP changes)
 * For unauthenticated: tracks by IP address
 */
const generateRateLimitKey = (req) => {
  // If user is authenticated, use their ID
  if (req.user && req.user.id) {
    return `user:${req.user.id}`;
  }
  // Otherwise fallback to IP
  return `ip:${normalizeIp(req)}`;
};

const isRegistrationResumeLinkRequest = (req) =>
  req.method === "POST" &&
  String(req.originalUrl || "").split("?")[0].replace(/\/$/, "") ===
    "/api/public/registration-fee/resume-link";

const isEnquirySubmitRequest = (req) =>
  req.method === "POST" &&
  /^\/api\/public\/enquiry\/[^/]+\/submit$/i.test(
    String(req.originalUrl || "").split("?")[0].replace(/\/$/, ""),
  );

const isRegistrationCheckoutPaymentRequest = (req) =>
  /^\/api\/public\/registration-fee\/[^/]+\/(status|checkout|cancel-attempt|verify\/(razorpay|stripe)|mark-client-state|receipt)$/i.test(
    String(req.originalUrl || "").split("?")[0].replace(/\/$/, ""),
  );

const markRegistrationResumeLimit = (req, _res, next) => {
  req.registrationResumeRateLimited = true;
  next();
};

/**
 * Global Rate Limiter - Applied to all API routes
 * For development: 1000 req/min
 * For production: 1000 req/5min (tracked by user ID or IP)
 */
const globalLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? DEV_WINDOW_MS : WINDOW_MS,
  max: process.env.NODE_ENV === "development" ? DEV_MAX_REQUESTS : MAX_REQUESTS,
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many requests, please slow down (Development Mode)"
        : "Too many requests, please try again after 5 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => generateRateLimitKey(req),
  handler: (req, res) => {
    const identifier = req.user?.id ? `User:${req.user.id}` : `IP:${req.ip}`;
    logger.logWarning(`RATE LIMIT HIT - Global from ${identifier}`, {
      identifier,
      type: req.user?.id ? "user" : "ip",
      endpoint: req.originalUrl,
    });
    res.status(429).json({
      success: false,
      message:
        process.env.NODE_ENV === "development"
          ? "Too many requests, please slow down (Development Mode)"
          : "Too many requests, please try again after 5 minutes",
      code: "RATE_LIMIT_EXCEEDED",
    });
  },
});

const createAuthRateLimitKey = (req) => {
  const email = normalizeEmail(req.body?.email);
  if (email) {
    return `email:${email}`;
  }
  return `ip:${normalizeIp(req)}`;
};

const createAuthRateLimitHandler = (endpointLabel) => (req, res, _next, optionsUsed) => {
  const email = normalizeEmail(req.body?.email);
  const identifier = email || req.ip;
  const identifierType = email ? "email" : "ip";
  const windowMs = typeof optionsUsed?.windowMs === "number" ? optionsUsed.windowMs : 60 * 1000;
  const windowMinutes = Math.max(1, Math.round(windowMs / 60000));
  const windowLabel = windowMinutes === 1 ? "minute" : "minutes";
  const max = typeof optionsUsed?.limit === "number" ? optionsUsed.limit : 5;
  const resetTimeMs = req.rateLimit?.resetTime
    ? new Date(req.rateLimit.resetTime).getTime()
    : Date.now() + windowMs;
  const retryAfter = Math.max(1, Math.ceil((resetTimeMs - Date.now()) / 1000));

  logger.logWarning(`RATE LIMIT HIT - ${endpointLabel} endpoint from ${identifierType}: ${identifier}`, {
    identifier,
    type: identifierType,
    window: `${windowMinutes} ${windowLabel}`,
    max,
    endpoint: endpointLabel.toLowerCase(),
    retryAfter,
  });

  res.status(429).json({
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many attempts, please wait 1 minute (Development Mode)"
        : `Too many attempts, please try again after ${windowMinutes} ${windowLabel}`,
    code: "RATE_LIMIT_EXCEEDED",
    retryAfter,
    attemptsRemaining: 0,
    data: {
      retryAfter,
      attemptsRemaining: 0,
    },
  });
};

/**
 * Login Rate Limiter - Dedicated to /api/auth/login
 * For development: 30 failed attempts per minute
 * For test: 200 failed attempts per minute
 * For production: 5 failed attempts per 1 minute
 * Tracks by email when available, otherwise falls back to IP.
 */
const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === "development" ? 30 : process.env.NODE_ENV === "test" ? 200 : 5,
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many login attempts, please wait 1 minute (Development Mode)"
        : "Too many login attempts, please try again after 1 minute",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: createAuthRateLimitKey,
  handler: createAuthRateLimitHandler("Login"),
});

/**
 * Strict Rate Limiter - For OTP/password-change auth routes
 * For development: 30 requests per minute (easier testing)
 * For production: 5 requests per 15 minutes (security)
 * Tracks by email when available, otherwise falls back to IP.
 * This prevents distributed botnet/proxy attacks from bypassing account lockout.
 */
const authLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : process.env.NODE_ENV === "test" ? 60 * 1000 : 15 * 60 * 1000,
  max: process.env.NODE_ENV === "development" ? 30 : process.env.NODE_ENV === "test" ? 200 : 5,
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many login attempts, please wait 1 minute (Development Mode)"
        : "Too many login attempts, please try again after 15 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  keyGenerator: createAuthRateLimitKey,
  handler: createAuthRateLimitHandler("Auth"),
});

/**
 * Password Reset Rate Limiter - Very strict to prevent email spam
 * For development: 5 requests per minute
 * For production: 3 requests per hour
 * Always tracks by IP (users are not authenticated yet)
 */
const passwordResetLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 60 * 60 * 1000, // 1 min in dev, 1 hour in prod
  max: process.env.NODE_ENV === "development" ? 5 : 3, // 5 in dev, 3 in prod
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many password reset requests, please wait 1 minute (Development Mode)"
        : "Too many password reset requests, please try again after 1 hour",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
  handler: (req, res, next, options) => {
    const windowMs = typeof options?.windowMs === "number" ? options.windowMs : 60 * 60 * 1000;
    const retryAfter = Math.ceil(windowMs / 1000);
    const windowMinutes = Math.max(1, Math.round(windowMs / 60000));
    const windowLabel = windowMinutes === 1 ? "minute" : windowMinutes === 60 ? "hour" : "minutes";
    const windowDisplay = windowMinutes === 60 ? "1 hour" : `${windowMinutes} ${windowLabel}`;

    logger.logWarning(`RATE LIMIT HIT - Password Reset from IP: ${req.ip}`, {
      ip: req.ip,
      window: windowDisplay,
      max: options?.max || 3,
      endpoint: "password-reset",
      retryAfter,
    });
    res.status(options?.statusCode || 429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message:
        process.env.NODE_ENV === "development"
          ? "Too many password reset requests, please wait 1 minute (Development Mode)"
          : `Too many password reset requests, please try again after ${windowDisplay}`,
      retryAfter,
      attemptsRemaining: 0,
      data: {
        retryAfter,
        attemptsRemaining: 0,
      },
    });
  },
});

/**
 * Payment Rate Limiter - For Stripe/payment routes
 * For development: 30 requests per minute (testing friendly)
 * For production: 20 requests per 5 minutes (fraud prevention)
 */
const paymentLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 5 * 60 * 1000, // 1 min in dev, 5 min in prod
  max: process.env.NODE_ENV === "development" ? 30 : 20, // 30 in dev, 20 in prod
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many payment requests, please wait 1 minute (Development Mode)"
        : "Too many payment requests, please try again after 5 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => generateRateLimitKey(req),
  handler: (req, res, next, options) => {
    const identifier = req.user?.id ? `User:${req.user.id}` : `IP:${req.ip}`;
    logger.logWarning(`RATE LIMIT HIT - Payment endpoint from ${identifier}`, {
      identifier: req.user?.id || req.ip,
      type: req.user?.id ? "user" : "ip",
      window: `${options.windowMs / 60000} minutes`,
      max: options.max,
      endpoint: "payment",
    });
    res.status(options.statusCode).json({
      success: false,
      message:
        process.env.NODE_ENV === "development"
          ? "Too many payment requests, please wait 1 minute (Development Mode)"
          : "Too many payment requests, please try again after 5 minutes",
      code: "RATE_LIMIT_EXCEEDED",
    });
  },
});

/**
 * Health Check Rate Limiter - Higher limit for monitoring
 * Always tracks by IP (health checks don't have authentication)
 */
const healthCheckLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // Limit each IP to 60 requests per minute
  message: {
    success: false,
    message: "Too many health check requests",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
});

/**
 * Public Routes Limiter - For public endpoints
 * For development: 100 requests per minute
 * For production: 50 requests per 5 minutes
 * Always tracks by IP (public routes don't have authentication)
 */
const publicLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 5 * 60 * 1000, // 1 min in dev, 5 min in prod
  max: process.env.NODE_ENV === "development" ? 100 : 50, // 100 in dev, 50 in prod
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many requests, please wait 1 minute (Development Mode)"
        : "Too many requests, please try again after 5 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
  skip: (req) =>
    isRegistrationResumeLinkRequest(req) ||
    isEnquirySubmitRequest(req) ||
    isRegistrationCheckoutPaymentRequest(req),
});

/**
 * Dedicated Registration Payment Checkout / Status Limiter
 * Scoped by paymentId so multiple applicants on shared campus WiFi do not
 * exhaust a 50-req/5-min IP bucket during 8s status polling or retries.
 */
const registrationCheckoutLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 5 * 60 * 1000,
  max:
    process.env.NODE_ENV === "development"
      ? 300
      : process.env.NODE_ENV === "test"
        ? 500
        : 120,
  message: {
    success: false,
    message: "Too many payment requests, please wait a moment and try again.",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const paymentId = String(req.params?.paymentId || "").trim();
    return paymentId ? `regpay:${paymentId}` : `ip:${normalizeIp(req)}`;
  },
});

const registrationResumeIpLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
  handler: markRegistrationResumeLimit,
});

const registrationResumeEmailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    `email:${hashRegistrationResumeEmail(
      req.body?.collegeCode,
      req.body?.email,
    )}`,
  handler: markRegistrationResumeLimit,
});

/**
 * Webhook Rate Limiter - For Stripe/webhook endpoints
 * Higher limits to accommodate Stripe webhook retries
 * For development: 200 requests per minute
 * For production: 500 requests per 5 minutes
 */
const webhookLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 5 * 60 * 1000, // 1 min in dev, 5 min in prod
  max: process.env.NODE_ENV === "development" ? 200 : 500, // 200 in dev, 500 in prod
  message: {
    success: false,
    message:
      process.env.NODE_ENV === "development"
        ? "Too many webhook requests, please wait 1 minute (Development Mode)"
        : "Too many webhook requests, please try again after 5 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    // Use Stripe signature hash if available, otherwise fallback to IP
    const stripeSignature = req.headers["stripe-signature"];
    if (stripeSignature) {
      return `stripe:${stripeSignature.substring(0, 20)}`;
    }
    return `ip:${normalizeIp(req)}`;
  },
  handler: (req, res, next) => {
    const options = req.rateLimit;
    const windowMs = typeof options?.windowMs === 'number' ? options.windowMs : (60 * 60 * 1000);
    const max = typeof options?.max === 'number' ? options.max : 3;
    const identifier = req.user?.id ? `User:${req.user.id}` : `IP:${req.ip}`;
    logger.logWarning(`RATE LIMIT HIT - Password Reset from ${identifier}`, {
      ip: req.ip,
      window: `${windowMs / 60000} minutes`,
      max,
      endpoint: "password-reset",
    });
    res.status(429).json({
      success: false,
      message:
        process.env.NODE_ENV === "development"
          ? "Too many password reset requests, please wait 1 minute (Development Mode)"
          : "Too many password reset requests, please try again after 1 hour",
      code: "RATE_LIMIT_EXCEEDED",
    });
  },
});

/**
 * Session/Auth Endpoint Rate Limiter
 * For refresh tokens and change-password endpoints
 * Higher than authLimiter because these fire on every page-load (refresh)
 * and after first-login (change-password).
 *
 * For development: 500 requests per 5 minutes
 * For production: 100 requests per 5 minutes
 * Always tracks by IP.
 */
const sessionLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: process.env.NODE_ENV === "development" ? 500 : 100,
  message: {
    success: false,
    message: "Too many auth requests, please try again after 5 minutes",
    code: "RATE_LIMIT_EXCEEDED",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
  handler: (req, res, next, options) => {
    const windowMs = typeof options?.windowMs === "number" ? options.windowMs : 5 * 60 * 1000;
    const retryAfter = Math.ceil(windowMs / 1000);
    logger.logWarning(`RATE LIMIT HIT - Session endpoint from IP: ${req.ip}`, {
      ip: req.ip,
      endpoint: req.originalUrl,
      retryAfter,
    });
    res.status(options?.statusCode || 429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many auth requests, please try again after 5 minutes",
      retryAfter,
      attemptsRemaining: 0,
      data: {
        retryAfter,
        attemptsRemaining: 0,
      },
    });
  },
});

/**
 * Public Document Re-upload Limiter
 * Guards student public re-upload endpoints against DoS and memory exhaustion.
 *
 * For development: 30 requests per minute
 * For production: 10 requests per 15 minutes
 * Always tracks by IP.
 */
const documentReuploadLimiter = rateLimit({
  windowMs: process.env.NODE_ENV === "development" ? 60 * 1000 : 15 * 60 * 1000,
  max: process.env.NODE_ENV === "development" ? 30 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `ip:${normalizeIp(req)}`,
  handler: (req, res, next, options) => {
    const windowMs = typeof options?.windowMs === "number" ? options.windowMs : 15 * 60 * 1000;
    const retryAfter = Math.ceil(windowMs / 1000);
    const windowMinutes = Math.max(1, Math.round(windowMs / 60000));
    const windowLabel = windowMinutes === 1 ? "minute" : "minutes";

    logger.logWarning(`RATE LIMIT HIT - Public Document Re-upload from IP: ${req.ip}`, {
      ip: req.ip,
      endpoint: req.originalUrl,
      window: `${windowMinutes} ${windowLabel}`,
      retryAfter,
    });

    res.status(429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message:
        process.env.NODE_ENV === "development"
          ? "Too many document upload attempts, please wait 1 minute (Development Mode)"
          : `Too many document upload attempts from this network. Please try again after ${windowMinutes} ${windowLabel}.`,
      retryAfter,
    });
  },
});

/**
 * Public Enquiry Submit Rate Limiter
 * 10 submissions per 15 minutes keyed by IP + normalized collegeCode.
 */
const enquirySubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const code = String(req.params?.collegeCode || "").trim().toLowerCase();
    return `ip:${normalizeIp(req)}:college:${code}`;
  },
  handler: (req, res, _next, options) => {
    const windowMs = typeof options?.windowMs === "number" ? options.windowMs : 15 * 60 * 1000;
    const retryAfter = Math.ceil(windowMs / 1000);
    logger.logWarning("RATE LIMIT HIT - Public Enquiry Submit", {
      collegeCode: String(req.params?.collegeCode || "").trim().toLowerCase(),
      endpoint: "/api/public/enquiry/:collegeCode/submit",
      retryAfter,
    });
    res.status(429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many enquiry submissions. Please try again after 15 minutes.",
      retryAfter,
    });
  },
});

module.exports = {
  globalLimiter,
  loginLimiter,
  authLimiter,
  passwordResetLimiter,
  paymentLimiter,
  healthCheckLimiter,
  publicLimiter,
  registrationCheckoutLimiter,
  enquirySubmitLimiter,
  registrationResumeIpLimiter,
  registrationResumeEmailLimiter,
  webhookLimiter,
  sessionLimiter,
  documentReuploadLimiter,
};
