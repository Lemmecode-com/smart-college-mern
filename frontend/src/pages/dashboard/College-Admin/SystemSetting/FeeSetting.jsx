import React, { useEffect, useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../../../api/axios";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import { toast } from "react-toastify";
import {
  FaCreditCard,
  FaCog,
  FaSave,
  FaInfoCircle,
  FaCheckCircle,
  FaEdit,
  FaTrash,
  FaToggleOn,
  FaToggleOff,
  FaTools,
} from "react-icons/fa";

const REG_FEE_CATEGORIES = ["GEN", "OBC", "SC", "ST", "EWS", "OTHER"];
const CATEGORY_SORT_ORDER = {
  ALL: 0,
  GEN: 1,
  OBC: 2,
  SC: 3,
  ST: 4,
  EWS: 5,
  OTHER: 6,
};
const REG_FEE_SCOPE_ALL_DEPARTMENTS = "__ALL_DEPARTMENTS__";

const FeeSetting = () => {
  const navigate = useNavigate();
  const [activeGateway, setActiveGateway] = useState("stripe");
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
  const [enableRuleOverrides, setEnableRuleOverrides] = useState(true);
  const [ruleOverridesSaving, setRuleOverridesSaving] = useState(false);
  const [regGatewayReady, setRegGatewayReady] = useState(false);
  const [regFeeSaving, setRegFeeSaving] = useState(false);
  const [regFeeError, setRegFeeError] = useState("");
  const [regFeeSuccess, setRegFeeSuccess] = useState("");

  // Department / Course / Category registration fee rules (#608)
  const [ruleDepartments, setRuleDepartments] = useState([]);
  const [ruleCourses, setRuleCourses] = useState([]);
  const [feeRules, setFeeRules] = useState([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [selectedRuleDeptId, setSelectedRuleDeptId] = useState(
    REG_FEE_SCOPE_ALL_DEPARTMENTS,
  );
  const [selectedRuleCourseId, setSelectedRuleCourseId] = useState("");
  const [matrixInputs, setMatrixInputs] = useState({});
  const [matrixErrors, setMatrixErrors] = useState({});
  const [matrixErrorBanner, setMatrixErrorBanner] = useState("");
  const [matrixSaving, setMatrixSaving] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [editingRuleAmount, setEditingRuleAmount] = useState("");
  const [ruleActionBusyId, setRuleActionBusyId] = useState(null);
  const [confirmDeleteRule, setConfirmDeleteRule] = useState(null);
  const [previewDeptId, setPreviewDeptId] = useState("");
  const [previewCourseId, setPreviewCourseId] = useState("");
  const [previewCategory, setPreviewCategory] = useState("GEN");
  const [ruleSearch, setRuleSearch] = useState("");
  const [ruleFilterDeptId, setRuleFilterDeptId] = useState("");
  const [onlySelectedScope, setOnlySelectedScope] = useState(false);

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
          setEnableRuleOverrides(cfg.enableRuleOverrides !== false);
          if (cfg.paymentGatewayConfigured !== undefined) {
            setRegGatewayReady(Boolean(cfg.paymentGatewayConfigured));
          }
        }
      } catch {
        // Keep defaults if settings endpoint unavailable
      }
    };

    const fetchRulesAndAcademics = async () => {
      if (mounted) setRulesLoading(true);
      try {
        const [deptRes, courseRes, rulesRes] = await Promise.all([
          Promise.resolve(api.get("/departments")).catch(() => ({ data: {} })),
          Promise.resolve(api.get("/courses")).catch(() => ({ data: {} })),
          Promise.resolve(api.get("/college/registration-fee-rules")).catch(() => ({ data: {} })),
        ]);
        if (!mounted) return;
        const depts = Array.isArray(deptRes?.data)
          ? deptRes.data
          : deptRes?.data?.data?.departments ||
            deptRes?.data?.departments ||
            [];
        const crs = Array.isArray(courseRes?.data)
          ? courseRes.data
          : courseRes?.data?.data?.courses ||
            courseRes?.data?.courses ||
            [];
        const rules = Array.isArray(rulesRes?.data)
          ? rulesRes.data
          : rulesRes?.data?.data?.rules ||
            rulesRes?.data?.rules ||
            [];
        setRuleDepartments(depts);
        setRuleCourses(crs);
        setFeeRules(rules);
      } finally {
        if (mounted) setRulesLoading(false);
      }
    };

    fetchGateways();
    fetchRegistrationFeePolicy();
    fetchRulesAndAcademics();
    return () => {
      mounted = false;
    };
  }, []);

  const refreshFeeRules = useCallback(async () => {
    setRulesLoading(true);
    try {
      const rulesRes = await api.get("/college/registration-fee-rules");
      const rules = Array.isArray(rulesRes?.data)
        ? rulesRes.data
        : rulesRes?.data?.data?.rules ||
          rulesRes?.data?.rules ||
          [];
      setFeeRules(Array.isArray(rules) ? rules : []);
    } catch {
      // Keep current list on transient fetch error
    } finally {
      setRulesLoading(false);
    }
  }, []);

  const isGatewayBlocked =
    !regGatewayReady &&
    gatewayStatuses.stripe !== "active" &&
    gatewayStatuses.razorpay !== "active";

  const filteredRuleCourses = useMemo(() => {
    if (
      !selectedRuleDeptId ||
      selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
    ) {
      return [];
    }
    return ruleCourses.filter((c) => {
      const deptVal = c.department_id?._id || c.department_id;
      return String(deptVal) === String(selectedRuleDeptId);
    });
  }, [ruleCourses, selectedRuleDeptId]);

  const formatFeeCurrency = useCallback(
    (amt, currency = regFeeCurrency) => {
      const sym = String(currency).toUpperCase() === "USD" ? "$" : "₹";
      return `${sym}${Number(amt || 0).toLocaleString("en-IN")}`;
    },
    [regFeeCurrency],
  );

  // Populate matrix inputs whenever selection or loaded rules change
  useEffect(() => {
    const targetDeptId =
      selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
        ? null
        : selectedRuleDeptId;
    const targetCourseId =
      targetDeptId && selectedRuleCourseId ? selectedRuleCourseId : null;

    const nextInputs = { ALL: "" };
    REG_FEE_CATEGORIES.forEach((cat) => {
      nextInputs[cat] = "";
    });

    feeRules.forEach((r) => {
      const rDept = r.department_id?._id || r.department_id || null;
      const rCourse = r.course_id?._id || r.course_id || null;
      const deptMatch =
        (!targetDeptId && !rDept) ||
        (targetDeptId && rDept && String(rDept) === String(targetDeptId));
      const courseMatch =
        (!targetCourseId && !rCourse) ||
        (targetCourseId && rCourse && String(rCourse) === String(targetCourseId));
      if (deptMatch && courseMatch && r.enabled) {
        const key = r.category || "ALL";
        nextInputs[key] = String(r.amount);
      }
    });

    setMatrixInputs(nextInputs);
    setMatrixErrors({});
    setMatrixErrorBanner("");
  }, [selectedRuleDeptId, selectedRuleCourseId, feeRules]);

  // Compute inherited placeholder per column according to 6-tier priority
  const getInheritedPlaceholder = useCallback(
    (colKey) => {
      const targetDeptId =
        selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
          ? null
          : selectedRuleDeptId;
      const targetCourseId =
        targetDeptId && selectedRuleCourseId ? selectedRuleCourseId : null;
      const cat = colKey === "ALL" ? null : colKey;

      const findActiveRule = (dId, cId, k) =>
        feeRules.find((r) => {
          if (!r.enabled || r.isOrphaned) return false;
          const rDept = r.department_id?._id || r.department_id || null;
          const rCourse = r.course_id?._id || r.course_id || null;
          const sameDept = dId ? rDept && String(rDept) === String(dId) : !rDept;
          const sameCourse = cId ? rCourse && String(rCourse) === String(cId) : !rCourse;
          const sameCat = k ? r.category === k : !r.category;
          return sameDept && sameCourse && sameCat;
        });

      let parentRule = null;
      if (targetCourseId) {
        if (cat) {
          parentRule =
            findActiveRule(targetDeptId, targetCourseId, null) ||
            findActiveRule(targetDeptId, null, cat) ||
            findActiveRule(targetDeptId, null, null) ||
            findActiveRule(null, null, cat);
        } else {
          parentRule = findActiveRule(targetDeptId, null, null);
        }
      } else if (targetDeptId) {
        if (cat) {
          parentRule =
            findActiveRule(targetDeptId, null, null) ||
            findActiveRule(null, null, cat);
        }
      }

      if (parentRule) {
        return `Inherited ${formatFeeCurrency(parentRule.amount)}`;
      }
      const defAmt = Number(regFeeAmount || 0);
      return `Default ${formatFeeCurrency(defAmt)}`;
    },
    [
      selectedRuleDeptId,
      selectedRuleCourseId,
      feeRules,
      regFeeAmount,
      formatFeeCurrency,
    ],
  );

  const handleSaveRuleMatrix = async () => {
    setMatrixErrorBanner("");
    const targetDeptId =
      selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
        ? null
        : selectedRuleDeptId;
    const targetCourseId =
      targetDeptId && selectedRuleCourseId ? selectedRuleCourseId : null;

    const columnsToSave = targetDeptId
      ? ["ALL", ...REG_FEE_CATEGORIES]
      : REG_FEE_CATEGORIES;

    const payload = [];
    const localErrors = {};

    columnsToSave.forEach((colKey) => {
      const rawVal = matrixInputs[colKey];
      if (rawVal === undefined || rawVal === null || String(rawVal).trim() === "") {
        return;
      }
      const numVal = Number(rawVal);
      if (!Number.isFinite(numVal) || numVal < 0 || numVal > 1000000) {
        localErrors[colKey] = "Enter an amount between 0 and 1,000,000";
        return;
      }
      payload.push({
        department_id: targetDeptId,
        course_id: targetCourseId,
        category: colKey === "ALL" ? null : colKey,
        amount: Math.round(numVal * 100) / 100,
        currency: regFeeCurrency,
        enabled: true,
        _colKey: colKey,
      });
    });

    if (Object.keys(localErrors).length > 0) {
      setMatrixErrors(localErrors);
      setMatrixErrorBanner("Please fix the invalid amounts highlighted below.");
      return;
    }

    if (payload.length === 0) {
      setMatrixErrorBanner("Enter at least one fee amount to save rule overrides.");
      return;
    }

    setMatrixSaving(true);
    try {
      await api.put("/college/registration-fee-rules/bulk", {
        rules: payload.map((item) => ({
          department_id: item.department_id,
          course_id: item.course_id,
          category: item.category,
          amount: item.amount,
          currency: item.currency,
          enabled: item.enabled,
        })),
      });
      await refreshFeeRules();
      toast.success("Department / Course / Category fee rules saved");
    } catch (err) {
      const serverErrors = err.response?.data?.errors;
      if (Array.isArray(serverErrors) && serverErrors.length > 0) {
        const mapped = {};
        serverErrors.forEach((e) => {
          const item = payload[e.index];
          if (item?._colKey) mapped[item._colKey] = e.message;
        });
        setMatrixErrors(mapped);
      }
      const msg =
        err.response?.data?.message || "Failed to save fee rules";
      setMatrixErrorBanner(msg);
      toast.error(msg);
    } finally {
      setMatrixSaving(false);
    }
  };

  const handleToggleRuleEnabled = async (rule) => {
    setRuleActionBusyId(rule._id);
    try {
      await api.put(`/college/registration-fee-rules/${rule._id}`, {
        enabled: !rule.enabled,
      });
      await refreshFeeRules();
      toast.success(
        rule.enabled ? "Registration fee rule disabled" : "Registration fee rule enabled",
      );
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update rule status");
    } finally {
      setRuleActionBusyId(null);
    }
  };

  const handleSaveInlineRuleAmount = async (rule) => {
    const parsed = Number(editingRuleAmount);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1000000) {
      toast.error("Amount must be between 0 and 1,000,000");
      return;
    }
    setRuleActionBusyId(rule._id);
    try {
      await api.put(`/college/registration-fee-rules/${rule._id}`, {
        amount: Math.round(parsed * 100) / 100,
      });
      setEditingRuleId(null);
      setEditingRuleAmount("");
      await refreshFeeRules();
      toast.success("Registration fee rule updated");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to update fee rule");
    } finally {
      setRuleActionBusyId(null);
    }
  };

  const handleConfirmDeleteRule = async () => {
    if (!confirmDeleteRule) return;
    setRuleActionBusyId(confirmDeleteRule._id);
    try {
      await api.delete(`/college/registration-fee-rules/${confirmDeleteRule._id}`);
      setConfirmDeleteRule(null);
      await refreshFeeRules();
      toast.success("Registration fee rule deleted");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete fee rule");
    } finally {
      setRuleActionBusyId(null);
    }
  };

  const GATEWAY_STATUS = gatewayStatuses;
  const activeGatewayCount = gateways.filter(
    (gateway) => GATEWAY_STATUS[gateway.key] === "active",
  ).length;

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

  const handleOpenGatewayConfig = (gatewayKey = activeGateway) => {
    setActiveGateway(gatewayKey);
    if (gatewayKey === "razorpay") {
      navigate("/system-settings/razorpay-configuration");
    } else {
      navigate("/system-settings/stripe-configuration");
    }
  };

  const handleSaveRegistrationFee = async () => {
    setRegFeeError("");
    setRegFeeSuccess("");
    const parsedAmount = Number(regFeeAmount || 0);

    if (regFeeEnabled && (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 1000000)) {
      setRegFeeError("Enter a flat registration fee between 1 and 1,000,000 when enabled.");
      return false;
    }

    setRegFeeSaving(true);
    try {
      const res = await api.put("/college/registration-fee-settings", {
        enabled: regFeeEnabled,
        amount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
        currency: regFeeCurrency,
        allowManualFeeWaiver,
        enableRuleOverrides,
      });
      const updated = res?.data?.data || res?.data || {};
      setRegFeeEnabled(Boolean(updated.enabled));
      if (updated.amount !== undefined) setRegFeeAmount(String(updated.amount));
      if (updated.currency) setRegFeeCurrency(updated.currency);
      setAllowManualFeeWaiver(Boolean(updated.allowManualFeeWaiver));
      if (updated.enableRuleOverrides !== undefined) {
        setEnableRuleOverrides(Boolean(updated.enableRuleOverrides));
      }
      if (updated.disabledRulesCount > 0) {
        await refreshFeeRules();
        setRegFeeSuccess(
          `Registration fee settings saved. ${updated.disabledRulesCount} rule(s) in the previous currency were paused.`,
        );
      } else {
        setRegFeeSuccess("Registration fee settings saved successfully.");
      }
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

  const handleToggleRuleOverrides = async () => {
    const nextValue = !enableRuleOverrides;
    setEnableRuleOverrides(nextValue);
    setRuleOverridesSaving(true);
    try {
      const res = await api.put("/college/registration-fee-settings", {
        enableRuleOverrides: nextValue,
      });
      const updated = res?.data?.data || res?.data || {};
      if (updated.enableRuleOverrides !== undefined) {
        setEnableRuleOverrides(Boolean(updated.enableRuleOverrides));
      }
      toast.success(
        nextValue
          ? "Department / Course / Category rules enabled"
          : "Custom rules paused — College Default fee applies to all applicants",
      );
    } catch (err) {
      setEnableRuleOverrides(!nextValue);
      toast.error(
        err.response?.data?.message || "Failed to update custom rules toggle",
      );
    } finally {
      setRuleOverridesSaving(false);
    }
  };

  const previewFilteredCourses = useMemo(() => {
    if (!previewDeptId) return [];
    return ruleCourses.filter((c) => {
      const deptVal = c.department_id?._id || c.department_id;
      return String(deptVal) === String(previewDeptId);
    });
  }, [ruleCourses, previewDeptId]);

  const previewResolved = useMemo(() => {
    if (!regFeeEnabled) {
      return {
        amount: 0,
        source: "DISABLED",
        label: "Registration Fee Disabled",
      };
    }
    if (!enableRuleOverrides) {
      return {
        amount: Number(regFeeAmount || 0),
        source: "DEFAULT",
        label: "College Default Fee (Custom rules paused)",
      };
    }

    const findRule = (dId, cId, cat) =>
      feeRules.find((r) => {
        if (!r.enabled || r.isOrphaned) return false;
        const rDept = r.department_id?._id || r.department_id || null;
        const rCourse = r.course_id?._id || r.course_id || null;
        const sameDept = dId ? rDept && String(rDept) === String(dId) : !rDept;
        const sameCourse = cId ? rCourse && String(rCourse) === String(cId) : !rCourse;
        const sameCat = cat ? r.category === cat : !r.category;
        return sameDept && sameCourse && sameCat;
      });

    if (previewDeptId && previewCourseId && previewCategory) {
      const r = findRule(previewDeptId, previewCourseId, previewCategory);
      if (r) return { amount: r.amount, source: "RULE", label: "Course + Category Rule" };
    }
    if (previewDeptId && previewCourseId) {
      const r = findRule(previewDeptId, previewCourseId, null);
      if (r) return { amount: r.amount, source: "RULE", label: "Course (All Categories) Rule" };
    }
    if (previewDeptId && previewCategory) {
      const r = findRule(previewDeptId, null, previewCategory);
      if (r) return { amount: r.amount, source: "RULE", label: "Department + Category Rule" };
    }
    if (previewDeptId) {
      const r = findRule(previewDeptId, null, null);
      if (r) return { amount: r.amount, source: "RULE", label: "Department (All Categories) Rule" };
    }
    if (previewCategory) {
      const r = findRule(null, null, previewCategory);
      if (r) return { amount: r.amount, source: "RULE", label: "College-wide Category Rule" };
    }

    return {
      amount: Number(regFeeAmount || 0),
      source: "DEFAULT",
      label: "College Default Fee",
    };
  }, [
    feeRules,
    previewDeptId,
    previewCourseId,
    previewCategory,
    regFeeEnabled,
    regFeeAmount,
    enableRuleOverrides,
  ]);

  const getActiveRuleForCell = useCallback(
    (colKey) => {
      const targetDeptId =
        selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
          ? null
          : selectedRuleDeptId;
      const targetCourseId =
        targetDeptId && selectedRuleCourseId ? selectedRuleCourseId : null;
      const cat = colKey === "ALL" ? null : colKey;
      return feeRules.find((r) => {
        const rDept = r.department_id?._id || r.department_id || null;
        const rCourse = r.course_id?._id || r.course_id || null;
        const sameDept = targetDeptId
          ? rDept && String(rDept) === String(targetDeptId)
          : !rDept;
        const sameCourse = targetCourseId
          ? rCourse && String(rCourse) === String(targetCourseId)
          : !rCourse;
        const sameCat = cat ? r.category === cat : !r.category;
        return sameDept && sameCourse && sameCat;
      });
    },
    [feeRules, selectedRuleDeptId, selectedRuleCourseId],
  );

  const groupedFeeRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    const selDept =
      selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
        ? null
        : selectedRuleDeptId;
    const selCourse = selDept && selectedRuleCourseId ? selectedRuleCourseId : null;

    const filtered = feeRules.filter((r) => {
      const rDeptId = r.department_id?._id || r.department_id || null;
      const rCourseId = r.course_id?._id || r.course_id || null;

      if (ruleFilterDeptId) {
        if (ruleFilterDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS) {
          if (rDeptId) return false;
        } else if (!rDeptId || String(rDeptId) !== String(ruleFilterDeptId)) {
          return false;
        }
      }

      if (onlySelectedScope) {
        const sameDept = selDept ? rDeptId && String(rDeptId) === String(selDept) : !rDeptId;
        const sameCourse = selCourse
          ? rCourseId && String(rCourseId) === String(selCourse)
          : !rCourseId;
        if (!sameDept || !sameCourse) return false;
      }

      if (q) {
        const deptName = (r.department_id?.name || "All Departments").toLowerCase();
        const courseName = (
          r.course_id?.name || (r.department_id ? "All Courses" : "")
        ).toLowerCase();
        const catName = (r.category || "All Categories").toLowerCase();
        if (!deptName.includes(q) && !courseName.includes(q) && !catName.includes(q)) {
          return false;
        }
      }
      return true;
    });

    const groupsMap = new Map();
    filtered.forEach((r) => {
      const rDeptId = r.department_id?._id || r.department_id || null;
      const rCourseId = r.course_id?._id || r.course_id || null;
      const groupKey = `${rDeptId ? String(rDeptId) : "ALL"}::${rCourseId ? String(rCourseId) : "ALL"}`;
      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          groupKey,
          deptId: rDeptId ? String(rDeptId) : null,
          deptName: r.department_id?.name || "All Departments",
          courseId: rCourseId ? String(rCourseId) : null,
          courseName: r.course_id?.name || (rDeptId ? "All Courses" : "College-wide Categories"),
          rules: [],
        });
      }
      groupsMap.get(groupKey).rules.push(r);
    });

    const groups = Array.from(groupsMap.values());
    groups.forEach((g) => {
      g.rules.sort((a, b) => {
        const ordA = CATEGORY_SORT_ORDER[a.category || "ALL"] ?? 99;
        const ordB = CATEGORY_SORT_ORDER[b.category || "ALL"] ?? 99;
        return ordA - ordB;
      });
    });

    return groups;
  }, [
    feeRules,
    ruleSearch,
    ruleFilterDeptId,
    onlySelectedScope,
    selectedRuleDeptId,
    selectedRuleCourseId,
  ]);

  const [expandedFeeRuleGroups, setExpandedFeeRuleGroups] = useState(
    () => new Set(),
  );

  const handleLoadGroupIntoMatrix = (group) => {
    setSelectedRuleDeptId(
      group.deptId ? String(group.deptId) : REG_FEE_SCOPE_ALL_DEPARTMENTS,
    );
    setSelectedRuleCourseId(group.courseId ? String(group.courseId) : "");
  };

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

