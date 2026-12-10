import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";
import RegistrationPaymentResumeLinkRequest from "../../components/RegistrationPaymentResumeLinkRequest";
import "./RegistrationPaymentCancel.css";

const publicApi = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL });

export default function RegistrationPaymentCancel() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const paymentId = params.get("paymentId");
  const [token] = useState(() => {
    if (!paymentId) return "";
    try {
      return sessionStorage.getItem(`novaa_reg_payment_${paymentId}`) || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    if (!paymentId || !token) return;
    publicApi
      .post(`/public/registration-fee/${paymentId}/mark-client-state`, {
        token,
        targetState: "CANCELLED",
        gateway: "STRIPE",
        reason: "Stripe Checkout cancelled by applicant",
      })
      .catch(() => {});
  }, [paymentId, token]);

  return (
    <main className="registration-cancel-page">
      <div className="registration-cancel-content">
        <div className="registration-cancel-notice" role="status">
          <strong>Payment checkout was cancelled.</strong>
          <span>
            Your registration details remain saved. You can retry checkout, or
            request a new email link if the payment link was used or expired.
          </span>
        </div>

        {paymentId && token ? (
          <RegistrationPaymentCheckout
            paymentId={paymentId}
            token={token}
            onBack={() => navigate("/")}
          />
        ) : (
          <section className="registration-cancel-card">
            <h1>Get a new payment link</h1>
            <p>Enter your college code and the email used for your application.</p>
            <RegistrationPaymentResumeLinkRequest />
          </section>
        )}
      </div>
    </main>
  );
}
