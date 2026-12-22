import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import publicApi from "../../api/publicAxios";
import RegistrationPaymentCheckout from "../../components/RegistrationPaymentCheckout";
import RegistrationPaymentResumeLinkRequest from "../../components/RegistrationPaymentResumeLinkRequest";
import "./RegistrationPaymentLink.css";

export default function RegistrationPaymentLink() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [checkout, setCheckout] = useState(null);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [showNewLinkForm, setShowNewLinkForm] = useState(false);

  useEffect(() => {
    let active = true;

    const redeem = async () => {
      setLoading(true);
      setAlreadyPaid(false);
      setCheckout(null);
      setLinkError("");
      try {
        const response = await publicApi.post(
          "/public/registration-fee/resume-link/redeem",
          { token },
        );
        if (!active) return;
        if (response.data?.message === "Payment received") {
          setAlreadyPaid(true);
          setCheckout(null);
          return;
        }

        const data = response.data?.data || {};
        if (!data.paymentId || !data.paymentToken) {
          throw new Error("Payment link response is incomplete");
        }
        setCheckout(data);
      } catch (err) {
        if (active) {
          setCheckout(null);
          setAlreadyPaid(false);
          setLinkError(
            err.response?.data?.message ||
              "This link has expired or was already used. Request a new email link to continue.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    redeem();
    return () => {
      active = false;
    };
  }, [token]);

  if (loading) {
    return (
      <main className="registration-link-page" aria-live="polite">
        <section className="registration-link-card" role="status">
          <div className="registration-link-spinner" aria-hidden="true" />
          <h1>Verifying your payment link</h1>
          <p>Please wait while we securely check the link.</p>
        </section>
      </main>
    );
  }

  if (alreadyPaid) {
    return (
      <main className="registration-link-page">
        <section className="registration-link-card" role="status">
          <h1>Payment received</h1>
          <p>
            Your application is awaiting college review. The admissions team will
            email you after reviewing it.
          </p>
          <button type="button" onClick={() => navigate("/")}>
            Back to Home
          </button>
        </section>
      </main>
    );
  }

  if (checkout) {
    return (
      <main className="registration-link-page">
        <RegistrationPaymentCheckout
          paymentId={checkout.paymentId}
          token={checkout.paymentToken}
          initialPayment={{
            _id: checkout.paymentId,
            status: checkout.status,
            amount: checkout.amount,
            currency: checkout.currency,
          }}
          initialStudent={{ fullName: checkout.applicantFirstName }}
          initialCollege={checkout.college}
          initialPaymentOptions={checkout.paymentOptions}
          onBack={() =>
            navigate(
              checkout.college?.code
                ? `/register/${checkout.college.code}`
                : "/",
            )
          }
        />
      </main>
    );
  }

  return (
    <main className="registration-link-page">
      <section className="registration-link-card" role="alert">
        <h1>This payment link is unavailable</h1>
        <p>
          {linkError ||
            "This link has expired or was already used. Request a new email link to continue."}
        </p>
        {!showNewLinkForm ? (
          <button type="button" onClick={() => setShowNewLinkForm(true)}>
            Get a new link
          </button>
        ) : (
          <RegistrationPaymentResumeLinkRequest />
        )}
      </section>
    </main>
  );
}