.fee-settings-page .gateway-settings-card,
.fee-settings-page .registration-fee-card {
  padding: 1.25rem !important;
  border-radius: 14px !important;
  border-color: #e2e8f0 !important;
  box-shadow: 0 2px 10px rgba(15, 58, 74, 0.04) !important;
}
.fee-settings-page .gateway-heading-row,
.fee-settings-page .registration-fee-heading-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.35rem;
}
.fee-settings-page .gateway-heading-row h5,
.fee-settings-page .registration-fee-heading-row h5 {
  color: #123f4e !important;
  font-size: 1rem;
}
.fee-settings-page .gateway-active-count,
.fee-settings-page .registration-fee-status {
  flex: 0 0 auto;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
}
.fee-settings-page .gateway-active-count.active {
  background: #e7f6ed;
  color: #21834d;
}
.fee-settings-page .gateway-active-count.inactive {
  background: #f1f5f9;
  color: #64748b;
}
.fee-settings-page .gateway-description,
.fee-settings-page .registration-fee-description {
  margin: 0 0 0.9rem !important;
  color: #64748b;
  font-size: 0.84rem !important;
}
.fee-settings-page .gateway-settings-card .gateway-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
  margin-bottom: 0.85rem;
}
.fee-settings-page .gateway-settings-card .gateway-tab {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 58px;
  padding: 0.75rem;
  border: 1px solid #dce5eb;
  border-radius: 11px;
  box-shadow: none;
}
.fee-settings-page .gateway-settings-card .gateway-tab:hover {
  transform: none;
  border-color: #8db9bd;
  box-shadow: 0 2px 8px rgba(15, 58, 74, 0.06);
}
.fee-settings-page .gateway-settings-card .gateway-tab.active {
  border-color: #8db9bd;
  background: #f0f8f7;
  color: #123f4e;
  box-shadow: inset 0 0 0 1px #8db9bd;
}
.fee-settings-page .gateway-settings-card .gateway-tab-status.active {
  background: #e7f6ed;
  color: #21834d;
}
.fee-settings-page .gateway-settings-card .status-banner {
  box-sizing: border-box;
  width: 100%;
  margin: 0 !important;
  padding: 0.75rem 0.9rem !important;
  border-radius: 9px;
}
.fee-settings-page .gateway-settings-card .status-banner.active {
  border-color: #b7e4c7;
  background: #f0f9f2;
  color: #166534;
}
.fee-settings-page .gateway-action-row,
.fee-settings-page .registration-fee-action-row {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.85rem;
}
.fee-settings-page .gateway-settings-card .btn-save,
.fee-settings-page .registration-fee-card .btn-save {
  min-height: 40px;
}
.fee-settings-page .registration-fee-heading-row {
  justify-content: flex-start;
  margin-bottom: 0;
}
.fee-settings-page .registration-fee-status.active {
  background: #e7f6ed;
  color: #21834d;
}
.fee-settings-page .registration-fee-status.inactive {
  background: #fef3c7;
  color: #92400e;
}
.fee-settings-page .registration-fee-fields {
  display: grid !important;
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  grid-template-areas:
    "amount currency"
    "enabled enabled"
    "waiver waiver";
  gap: 0.75rem 1rem !important;
}
.fee-settings-page .registration-fee-fields > label:first-child {
  grid-area: enabled;
}
.fee-settings-page .registration-fee-fields > div:nth-child(2) {
  grid-area: amount;
}
.fee-settings-page .registration-fee-fields > div:nth-child(3) {
  grid-area: currency;
}
.fee-settings-page .registration-fee-fields > label:last-child {
  grid-area: waiver;
}
.fee-settings-page .registration-fee-fields > label {
  min-height: 42px;
  box-sizing: border-box;
  padding: 0.55rem 0.7rem;
  border: 1px solid #e5ebef;
  border-radius: 8px;
  background: #f8fafb;
}
.fee-settings-page .registration-fee-rules-section {
  padding: 1.25rem !important;
  border-radius: 14px !important;
  border-color: #e2e8f0 !important;
  box-shadow: 0 2px 10px rgba(15, 58, 74, 0.04) !important;
}
.fee-settings-page .fee-rules-heading {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 1rem;
  padding-bottom: 0.9rem;
  margin-bottom: 0.85rem;
  border-bottom: 1px solid #e5ebef;
}
.fee-settings-page .fee-rules-heading h5,
.fee-settings-page .fee-rule-scope h6,
.fee-settings-page .fee-category-heading h6,
.fee-settings-page .fee-preview-heading h6 {
  margin: 0;
  color: #123f4e;
  font-weight: 700;
}
.fee-settings-page .fee-rules-description {
  margin: 0.3rem 0 0 !important;
  color: #64748b;
  font-size: 0.84rem !important;
  line-height: 1.5;
}
.fee-settings-page .fee-rules-badges {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.fee-settings-page .fee-rules-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
}
.fee-settings-page .fee-rules-toolbar .btn-save {
  min-height: 40px;
}
.fee-settings-page .fee-rule-scope {
  padding: 1rem;
  margin-bottom: 1rem;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}
