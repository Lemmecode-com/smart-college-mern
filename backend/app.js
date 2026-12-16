const { initGlitchtip, Sentry } = require('./src/utils/glitchtip');
initGlitchtip();

const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const cookieParser = require("cookie-parser");
const morgan = require("morgan");

const { securityMiddleware } = require("./src/middlewares/security.middleware");
const {
  globalLimiter,
  healthCheckLimiter,
  publicLimiter,
  paymentLimiter,
  webhookLimiter,
} = require("./src/middlewares/rateLimit.middleware");
const logger = require("./src/utils/logger");
const { isLoopbackOrLocalhost } = require("./src/utils/validateUrlConfig");

const app = express();

/* ================= TRUST PROXY (nginx) & ETAG SETTINGS ================= */
// Required for express-rate-limit to get real client IP behind nginx
app.set("trust proxy", 1);
// Disable automatic Express weak ETags on API responses to prevent stale 304 browser caching.
// Note: Specialized endpoints (e.g. /api/documents) manually set res.setHeader('ETag') and
// handle conditional 304s explicitly, which remains unaffected.
app.set("etag", false);

/* ================= CORS CONFIGURATION ================= */
const rawCorsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean)
  : [];

const isProduction = process.env.NODE_ENV === "production";
const corsOrigins = isProduction
  ? rawCorsOrigins.filter((origin) => {
      try {
        const parsed = new URL(origin);
        const isLocal = isLoopbackOrLocalhost(parsed.hostname);
        const isInsecure = parsed.protocol !== "https:";
        if (isLocal || isInsecure) {
          logger.error(
            `🚨 BLOCKED: Insecure or localhost origin in production CORS configuration: ${origin}`,
          );
          return false;
        }
        return true;
      } catch (err) {
        logger.error(`🚨 BLOCKED: Malformed origin in CORS configuration: ${origin}`);
        return false;
      }
    })
  : rawCorsOrigins;

if (corsOrigins.length === 0) {
  logger.warn(
    "CORS_ORIGINS environment variable is not set or contains no valid origins. No origins will be allowed.",
  );
}

app.use(
  cors({
    credentials: true,
    origin: corsOrigins.length > 0 ? corsOrigins : false,
  }),
);
app.use(cookieParser());

/* ================= REQUEST LOGGING (MORGAN) ================= */
// Log all HTTP requests with Morgan
app.use(
  morgan("combined", {
    stream: {
      write: (message) => {
        logger.http(message.trim());
      },
    },
  }),
);

/* ================= WEBHOOK ROUTE (NEEDS RAW BODY) ================= */
// Stripe webhook needs raw body, so we handle it separately
// Rate limiting applied to prevent webhook abuse
app.use(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  webhookLimiter,
  require("./src/webhooks/stripe.webhook").handleStripeWebhook,
);

/* ================= JSON PARSER (EXCLUDES STRIPE RAW WEBHOOK) ================= */
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  }),
);

/* ================= SECURITY MIDDLEWARE ================= */
app.use(securityMiddleware);

/* ================= RATE LIMITING ================= */
// Specific limiters applied BEFORE globalLimiter to avoid double-counting
app.use("/health-check", healthCheckLimiter);
app.use("/api/public", publicLimiter);
app.use(
  "/api/public/enquiry",
  require("./src/routes/publicEnquiry.routes"),
);
app.use("/api/stripe", paymentLimiter);
app.use("/api/admin/payments", paymentLimiter);
app.use("/api/fees/structure", paymentLimiter);
// Note: /api/student/payments limiter is applied per-route in student.payment.routes.js

// Global limiter applied to remaining /api/* routes
app.use("/api/", globalLimiter);

/* ================= API CACHE-CONTROL HEADERS ================= */
// Enforce private, no-store for authenticated API endpoints to prevent stale browser caching and shared proxy leakage.
// Exclude /api/documents/ which manages its own specialized caching, ETags, and streaming headers.
app.use("/api", (req, res, next) => {
  const isDocumentsRoute =
    req.baseUrl === "/api/documents" ||
    req.path.startsWith("/documents") ||
    (req.originalUrl && req.originalUrl.startsWith("/api/documents"));

  if (!isDocumentsRoute) {
    res.setHeader("Cache-Control", "private, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Vary", "Cookie, Origin");
  }
  next();
});

/* ================= AUTH & CORE ================= */
app.use("/api/auth", require("./src/routes/auth.routes"));
app.use("/api/college", require("./src/routes/college.routes"));
app.use("/api/college", require("./src/routes/staff.routes")); // Staff account management
app.use("/api/staff", require("./src/routes/staffProfile.routes")); // Staff extended profiles
app.use("/api/master", require("./src/routes/master.routes"));
app.use("/api/hod", require("./src/routes/hod.routes")); // HOD module
app.use("/api/hod/reports", require("./src/routes/hodReport.routes")); // HOD Reports
app.use("/api/college", require("./src/routes/parentManagement.routes")); // Parent/Guardian management

