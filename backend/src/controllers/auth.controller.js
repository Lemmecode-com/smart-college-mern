const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const mongoose = require("mongoose");
const logger = require("../utils/logger");

const Student = require("../models/student.model");
const Teacher = require("../models/teacher.model");
const User = require("../models/user.model");
const RefreshToken = require("../models/refreshToken.model");
const TokenBlacklist = require("../models/tokenBlacklist.model");
const PasswordReset = require("../models/passwordReset.model");
const AuthSession = require("../models/authSession.model");
const GeneralSettings = require("../models/generalSettings.model");
const AppError = require("../utils/AppError");
const normalizeEmail = require("../utils/normalizeEmail");
const {
  validatePassword,
  passwordValidationMessage,
  getPasswordValidationMessage,
} = require("../utils/validators");
const {
  createAndSendOTP,
  verifyOTP,
  markOTPAsUsed,
  checkRateLimit,
} = require("../services/otp.service");
const securityAuditService = require("../services/securityAudit.service");

const DEFAULT_MAX_LOGIN_ATTEMPTS = 5;
const DEFAULT_MIN_PASSWORD_LENGTH = 8;
const DEFAULT_PASSWORD_EXPIRY_DAYS = 90;
const DEFAULT_AUTO_DISABLE_INACTIVE_DAYS = 180;
const LOGIN_LOCKOUT_MINUTES = parseInt(process.env.LOGIN_LOCKOUT_MINUTES, 10) || 1;
const LOCKOUT_DURATION_MS = LOGIN_LOCKOUT_MINUTES * 60 * 1000;

const getCollegeAuthSettings = async (collegeId) => {
  const DEFAULT_POLICY = {
    maxLoginAttempts: DEFAULT_MAX_LOGIN_ATTEMPTS,
    minPasswordLength: DEFAULT_MIN_PASSWORD_LENGTH,
    passwordExpiryDays: DEFAULT_PASSWORD_EXPIRY_DAYS,
    autoDisableInactiveDays: DEFAULT_AUTO_DISABLE_INACTIVE_DAYS,
  };

  if (!collegeId) return DEFAULT_POLICY;

  try {
    const settings = await GeneralSettings.findOne({ college_id: collegeId }).lean();
    if (!settings) return DEFAULT_POLICY;
    return {
      maxLoginAttempts:
        typeof settings.maxLoginAttempts === "number"
          ? settings.maxLoginAttempts
          : DEFAULT_MAX_LOGIN_ATTEMPTS,
      minPasswordLength:
        typeof settings.minPasswordLength === "number"
          ? settings.minPasswordLength
          : DEFAULT_MIN_PASSWORD_LENGTH,
      passwordExpiryDays:
        typeof settings.passwordExpiryDays === "number"
          ? settings.passwordExpiryDays
          : DEFAULT_PASSWORD_EXPIRY_DAYS,
      autoDisableInactiveDays:
        typeof settings.autoDisableInactiveDays === "number"
          ? settings.autoDisableInactiveDays
          : DEFAULT_AUTO_DISABLE_INACTIVE_DAYS,
    };
  } catch (err) {
    logger.logError("Failed to load GeneralSettings for auth policy", {
      error: err.message,
      collegeId,
    });
    return DEFAULT_POLICY;
  }
};

const isPasswordExpired = (user, passwordExpiryDays) => {
  if (!user || user.role === "SUPER_ADMIN") return false;
  if (!passwordExpiryDays || typeof passwordExpiryDays !== "number") return false;

  const lastChanged = user.passwordChangedAt
    ? new Date(user.passwordChangedAt)
    : (user.createdAt ? new Date(user.createdAt) : new Date(0));

  const expiryDurationMs = passwordExpiryDays * 24 * 60 * 60 * 1000;
  return Date.now() - lastChanged.getTime() > expiryDurationMs;
};

const sendPasswordExpiredResponse = (res, user, passwordExpiryDays) => {
  return res.status(403).json({
    success: false,
    code: "PASSWORD_EXPIRED",
    message: `Your password has expired (policy: ${passwordExpiryDays} days). Please reset or change your password to continue.`,
    passwordExpired: true,
    mustChangePassword: true,
    user: {
      id: user._id,
      email: user.email,
      role: user.role,
    },
  });
};

const isAccountLocked = (record) => {
  if (!record) return false;
  if (!record.lockedUntil) return false;
  return new Date() < new Date(record.lockedUntil);
};

