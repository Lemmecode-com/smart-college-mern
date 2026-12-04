import { useState, useEffect, useContext } from "react";
import { Container, Row, Col, Card, Form, Button, Alert } from "react-bootstrap";
import { FaKey, FaCheckCircle, FaExclamationTriangle, FaArrowLeft, FaEye, FaEyeSlash, FaLock } from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import api from "../../api/axios";
import { AuthContext } from "../../auth/AuthContext";
import useCountdown from "../../hooks/useCountdown";

export default function ChangePassword() {
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);

  const [userId, setUserId] = useState(null);
  const [isFirstLogin, setIsFirstLogin] = useState(() => {
    try {
      return !!sessionStorage.getItem("userId");
    } catch {
      return false;
    }
  });
  const [formData, setFormData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [showPassword, setShowPassword] = useState({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [lockRemaining, setLockRemaining] = useState(0);
  const [attemptsRemaining, setAttemptsRemaining] = useState(null);

  const {
    seconds: lockSeconds,
    formatTime: lockTime,
    reset: resetLockCountdown,
  } = useCountdown(lockRemaining, () => {
    setError(null);
    setLockRemaining(0);
  });

  const isLocked =
    (typeof lockSeconds === "number" && lockSeconds > 0) ||
    (typeof lockRemaining === "number" && lockRemaining > 0);

// Get userId: from sessionStorage (first-login) OR from auth context (logged-in users)
   useEffect(() => {
     let storedUserId = null;
     try {
       storedUserId = sessionStorage.getItem("userId");
     } catch {
       storedUserId = null;
     }
     if (storedUserId) {
       setUserId(storedUserId);
       setIsFirstLogin(true);
     } else if (user?.realId) {
       setUserId(user.realId);
     }
   }, [user?.realId]);

  // Redirect logic after successful password change
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => {
        if (user?.role === "COLLEGE_ADMIN" && isFirstLogin) {
          navigate("/college/setup-wizard");
        } else if (isFirstLogin) {
          navigate("/login");
        } else {
          navigate(-1);
        }
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [success, navigate, user?.role, isFirstLogin]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleTogglePassword = (field) => {
    setShowPassword((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLocked) return;
    setLoading(true);
    setError(null);
    setSuccess(null);

    // Client-side validation
    if (formData.newPassword !== formData.confirmPassword) {
      setError("New passwords do not match");
      setLoading(false);
      return;
    }

    if (formData.newPassword.length < 8) {
      setError("New password must be at least 8 characters long");
      setLoading(false);
      return;
    }

    if (
      !/[A-Z]/.test(formData.newPassword) ||
      !/[a-z]/.test(formData.newPassword) ||
      !/[0-9]/.test(formData.newPassword) ||
      !/[^A-Za-z0-9]/.test(formData.newPassword)
    ) {
      setError("Password must include uppercase, lowercase, number, and a special character (e.g. @, #, $, !)");
      setLoading(false);
      return;
    }

    try {
      const payload = {
        currentPassword: formData.currentPassword,
        newPassword: formData.newPassword,
      };
      // Include userId for both: first-login (from sessionStorage) and logged-in users (from AuthContext)
      if (userId) {
        payload.userId = userId;
      }

      const res = await api.post("/auth/change-password", payload);

      if (res.data.success) {
        setSuccess(res.data.message);
        // Clear stored userId if exists
        sessionStorage.removeItem("userId");
        // Clear form
        setFormData({ currentPassword: "", newPassword: "", confirmPassword: "" });
        setAttemptsRemaining(null);
      }
    } catch (err) {
      const backendData = err.response?.data;
      const errorCode = backendData?.code;
      const retryAfter =
        backendData?.retryAfter ??
        backendData?.data?.retryAfter ??
        backendData?.details?.retryAfter;

      const remaining =
        backendData?.attemptsRemaining ??
        backendData?.data?.attemptsRemaining ??
        backendData?.details?.attemptsRemaining;

      if (typeof remaining === "number") {
        setAttemptsRemaining(remaining);
      }

      if (errorCode === "RATE_LIMIT_EXCEEDED" || err.response?.status === 429) {
        setAttemptsRemaining(0);
        const seconds = typeof retryAfter === "number" && retryAfter > 0 ? retryAfter : 900;
        setLockRemaining(seconds);
        resetLockCountdown(seconds);
        setError("Too many password change attempts. Please wait for the security cooldown to complete.");
      } else {
        const apiErrors = backendData?.errors;
        const validationMsg = Array.isArray(apiErrors) && apiErrors.length > 0
          ? apiErrors[0].message
          : null;
        setError(validationMsg || backendData?.message || "Failed to change password");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Container className="d-flex justify-content-center align-items-center" style={{ minHeight: "100vh" }}>
        <Row className="w-100 justify-content-center">
          <Col xs={12} md={6} lg={4}>
            <Card className="shadow">
              <Card.Body className="p-4">
                <div className="text-center mb-4">
                  <FaKey className="text-primary" style={{ fontSize: "3rem" }} />
                  <h3 className="mt-3">Change Your Password</h3>
                  <p className="text-muted">
                    {isFirstLogin ? "You must change your temporary password before continuing." : "Enter your current and new password to update"}
                  </p>
                </div>

                {isLocked && (
                  <Alert variant="danger" className="mb-3">
                    <FaLock className="me-2" />
                    <strong>Action Locked:</strong> Too many attempts. Try again in <strong>{lockTime}</strong>
                  </Alert>
                )}

                {attemptsRemaining !== null &&
                  (attemptsRemaining === 1 || attemptsRemaining === 2) &&
                  !isLocked && (
                    <Alert variant="warning" className="mb-3">
                      <FaExclamationTriangle className="me-2" />
                      <strong>Caution:</strong> Only {attemptsRemaining} attempt{attemptsRemaining > 1 ? "s" : ""} remaining! Repeated incorrect attempts will temporarily lock password changes for 15 minutes.
                    </Alert>
                  )}

                {error && !isLocked && (
                  <Alert variant="danger" className="mb-3" dismissible onClose={() => setError(null)}>
                    <FaExclamationTriangle className="me-2" />
                    {error}
                  </Alert>
                )}

                {success && (
                  <Alert variant="success" className="mb-3">
                    <FaCheckCircle className="me-2" />
                    {success}
                    <div className="mt-2">
                      <small>{isFirstLogin ? "Redirecting to login..." : "Redirecting back..."}</small>
                    </div>
                  </Alert>
                )}

                <Form onSubmit={handleSubmit}>
                  <Form.Group className="mb-3">
                    <Form.Label>Current Password{isFirstLogin ? " (Temporary)" : ""}</Form.Label>
                    <div className="password-field-wrap">
                      <Form.Control
                        type={showPassword.currentPassword ? "text" : "password"}
                        name="currentPassword"
                        placeholder={isFirstLogin ? "Enter temporary password" : "Enter current password"}
                        value={formData.currentPassword}
                        onChange={handleChange}
                        required
                        disabled={loading || success || isLocked}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => handleTogglePassword("currentPassword")}
                        aria-label={showPassword.currentPassword ? "Hide password" : "Show password"}
                        disabled={isLocked}
                      >
                        {showPassword.currentPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                  </Form.Group>

                  <Form.Group className="mb-3">
                    <Form.Label>New Password</Form.Label>
                    <div className="password-field-wrap">
                      <Form.Control
                        type={showPassword.newPassword ? "text" : "password"}
                        name="newPassword"
                        placeholder="Enter new password (min 8 characters)"
                        value={formData.newPassword}
                        onChange={handleChange}
                        required
                        disabled={loading || success || isLocked}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => handleTogglePassword("newPassword")}
                        aria-label={showPassword.newPassword ? "Hide password" : "Show password"}
                        disabled={isLocked}
                      >
                        {showPassword.newPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                    <Form.Text className="text-muted">
                      At least 8 characters. Include numbers & special characters.
                    </Form.Text>
                  </Form.Group>

                  <Form.Group className="mb-4">
                    <Form.Label>Confirm New Password</Form.Label>
                    <div className="password-field-wrap">
                      <Form.Control
                        type={showPassword.confirmPassword ? "text" : "password"}
                        name="confirmPassword"
                        placeholder="Re-enter new password"
                        value={formData.confirmPassword}
                        onChange={handleChange}
                        required
                        disabled={loading || success || isLocked}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => handleTogglePassword("confirmPassword")}
                        aria-label={showPassword.confirmPassword ? "Hide password" : "Show password"}
                        disabled={isLocked}
                      >
                        {showPassword.confirmPassword ? <FaEyeSlash /> : <FaEye />}
                      </button>
                    </div>
                  </Form.Group>

                  <div className="d-grid gap-2">
                    <Button
                      variant={isLocked ? "danger" : "primary"}
                      type="submit"
                      disabled={loading || success || isLocked}
                    >
                      {loading ? (
                        "Changing Password..."
                      ) : isLocked ? (
                        <>
                          <FaLock className="me-2" /> Locked — retry in {lockTime}
                        </>
                      ) : (
                        <>
                          <FaCheckCircle className="me-2" /> Change Password
                        </>
                      )}
                    </Button>

                    <Button
                      variant="outline-secondary"
                      onClick={() => navigate(-1)}
                      disabled={loading || success}
                    >
                      <FaArrowLeft /> Go Back
                    </Button>
                  </div>
                </Form>
              </Card.Body>
            </Card>
          </Col>
        </Row>
      </Container>

      <style>{`
        .password-field-wrap { position: relative; }
        .password-field-wrap .form-control { padding-right: 2.6rem; }
        .password-toggle {
          position: absolute;
          right: 0.55rem;
          top: 50%;
          transform: translateY(-50%);
          background: transparent;
          border: none;
          cursor: pointer;
          color: #6c757d;
          padding: 0.25rem;
          line-height: 0;
        }
        .password-toggle:hover { color: #0d6efd; }
      `}</style>
    </>
  );
}