/* ================= ACADEMICS ================= */
app.use("/api/departments", require("./src/routes/department.routes"));
app.use("/api/courses", require("./src/routes/course.routes"));
app.use("/api/teachers", require("./src/routes/teacher.routes"));
app.use("/api/subjects", require("./src/routes/subject.routes"));
app.use("/api/students", require("./src/routes/student.routes"));
app.use("/api/admission", require("./src/routes/admission.routes"));
app.use("/api/exam", require("./src/routes/exam.routes"));
app.use("/api/exam-schedule", require("./src/routes/examSchedule.routes")); // Exam Timetable (Step 1)
app.use("/api/marks", require("./src/routes/marks.routes"));
app.use("/api/results", require("./src/routes/semesterResult.routes"));
app.use("/api/parent", require("./src/routes/parent.routes")); // Parent Guardian
app.use("/api/users", require("./src/routes/user.routes"));
app.use("/api/timetable", require("./src/routes/timetable.routes"));
app.use("/api/leave", require("./src/routes/leave.routes"));
app.use("/api/admin/email", require("./src/routes/collegeEmailConfig.routes"));

/* ================= ATTENDANCE ================= */
app.use("/api/attendance", require("./src/routes/attendance.routes"));

/* ================= PAYMENTS & FEES ================= */
app.use(
  "/api/student/payments",
  require("./src/routes/student.payment.routes"),
);
app.use("/api/admin/payments", require("./src/routes/admin.payment.routes"));
app.use("/api/admin/payment", require("./src/routes/paymentConfig.routes"));
app.use("/api/fees/structure", require("./src/routes/feeStructure.routes"));
app.use("/api/accountant", require("./src/routes/accountant.routes")); // Accountant module

/* ================= STUDENT PROMOTION & ALUMNI ================= */
app.use("/api/promotion", require("./src/routes/promotion.routes"));
app.use("/api/promotion-policy", require("./src/routes/promotionPolicy.routes"));
app.use("/api/alumni", require("./src/routes/alumni.routes"));

/* ================= REPORTS & DASHBOARD ================= */
app.use(
  "/api/reports/dashboard",
  require("./src/routes/reportDashboard.routes"),
);
app.use("/api/reports", require("./src/routes/reports.routes"));
app.use("/api/dashboard", require("./src/routes/dashboard.routes"));
app.use("/api/notifications", require("./src/routes/notification.routes"));

/* ================= SECURITY AUDIT ================= */
app.use("/api/security-audit", require("./src/routes/securityAudit.routes"));

/* ================= AUDIT LOGS (Admin Actions) ================= */
app.use("/api/audit-logs", require("./src/routes/auditLog.routes"));

/* ================= PLATFORM SUPPORT ================= */
app.use(
  "/api/platform-support",
  require("./src/routes/platformSupport.routes")
);

/* ================= STRIPE ================= */
app.use("/api/stripe", require("./src/routes/stripe.routes"));
app.use(
  "/api/admin/stripe",
  require("./src/routes/collegeStripeConfig.routes"),
);

/* ================= RAZORPAY ================= */
app.use("/api/razorpay", require("./src/routes/razorpay.routes"));
app.use(
  "/api/admin/razorpay",
  require("./src/routes/collegeRazorpayConfig.routes"),
);

/* ================= RAZORPAY WEBHOOK (NEEDS RAW BODY) ================= */
app.use(
  "/api/razorpay/webhook",
  webhookLimiter,
  require("./src/webhooks/razorpay.webhook").handleRazorpayWebhook,
);

/* ================= PUBLIC DEPARTMENT & COURSE ROUTES ================= */
app.use("/api/public", require("./src/routes/public.department.course.routes"));

/* ================= PUBLIC RE-UPLOAD DOCUMENT ROUTES ================= */
app.use("/api/public/documents", require("./src/routes/publicDocument.routes"));

/* ================= PUBLIC REGISTRATION FEE PAYMENT ROUTES ================= */
app.use(
  "/api/public/registration-fee",
  require("./src/routes/publicRegistrationPayment.routes"),
);

/* ================= DOCUMENT CONFIGURATION ================= */
app.use("/api/document-config", require("./src/routes/documentConfig.routes"));

/* ================= DOCUMENTS ================= */
app.use("/api/documents", require("./src/routes/document.routes"));

/* ================= INQUIRIES (Landing Page & Super Admin) ================= */
app.use("/api/inquiries", require("./src/routes/inquiry.routes"));

/* ================= GENERAL SETTINGS ================= */
app.use("/api/general-settings", require("./src/routes/generalSettings.routes"));

/* ================= ENQUIRY FORM CONFIG ================= */
app.use("/api/enquiries", require("./src/routes/enquiry.routes"));

/* ================= HEALTH CHECK ROUTE ================= */
// Health check endpoint (must be before 404 handler)
app.get("/health-check", (req, res) => {
  res.json({
    success: true,
    message: "Server is running",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

/* ================= 404 HANDLER ================= */
// Handle routes that don't exist
app.use((req, res, next) => {
  const error = new Error(`Not Found - ${req.originalUrl}`);
  error.statusCode = 404;
  error.code = "NOT_FOUND";
  next(error);
});

/* ================= MULTER ERROR HANDLER ================= */
// Convert upload rejections (disallowed file type / size) into clean 400s
// instead of generic 500s, so the frontend can show a helpful message.
app.use((err, req, res, next) => {
  if (err && err.name === "MulterError") {
    return res
      .status(400)
      .json({ success: false, message: err.message || "File upload failed" });
  }
  if (err && /file (type|extension)/i.test(err.message || "")) {
    return res.status(400).json({ success: false, message: err.message });
  }
  next(err);
});

/* ================= GLOBAL ERROR HANDLER ================= */
// Must be last - handles all errors from above routes
// Note: Sentry v7+ doesn't use expressErrorHandler() - error capture is handled in error.middleware.js
app.use(require("./src/middlewares/error.middleware"));

module.exports = app;