const throwAccountLockedError = (record) => {
  const remainingSeconds = Math.max(
    0,
    Math.ceil((new Date(record.lockedUntil) - new Date()) / 1000)
  );
  const remainingMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));
  const remainingLabel = remainingMinutes === 1 ? "minute" : "minutes";
  throw new AppError(
    `Account locked due to multiple failed login attempts. Try again in ${remainingMinutes} ${remainingLabel}.`,
    423,
    "ACCOUNT_LOCKED",
    {
      lockedUntil: record.lockedUntil.toISOString(),
      retryAfter: remainingSeconds,
      attemptsRemaining: 0,
    }
  );
};

const throwInvalidCredentialsError = (nextAttempts, maxAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS) => {
  const effectiveMax =
    typeof maxAttempts === "number" ? maxAttempts : DEFAULT_MAX_LOGIN_ATTEMPTS;
  const remaining = Math.max(0, effectiveMax - nextAttempts);
  if (remaining <= 2 && remaining > 0) {
    throw new AppError(
      `Invalid credentials. Caution: Only ${remaining} login attempt${remaining > 1 ? "s" : ""} remaining before your account is temporarily locked!`,
      401,
      "INVALID_CREDENTIALS",
      { attemptsRemaining: remaining }
    );
  }
  throw new AppError("Invalid credentials", 401, "INVALID_CREDENTIALS", {
    attemptsRemaining: remaining,
  });
};

const incrementLoginAttempts = async (Model, id, maxAttempts = DEFAULT_MAX_LOGIN_ATTEMPTS) => {
  const effectiveMax =
    typeof maxAttempts === "number" ? maxAttempts : DEFAULT_MAX_LOGIN_ATTEMPTS;
  const attempts = (await Model.findById(id).select("loginAttempts")) || {};
  const next = (attempts.loginAttempts || 0) + 1;
  const update =
    next >= effectiveMax
      ? { loginAttempts: next, lockedUntil: new Date(Date.now() + LOCKOUT_DURATION_MS) }
      : { loginAttempts: next };
  await Model.findByIdAndUpdate(id, update);
  return next;
};

const resetLoginAttempts = async (Model, id) => {
  await Model.findByIdAndUpdate(id, { $unset: { loginAttempts: 1, lockedUntil: 1 } });
};

const ALLOWED_STUDENT_LOGIN_STATUSES = new Set([
  "APPROVED",
  "OFFER_MADE",
  "SEAT_CONFIRMED",
  "ENROLLED",
  "ALUMNI",
]);

const findLinkedStudentForUser = async (user) => {
  if (!user?._id) return null;

  const byUserId = await Student.findOne({ user_id: user._id });
  if (byUserId) return byUserId;

  if (!user.email) return null;
  const emailQuery = { email: user.email };
  if (user.college_id) {
    emailQuery.college_id = user.college_id;
  }
  return Student.findOne(emailQuery);
};

const assertStudentLoginAllowed = (student, email, req) => {
  if (!student) return;

  const logBlockedAttempt = (reason) => {
    if (email && req) {
      securityAuditService
        .logLoginFailed(email, req, reason)
        .catch((err) => console.error("Audit log failed:", err));
    }
  };

  if (student.status === "PENDING" || student.status === "PENDING_PAYMENT") {
    logBlockedAttempt("ACCOUNT_PENDING_APPROVAL");
    throw new AppError(
      "Your account is awaiting admin approval. Please check your email for approval confirmation.",
      403,
      "ACCOUNT_PENDING_APPROVAL",
    );
  }

  if (student.status === "REJECTED") {
    logBlockedAttempt("ACCOUNT_REJECTED");
    throw new AppError(
      `Your account has been rejected. Reason: ${student.rejectionReason || "Contact admin for details"}`,
      403,
      "ACCOUNT_REJECTED",
    );
  }

  if (["DEACTIVATED", "DELETED", "INACTIVE"].includes(student.status)) {
    logBlockedAttempt("ACCOUNT_DEACTIVATED");
    throw new AppError(
      "Your account has been deactivated. Please contact the administrator to reactivate your account.",
      403,
      "ACCOUNT_DEACTIVATED",
    );
  }

  if (!ALLOWED_STUDENT_LOGIN_STATUSES.has(student.status)) {
    logBlockedAttempt("ACCOUNT_NOT_APPROVED");
    throw new AppError(
      "Your account is not approved for login yet.",
      403,
      "ACCOUNT_NOT_APPROVED",
    );
  }
};

