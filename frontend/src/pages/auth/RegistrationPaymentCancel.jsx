import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import publicApi from "../../api/publicAxios";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";
import RegistrationPaymentResumeLinkRequest from "../../components/RegistrationPaymentResumeLinkRequest";
import "./RegistrationPaymentCancel.css";

export default function RegistrationPaymentCancel() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const paymentId = params.get("paymentId");
  const collegeCodeParam = params.get("collegeCode");
  const [token] = useState(() => {
    if (!paymentId) return "";
    try {
      return sessionStorage.getItem(`novaa_reg_payment_${paymentId}`) || "";
    } catch {
      return "";
    }
  });
  const [cancelSynced, setCancelSynced] = useState(!paymentId || !token);

  useEffect(() => {
    if (!paymentId || !token) return;
    let active = true;
    publicApi
      .post(`/public/registration-fee/${paymentId}/mark-client-state`, {
        token,
        targetState: "CANCELLED",
        gateway: "STRIPE",
        reason: "Stripe Checkout cancelled by applicant",
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCancelSynced(true);
      });
    return () => {
      active = false;
    };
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
          cancelSynced ? (
            <RegistrationPaymentCheckout
              paymentId={paymentId}
              token={token}
              onBack={() =>
                navigate(collegeCodeParam ? `/register/${collegeCodeParam}` : "/")
              }
            />
          ) : (
            <section className="registration-cancel-card" role="status">
              <p>Updating payment status...</p>
            </section>
          )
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