.fee-settings-page .fee-rule-scope h6,
.fee-settings-page .fee-category-heading h6,
.fee-settings-page .fee-preview-heading h6 {
  font-size: 0.96rem;
}
.fee-settings-page .fee-rule-scope-fields {
  display: grid !important;
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  gap: 0.85rem 1rem !important;
  margin: 0 !important;
}
.fee-settings-page .fee-rule-scope-fields .form-label,
.fee-settings-page .fee-preview-field .form-label {
  display: block;
  margin-bottom: 0.35rem;
  color: #334155;
  font-size: 0.8rem;
  font-weight: 600;
}
.fee-settings-page .fee-rule-scope-fields .form-input,
.fee-settings-page .fee-category-card .form-input,
.fee-settings-page .fee-preview-field .form-input {
  box-sizing: border-box;
  width: 100% !important;
  min-height: 44px !important;
  padding: 0.6rem 0.75rem !important;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background-color: #ffffff;
  color: #1e293b;
}
.fee-settings-page .fee-category-section {
  margin-bottom: 1rem;
}
.fee-settings-page .fee-category-heading {
  margin-bottom: 0.75rem;
}
.fee-settings-page .fee-category-heading p {
  margin: 0.25rem 0 0;
  color: #64748b;
  font-size: 0.8rem;
  line-height: 1.45;
}
.fee-settings-page .fee-category-grid {
  display: grid !important;
  grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
  gap: 0.8rem !important;
  margin-bottom: 1rem !important;
}
.fee-settings-page .fee-category-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 0.9rem !important;
  border: 1px solid #e2e8f0 !important;
  border-radius: 12px !important;
  background: #ffffff !important;
}
.fee-settings-page .fee-category-card.is-base {
  border-color: #8db9bd !important;
  background: #f0f8f7 !important;
}
.fee-settings-page .fee-category-card .form-label {
  color: #123f4e !important;
  font-size: 0.82rem !important;
}
.fee-settings-page .fee-category-card.is-base .form-label,
.fee-settings-page .fee-category-card.is-base .fee-category-helper {
  color: #0f6177 !important;
}
.fee-settings-page .fee-category-helper {
  margin-top: 0.35rem;
  color: #64748b;
  font-size: 0.72rem;
}
.fee-settings-page .fee-preview-panel {
  padding: 1rem;
  margin-bottom: 1.25rem;
  border: 1px solid #d7e5ed;
  border-radius: 12px;
  background: #f3f8fc;
}
.fee-settings-page .fee-preview-heading {
  margin-bottom: 0.75rem;
}
.fee-settings-page .fee-preview-heading p {
  margin: 0.2rem 0 0;
  color: #64748b;
  font-size: 0.78rem;
}
.fee-settings-page .fee-preview-grid {
  display: grid !important;
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  gap: 0.75rem 1rem !important;
  align-items: end;
}
.fee-settings-page .fee-preview-result {
  display: flex;
  min-height: 44px;
  flex-direction: column;
  justify-content: center;
  box-sizing: border-box;
  padding: 0.55rem 0.75rem;
  border: 1px solid #bfdbfe;
  border-radius: 8px;
  background: #eff6ff;
  color: #1e3a5f;
  font-size: 0.82rem;
}
.fee-settings-page .fee-preview-result-label {
  margin-bottom: 0.1rem;
  color: #475569;
  font-size: 0.74rem;
  font-weight: 600;
}
.fee-settings-page .fee-preview-result strong {
  color: #1e40af;
}
.fee-settings-page .fee-preview-result-description {
  margin-top: 0.15rem;
  color: #475569;
  font-size: 0.74rem;
  line-height: 1.4;
}
.fee-settings-page .configured-rules-section {
  margin-top: 1rem;
}
.fee-settings-page .configured-rules-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.85rem;
  margin-bottom: 0.85rem !important;
}
.fee-settings-page .configured-rules-toolbar h6 {
  color: #123f4e !important;
  font-size: 1rem;
}
.fee-settings-page .configured-rules-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.6rem;
  flex-wrap: wrap;
}
.fee-settings-page .configured-rules-controls .form-input {
  box-sizing: border-box;
  min-height: 40px !important;
  padding: 0.45rem 0.65rem !important;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #ffffff;
}
.fee-settings-page .configured-rules-current-scope {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.5rem 0.65rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  font-size: 0.8rem;
  font-weight: 600;
  white-space: nowrap;
}
.fee-settings-page .configured-rule-group-list {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
}
.fee-settings-page .configured-rule-group {
  overflow: hidden;
  border: 1px solid #dfe7ed !important;
  border-radius: 12px !important;
  background: #ffffff;
}
.fee-settings-page .configured-rule-group-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 0.9rem !important;
  border-bottom: 1px solid #e2e8f0 !important;
  background: #f4f7f9 !important;
}
.fee-settings-page .configured-rule-group-title {
  color: #123f4e !important;
  font-size: 0.86rem !important;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.fee-settings-page .configured-rule-group-title span {
  color: #64748b !important;
}
.fee-settings-page .configured-rule-toggle {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.fee-settings-page .configured-rule-toggle:focus-visible {
  outline: 2px solid #16809a;
  outline-offset: 3px;
  border-radius: 4px;
}
.fee-settings-page .configured-rule-chevron {
  width: 0.5rem;
  height: 0.5rem;
  flex: 0 0 0.5rem;
  margin: 0 0.2rem 0.25rem 0;
  border-right: 2px solid #64748b;
  border-bottom: 2px solid #64748b;
  transform: rotate(45deg);
  transition: transform 220ms ease, margin 220ms ease;
}
.fee-settings-page .configured-rule-toggle[aria-expanded="true"] .configured-rule-chevron {
  margin-bottom: -0.25rem;
  transform: rotate(225deg);
}
.fee-settings-page .configured-rule-edit-matrix {
  padding: 0.35rem 0.7rem !important;
  border: 1px solid #b8d5d8 !important;
  border-radius: 7px !important;
  background: #f0f8f7 !important;
  color: #0f6177 !important;
  font-size: 0.78rem !important;
  font-weight: 600 !important;
  white-space: nowrap;
}
.fee-settings-page .configured-rule-table-wrap {
  overflow-x: auto;
}
.fee-settings-page .configured-rule-table-expander {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 260ms ease, opacity 180ms ease;
}
.fee-settings-page .configured-rule-table-expander.is-expanded {
  grid-template-rows: 1fr;
  opacity: 1;
}
.fee-settings-page .configured-rule-table-expander-inner {
  min-height: 0;
  overflow: hidden;
}
.fee-settings-page .configured-rule-table {
  width: 100%;
  min-width: 680px;
  border-collapse: collapse !important;
  table-layout: fixed;
  font-size: 0.84rem !important;
}
.fee-settings-page .configured-rule-table th {
  padding: 0.6rem 0.8rem !important;
  background: #fbfcfd !important;
  color: #475569;
  font-size: 0.75rem;
  font-weight: 700;
  text-align: left;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.fee-settings-page .configured-rule-table th:nth-child(1) { width: 22%; }
.fee-settings-page .configured-rule-table th:nth-child(2) { width: 20%; }
.fee-settings-page .configured-rule-table th:nth-child(3) { width: 17%; }
.fee-settings-page .configured-rule-table th:nth-child(4) { width: 41%; }
.fee-settings-page .configured-rule-table td {
  padding: 0.65rem 0.8rem !important;
  border-top: 1px solid #edf1f4;
  color: #334155;
  vertical-align: middle;
}
.fee-settings-page .configured-rule-table .configured-rule-row.is-disabled {
  background: #fff8f8;
}
.fee-settings-page .configured-rule-table .configured-rule-row.is-disabled td:first-child {
  border-left: 3px solid #ef9a9a;
}
.fee-settings-page .configured-rule-status {
  display: inline-flex;
  align-items: center;
  padding: 0.24rem 0.55rem;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 0.73rem;
  font-weight: 700;
  white-space: nowrap;
}
.fee-settings-page .configured-rule-status.enabled {
  border-color: #b7e4c7;
  background: #eaf7ee;
  color: #197342;
}
.fee-settings-page .configured-rule-status.disabled {
  border-color: #f0a3a3;
  background: #fff1f1;
  color: #b42323;
}
.fee-settings-page .configured-rule-status.orphaned {
  border-color: #f5d28c;
  background: #fffaeb;
  color: #9a5b00;
}
.fee-settings-page .configured-rule-actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}
.fee-settings-page .configured-rule-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0.3rem 0.55rem !important;
  border: 1px solid #cbd5e1 !important;
  border-radius: 7px !important;
  background: #ffffff !important;
  color: #334155 !important;
  font-size: 0.76rem !important;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
}
.fee-settings-page .configured-rule-action.action-edit {
  border-color: #b8d5d8 !important;
  background: #f0f8f7 !important;
  color: #0f6177 !important;
}
.fee-settings-page .configured-rule-action.action-disable {
  border-color: #f0d39a !important;
  background: #fff9eb !important;
  color: #8a5a00 !important;
}
.fee-settings-page .configured-rule-action.action-enable {
  border-color: #b7e4c7 !important;
  background: #eff9f1 !important;
  color: #197342 !important;
}
.fee-settings-page .configured-rule-action.action-delete {
  border-color: #f0a3a3 !important;
  background: #fff1f1 !important;
  color: #b42323 !important;
}
.fee-settings-page .configured-rule-action.action-cancel {
  border-color: #cbd5e1 !important;
  background: #ffffff !important;
  color: #475569 !important;
}
.fee-settings-page .configured-rule-edit-amount {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}
.fee-settings-page .configured-rule-edit-amount .form-input {
  min-height: 34px !important;
  padding: 0.3rem 0.45rem !important;
}

@media (max-width: 850px) {
  .fee-settings-page .settings-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) {
  .fee-settings-page .fee-category-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  }
}
@media (max-width: 600px) {
  .fee-settings-page .registration-fee-rules-section {
    padding: 1rem !important;
  }
  .fee-settings-page .fee-rules-heading {
    grid-template-columns: minmax(0, 1fr);
  }
  .fee-settings-page .fee-rules-badges {
    justify-content: flex-start;
  }
  .fee-settings-page .fee-rules-toolbar {
    align-items: stretch;
    flex-direction: column;
  }
  .fee-settings-page .fee-rules-toolbar > * {
    justify-content: center;
  }
  .fee-settings-page .fee-rule-scope-fields,
  .fee-settings-page .fee-preview-grid {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  .fee-settings-page .fee-category-grid {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}
@media (max-width: 760px) {
  .fee-settings-page .configured-rules-toolbar {
    align-items: stretch;
    flex-direction: column;
  }
  .fee-settings-page .configured-rules-controls {
    justify-content: flex-start;
  }
  .fee-settings-page .configured-rules-controls .form-input {
    width: 100% !important;
  }
}
@media (max-width: 600px) {
  .fee-settings-page .configured-rule-group-header {
    align-items: flex-start;
    flex-direction: column;
  }
  .fee-settings-page .configured-rule-toggle {
    width: 100%;
    flex: 0 0 auto;
  }
  .fee-settings-page .configured-rule-actions {
    min-width: 245px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .fee-settings-page .configured-rule-chevron,
  .fee-settings-page .configured-rule-table-expander {
    transition: none;
  }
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
          subtitle="Configure payment gateways, registration fee policy, and department/course/category rules"
        />

        {/* ================= PAYMENT GATEWAYS COMPACT STRIP ================= */}
        <div
          className="settings-card gateway-settings-card"
          style={{
            marginBottom: "1.25rem",
            padding: "1rem 1.25rem",
            background: "#ffffff",
            borderRadius: "14px",
            border: "1px solid #e2e8f0",
          }}
        >
          <div className="gateway-heading-row">
            <h5 style={{ margin: 0, fontWeight: 700, color: "#0f172a", fontSize: "1rem" }}>
              Payment Gateways
            </h5>
            <span
              className={`gateway-active-count ${
                activeGatewayCount > 0 ? "active" : "inactive"
              }`}
            >
              {activeGatewayCount} Active
            </span>
          </div>

          <p className="gateway-description">
            Only Stripe and Razorpay are supported. Select a gateway to check status or open credentials.
          </p>

          <div className="gateway-tabs">
            {gateways.map((g) => (
              <button
                key={g.key}
                type="button"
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

          <div
            className={`status-banner ${GATEWAY_STATUS[activeGateway]}`}
            style={{ marginBottom: 0, padding: "0.7rem 1rem" }}
          >
            <span className="status-banner-icon">
              {GATEWAY_STATUS[activeGateway] === "active" ? (
                <FaCheckCircle />
              ) : (
                <FaTools />
              )}
            </span>
            <div className="status-banner-content">
              <h6 style={{ marginBottom: "0.1rem", fontSize: "0.9rem" }}>
                {gatewaysLoading
                  ? "Checking Gateway Status..."
                  : GATEWAY_STATUS[activeGateway] === "active"
                    ? "Gateway Active & Ready"
                    : GATEWAY_STATUS[activeGateway] === "not-configured"
                      ? "Gateway Not Configured"
                      : "Coming Soon"}
              </h6>
              <p style={{ margin: 0, fontSize: "0.8rem" }}>
                {gatewaysLoading
                  ? `Loading ${activeGateway === "razorpay" ? "Razorpay" : "Stripe"} configuration...`
                  : GATEWAY_STATUS[activeGateway] === "active"
                    ? `${activeGateway === "razorpay" ? "Razorpay" : "Stripe"} is configured and ready to accept payments`
                    : GATEWAY_STATUS[activeGateway] === "not-configured"
                      ? `${activeGateway === "razorpay" ? "Razorpay" : "Stripe"} credentials are not configured yet. Click Configure below to enable online payments.`
                      : "Coming soon."}
              </p>
            </div>
          </div>

          <div className="gateway-action-row">
            <button
              type="button"
              className="btn-save"
              onClick={() => handleOpenGatewayConfig(activeGateway)}
            >
              <FaCog className="btn-icon" />
              <span>
                Configure {activeGateway === "razorpay" ? "Razorpay" : "Stripe"}
              </span>
            </button>
          </div>
        </div>

        {/* ================= DEFAULT REGISTRATION FEE POLICY ================= */}
        <div
          className="settings-card registration-fee-card"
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
              alignItems: "center",
              gap: "1rem",
              flexWrap: "wrap",
              marginBottom: "0.35rem",
            }}
          >
            <div className="registration-fee-heading-row">
              <h5 style={{ margin: 0, fontWeight: 700, color: "#0f172a" }}>
                Default Registration Fee
              </h5>
              <span
                className={`registration-fee-status ${
                  regFeeEnabled && !isGatewayBlocked ? "active" : "inactive"
                }`}
              >
                {regFeeEnabled && !isGatewayBlocked
                  ? "Active on Registration Form"
                  : "Inactive (Disabled)"}
              </span>
            </div>
          </div>
          <p className="registration-fee-description">
            Set the college-wide default online fee collected via Stripe or Razorpay. Department, course, or category overrides can be configured below.
          </p>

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
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "0.75rem 1rem",
              alignItems: "end",
            }}
            className="registration-fee-fields"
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
                Default Fee Amount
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

          <div className="registration-fee-action-row">
            {feeRules.some(
              (r) =>
                r.enabled &&
                r.currency &&
                String(r.currency).toUpperCase() !== String(regFeeCurrency).toUpperCase(),
            ) && (
              <div
                role="alert"
                style={{
                  marginBottom: "0.75rem",
                  padding: "0.65rem 0.9rem",
                  borderRadius: "8px",
                  background: "#fffbeb",
                  border: "1px solid #fde68a",
                  color: "#92400e",
                  fontSize: "0.84rem",
                }}
              >
                Saving currency as <strong>{regFeeCurrency}</strong> will automatically pause existing custom rules configured in another currency.
              </div>
            )}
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
        </div>

        {/* ================= DEPARTMENT / COURSE / CATEGORY WISE FEES (#608) ================= */}
        <div
          className="settings-card registration-fee-rules-section"
          data-testid="registration-fee-rules-section"
          style={{
            marginBottom: "1.5rem",
            padding: "1.5rem",
            background: "#ffffff",
            borderRadius: "14px",
            border: "1px solid #e2e8f0",
          }}
        >
          <div className="fee-rules-heading">
            <div>
              <h5 style={{ margin: 0, fontWeight: 700, color: "#0f172a" }}>
                Department / Course / Category wise fees
              </h5>
              <p className="fee-rules-description">
                Override the college default for a specific department, course, or student category. Leave a cell empty to inherit from the parent level; set 0 for no fee.
              </p>
            </div>
            <div className="fee-rules-badges">
              <span
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  padding: "0.18rem 0.6rem",
                  borderRadius: "999px",
                  background: enableRuleOverrides ? "#dcfce7" : "#fef3c7",
                  color: enableRuleOverrides ? "#166534" : "#92400e",
                }}
              >
                {enableRuleOverrides ? "Rules Active" : "Rules Paused (Using Default)"}
              </span>
              <span
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  padding: "0.18rem 0.6rem",
                  borderRadius: "999px",
                  background: "#f1f5f9",
                  color: "#334155",
                  border: "1px solid #cbd5e1",
                }}
              >
                Currency: {regFeeCurrency}
              </span>
            </div>
          </div>

          <div className="fee-rules-toolbar">
            <label
              className="fee-rules-toggle"
              htmlFor="reg-fee-rules-master-toggle"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.45rem",
                padding: "0.42rem 0.85rem",
                borderRadius: "9px",
                border: `1px solid ${enableRuleOverrides ? "#86efac" : "#cbd5e1"}`,
                background: enableRuleOverrides ? "#f0fdf4" : "#f8fafc",
                color: "#0f172a",
                fontSize: "0.82rem",
                fontWeight: 600,
                cursor: ruleOverridesSaving || isGatewayBlocked ? "not-allowed" : "pointer",
                userSelect: "none",
              }}
            >
              <input
                id="reg-fee-rules-master-toggle"
                type="checkbox"
                checked={enableRuleOverrides}
                disabled={ruleOverridesSaving || isGatewayBlocked}
                onChange={handleToggleRuleOverrides}
              />
              <span>
                {ruleOverridesSaving
                  ? "Updating..."
                  : "Use Custom Rules"}
              </span>
            </label>
            <button
              type="button"
              className="btn-save"
              onClick={handleSaveRuleMatrix}
              disabled={matrixSaving || isGatewayBlocked}
            >
              <FaSave className="btn-icon" />
              <span>{matrixSaving ? "Saving Rules..." : "Save Matrix Rules"}</span>
            </button>
          </div>

          {!isGatewayBlocked && regFeeEnabled && !enableRuleOverrides && (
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
              Department, course, and category rules are currently paused. Existing rules remain saved safely, and all new applicants will pay the College Default fee ({formatFeeCurrency(regFeeAmount || 0, regFeeCurrency)}) until you re-enable <strong>Use Custom Rules</strong>.
            </div>
          )}

          {isGatewayBlocked && (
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
              Configure and activate at least one payment gateway (Stripe or Razorpay) above before configuring registration fee rules.
            </div>
          )}

          {!isGatewayBlocked && !regFeeEnabled && (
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
              Online Registration Fee is currently disabled above. Rules saved here will not apply on the student registration form until you check{" "}
              <strong>Enable Online Registration Fee</strong> and click{" "}
              <strong>Save Registration Fee</strong>.
            </div>
          )}

          {matrixErrorBanner && (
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
              {matrixErrorBanner}
            </div>
          )}

          <section className="fee-rule-scope" aria-labelledby="fee-rule-scope-heading">
            <h6 id="fee-rule-scope-heading" style={{ marginBottom: "0.75rem" }}>
              Fee Rule Scope
            </h6>
            <div
              className="fee-rule-scope-fields"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: "1rem",
                marginBottom: "1rem",
              }}
            >
              <div>
                <label htmlFor="rule-dept-select" className="form-label">
                  Department Scope
                </label>
                <select
                  id="rule-dept-select"
                  className="form-input"
                  value={selectedRuleDeptId}
                  disabled={isGatewayBlocked}
                  onChange={(e) => {
                    setSelectedRuleDeptId(e.target.value);
                    setSelectedRuleCourseId("");
                  }}
                >
                  <option value={REG_FEE_SCOPE_ALL_DEPARTMENTS}>
                    College-wide (Category rules)
                  </option>
                  {ruleDepartments.map((dept) => (
                    <option key={dept._id} value={dept._id}>
                      {dept.name} {dept.code ? `(${dept.code})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="rule-course-select" className="form-label">
                  Course Scope
                </label>
                <select
                  id="rule-course-select"
                  className="form-input"
                  value={selectedRuleCourseId}
                  disabled={
                    isGatewayBlocked ||
                    selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
                  }
                  onChange={(e) => setSelectedRuleCourseId(e.target.value)}
                >
                  <option value="">
                    {selectedRuleDeptId === REG_FEE_SCOPE_ALL_DEPARTMENTS
                      ? "Select a department for course rules"
                      : "All courses in this department"}
                  </option>
                  {filteredRuleCourses.map((crs) => (
                    <option key={crs._id} value={crs._id}>
                      {crs.name} {crs.code ? `(${crs.code})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Category Matrix Inputs */}
          <section className="fee-category-section" aria-labelledby="fee-category-heading">
            <div className="fee-category-heading">
              <h6 id="fee-category-heading">Category Fee Matrix</h6>
              <p>
                Enter a category fee or leave the field blank to inherit the applicable parent or college default.
              </p>
            </div>
            <div
              className="fee-category-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
                gap: "0.75rem",
                marginBottom: "1.1rem",
              }}
            >
              {(selectedRuleDeptId !== REG_FEE_SCOPE_ALL_DEPARTMENTS
                ? ["ALL", ...REG_FEE_CATEGORIES]
                : REG_FEE_CATEGORIES
              ).map((colKey) => {
                const activeCellRule = getActiveRuleForCell(colKey);
                const isAllCol = colKey === "ALL";
                const isSavedActive = Boolean(activeCellRule && activeCellRule.enabled);
                return (
                  <div
                    key={colKey}
                    className={`fee-category-card ${isAllCol ? "is-base" : ""}`}
                    style={{
                      padding: "0.55rem 0.65rem",
                      borderRadius: "10px",
                      background: isAllCol
                        ? "#f0f9ff"
                        : isSavedActive
                          ? "#f0fdf4"
                          : "#ffffff",
                      border: `1px solid ${
                        isAllCol
                          ? "#7dd3fc"
                          : isSavedActive
                            ? "#86efac"
                            : "#e2e8f0"
                      }`,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.35rem",
                        marginBottom: "0.25rem",
                      }}
                    >
                      <label
                        htmlFor={`rule-cell-${colKey}`}
                        className="form-label"
                        style={{
                          fontSize: "0.78rem",
                          marginBottom: 0,
                          fontWeight: isAllCol ? 700 : 600,
                          color: isAllCol ? "#0369a1" : "#334155",
                        }}
                      >
                        {isAllCol ? "All categories" : colKey}
                      </label>
                      {activeCellRule && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRule(activeCellRule)}
                          title="Delete override and revert to inherited fee"
                          style={{
                            border: "none",
                            background: "transparent",
                            color: "#b91c1c",
                            fontSize: "0.72rem",
                            fontWeight: 600,
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      id={`rule-cell-${colKey}`}
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      className="form-input"
                      disabled={isGatewayBlocked}
                      placeholder={getInheritedPlaceholder(colKey)}
                      value={matrixInputs[colKey] ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMatrixInputs((prev) => ({ ...prev, [colKey]: val }));
                        setMatrixErrors((prev) => {
                          if (!prev[colKey]) return prev;
                          const next = { ...prev };
                          delete next[colKey];
                          return next;
                        });
                      }}
                    />
                    {isAllCol && (
                      <div className="fee-category-helper" style={{ fontSize: "0.7rem", color: "#0369a1", marginTop: "0.2rem" }}>
                        Base for this scope
                      </div>
                    )}
                    {matrixErrors[colKey] && (
                      <div style={{ color: "#b91c1c", fontSize: "0.74rem", marginTop: "0.2rem" }}>
                        {matrixErrors[colKey]}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {confirmDeleteRule && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Confirm Delete Fee Rule"
              style={{
                marginBottom: "1.1rem",
                padding: "0.9rem 1rem",
                borderRadius: "10px",
                background: "#fef2f2",
                border: "1px solid #fecaca",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "1rem",
                flexWrap: "wrap",
              }}
            >
              <span style={{ color: "#991b1b", fontSize: "0.875rem", fontWeight: 600 }}>
                Delete rule for {confirmDeleteRule.department_id?.name || "All Departments"} /{" "}
                {confirmDeleteRule.course_id?.name || "All Courses"} /{" "}
                {confirmDeleteRule.category || "All Categories"} (
                {formatFeeCurrency(confirmDeleteRule.amount, confirmDeleteRule.currency)})?
              </span>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                <button
                  type="button"
                  disabled={ruleActionBusyId === confirmDeleteRule._id}
                  onClick={handleConfirmDeleteRule}
                  style={{
                    padding: "0.35rem 0.85rem",
                    borderRadius: "6px",
                    border: "none",
                    background: "#b91c1c",
                    color: "#fff",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteRule(null)}
                  style={{
                    padding: "0.35rem 0.85rem",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    background: "#fff",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Live Fee Preview Simulator (immediately below Matrix) */}
          <div className="fee-preview-panel">
            <div className="fee-preview-heading">
              <h6>Live Student Fee Preview</h6>
              <p>Test Effective Rule Priority</p>
            </div>
            <div
              className="fee-preview-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "0.65rem",
                alignItems: "center",
              }}
            >
              <div className="fee-preview-field">
                <label htmlFor="fee-preview-department" className="form-label">
                  Department
                </label>
                <select
                  id="fee-preview-department"
                  aria-label="Preview Department"
                  className="form-input"
                  value={previewDeptId}
                  onChange={(e) => {
                    setPreviewDeptId(e.target.value);
                    setPreviewCourseId("");
                  }}
                >
                  <option value="">Any Department</option>
                  {ruleDepartments.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fee-preview-field">
                <label htmlFor="fee-preview-course" className="form-label">
                  Course
                </label>
                <select
                  id="fee-preview-course"
                  aria-label="Preview Course"
                  className="form-input"
                  value={previewCourseId}
                  disabled={!previewDeptId}
                  onChange={(e) => setPreviewCourseId(e.target.value)}
                >
                  <option value="">
                    {previewDeptId ? "Any Course" : "Select Dept for Course"}
                  </option>
                  {previewFilteredCourses.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fee-preview-field">
                <label htmlFor="fee-preview-category" className="form-label">
                  Category
                </label>
                <select
                  id="fee-preview-category"
                  aria-label="Preview Category"
                  className="form-input"
                  value={previewCategory}
                  onChange={(e) => setPreviewCategory(e.target.value)}
                >
                  {REG_FEE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fee-preview-result">
                <span className="fee-preview-result-label">Effective Fee</span>
                <strong>
                  {previewResolved.source === "DISABLED"
                    ? "Disabled"
                    : previewResolved.amount === 0
                      ? `No Fee (${formatFeeCurrency(0, regFeeCurrency)})`
                      : formatFeeCurrency(previewResolved.amount, regFeeCurrency)}
                </strong>
                <div className="fee-preview-result-description">
                  {previewResolved.label}
                </div>
              </div>
            </div>
          </div>

          {/* Configured Rules Summary (Grouped + Filterable) */}
          <div className="configured-rules-section">
            <div
              className="configured-rules-toolbar"
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.75rem",
                flexWrap: "wrap",
                marginBottom: "0.75rem",
              }}
            >
              <h6 style={{ fontWeight: 700, color: "#0f172a", margin: 0 }}>
                Configured Fee Rules ({feeRules.length})
              </h6>
              {feeRules.length > 0 && (
                <div
                  className="configured-rules-controls"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.6rem",
                    flexWrap: "wrap",
                  }}
                >
                  <input
                    type="text"
                    className="form-input"
                    aria-label="Filter configured fee rules"
                    placeholder="Search dept, course, category..."
                    value={ruleSearch}
                    onChange={(e) => setRuleSearch(e.target.value)}
                    style={{ width: "210px", padding: "0.35rem 0.65rem", fontSize: "0.82rem" }}
                  />
                  <select
                    aria-label="Filter by Department"
                    className="form-input"
                    value={ruleFilterDeptId}
                    onChange={(e) => setRuleFilterDeptId(e.target.value)}
                    style={{ width: "185px", padding: "0.35rem 0.6rem", fontSize: "0.82rem" }}
                  >
                    <option value="">All Departments</option>
                    <option value={REG_FEE_SCOPE_ALL_DEPARTMENTS}>College-wide</option>
                    {ruleDepartments.map((d) => (
                      <option key={d._id} value={d._id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <label
                    className="configured-rules-current-scope"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      fontSize: "0.8rem",
                      color: "#334155",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={onlySelectedScope}
                      onChange={(e) => setOnlySelectedScope(e.target.checked)}
                    />
                    <span>Current scope only</span>
                  </label>
                </div>
              )}
            </div>

            {rulesLoading ? (
              <p style={{ fontSize: "0.85rem", color: "#64748b" }}>Loading rules...</p>
            ) : feeRules.length === 0 ? (
              <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0 }}>
                No department, course, or category overrides configured yet. All applicants use the college default.
              </p>
            ) : groupedFeeRules.length === 0 ? (
              <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0 }}>
                No configured rules match the active filter.
              </p>
            ) : (
              <div className="configured-rule-group-list" style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
                {groupedFeeRules.map((group) => {
                  const isExpanded = expandedFeeRuleGroups.has(group.groupKey);
                  const tableId = `configured-rule-table-${group.groupKey}`;
                  return (
                    <div
                      key={group.groupKey}
                      className="configured-rule-group"
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: "10px",
                        overflow: "hidden",
                        background: "#ffffff",
                      }}
                    >
                      <div
                        className="configured-rule-group-header"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.75rem",
                          flexWrap: "wrap",
                          padding: "0.55rem 0.85rem",
                          background: "#f8fafc",
                          borderBottom: "1px solid #e2e8f0",
                        }}
                      >
                        <button
                          type="button"
                          className="configured-rule-toggle"
                          aria-expanded={isExpanded}
                          aria-controls={tableId}
                          onClick={() => {
                            setExpandedFeeRuleGroups((current) => {
                              const next = new Set(current);
                              if (next.has(group.groupKey)) {
                                next.delete(group.groupKey);
                              } else {
                                next.add(group.groupKey);
                              }
                              return next;
                            });
                          }}
                        >
                          <span className="configured-rule-group-title">
                            {group.deptName} → {group.courseName}{" "}
                            <span style={{ color: "#64748b", fontWeight: 500 }}>
                              ({group.rules.length})
                            </span>
                          </span>
                          <span className="configured-rule-chevron" aria-hidden="true" />
                        </button>
                      <button
                        type="button"
                        className="configured-rule-edit-matrix"
                        onClick={() => handleLoadGroupIntoMatrix(group)}
                        style={{
                          padding: "0.25rem 0.65rem",
                          fontSize: "0.76rem",
                          fontWeight: 600,
                          borderRadius: "6px",
                          border: "1px solid #cbd5e1",
                          background: "#ffffff",
                          color: "#0369a1",
                          cursor: "pointer",
                        }}
                      >
                        Edit in Matrix
                      </button>
                    </div>
                    <div
                      id={tableId}
                      className={`configured-rule-table-expander ${
                        isExpanded ? "is-expanded" : ""
                      }`}
                      aria-hidden={!isExpanded}
                      inert={!isExpanded}
                    >
                      <div className="configured-rule-table-expander-inner">
                        <div className="configured-rule-table-wrap" style={{ overflowX: "auto" }}>
                      <table
                        className="table configured-rule-table"
                        style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem", marginBottom: 0 }}
                      >
                        <thead>
                          <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", background: "#ffffff" }}>
                            <th style={{ padding: "0.45rem 0.75rem" }}>Category</th>
                            <th style={{ padding: "0.45rem 0.75rem" }}>Amount</th>
                            <th style={{ padding: "0.45rem 0.75rem" }}>Status</th>
                            <th style={{ padding: "0.45rem 0.75rem" }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {group.rules.map((rule) => {
                            const catLabel = rule.category || "All Categories";
                            const isEditing = editingRuleId === rule._id;
                            const busy = ruleActionBusyId === rule._id;
                            return (
                              <tr
                                key={rule._id}
                                className={`configured-rule-row ${
                                  !rule.enabled && !rule.isOrphaned ? "is-disabled" : ""
                                }`}
                                style={{ borderBottom: "1px solid #f1f5f9" }}
                              >
                                <td style={{ padding: "0.5rem 0.75rem", fontWeight: rule.category ? 500 : 700 }}>
                                  {catLabel}
                                </td>
                                <td style={{ padding: "0.5rem 0.75rem" }}>
                                  {isEditing ? (
                                    <div className="configured-rule-edit-amount" style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
                                      <input
                                        type="number"
                                        min="0"
                                        max="1000000"
                                        className="form-input"
                                        aria-label={`Edit amount for ${catLabel}`}
                                        style={{ width: "110px", padding: "0.25rem 0.45rem" }}
                                        value={editingRuleAmount}
                                        onChange={(e) => setEditingRuleAmount(e.target.value)}
                                      />
                                      <button
                                        type="button"
                                        className="btn-save configured-rule-action action-edit"
                                        style={{ padding: "0.25rem 0.6rem", fontSize: "0.78rem" }}
                                        disabled={busy}
                                        onClick={() => handleSaveInlineRuleAmount(rule)}
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        className="configured-rule-action action-cancel"
                                        style={{
                                          padding: "0.25rem 0.5rem",
                                          fontSize: "0.78rem",
                                          border: "1px solid #cbd5e1",
                                          borderRadius: "6px",
                                          background: "#fff",
                                          cursor: "pointer",
                                        }}
                                        onClick={() => {
                                          setEditingRuleId(null);
                                          setEditingRuleAmount("");
                                        }}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <strong>
                                      {formatFeeCurrency(rule.amount, rule.currency)} ({rule.currency})
                                    </strong>
                                  )}
                                </td>
                                <td style={{ padding: "0.5rem 0.75rem" }}>
                                  {rule.isOrphaned ? (
                                    <span className="configured-rule-status orphaned" title={rule.orphanReason || ""}>
                                      Orphaned / Inactive
                                    </span>
                                  ) : rule.enabled ? (
                                    <span className="configured-rule-status enabled">Enabled</span>
                                  ) : (
                                    <span className="configured-rule-status disabled">Disabled</span>
                                  )}
                                </td>
                                <td style={{ padding: "0.5rem 0.75rem" }}>
                                  <div className="configured-rule-actions" style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                                    <button
                                      type="button"
                                      className="configured-rule-action action-edit"
                                      disabled={busy || isGatewayBlocked}
                                      onClick={() => {
                                        setEditingRuleId(rule._id);
                                        setEditingRuleAmount(String(rule.amount));
                                      }}
                                      style={{
                                        padding: "0.25rem 0.55rem",
                                        border: "1px solid #cbd5e1",
                                        borderRadius: "6px",
                                        background: "#fff",
                                        cursor: "pointer",
                                        fontSize: "0.78rem",
                                      }}
                                    >
                                      <FaEdit style={{ marginRight: "0.25rem" }} />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className={`configured-rule-action ${
                                        rule.enabled ? "action-disable" : "action-enable"
                                      }`}
                                      disabled={busy || isGatewayBlocked}
                                      onClick={() => handleToggleRuleEnabled(rule)}
                                      style={{
                                        padding: "0.25rem 0.55rem",
                                        border: "1px solid #cbd5e1",
                                        borderRadius: "6px",
                                        background: "#fff",
                                        cursor: "pointer",
                                        fontSize: "0.78rem",
                                      }}
                                    >
                                      {rule.enabled ? (
                                        <>
                                          <FaToggleOff style={{ marginRight: "0.25rem" }} />
                                          Disable
                                        </>
                                      ) : (
                                        <>
                                          <FaToggleOn style={{ marginRight: "0.25rem" }} />
                                          Enable
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      className="configured-rule-action action-delete"
                                      disabled={busy}
                                      onClick={() => setConfirmDeleteRule(rule)}
                                      style={{
                                        padding: "0.25rem 0.55rem",
                                        border: "1px solid #fecaca",
                                        borderRadius: "6px",
                                        background: "#fef2f2",
                                        color: "#b91c1c",
                                        cursor: "pointer",
                                        fontSize: "0.78rem",
                                      }}
                                    >
                                      <FaTrash style={{ marginRight: "0.25rem" }} />
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default FeeSetting;