const authenticateUserRecord = async ({ user, password, email, req, res, linkedStudentOverride = null }) => {
  if (isAccountLocked(user)) {
    throwAccountLockedError(user);
  }

  const authPolicy = await getCollegeAuthSettings(user.college_id);

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    const nextAttempts = await incrementLoginAttempts(
      User,
      user._id,
      authPolicy.maxLoginAttempts
    );
    securityAuditService
      .logLoginFailed(email, req, "INVALID_CREDENTIALS")
      .catch((err) => console.error("Audit log failed:", err));
    throwInvalidCredentialsError(nextAttempts, authPolicy.maxLoginAttempts);
  }

  await resetLoginAttempts(User, user._id);

  // 🔒 Check if account is deactivated
  if (user.isActive === false) {
    throw new AppError(
      "Your account has been deactivated. Please contact the administrator to reactivate your account.",
      403,
      "ACCOUNT_DEACTIVATED",
    );
  }

  // 🔒 Enforce Student admission lifecycle status even when a User record exists
  if (user.role === "STUDENT") {
    const linkedStudent = linkedStudentOverride || await findLinkedStudentForUser(user);
    if (linkedStudent) {
      assertStudentLoginAllowed(linkedStudent, email, req);
    }
  }

  // 🔒 Check if password has expired (skip for SUPER_ADMIN)
  if (isPasswordExpired(user, authPolicy.passwordExpiryDays)) {
    return sendPasswordExpiredResponse(res, user, authPolicy.passwordExpiryDays);
  }

  // 🔒 Force password change on first login (skip for students)
  if (user.role !== "STUDENT" && user.mustChangePassword === true) {
    // Don't issue tokens — require password change first
    return res.status(403).json({
      success: false,
      code: "MUST_CHANGE_PASSWORD",
      message: "You must change your temporary password on first login",
      user: { id: user._id },
    });
  }

  // 🔒 SECURITY AUDIT: Log successful login
  securityAuditService
    .logLoginSuccess(user, req)
    .catch((err) => console.error("Audit log failed:", err));
  return sendTokens(res, user._id, user.role, user.college_id, user.tokenVersion || 0, req);
};

/**
 * COMMON LOGIN
 * Now generates both access token (short-lived) and refresh token (long-lived)
 */
exports.login = async (req, res, next) => {
  try {
    const { email: rawEmail, password } = req.body;
    const email = normalizeEmail(rawEmail);

    // 1️⃣ SUPER / COLLEGE ADMIN / STAFF / LINKED STUDENT USER
    const user = await User.findOne({ email });
    if (user) {
      return await authenticateUserRecord({ user, password, email, req, res });
    }

    // 2️⃣ TEACHER
    const teacher = await Teacher.findOne({ email, status: "ACTIVE" });
    if (teacher) {
      if (isAccountLocked(teacher)) {
        throwAccountLockedError(teacher);
      }

      const authPolicy = await getCollegeAuthSettings(teacher.college_id);

      const isMatch = await bcrypt.compare(password, teacher.password);
      if (!isMatch) {
        const nextAttempts = await incrementLoginAttempts(
          Teacher,
          teacher._id,
          authPolicy.maxLoginAttempts
        );
        securityAuditService
          .logLoginFailed(email, req, "INVALID_CREDENTIALS")
          .catch((err) => console.error("Audit log failed:", err));
        throwInvalidCredentialsError(nextAttempts, authPolicy.maxLoginAttempts);
      }

      await resetLoginAttempts(Teacher, teacher._id);

      const linkedUser = await User.findOne({ email, role: "TEACHER" });
      if (linkedUser) {
        if (isPasswordExpired(linkedUser, authPolicy.passwordExpiryDays)) {
          return sendPasswordExpiredResponse(res, linkedUser, authPolicy.passwordExpiryDays);
        }
        if (linkedUser.mustChangePassword === true) {
          return res.status(403).json({
            success: false,
            code: "MUST_CHANGE_PASSWORD",
            message: "You must change your temporary password on first login",
            user: { id: linkedUser._id },
          });
        }
        securityAuditService
          .logLoginSuccess(linkedUser, req)
          .catch((err) => console.error("Audit log failed:", err));
        return sendTokens(
          res,
          linkedUser._id,
          linkedUser.role,
          linkedUser.college_id || teacher.college_id,
          linkedUser.tokenVersion || 0,
          req,
        );
      }

      securityAuditService
        .logLoginSuccess(teacher, req)
        .catch((err) => console.error("Audit log failed:", err));
      return sendTokens(res, teacher._id, "TEACHER", teacher.college_id, 0, req);
    }

    // 3️⃣ STUDENT fallback (when Student record exists without matching User email)
    const student = await Student.findOne({ email });
    if (student) {
      if (student.user_id) {
        const linkedUser = await User.findById(student.user_id);
        if (linkedUser) {
          return await authenticateUserRecord({
            user: linkedUser,
            password,
            email,
            req,
            res,
            linkedStudentOverride: student,
          });
        }
      }

      assertStudentLoginAllowed(student, email, req);
    }

    throw new AppError("User not found or not approved", 404, "USER_NOT_FOUND");
  } catch (error) {
    next(error);
  }
};

