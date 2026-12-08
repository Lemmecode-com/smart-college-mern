import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../../api/axios";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import { toast } from "react-toastify";
import {
  FaCreditCard,
  FaWallet,
  FaMoneyBillWave,
  FaCog,
  FaSave,
  FaInfoCircle,
  FaCheckCircle,
  FaLock,
  FaPercentage,
  FaDollarSign,
  FaBan,
  FaTools,
  FaArrowRight,
  FaKey,
  FaShieldAlt,
  FaServer,
  FaExternalLinkAlt,
} from "react-icons/fa";

const FeeSetting = () => {
  const navigate = useNavigate();
  const [activeGateway, setActiveGateway] = useState("stripe");
  const [feeType, setFeeType] = useState("none");
  const [feeValue, setFeeValue] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [gatewayStatuses, setGatewayStatuses] = useState({
    stripe: "not-configured",
    razorpay: "not-configured",
  });
  const [gatewaysLoading, setGatewaysLoading] = useState(true);

  // Phase 1 Flat Registration Fee Settings (#608)
  const [regFeeEnabled, setRegFeeEnabled] = useState(false);
  const [regFeeAmount, setRegFeeAmount] = useState("");
  const [regFeeCurrency, setRegFeeCurrency] = useState("INR");
  const [allowManualFeeWaiver, setAllowManualFeeWaiver] = useState(false);
  const [regGatewayReady, setRegGatewayReady] = useState(false);
  const [regFeeSaving, setRegFeeSaving] = useState(false);
  const [regFeeError, setRegFeeError] = useState("");
  const [regFeeSuccess, setRegFeeSuccess] = useState("");

  const gateways = [
    { key: "stripe", label: "Stripe", icon: "💳" },
    { key: "razorpay", label: "Razorpay", icon: "🔷" },
  ];

  useEffect(() => {
    let mounted = true;
    const fetchGateways = async () => {
      try {
        const res = await api.get("/admin/payment/gateways");
        const activeList = res?.data?.gateways || [];
        const activeCodes = new Set(
          activeList.filter((g) => g.enabled !== false).map((g) => g.code)
        );
        if (mounted) {
          setGatewayStatuses({
            stripe: activeCodes.has("stripe") ? "active" : "not-configured",
            razorpay: activeCodes.has("razorpay") ? "active" : "not-configured",
          });
          setRegGatewayReady(activeCodes.size > 0);
        }
      } catch {
        // Keep safe not-configured default if check fails
      } finally {
        if (mounted) setGatewaysLoading(false);
      }
    };

    const fetchRegistrationFeePolicy = async () => {
      try {
        const res = await api.get("/college/registration-fee-settings");
        const cfg = res?.data?.data || res?.data || {};
        if (mounted) {
          setRegFeeEnabled(Boolean(cfg.enabled));
          setRegFeeAmount(
            cfg.amount !== undefined && cfg.amount !== null
              ? String(cfg.amount)
              : "",
          );
          setRegFeeCurrency(cfg.currency || "INR");
          setAllowManualFeeWaiver(Boolean(cfg.allowManualFeeWaiver));
          if (cfg.paymentGatewayConfigured !== undefined) {
            setRegGatewayReady(Boolean(cfg.paymentGatewayConfigured));
          }
        }
      } catch {
        // Keep defaults if settings endpoint unavailable
      }
    };

    fetchGateways();
    fetchRegistrationFeePolicy();
    return () => {
      mounted = false;
    };
  }, []);

  const GATEWAY_STATUS = gatewayStatuses;

  const handleGatewaySelect = (gatewayKey) => {
    if (gatewayKey === "stripe") {
      // Navigate to Stripe Configuration page
      navigate("/system-settings/stripe-configuration");
    } else if (gatewayKey === "razorpay") {
      // Navigate to Razorpay Configuration page
      navigate("/system-settings/razorpay-configuration");
    } else {
      setActiveGateway(gatewayKey);
    }
  };

  const handleOpenStripeConfig = () => {
    navigate("/system-settings/stripe-configuration");
  };

  const handleSaveRegistrationFee = async () => {
    setRegFeeError("");
    setRegFeeSuccess("");
    const parsedAmount = Number(regFeeAmount || 0);

    if (regFeeEnabled && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      setRegFeeError("Enter a flat registration fee greater than 0 when enabled.");
      return false;
    }

    setRegFeeSaving(true);
    try {
      const res = await api.put("/college/registration-fee-settings", {
        enabled: regFeeEnabled,
        amount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
        currency: regFeeCurrency,
        allowManualFeeWaiver,
      });
      const updated = res?.data?.data || res?.data || {};
      setRegFeeEnabled(Boolean(updated.enabled));
      if (updated.amount !== undefined) setRegFeeAmount(String(updated.amount));
      if (updated.currency) setRegFeeCurrency(updated.currency);
      setAllowManualFeeWaiver(Boolean(updated.allowManualFeeWaiver));
      setRegFeeSuccess("Registration fee settings saved successfully.");
      toast.success("Registration fee policy updated");
      return true;
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        "Failed to save registration fee settings";
      setRegFeeError(msg);
      toast.error(msg);
      return false;
    } finally {
      setRegFeeSaving(false);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    await handleSaveRegistrationFee();
    setIsSaving(false);
  };

  const activeGatewayData = gateways.find((g) => g.key === activeGateway);

  return (
    <>
      <style>{`
        /* Fee Settings - Enterprise SaaS Professional UI */
        :root {
          --fs-teal-dark: #0f3a4a;
          --fs-teal-medium: #0c2d3a;
          --fs-cyan-primary: #3db5e6;
          --fs-cyan-light: #4fc3f7;
          --fs-cyan-glow: rgba(61, 181, 230, 0.15);
          --fs-bg-primary: #f5f7fb;
          --fs-bg-card: #ffffff;
          --fs-bg-hover: #f8fafc;
          --fs-text-primary: #1a202c;
          --fs-text-secondary: #4a5568;
          --fs-text-muted: #718096;
          --fs-success: #38a169;
          --fs-warning: #ed8936;
          --fs-danger: #e53e3e;
          --fs-radius-md: 0.5rem;
          --fs-radius-lg: 0.75rem;
          --fs-radius-xl: 1rem;
          --fs-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.1);
          --fs-shadow-lg: 0 10px 40px rgba(0, 0, 0, 0.12);
          --fs-transition-base: 0.25s ease;
          --fs-transition-slow: 0.35s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .fee-settings-page {
          min-height: 100vh;
          background: linear-gradient(180deg, #f0f4f8 0%, #f5f7fb 100%);
          padding: 1.5rem;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }

        .settings-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 1.5rem;
          padding: 1.25rem;
          background: linear-gradient(135deg, #0f3a4a 0%, #164e63 100%);
          border-radius: var(--fs-radius-xl);
          box-shadow: var(--fs-shadow-lg);
          position: relative;
          overflow: hidden;
        }

        .settings-header::before {
          content: '';
          position: absolute;
          top: 0;
          right: 0;
          width: 400px;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(61, 181, 230, 0.1));
          pointer-events: none;
        }

        .header-content {
          display: flex;
          align-items: center;
          gap: 1rem;
          position: relative;
          z-index: 1;
        }

        .header-icon-wrapper {
          width: 52px;
          height: 52px;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--fs-cyan-primary), var(--fs-cyan-light));
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 15px rgba(61, 181, 230, 0.4);
        }

        .header-icon {
          font-size: 1.5rem;
          color: #ffffff;
        }

        .header-text {
          color: #ffffff;
        }

        .settings-title {
          font-size: 1.75rem;
          font-weight: 700;
          margin: 0;
          letter-spacing: -0.5px;
        }

        .settings-subtitle {
          font-size: 0.9375rem;
          margin: 0.25rem 0 0 0;
          opacity: 0.85;
          font-weight: 400;
        }

        .header-actions {
          display: flex;
          gap: 0.75rem;
          position: relative;
          z-index: 1;
        }

        .btn-save {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.5rem 1.25rem;
          background: linear-gradient(135deg, var(--fs-cyan-primary), var(--fs-cyan-light));
          color: #ffffff;
          border: none;
          border-radius: var(--fs-radius-md);
          font-size: 0.9375rem;
          font-weight: 600;
          cursor: pointer;
          transition: all var(--fs-transition-base);
          box-shadow: 0 4px 15px rgba(61, 181, 230, 0.35);
        }

        .btn-save:hover:not(:disabled) {
          box-shadow: 0 6px 25px rgba(61, 181, 230, 0.5);
          transform: translateY(-2px);
        }

        .btn-save:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          transform: none !important;
        }

        .btn-icon {
          font-size: 1rem;
        }

        .spinner-icon {
          width: 16px;
          height: 16px;
          border: 2px solid rgba(255, 255, 255, 0.3);
          border-top-color: #ffffff;
          border-radius: 50%;
          animation: spin 0.8s linear infinite;
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        /* Gateway Tabs */
        .gateway-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 0.75rem;
          margin-bottom: 1.5rem;
        }

        .gateway-tab {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem 1.25rem;
          background: var(--fs-bg-card);
          border: 2px solid #e2e8f0;
          border-radius: var(--fs-radius-lg);
          cursor: pointer;
          transition: all var(--fs-transition-base);
          font-size: 0.9375rem;
          font-weight: 600;
          color: var(--fs-text-secondary);
        }

        .gateway-tab:hover {
          border-color: var(--fs-cyan-primary);
          transform: translateY(-2px);
          box-shadow: 0 4px 12px rgba(61, 181, 230, 0.15);
        }

        .gateway-tab.active {
          background: linear-gradient(135deg, var(--fs-cyan-primary), var(--fs-cyan-light));
          border-color: var(--fs-cyan-primary);
          color: #ffffff;
          box-shadow: 0 4px 15px rgba(61, 181, 230, 0.35);
        }

        .gateway-tab.coming-soon {
          opacity: 0.7;
        }

        .gateway-tab-icon {
          font-size: 1.25rem;
        }

        .gateway-tab-status {
          font-size: 0.625rem;
          padding: 0.125rem 0.5rem;
          border-radius: var(--fs-radius-md);
          font-weight: 600;
          text-transform: uppercase;
        }

        .gateway-tab-status.active {
          background: rgba(56, 161, 105, 0.2);
          color: var(--fs-success);
        }

        .gateway-tab-status.coming-soon,
        .gateway-tab-status.not-configured {
          background: rgba(237, 137, 54, 0.2);
          color: var(--fs-warning);
        }

        /* Main Content Grid */
        .settings-grid {
          display: grid;
          grid-template-columns: 2fr 1fr;
          gap: 1.5rem;
        }

        /* Cards */
        .settings-card {
          background: var(--fs-bg-card);
          border-radius: var(--fs-radius-xl);
          box-shadow: var(--fs-shadow-md);
          overflow: hidden;
          transition: all var(--fs-transition-slow);
        }

        .settings-card:hover {
          box-shadow: var(--fs-shadow-lg);
        }

        .card-header-custom {
          padding: 1.25rem 1.5rem;
          background: linear-gradient(135deg, var(--fs-teal-dark), var(--fs-teal-medium));
          color: #ffffff;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .card-header-custom h5 {
          margin: 0;
          font-size: 1.125rem;
          font-weight: 700;
        }

        // .card-icon {
        //   font-size: 1.25rem;
        //   opacity: 0.9;
        // }

        .card-body-custom {
          padding: 1.5rem;
        }

        /* Gateway Status Banner */
        .status-banner {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 1rem 1.25rem;
          border-radius: var(--fs-radius-lg);
          margin-bottom: 1.5rem;
        }

        .status-banner.active {
          background: linear-gradient(135deg, rgba(56, 161, 105, 0.1), rgba(104, 211, 145, 0.1));
          border: 1px solid rgba(56, 161, 105, 0.3);
          color: var(--fs-success);
        }

        .status-banner.coming-soon,
        .status-banner.not-configured {
          background: linear-gradient(135deg, rgba(237, 137, 54, 0.1), rgba(246, 173, 85, 0.1));
          border: 1px solid rgba(237, 137, 54, 0.3);
          color: var(--fs-warning);
        }

        .status-banner-icon {
          font-size: 1.5rem;
        }

        .status-banner-content h6 {
          margin: 0 0 0.25rem 0;
          font-size: 1rem;
          font-weight: 700;
        }

        .status-banner-content p {
          margin: 0;
          font-size: 0.875rem;
          opacity: 0.9;
        }

        /* Form Styles */
        .form-group {
          margin-bottom: 1.25rem;
        }

        .form-label {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.875rem;
          font-weight: 600;
          color: var(--fs-text-primary);
          margin-bottom: 0.5rem;
        }

        .required-mark {
          color: var(--fs-danger);
        }

        .form-input {
          width: 100%;
          padding: 0.75rem 1rem;
          font-size: 0.9375rem;
          border: 2px solid #e2e8f0;
          border-radius: var(--fs-radius-md);
          transition: all var(--fs-transition-base);
          outline: none;
        }

        .form-input:hover {
          border-color: #cbd5e0;
        }

        .form-input:focus {
          border-color: var(--fs-cyan-primary);
          box-shadow: 0 0 0 3px var(--fs-cyan-glow);
        }

        .input-group {
          position: relative;
        }

        .input-suffix {
          position: absolute;
          right: 1rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--fs-text-muted);
          font-weight: 500;
          pointer-events: none;
        }

        /* Fee Type Selection */
        .fee-type-selector {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .fee-type-option {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 1.25rem;
          background: var(--fs-bg-hover);
          border: 2px solid #e2e8f0;
          border-radius: var(--fs-radius-lg);
          cursor: pointer;
          transition: all var(--fs-transition-base);
        }

        .fee-type-option:hover {
          border-color: var(--fs-cyan-primary);
          transform: translateY(-2px);
        }

        .fee-type-option.selected {
          background: linear-gradient(135deg, rgba(61, 181, 230, 0.1), rgba(79, 195, 247, 0.1));
          border-color: var(--fs-cyan-primary);
          box-shadow: 0 4px 12px rgba(61, 181, 230, 0.2);
        }

        .fee-type-icon {
          font-size: 2rem;
          margin-bottom: 0.5rem;
        }

        .fee-type-label {
          font-size: 0.875rem;
          font-weight: 600;
          color: var(--fs-text-primary);
        }

        .fee-type-radio {
          display: none;
        }

        /* Sidebar */
        .sidebar-card {
          background: var(--fs-bg-card);
          border-radius: var(--fs-radius-xl);
          box-shadow: var(--fs-shadow-md);
          overflow: hidden;
        }

        .sidebar-header {
          padding: 1.25rem 1.5rem;
          background: linear-gradient(135deg, #f8fafc, #f1f5f9);
          border-bottom: 1px solid #e2e8f0;
        }

        .sidebar-header h6 {
          margin: 0;
          font-size: 1rem;
          font-weight: 700;
          color: var(--fs-text-primary);
        }

        .sidebar-body {
          padding: 1.25rem;
        }

        .gateway-list-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0.75rem 1rem;
          border-radius: var(--fs-radius-md);
          cursor: pointer;
          transition: all var(--fs-transition-base);
          margin-bottom: 0.5rem;
        }

        .gateway-list-item:hover {
          background: var(--fs-bg-hover);
        }

        .gateway-list-item.active {
          background: linear-gradient(135deg, rgba(61, 181, 230, 0.1), rgba(79, 195, 247, 0.1));
          border: 1px solid var(--fs-cyan-primary);
        }

        .gateway-list-content {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .gateway-list-icon {
          font-size: 1.25rem;
        }

        .gateway-list-label {
          font-size: 0.9375rem;
          font-weight: 600;
          color: var(--fs-text-primary);
        }

        .gateway-list-status {
          font-size: 0.6875rem;
          padding: 0.25rem 0.5rem;
          border-radius: var(--fs-radius-sm);
          font-weight: 600;
          text-transform: uppercase;
        }

        .gateway-list-status.active {
          background: rgba(56, 161, 105, 0.2);
          color: var(--fs-success);
        }

        .gateway-list-status.coming-soon,
        .gateway-list-status.not-configured {
          background: rgba(237, 137, 54, 0.2);
          color: var(--fs-warning);
        }

        /* Coming Soon Card */
        .coming-soon-card {
          text-align: center;
          padding: 3rem 2rem;
          background: linear-gradient(135deg, rgba(237, 137, 54, 0.05), rgba(246, 173, 85, 0.05));
          border: 2px dashed rgba(237, 137, 54, 0.4);
          border-radius: var(--fs-radius-xl);
        }

        .coming-soon-icon {
          font-size: 4rem;
          color: var(--fs-warning);
          margin-bottom: 1rem;
          animation: bounce 2s infinite;
        }

        @keyframes bounce {
          0%, 100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-10px);
          }
        }

        .coming-soon-title {
          font-size: 1.5rem;
          font-weight: 700;
          color: var(--fs-text-primary);
          margin-bottom: 0.5rem;
        }

        .coming-soon-text {
          color: var(--fs-text-muted);
          margin-bottom: 1.5rem;
        }

        .btn-disabled {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem 1.5rem;
          background: #e2e8f0;
          color: var(--fs-text-muted);
          border: none;
          border-radius: var(--fs-radius-md);
          font-size: 0.9375rem;
          font-weight: 600;
          cursor: not-allowed;
        }

        /* Stripe Preview Card */
        .stripe-preview-card {
          padding: 1rem;
          background: linear-gradient(135deg, rgba(99, 91, 255, 0.02), rgba(61, 181, 230, 0.02));
          border: 1px solid rgba(99, 91, 255, 0.1);
          border-radius: var(--fs-radius-lg);
        }

        .code-badge {
          display: inline-block;
          padding: 0.125rem 0.5rem;
          background: #edf2f7;
          border-radius: var(--fs-radius-sm);
          font-family: 'Consolas', monospace;
          font-size: 0.75rem;
          color: var(--fs-text-primary);
        }

        .optional-mark {
          color: var(--fs-text-muted);
          font-weight: 400;
          font-size: 0.75rem;
        }

        .form-hint {
          display: flex;
          align-items: center;
          gap: 0.375rem;
          font-size: 0.75rem;
          color: var(--fs-text-muted);
          margin-top: 0.375rem;
        }

        /* Info Card */
        .info-card {
          background: linear-gradient(135deg, rgba(61, 181, 230, 0.05), rgba(79, 195, 247, 0.05));
          border: 1px solid rgba(61, 181, 230, 0.2);
          border-radius: var(--fs-radius-lg);
          padding: 1.25rem;
          margin-bottom: 1.5rem;
          display: flex;
          gap: 1rem;
          align-items: flex-start;
        }

        .info-card-icon {
          width: 40px;
          height: 40px;
          border-radius: var(--fs-radius-md);
          background: linear-gradient(135deg, var(--fs-cyan-primary), var(--fs-cyan-light));
          display: flex;
          align-items: center;
          justify-content: center;
          color: #ffffff;
          font-size: 1.25rem;
          flex-shrink: 0;
        }

        .info-card-content h6 {
          font-size: 1rem;
          font-weight: 700;
          color: var(--fs-text-primary);
          margin: 0 0 0.5rem 0;
        }

        .info-card-content ul {
          margin: 0;
          padding-left: 1.25rem;
          color: var(--fs-text-secondary);
          font-size: 0.875rem;
          line-height: 1.6;
        }

/* =========================================================
   RESPONSIVE - TABLET
   Desktop remains unchanged
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  .fee-settings-page {
    width: 100%;
    max-width: 100%;
    padding: 1rem;
    box-sizing: border-box;
    overflow-x: hidden;
  }

  /* ---------- Breadcrumb ---------- */

  .fee-settings-page > div:first-child {
    width: 100% !important;
    height: auto !important;
    margin: 0 0 1rem !important;
    padding: 0 !important;
    box-sizing: border-box;
  }

  .fee-settings-page .breadcrumb {
    width: 100% !important;
    max-width: 100% !important;
    overflow-x: auto !important;
    white-space: nowrap !important;
    scrollbar-width: none;
  }

  .fee-settings-page .breadcrumb::-webkit-scrollbar {
    display: none;
  }


  /* ---------- Page Header ---------- */

  .settings-header {
    width: 100%;
    box-sizing: border-box;

    padding: 1.1rem;
    margin-bottom: 1.25rem;

    gap: 1rem;
  }

  .header-content {
    min-width: 0;
    flex: 1;
  }

  .header-text {
    min-width: 0;
  }

  .settings-title {
    font-size: 1.45rem;
    line-height: 1.25;
  }

  .settings-subtitle {
    font-size: 0.85rem;
    line-height: 1.4;
  }

  .header-actions {
    flex-shrink: 0;
  }

  .btn-save {
    padding: 0.55rem 1rem;
    font-size: 0.85rem;
    white-space: nowrap;
  }


  /* ---------- Gateway Tabs ---------- */

  .gateway-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.7rem;

    margin-bottom: 1.25rem;
  }

  .gateway-tab {
    width: 100%;
    min-width: 0;

    padding: 0.7rem 0.85rem;

    box-sizing: border-box;

    justify-content: flex-start;
  }


  /* ---------- Main Grid ---------- */

  .settings-grid {
    width: 100%;
    grid-template-columns: 1fr;
    gap: 1rem;
  }


  /* ---------- Cards ---------- */

  .settings-card,
  .sidebar-card {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .card-header-custom {
    padding: 1rem 1.15rem;
  }

  .card-body-custom {
    padding: 1.15rem;
  }


  /* ---------- Info Card ---------- */

  .info-card {
    width: 100%;
    box-sizing: border-box;

    padding: 1rem;
    gap: 0.8rem;

    margin-bottom: 1.25rem;
  }

  .info-card-content {
    min-width: 0;
  }

  .info-card-content ul {
    font-size: 0.82rem;
    line-height: 1.5;
  }


  /* ---------- Fee Type ---------- */

  .fee-type-selector {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
  }

  .fee-type-option {
    min-width: 0;
    padding: 0.9rem 0.5rem;
  }

  .fee-type-label {
    text-align: center;
    font-size: 0.78rem;
  }


  /* ---------- Stripe Preview ---------- */

  .stripe-preview-card {
    width: 100%;
    box-sizing: border-box;
  }

  .stripe-preview-card h3 {
    font-size: 1.3rem !important;
  }

  .stripe-preview-card p {
    font-size: 0.85rem !important;
    line-height: 1.5 !important;
  }

  .stripe-preview-card .btn-action {
    max-width: 100%;
    box-sizing: border-box;
  }


  /* ---------- Sidebar ---------- */

  .sidebar-body {
    padding: 1rem;
  }

  .gateway-list-item {
    padding: 0.7rem 0.85rem;
  }
}


/* =========================================================
   RESPONSIVE - MOBILE
   Desktop remains unchanged
   ========================================================= */

@media (max-width: 768px) {

  .fee-settings-page {
    width: 100%;
    max-width: 100%;

    padding: 0.65rem;

    box-sizing: border-box;

    overflow-x: hidden;
  }


  /* =====================================================
     BREADCRUMB
     ===================================================== */

  .fee-settings-page > div:first-child {
    width: 100% !important;
    height: auto !important;

    margin: 0 0 0.75rem !important;
    padding: 0 !important;

    box-sizing: border-box;
  }

  .fee-settings-page .breadcrumb {
    width: 100% !important;
    max-width: 100% !important;

    min-height: 44px;

    overflow-x: auto !important;
    overflow-y: hidden !important;

    white-space: nowrap !important;

    scrollbar-width: none;
  }

  .fee-settings-page .breadcrumb::-webkit-scrollbar {
    display: none;
  }


  /* =====================================================
     PAGE HEADER
     ===================================================== */

  .settings-header {
    width: 100%;

    display: flex;
    flex-direction: column;
    align-items: stretch;

    gap: 0.9rem;

    padding: 1rem;

    margin-bottom: 1rem;

    border-radius: 14px;

    box-sizing: border-box;
  }


  /* Header content stays horizontal */

  .header-content {
    width: 100%;

    display: flex;
    flex-direction: row;
    align-items: center;

    gap: 0.7rem;

    min-width: 0;
  }


  .header-icon-wrapper {
    width: 48px;
    height: 48px;
    min-width: 48px;

    border-radius: 10px;
  }

  .header-icon {
    font-size: 1.2rem;
  }


  .header-text {
    min-width: 0;
    flex: 1;
  }

  .settings-title {
    font-size: 1.25rem;

    line-height: 1.25;

    letter-spacing: -0.2px;
  }

  .settings-subtitle {
    font-size: 0.75rem;

    line-height: 1.4;

    margin-top: 0.25rem;
  }


  /* Save button below header */

  .header-actions {
    width: 100%;

    display: flex;

    justify-content: stretch;

    gap: 0.5rem;
  }

  .btn-save {
    width: 100% !important;

    min-height: 42px;

    justify-content: center;

    padding: 0.65rem 0.75rem;

    font-size: 0.82rem;

    border-radius: 9px;

    box-sizing: border-box;
  }


  /* =====================================================
     INFO CARD
     ===================================================== */

  .info-card {
    width: 100%;
    max-width: 100%;

    display: flex;
    align-items: flex-start;

    gap: 0.65rem;

    padding: 0.85rem;

    margin-bottom: 1rem;

    box-sizing: border-box;

    border-radius: 12px;
  }

  .info-card-icon {
    width: 38px;
    height: 38px;
    min-width: 38px;

    font-size: 1rem;

    border-radius: 9px;
  }

  .info-card-content {
    min-width: 0;
    flex: 1;
  }

  .info-card-content h6 {
    font-size: 0.92rem;

    line-height: 1.3;

    margin-bottom: 0.4rem;
  }

  .info-card-content ul {
    padding-left: 1rem;

    font-size: 0.75rem;

    line-height: 1.5;

    margin: 0;
  }

  .info-card-content li {
    margin-bottom: 0.2rem;
  }


  /* =====================================================
     GATEWAY TABS
     ===================================================== */

  .gateway-tabs {
    width: 100%;

    display: grid;

    grid-template-columns: repeat(2, minmax(0, 1fr));

    gap: 0.55rem;

    margin-bottom: 1rem;
  }

  .gateway-tab {
    width: 100%;
    min-width: 0;

    display: flex;

    align-items: center;

    gap: 0.35rem;

    padding: 0.65rem 0.55rem;

    border-width: 1.5px;

    border-radius: 9px;

    box-sizing: border-box;
  }

  .gateway-tab-icon {
    font-size: 1rem;

    flex-shrink: 0;
  }

  .gateway-tab > span:nth-child(2) {
    min-width: 0;

    overflow: hidden;

    text-overflow: ellipsis;

    white-space: nowrap;

    font-size: 0.78rem;
  }

  .gateway-tab-status {
    margin-left: auto;

    flex-shrink: 0;

    font-size: 0.52rem;

    padding: 0.12rem 0.35rem;

    white-space: nowrap;
  }


  /* =====================================================
     MAIN CONTENT
     ===================================================== */

  .settings-grid {
    width: 100%;
    max-width: 100%;

    display: grid;

    grid-template-columns: minmax(0, 1fr);

    gap: 0.85rem;

    box-sizing: border-box;
  }


  /* =====================================================
     SETTINGS CARD
     ===================================================== */

  .settings-card,
  .sidebar-card {
    width: 100%;
    max-width: 100%;
    min-width: 0;

    box-sizing: border-box;

    border-radius: 12px;
  }


  .card-header-custom {
    width: 100%;

    padding: 0.9rem 1rem;

    gap: 0.6rem;

    box-sizing: border-box;
  }

  .card-header-custom h5 {
    min-width: 0;

    font-size: 0.95rem;

    line-height: 1.3;

    overflow-wrap: anywhere;
  }

  // .card-icon {
  //   font-size: 1.05rem;

  //   flex-shrink: 0;
  // }


  .card-body-custom {
    width: 100%;

    padding: 1rem;

    box-sizing: border-box;
  }


  /* =====================================================
     STATUS BANNER
     ===================================================== */

  .status-banner {
    width: 100%;

    padding: 0.75rem;

    gap: 0.55rem;

    margin-bottom: 1rem;

    box-sizing: border-box;
  }

  .status-banner-icon {
    font-size: 1.15rem;

    flex-shrink: 0;
  }

  .status-banner-content {
    min-width: 0;
  }

  .status-banner-content h6 {
    font-size: 0.85rem;

    line-height: 1.3;
  }

  .status-banner-content p {
    font-size: 0.72rem;

    line-height: 1.45;

    overflow-wrap: anywhere;
  }


  /* =====================================================
     STRIPE PREVIEW
     ===================================================== */

  .stripe-preview-card {
    width: 100%;

    box-sizing: border-box;
  }

  .stripe-preview-card > div {
    padding: 1.5rem 0.75rem !important;
  }

  .stripe-preview-card > div > div {
    width: 62px !important;
    height: 62px !important;

    margin-bottom: 1rem !important;

    font-size: 1.5rem !important;
  }

  .stripe-preview-card h3 {
    font-size: 1.15rem !important;

    line-height: 1.3 !important;

    margin-bottom: 0.4rem !important;
  }

  .stripe-preview-card p {
    font-size: 0.78rem !important;

    line-height: 1.5 !important;

    margin-bottom: 1rem !important;
  }

  .stripe-preview-card .btn-action {
    width: 100% !important;

    max-width: 100% !important;

    justify-content: center !important;

    padding: 0.7rem 0.75rem !important;

    font-size: 0.8rem !important;

    box-sizing: border-box !important;
  }


  /* =====================================================
     FORM
     ===================================================== */

  .form-group {
    width: 100%;

    margin-bottom: 1rem;

    box-sizing: border-box;
  }

  .form-label {
    font-size: 0.8rem;

    line-height: 1.35;
  }

  .form-input {
    width: 100% !important;

    min-width: 0;

    min-height: 42px;

    padding: 0.65rem 0.75rem;

    font-size: 0.82rem;

    box-sizing: border-box;
  }


  /* =====================================================
     FEE TYPE OPTIONS
     ===================================================== */

  .fee-type-selector {
    width: 100%;

    display: grid;

    grid-template-columns: repeat(3, minmax(0, 1fr));

    gap: 0.45rem;

    margin-bottom: 1rem;
  }

  .fee-type-option {
    min-width: 0;

    padding: 0.75rem 0.25rem;

    border-width: 1.5px;

    box-sizing: border-box;
  }

  .fee-type-icon {
    font-size: 1.4rem;

    margin-bottom: 0.35rem;
  }

  .fee-type-label {
    font-size: 0.68rem;

    text-align: center;

    line-height: 1.25;

    word-break: break-word;
  }


  /* =====================================================
     SIDEBAR
     ===================================================== */

  .sidebar-header {
    padding: 0.9rem 1rem;
  }

  .sidebar-header h6 {
    font-size: 0.9rem;
  }

  .sidebar-body {
    padding: 0.75rem;
  }

  .gateway-list-item {
    width: 100%;

    padding: 0.7rem 0.75rem;

    box-sizing: border-box;
  }

  .gateway-list-content {
    min-width: 0;
  }

  .gateway-list-label {
    font-size: 0.82rem;
  }

  .gateway-list-status {
    font-size: 0.58rem;
  }


  /* =====================================================
     COMING SOON
     ===================================================== */

  .coming-soon-card {
    padding: 2rem 1rem;
  }

  .coming-soon-icon {
    font-size: 3rem;
  }

  .coming-soon-title {
    font-size: 1.25rem;
  }

  .coming-soon-text {
    font-size: 0.8rem;
    line-height: 1.5;
  }

}


/* =========================================================
   VERY SMALL MOBILE
   ========================================================= */

@media (max-width: 400px) {

  .fee-settings-page {
    padding: 0.5rem;
  }

  .settings-header {
    padding: 0.85rem;
  }

  .header-icon-wrapper {
    width: 44px;
    height: 44px;
    min-width: 44px;
  }

  .settings-title {
    font-size: 1.1rem;
  }

  .settings-subtitle {
    font-size: 0.68rem;
  }

  .gateway-tabs {
    gap: 0.4rem;
  }

  .gateway-tab {
    padding: 0.6rem 0.4rem;
  }

  .gateway-tab > span:nth-child(2) {
    font-size: 0.7rem;
  }

  .gateway-tab-status {
    font-size: 0.46rem;
    padding: 0.1rem 0.25rem;
  }

  .info-card {
    padding: 0.7rem;
  }

  .info-card-icon {
    width: 34px;
    height: 34px;
    min-width: 34px;
  }

  .info-card-content h6 {
    font-size: 0.84rem;
  }

  .info-card-content ul {
    font-size: 0.7rem;
  }

  .card-body-custom {
    padding: 0.8rem;
  }

  .fee-type-selector {
    gap: 0.3rem;
  }

  .fee-type-option {
    padding: 0.65rem 0.15rem;
  }

  .fee-type-label {
    font-size: 0.62rem;
  }
}

.fee-settings-page {
  padding: 0.5rem 1.25rem 1.5rem;
  background: #f5f7fb;
}

.fee-settings-page .fee-page-header { margin-bottom: 1rem; }
.fee-settings-page .fee-header-actions { display: flex; align-items: center; }
.fee-settings-page .btn-save {
  min-height: 42px;
  padding: 0 1rem;
  border-radius: 9px;
  background: #16809a;
  box-shadow: 0 3px 10px rgba(22, 128, 154, 0.2);
  white-space: nowrap;
}

.fee-settings-page .info-card {
  align-items: center;
  gap: 0.8rem;
  padding: 0.85rem 1rem;
  margin-bottom: 1rem;
  border-color: #d7e7ee;
  border-radius: 10px;
  background: #f3f9fb;
  box-shadow: none;
}
.fee-settings-page .info-card-icon {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  background: #e2f1f5;
  color: #0f6177;
  box-shadow: none;
  font-size: 1rem;
}
.fee-settings-page .info-card-content h6 { margin-bottom: 0.25rem; font-size: 0.9rem; }
.fee-settings-page .info-card-content ul {
  display: flex;
  flex-wrap: wrap;
  column-gap: 1.5rem;
  row-gap: 0.1rem;
  padding-left: 1rem;
  font-size: 0.78rem;
  line-height: 1.45;
}

.fee-settings-page .gateway-tabs { gap: 0.65rem; margin-bottom: 1rem; }
.fee-settings-page .gateway-tab {
  min-width: 180px;
  justify-content: flex-start;
  padding: 0.7rem 0.9rem;
  border: 1px solid #dce5eb;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 2px 8px rgba(15, 58, 74, 0.04);
}
.fee-settings-page .gateway-tab.active {
  border-color: #16809a;
  background: #edf7f9;
  color: #0f5264;
  box-shadow: 0 0 0 1px #16809a;
}
.fee-settings-page .gateway-tab-icon { font-size: 1.1rem; }
.fee-settings-page .gateway-tab-status.active { background: #e7f6ed; color: #21834d; }

.fee-settings-page .settings-grid {
  grid-template-columns: minmax(0, 1.8fr) minmax(230px, 0.8fr);
  gap: 1rem;
  align-items: start;
}
.fee-settings-page .settings-card,
.fee-settings-page .sidebar-card {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 3px 14px rgba(15, 58, 74, 0.06);
}
.fee-settings-page .card-header-custom,
.fee-settings-page .sidebar-header {
  padding: 0.9rem 1.1rem;
  background: #f8fafc;
  color: #123f4e;
  border-bottom: 1px solid #e6edf2;
}
.fee-settings-page .card-header-custom h5,
.fee-settings-page .sidebar-header h6 { font-size: 1rem; color: #123f4e; }
// .fee-settings-page .card-icon { color: #16809a; font-size: 0.05rem; }
.fee-settings-page .card-body-custom,
.fee-settings-page .sidebar-body { padding: 1rem; }
.fee-settings-page .status-banner { padding: 0.75rem 0.9rem; margin-bottom: 1rem; }
.fee-settings-page .status-banner-icon { font-size: 1.2rem; }
.fee-settings-page .stripe-preview-card > div[style*="text-align: center"] { padding: 1rem !important; }
.fee-settings-page .stripe-preview-card > div > div[style*="width: 80px"] {
  width: 52px !important;
  height: 52px !important;
  margin-bottom: 0.8rem !important;
  font-size: 1.35rem !important;
}
.fee-settings-page .stripe-preview-card h3 { font-size: 1.15rem !important; }
.fee-settings-page .stripe-preview-card p { margin-bottom: 1rem !important; font-size: 0.85rem !important; }
.fee-settings-page .stripe-preview-card .btn-action {
  min-height: 42px;
  padding: 0.65rem 1rem !important;
  border-radius: 8px;
  border: 1px solid #acacac;
  background: #2a9ab6;
  font-size: 0.88rem !important;
}
.fee-settings-page .stripe-preview-card .btn-action:focus-visible {
  outline: 2px solid #94a3b8;
  outline-offset: 2px;
}
.fee-settings-page .gateway-list-item { padding: 0.75rem; border: 1px solid #e8edf2; border-radius: 9px; }
.fee-settings-page .gateway-list-item.active { border-color: #16809a; background: #eff8fa; }

@media (max-width: 850px) {
  .fee-settings-page .settings-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 767px) {
  .fee-settings-page { padding: 0.5rem 0.7rem 1rem; }
  .fee-settings-page .fee-header-actions,
  .fee-settings-page .fee-header-actions .btn-save { width: 100%; justify-content: center; }
  .fee-settings-page .gateway-tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fee-settings-page .gateway-tab { min-width: 0; padding: 0.65rem; flex-wrap: wrap; gap: 0.4rem; }
  .fee-settings-page .info-card-content ul { display: block; }
}
      `}</style>

      <div className="fee-settings-page" style={{ paddingTop: "0.5rem" }}>
        {/* ================= BREADCRUMB ================= */}
        <div
          style={{
            width: "100%",
            margin: "0 auto",
            paddingTop: 0,
            height: "auto",
          }}
        >
          <div style={{ width: "100%" }}>
            <Breadcrumb
              items={[
                { label: "Dashboard", path: "/dashboard" },
                { label: "System Settings" },
                { label: "Fee & Payment Settings" },
              ]}
            />
          </div>
        </div>

        <PageHeader
          className="fee-page-header"
          icon={FaCreditCard}
          title="Fee & Payment Settings"
          subtitle="Configure payment gateways and processing fees"
          actions={(
            <div className="fee-header-actions">
            <button
              className="btn-save"
              onClick={handleSave}
              disabled={isSaving}
            >
              {isSaving ? (
                <>
                  <span className="spinner-icon" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <FaSave className="btn-icon" />
                  <span>Save Settings</span>
                </>
              )}
            </button>
            </div>
          )}
        />

        {/* ================= INFO CARD ================= */}
        <div className="info-card">
          <div className="info-card-icon">
            <FaInfoCircle />
          </div>
          <div className="info-card-content">
            <h6>Payment Gateway Configuration</h6>
            <ul>
              <li>Select a payment gateway from the options below</li>
              <li>Configure API credentials for the selected gateway</li>
              {/* <li>Set processing fees (percentage or fixed amount)</li> */}
              <li>
                Only Stripe and Razorpay are supported. Configure credentials below before enabling online student payments.
              </li>
            </ul>
          </div>
        </div>

        {/* ================= REGISTRATION FEE POLICY (PHASE 1 FLAT FEE) ================= */}
        <div
          className="settings-card"
          style={{
            marginBottom: "1.5rem",
            padding: "1.5rem",
            background: "#ffffff",
            borderRadius: "14px",
            border: "1px solid #e2e8f0",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: "1rem",
              flexWrap: "wrap",
              marginBottom: "1rem",
            }}
          >
            <div>
              <h5 style={{ margin: 0, fontWeight: 700, color: "#0f172a" }}>
                Student Registration Fee Policy (Phase 1 Flat Fee)
              </h5>
              <p style={{ margin: "0.3rem 0 0", fontSize: "0.875rem", color: "#64748b" }}>
                Configure a flat online fee collected via Stripe or Razorpay during public self-registration. Existing registrations retain their historical fee snapshot.
              </p>
            </div>
            <button
              type="button"
              className="btn-save"
              onClick={handleSaveRegistrationFee}
              disabled={regFeeSaving}
            >
              <FaSave className="btn-icon" />
              <span>{regFeeSaving ? "Saving..." : "Save Registration Fee"}</span>
            </button>
          </div>

          {!regGatewayReady &&
            gatewayStatuses.stripe !== "active" &&
            gatewayStatuses.razorpay !== "active" && (
              <div
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "8px",
                  background: "#fffbeb",
                  border: "1px solid #fde68a",
                  color: "#92400e",
                  fontSize: "0.85rem",
                  marginBottom: "1rem",
                }}
              >
                <FaInfoCircle style={{ marginRight: "0.4rem" }} />
                Configure and activate at least one payment gateway (Stripe or Razorpay) below before enabling registration fee collection.
              </div>
            )}

          {regFeeError && (
            <div
              role="alert"
              style={{
                padding: "0.7rem 0.95rem",
                borderRadius: "8px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#991b1b",
                fontSize: "0.85rem",
                marginBottom: "1rem",
              }}
            >
              {regFeeError}
            </div>
          )}

          {regFeeSuccess && (
            <div
              role="status"
              style={{
                padding: "0.7rem 0.95rem",
                borderRadius: "8px",
                background: "#ecfdf5",
                border: "1px solid #a7f3d0",
                color: "#065f46",
                fontSize: "0.85rem",
                marginBottom: "1rem",
              }}
            >
              {regFeeSuccess}
            </div>
          )}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "1rem",
              alignItems: "end",
            }}
          >
            <label
              htmlFor="reg-fee-enabled"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                fontWeight: 600,
                color: "#0f172a",
                cursor: "pointer",
              }}
            >
              <input
                id="reg-fee-enabled"
                type="checkbox"
                checked={regFeeEnabled}
                onChange={(e) => setRegFeeEnabled(e.target.checked)}
                disabled={
                  !regFeeEnabled &&
                  !regGatewayReady &&
                  gatewayStatuses.stripe !== "active" &&
                  gatewayStatuses.razorpay !== "active"
                }
              />
              <span>Enable Online Registration Fee</span>
            </label>

            <div>
              <label htmlFor="reg-fee-amount" className="form-label">
                Flat Registration Fee Amount
              </label>
              <input
                id="reg-fee-amount"
                type="number"
                min="0"
                step="1"
                className="form-input"
                placeholder="e.g. 500"
                value={regFeeAmount}
                onChange={(e) => setRegFeeAmount(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="reg-fee-currency" className="form-label">
                Currency
              </label>
              <select
                id="reg-fee-currency"
                className="form-input"
                value={regFeeCurrency}
                onChange={(e) => setRegFeeCurrency(e.target.value)}
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>

            <label
              htmlFor="reg-fee-waiver-enabled"
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.55rem",
                fontWeight: 600,
                color: "#334155",
                cursor: "pointer",
              }}
            >
              <input
                id="reg-fee-waiver-enabled"
                type="checkbox"
                checked={allowManualFeeWaiver}
                onChange={(e) => setAllowManualFeeWaiver(e.target.checked)}
              />
              <span>Allow Manual Fee Waiver (Principal / Admin Approval)</span>
            </label>
          </div>
        </div>

        {/* ================= GATEWAY TABS ================= */}
        <div className="gateway-tabs">
          {gateways.map((g) => (
            <button
              key={g.key}
              onClick={() => handleGatewaySelect(g.key)}
              className={`gateway-tab ${
                activeGateway === g.key ? "active" : ""
              } ${GATEWAY_STATUS[g.key] === "coming-soon" ? "coming-soon" : ""}`}
            >
              <span className="gateway-tab-icon">{g.icon}</span>
              <span>{g.label}</span>
              <span className={`gateway-tab-status ${GATEWAY_STATUS[g.key]}`}>
                {gatewaysLoading
                  ? "Checking..."
                  : GATEWAY_STATUS[g.key] === "active"
                    ? "✓ Active"
                    : GATEWAY_STATUS[g.key] === "not-configured"
                      ? "Not Configured"
                      : "⏳ Soon"}
              </span>
            </button>
          ))}
        </div>

        {/* ================= MAIN CONTENT ================= */}
        <div className="settings-grid">
          {/* LEFT - Configuration Form */}
          <div className="settings-card">
            <div className="card-header-custom">
              <FaCog className="card-icon"/>
              <h5>{activeGatewayData?.label} Configuration</h5>
            </div>
            <div className="card-body-custom">
              {/* Status Banner */}
              <div className={`status-banner ${GATEWAY_STATUS[activeGateway]}`}>
                <span className="status-banner-icon">
                  {GATEWAY_STATUS[activeGateway] === "active" ? (
                    <FaCheckCircle />
                  ) : (
                    <FaTools />
                  )}
                </span>
                <div className="status-banner-content">
                  <h6>
                    {gatewaysLoading
                      ? "Checking Gateway Status..."
                      : GATEWAY_STATUS[activeGateway] === "active"
                        ? "Gateway Active & Ready"
                        : GATEWAY_STATUS[activeGateway] === "not-configured"
                          ? "Gateway Not Configured"
                          : "Coming Soon"}
                  </h6>
                  <p>
                    {gatewaysLoading
                      ? `Loading ${activeGatewayData?.label} configuration...`
                      : GATEWAY_STATUS[activeGateway] === "active"
                        ? `${activeGatewayData?.label} is configured and ready to accept payments`
                        : GATEWAY_STATUS[activeGateway] === "not-configured"
                          ? `${activeGatewayData?.label} credentials are not configured yet. Open configuration below to enable online payments.`
                          : `We're working on integrating ${activeGatewayData?.label}. Stay tuned!`}
                  </p>
                </div>
              </div>

              {GATEWAY_STATUS[activeGateway] === "coming-soon" ? (
                <div className="coming-soon-card">
                  <div className="coming-soon-icon">
                    <FaTools />
                  </div>
                  <h3 className="coming-soon-title">
                    {activeGatewayData?.label} Coming Soon!
                  </h3>
                  <p className="coming-soon-text">
                    We're working on integrating {activeGatewayData?.label}.
                    You'll be notified when it's available.
                  </p>
                  <button className="btn-disabled">
                    <FaBan />
                    Not Available Yet
                  </button>
                </div>
              ) : activeGateway === "stripe" ? (
                /* Stripe - Simple Card with Button Only */
                <div className="stripe-preview-card">
                  <div style={{ textAlign: "center", padding: "2rem 1rem" }}>
                    <div
                      style={{
                        width: "80px",
                        height: "80px",
                        margin: "0 auto 1.5rem",
                        borderRadius: "50%",
                        background: "linear-gradient(135deg, #635bff, #7c73ff)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "2rem",
                        color: "#ffffff",
                      }}
                    >
                      <FaCreditCard />
                    </div>
                    <h3
                      style={{
                        fontSize: "1.5rem",
                        fontWeight: "700",
                        color: "var(--fs-text-primary)",
                        marginBottom: "0.5rem",
                      }}
                    >
                      Stripe Payment Gateway
                    </h3>
                    <p
                      style={{
                        fontSize: "0.9375rem",
                        color: "var(--fs-text-muted)",
                        marginBottom: "1.5rem",
                      }}
                    >
                      Configure Stripe API credentials, webhook settings, and
                      test connection
                    </p>
                    <button
                      className="btn-action btn-primary"
                      onClick={handleOpenStripeConfig}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.5rem",
                        padding: "0.875rem 2rem",
                        fontSize: "1rem",
                        fontWeight: "600",
                        color: "#ffffff",
                      }}
                    >
                      <FaCog />
                      <span>Open Stripe Configuration</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Gateway Credentials for other active gateways */}
                  <h6
                    className="fw-bold mb-3"
                    style={{
                      color: "var(--fs-text-primary)",
                      fontSize: "1rem",
                    }}
                  >
                    API Credentials
                  </h6>

                  <div className="form-group">
                    <label className="form-label">
                      <FaLock className="text-muted" />
                      Publishable Key <span className="required-mark">*</span>
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="pk_test_..."
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      <FaLock className="text-muted" />
                      Secret Key <span className="required-mark">*</span>
                    </label>
                    <input
                      type="password"
                      className="form-input"
                      placeholder="sk_test_..."
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      <FaLock className="text-muted" />
                      Webhook Secret
                    </label>
                    <input
                      type="password"
                      className="form-input"
                      placeholder="whsec_..."
                    />
                  </div>

                  <hr
                    style={{
                      margin: "1.5rem 0",
                      border: "none",
                      borderTop: "1px solid #e2e8f0",
                    }}
                  />

                  {/* Processing Fees */}
                  <h6
                    className="fw-bold mb-3"
                    style={{
                      color: "var(--fs-text-primary)",
                      fontSize: "1rem",
                    }}
                  >
                    Processing Fees
                  </h6>

                  <div className="fee-type-selector">
                    <label className="fee-type-option selected">
                      <input
                        type="radio"
                        name="feeType"
                        className="fee-type-radio"
                        checked={feeType === "none"}
                        onChange={() => setFeeType("none")}
                      />
                      <span className="fee-type-icon">🚫</span>
                      <span className="fee-type-label">None</span>
                    </label>

                    <label className="fee-type-option">
                      <input
                        type="radio"
                        name="feeType"
                        className="fee-type-radio"
                        checked={feeType === "percentage"}
                        onChange={() => setFeeType("percentage")}
                      />
                      <span className="fee-type-icon">
                        <FaPercentage
                          style={{
                            fontSize: "1.5rem",
                            color: "var(--fs-warning)",
                          }}
                        />
                      </span>
                      <span className="fee-type-label">Percentage (%)</span>
                    </label>

                    <label className="fee-type-option">
                      <input
                        type="radio"
                        name="feeType"
                        className="fee-type-radio"
                        checked={feeType === "fixed"}
                        onChange={() => setFeeType("fixed")}
                      />
                      <span className="fee-type-icon">
                        <FaDollarSign
                          style={{
                            fontSize: "1.5rem",
                            color: "var(--fs-success)",
                          }}
                        />
                      </span>
                      <span className="fee-type-label">Fixed Amount</span>
                    </label>
                  </div>

                  {feeType !== "none" && (
                    <div className="form-group">
                      <label className="form-label">
                        {feeType === "percentage" ? (
                          <>
                            <FaPercentage className="text-warning" />
                            Fee Percentage
                          </>
                        ) : (
                          <>
                            <FaDollarSign className="text-success" />
                            Fixed Fee Amount
                          </>
                        )}
                      </label>
                      <div className="input-group">
                        <input
                          type="number"
                          className="form-input"
                          placeholder={
                            feeType === "percentage" ? "e.g. 2.5" : "e.g. 50"
                          }
                          value={feeValue}
                          onChange={(e) => setFeeValue(e.target.value)}
                        />
                        <span className="input-suffix">
                          {feeType === "percentage" ? "%" : "₹"}
                        </span>
                      </div>
                      <small
                        style={{
                          color: "var(--fs-text-muted)",
                          fontSize: "0.75rem",
                          marginTop: "0.25rem",
                          display: "block",
                        }}
                      >
                        {feeType === "percentage"
                          ? "Percentage of transaction amount (e.g., 2.5%)"
                          : "Fixed amount per transaction (e.g., ₹50)"}
                      </small>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* RIGHT - Gateway Selector Sidebar */}
          <div className="sidebar-card">
            <div className="sidebar-header">
              <h6>
                <FaWallet className="me-2" />
                Quick Select
              </h6>
            </div>
            <div className="sidebar-body">
              {gateways.map((g) => (
                <div
                  key={g.key}
                  onClick={() => handleGatewaySelect(g.key)}
                  className={`gateway-list-item ${
                    activeGateway === g.key ? "active" : ""
                  }`}
                >
                  <div className="gateway-list-content">
                    <span className="gateway-list-icon">{g.icon}</span>
                    <span className="gateway-list-label">{g.label}</span>
                  </div>
                  <span
                    className={`gateway-list-status ${GATEWAY_STATUS[g.key]}`}
                  >
                    {gatewaysLoading
                      ? "..."
                      : GATEWAY_STATUS[g.key] === "active"
                        ? "Active"
                        : GATEWAY_STATUS[g.key] === "not-configured"
                          ? "Setup Needed"
                          : "Soon"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default FeeSetting;