/**
 * LOGOUT - Clear tokens and revoke refresh token
 */
exports.logout = async (req, res, next) => {
  try {
    const accessToken = req.cookies.token;
    const refreshToken = req.cookies.refreshToken;

    let decodedAccess = null;
    if (accessToken) {
      try {
        decodedAccess = jwt.verify(accessToken, process.env.JWT_SECRET, {
          ignoreExpiration: true,
        });
      } catch (error) {
        decodedAccess = null;
      }
    }

    let decodedRefresh = null;
    if (refreshToken) {
      try {
        decodedRefresh = jwt.verify(
          refreshToken,
          process.env.JWT_REFRESH_SECRET,
          { ignoreExpiration: true },
        );
      } catch (error) {
        decodedRefresh = null;
      }
    }

    const userId = req.user?.id || decodedAccess?.id || decodedRefresh?.id || null;
    const userRole = req.user?.role || decodedAccess?.role || null;
    const collegeId = req.user?.college_id || decodedAccess?.college_id || null;
    const sessionId = req.sessionId || decodedAccess?.sessionId || null;

    if (accessToken && decodedAccess?.exp && userId) {
      try {
        await TokenBlacklist.create({
          token: accessToken,
          tokenType: "access",
          user_id: userId,
          expiresAt: new Date(decodedAccess.exp * 1000),
          reason: "LOGOUT",
        });
      } catch (error) {
        logger.logError("Error blacklisting access token", { error: error.message });
      }
    }

    if (sessionId) {
      const sessionFilter = userId ? { sessionId, user_id: userId } : { sessionId };
      await AuthSession.findOneAndUpdate(
        sessionFilter,
        { $set: { isActive: false } },
      );
    }

    if (refreshToken) {
      const hashedRefreshToken = crypto
        .createHash("sha256")
        .update(refreshToken)
        .digest("hex");

      await RefreshToken.findOneAndUpdate(
        { token: hashedRefreshToken },
        { isRevoked: true },
      );

      if (!sessionId) {
        await AuthSession.findOneAndUpdate(
          { refreshTokenHash: hashedRefreshToken, isActive: true },
          { $set: { isActive: false } },
        );
      }
    }

    if (userId) {
      let userEmail = req.user?.email || "unknown@user";
      let resolvedRole = userRole;
      let resolvedCollegeId = collegeId;

      if (!req.user?.email || !resolvedRole) {
        const User = require("../models/user.model");
        const user = await User.findById(userId)
          .select("email role college_id")
          .lean();
        if (user) {
          userEmail = user.email || userEmail;
          resolvedRole = resolvedRole || user.role;
          resolvedCollegeId = resolvedCollegeId || user.college_id;
        }
      }

      logger.logInfo("Session deactivated", {
        sessionId,
        userId,
        role: resolvedRole,
        college_id: resolvedCollegeId,
      });

      await securityAuditService.logLogout(
        {
          id: userId,
          email: userEmail,
          role: resolvedRole,
          college_id: resolvedCollegeId,
        },
        req,
        "Session ended",
      );
    }

    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    res.clearCookie("refreshToken", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });

    res.json({
      success: true,
      message: "Logout successful. All tokens invalidated.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * REFRESH ACCESS TOKEN
 * Generate new access token using valid refresh token
 */
exports.refreshToken = async (req, res, next) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
      throw new AppError("Refresh token missing", 401, "REFRESH_TOKEN_MISSING");
    }

    const hashedRefreshToken = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    const tokenRecord = await RefreshToken.findOne({
      token: hashedRefreshToken,
      isRevoked: false,
    });

    if (!tokenRecord) {
      throw new AppError(
        "Invalid or revoked refresh token",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    if (new Date() > tokenRecord.expiresAt) {
      await RefreshToken.deleteOne({ _id: tokenRecord._id });
      throw new AppError("Refresh token expired", 401, "REFRESH_TOKEN_EXPIRED");
    }

    let decodedRefresh;
    try {
      decodedRefresh = jwt.verify(
        refreshToken,
        process.env.JWT_SECRET + "_REFRESH",
      );
    } catch (error) {
      if (error.name === "TokenExpiredError") {
        await RefreshToken.deleteOne({ _id: tokenRecord._id });
        throw new AppError("Refresh token expired", 401, "REFRESH_TOKEN_EXPIRED");
      }
      throw new AppError(
        "Invalid or revoked refresh token",
        401,
        "INVALID_REFRESH_TOKEN",
      );
    }

    const sessionId = decodedRefresh?.sessionId;

    if (sessionId) {
      const session = await AuthSession.findOne({
        sessionId,
        user_id: tokenRecord.user_id,
      });

      if (!session || !session.isActive) {
        throw new AppError(
          "Your session has expired because your account was accessed from another location.",
          401,
          "SESSION_INVALIDATED",
        );
      }

      await AuthSession.findOneAndUpdate(
        { sessionId, user_id: tokenRecord.user_id, isActive: true },
        { $set: { lastActivityAt: new Date() } },
      ).catch((err) => {
        logger.logError("Failed to update AuthSession lastActivityAt", {
          error: err.message,
          sessionId,
          userId: tokenRecord.user_id,
        });
      });
    }

    let tokenUser = await User.findById(tokenRecord.user_id)
      .select("role college_id isActive tokenVersion email")
      .lean();

    if (!tokenUser && decodedRefresh?.role === "TEACHER") {
      const teacherRecord = await Teacher.findById(tokenRecord.user_id)
        .select("status college_id email")
        .lean();
      if (teacherRecord) {
        tokenUser = {
          role: "TEACHER",
          college_id: teacherRecord.college_id,
          isActive: teacherRecord.status === "ACTIVE",
          tokenVersion: 0,
          email: teacherRecord.email,
        };
      }
    }

    if (
      decodedRefresh?.tokenVersion !== undefined &&
      tokenUser &&
      decodedRefresh.tokenVersion < (tokenUser.tokenVersion || 0)
    ) {
      throw new AppError(
        "Token invalidated by password change. Please login again.",
        401,
        "TOKEN_INVALIDATED",
      );
    }

    if (tokenUser && tokenUser.isActive === false) {
      throw new AppError(
        "Your account has been deactivated. Please contact the administrator to reactivate your account.",
        401,
        "ACCOUNT_DEACTIVATED",
      );
    }

    if (tokenUser && tokenUser.role === "STUDENT") {
      const linkedStudent = await findLinkedStudentForUser(tokenUser);
      if (linkedStudent) {
        assertStudentLoginAllowed(linkedStudent);
      }
    }

    logger.logInfo("Token refreshed", {
      sessionId,
      userId: tokenRecord.user_id,
    });

    const newAccessToken = jwt.sign(
      {
        id: tokenRecord.user_id,
        role: tokenUser?.role || decodedRefresh?.role,
        college_id: tokenUser?.college_id || decodedRefresh?.college_id,
        tokenVersion: tokenUser?.tokenVersion || 0,
        sessionId,
      },
      process.env.JWT_SECRET,
      { expiresIn: getAccessTokenExpiry() },
    );

    res.cookie("token", newAccessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: getAccessTokenExpiryMs(),
      sameSite: "strict",
    });

    res.json({
      success: true,
      message: "Token refreshed successfully",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * REQUEST PASSWORD RESET OTP
 */
exports.requestPasswordReset = async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body.email);

    if (!email) {
      throw new AppError("Email is required", 400, "MISSING_EMAIL");
    }

    // ✅ FIND USER FIRST (Email must exist)
    let user = await User.findOne({ email });
    let userType = "User";

    if (!user) {
      user = await Student.findOne({ email });
      userType = "Student";
    }

    if (!user) {
      user = await Teacher.findOne({ email });
      userType = "Teacher";
    }

    // ❌ Email doesn't exist in database
    if (!user) {
      throw new AppError("Email not found in database", 404, "EMAIL_NOT_FOUND");
    }

    // ✅ CHECK RATE LIMIT (Prevent duplicate requests)
    const rateLimit = await checkRateLimit(email);
    if (!rateLimit.allowed) {
      throw new AppError(rateLimit.message, 429, "RATE_LIMIT_EXCEEDED", {
        attemptsRemaining: 0,
        retryAfter: rateLimit.retryAfter,
      });
    }

    // ✅ Check if there's already an active OTP for this email
    const existingOTP = await PasswordReset.findOne({
      email,
      isUsed: false,
      expiresAt: { $gt: new Date() },
    });

    if (existingOTP) {
      const minutesLeft = Math.floor(
        (existingOTP.expiresAt - new Date()) / 60000,
      );
      return res.json({
        success: true,
        message: `OTP already sent! Please check your email. Valid for ${minutesLeft} more minutes.`,
        otpAlreadySent: true,
        attemptsRemaining: rateLimit.attemptsRemaining,
      });
    }

    // ✅ Create and send OTP
    await createAndSendOTP(email, userType);

    res.json({
      success: true,
      message: "OTP sent successfully to your email.",
      attemptsRemaining: Math.max(0, (rateLimit.attemptsRemaining || 1) - 1),
    });
  } catch (error) {
    console.error("❌ Password Reset Error:", error.message);
    next(error);
  }
};

/**
 * VERIFY OTP AND RESET PASSWORD
 */
exports.verifyOTPAndResetPassword = async (req, res, next) => {
  try {
    const { email: rawEmail, otp, newPassword } = req.body;
    const email = normalizeEmail(rawEmail);

    if (!email || !otp || !newPassword) {
      throw new AppError(
        "Email, OTP, and new password are required",
        400,
        "MISSING_FIELDS",
      );
    }

    if (!validatePassword(newPassword)) {
      throw new AppError(passwordValidationMessage, 400, "WEAK_PASSWORD");
    }

    // Verify OTP
    const result = await verifyOTP(email, otp);

    if (!result.valid) {
      const errorCode = result.code === "OTP_MAX_ATTEMPTS" ? "OTP_MAX_ATTEMPTS" : "INVALID_OTP";
      throw new AppError(result.message, 400, errorCode, {
        attemptsRemaining: result.attemptsRemaining,
      });
    }

    // Find user and update password
    let user = await User.findOne({ email });

    if (!user) {
      user = await Student.findOne({ email });
    }

    if (!user) {
      user = await Teacher.findOne({ email });
    }

    if (!user) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    const authPolicy = await getCollegeAuthSettings(user.college_id);
    if (!validatePassword(newPassword, authPolicy.minPasswordLength)) {
      throw new AppError(
        getPasswordValidationMessage(authPolicy.minPasswordLength),
        400,
        "WEAK_PASSWORD"
      );
    }

    // Update password
    user.password = newPassword; // Will be hashed by pre-save hook
    user.passwordChangedAt = new Date();
    await user.save();

    // Invalidate all existing tokens by bumping version
    await User.findByIdAndUpdate(user._id, { $inc: { tokenVersion: 1 } });

    // Also revoke all refresh tokens
    await RefreshToken.updateMany({ user_id: user._id }, { isRevoked: true });

    // Also deactivate all auth sessions
    await AuthSession.updateMany(
      { user_id: user._id },
      { $set: { isActive: false } },
    );

    logger.logInfo("Sessions invalidated on password reset", {
      userId: user._id,
      reason: "PASSWORD_RESET",
    });

    // Mark OTP as used
    await markOTPAsUsed(result.record._id);

    res.json({
      success: true,
      message:
        "Password reset successfully. Please login with your new password.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * CHANGE PASSWORD (First Login or Any Time)
 * Authenticated user OR first-login user (with userId) can change password
 * Body: { userId?, currentPassword, newPassword }
 */
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword, userId } = req.body;

    // Validate inputs
    if (!currentPassword || !newPassword) {
      return next(
        new AppError("Current password and new password are required", 400, "MISSING_FIELDS")
      );
    }

    // Determine userId: from JWT (authenticated) OR from body (first-login)
    const effectiveUserId = req.user?.id || userId;

    if (!effectiveUserId) {
      return next(new AppError("User ID is required", 400, "MISSING_USER_ID"));
    }

    // Validate user ID format (must be a valid MongoDB ObjectId)
    if (!mongoose.Types.ObjectId.isValid(effectiveUserId)) {
      return next(new AppError("Invalid user ID format", 400, "INVALID_ID"));
    }

    // Find user in User collection first (for staff/college admin/super admin)
    let user = await User.findById(effectiveUserId);

    if (!user) {
      // Check Teacher collection (unlikely for first-login but allow)
      const Teacher = require("../models/teacher.model");
      user = await Teacher.findOne({ user_id: effectiveUserId });
    }

    if (!user) {
      // Check Student collection
      const Student = require("../models/student.model");
      user = await Student.findOne({ user_id: effectiveUserId });
    }

    if (!user) {
      throw new AppError("User not found", 404, "USER_NOT_FOUND");
    }

    // Validate new password strength using college policy
    const authPolicy = await getCollegeAuthSettings(user.college_id || req.college_id);
    if (!validatePassword(newPassword, authPolicy.minPasswordLength)) {
      return next(
        new AppError(
          getPasswordValidationMessage(authPolicy.minPasswordLength),
          400,
          "WEAK_PASSWORD"
        )
      );
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      await securityAuditService.logPasswordChangeFailed(user, req, "INVALID_CURRENT_PASSWORD");
      throw new AppError("Current password is incorrect", 401, "INVALID_CURRENT_PASSWORD");
    }

    // Update password
    user.password = newPassword;
    user.passwordChangedAt = new Date();
    if (user.mustChangePassword !== undefined) {
      user.mustChangePassword = false; // ✅ Clear flag on successful change
    }
    await user.save();

    // 🔒 SECURITY AUDIT: Log successful password change
    await securityAuditService.logPasswordChangeSuccess(user, req);

    // Clear all existing tokens to force re-login with new password
    await RefreshToken.updateMany({ user_id: effectiveUserId }, { isRevoked: true });

    // Also deactivate all auth sessions
    await AuthSession.updateMany(
      { user_id: effectiveUserId },
      { $set: { isActive: false } },
    );

    res.json({
      success: true,
      message: "Password changed successfully. Please login with your new password.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * JWT GENERATOR - Access Token Only (Short-lived: 15 minutes)
 */
const sendTokens = async (res, id, role, college_id, tokenVersion, req) => {
  const sessionId = crypto.randomUUID();

  let allowMultipleLogins = "allowed";
  try {
    const settings = await GeneralSettings.findOne({ college_id });
    if (settings) {
      allowMultipleLogins = settings.allowMultipleLogins;
    }
  } catch (err) {
    logger.logError("Failed to load GeneralSettings for session enforcement", {
      error: err.message,
      userId: id,
      college_id,
    });
  }

  if (allowMultipleLogins === "restricted") {
    const existingSessions = await AuthSession.find({
      user_id: id,
      isActive: true,
    }).lean();

    if (existingSessions.length > 0) {
      const oldSessionIds = existingSessions.map((s) => s.sessionId);

      logger.logInfo("Sessions invalidated due to new login", {
        userId: id,
        reason: "NEW_LOGIN",
        oldSessionIds,
        newSessionId: sessionId,
        role,
        college_id,
      });

      await AuthSession.updateMany(
        { user_id: id, isActive: true },
        { $set: { isActive: false, updatedAt: new Date(), invalidationReason: "NEW_LOGIN_RESTRICTED" } },
      );

      await RefreshToken.updateMany(
        { user_id: id, isRevoked: false },
        { isRevoked: true },
      );
    }
  }

  const accessExpiry = getAccessTokenExpiry();
  const refreshExpiry = process.env.JWT_REFRESH_EXPIRY || "7d";

  const accessToken = jwt.sign(
    { id, role, college_id, tokenVersion: tokenVersion || 0, sessionId },
    process.env.JWT_SECRET,
    { expiresIn: accessExpiry },
  );

  const refreshToken = jwt.sign(
    { id, role, college_id, tokenVersion: tokenVersion || 0, sessionId },
    process.env.JWT_SECRET + "_REFRESH",
    { expiresIn: refreshExpiry },
  );

  const hashedRefreshToken = crypto
    .createHash("sha256")
    .update(refreshToken)
    .digest("hex");

  const refreshTokenExpiryMs = parseExpiryToMilliseconds(refreshExpiry);
  const sessionExpiryDate = new Date(Date.now() + refreshTokenExpiryMs);

  await RefreshToken.create({
    user_id: id,
    token: hashedRefreshToken,
    expiresAt: sessionExpiryDate,
    userAgent: req?.headers?.["user-agent"],
    ipAddress: req?.ip,
  });

  await AuthSession.create({
    sessionId,
    user_id: id,
    college_id,
    role,
    refreshTokenHash: hashedRefreshToken,
    userAgent: req?.headers?.["user-agent"],
    ipAddress: req?.ip,
    isActive: true,
    expiresAt: sessionExpiryDate,
  });

  logger.logInfo("Session created", {
    userId: id,
    sessionId,
    role,
    college_id,
    ipAddress: req?.ip,
    userAgent: req?.headers?.["user-agent"],
  });

  res.cookie("token", accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: parseExpiryToMilliseconds(accessExpiry),
    sameSite: "strict",
  });

  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: parseExpiryToMilliseconds(refreshExpiry),
    sameSite: "strict",
  });

  // 🕒 Update lastLogin timestamp for user and linked records
  const now = new Date();
  await User.findByIdAndUpdate(id, { $set: { lastLogin: now } }).catch((err) =>
    logger.logError("Failed to update user lastLogin", { error: err.message, id })
  );
  if (role === "TEACHER") {
    await Teacher.findOneAndUpdate(
      { $or: [{ user_id: id }, { _id: id }] },
      { $set: { lastLogin: now } }
    ).catch(() => {});
  } else if (role === "STUDENT") {
    await Student.findOneAndUpdate(
      { $or: [{ user_id: id }, { _id: id }] },
      { $set: { lastLogin: now } }
    ).catch(() => {});
  }

  res.json({
    success: true,
    message: "Login successful",
    data: {
      user: { id, role, college_id },
    },
  });
};

/**
 * Parse JWT expiry string to milliseconds
 * Supports units: s, m, min, h, hr, hrs, d
 * @param {string} expiry - Expiry string (e.g., "1d", "2h", "2hr", "2hrs", "30m", "30min")
 * @returns {number} Milliseconds
 */
const parseExpiryToMilliseconds = (expiry) => {
  if (typeof expiry !== "string") return 24 * 60 * 60 * 1000;
  const match = /^(\d+)\s*(s|m|min|h|hr|hrs|d)$/i.exec(expiry.trim());
  if (!match) return 24 * 60 * 60 * 1000; // Default 1 day

  const value = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();

  switch (unit) {
    case "s":
      return value * 1000;
    case "m":
    case "min":
      return value * 60 * 1000;
    case "h":
    case "hr":
    case "hrs":
      return value * 60 * 60 * 1000;
    case "d":
      return value * 24 * 60 * 60 * 1000;
    default:
      return 24 * 60 * 60 * 1000;
  }
};

/**
 * Request Email Change
 * POST /api/auth/change-email/request
 */
exports.requestEmailChange = async (req, res, next) => {
  try {
    const { requestEmailChange } = require("../services/emailChange.service");
    await requestEmailChange(req, res, next);
  } catch (error) {
    next(error);
  }
};

/**
 * Verify Email Change
 * POST /api/auth/change-email/verify
 */
exports.verifyEmailChange = async (req, res, next) => {
  try {
    const { verifyEmailChange } = require("../services/emailChange.service");
    await verifyEmailChange(req, res, next);
  } catch (error) {
    next(error);
  }
};

/**
 * Get access token expiry string
 */
const getAccessTokenExpiry = () => process.env.JWT_ACCESS_EXPIRY || "15m";

/**
 * Get access token expiry in milliseconds
 */
const getAccessTokenExpiryMs = () =>
  parseExpiryToMilliseconds(getAccessTokenExpiry());

exports.parseExpiryToMilliseconds = parseExpiryToMilliseconds;
exports.getCollegeAuthSettings = getCollegeAuthSettings;
exports.isPasswordExpired = isPasswordExpired;
exports.DEFAULT_PASSWORD_EXPIRY_DAYS = DEFAULT_PASSWORD_EXPIRY_DAYS;
exports.DEFAULT_AUTO_DISABLE_INACTIVE_DAYS = DEFAULT_AUTO_DISABLE_INACTIVE_DAYS;
