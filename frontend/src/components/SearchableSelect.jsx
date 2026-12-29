import { useState, useRef, useEffect } from "react";
import { FaChevronDown, FaSearch, FaTimes, FaCheck } from "react-icons/fa";
import { motion, AnimatePresence } from "framer-motion";
import { createPortal } from "react-dom";

const MotionDiv = motion.div;

const dropdownVariants = {
  hidden: {
    opacity: 0,
    y: -10,
    scale: 0.95,
  },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.2,
      ease: "easeOut",
    },
  },
  exit: {
    opacity: 0,
    y: -10,
    scale: 0.95,
    transition: {
      duration: 0.15,
      ease: "easeIn",
    },
  },
};

export default function SearchableSelect({
  value,
  onChange,
  fetchOptions,
  options: propOptions,
  placeholder = "Select...",
  selectedLabel = "",
  searchPlaceholder = "Search...",
  className = "",
  style = {},
  "aria-label": ariaLabel,
  name,
  disabled = false,
  isInvalid = false,
  renderOption,
  triggerRef: externalTriggerRef,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [asyncOptions, setAsyncOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef(null);
  const triggerRef = useRef(null);
  const searchInputRef = useRef(null);
  const [dropdownPosition, setDropdownPosition] = useState({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 320,
    openUpward: false,
  });
  const [isVisible, setIsVisible] = useState(true);

  const setMergedTriggerRef = (node) => {
    triggerRef.current = node;
    if (typeof externalTriggerRef === "function") {
      externalTriggerRef(node);
    } else if (externalTriggerRef && typeof externalTriggerRef === "object") {
      externalTriggerRef.current = node;
    }
  };

  const isAsync = typeof fetchOptions === "function";
  const activeOptions = isAsync ? asyncOptions : (propOptions || []);

  useEffect(() => {
    if (isOpen && isAsync) {
      if (searchInputRef.current) {
        searchInputRef.current.focus();
      }
      const searchTimer = setTimeout(async () => {
        setLoading(true);
        try {
          const results = await fetchOptions(searchQuery);
          setAsyncOptions(results || []);
        } catch (err) {
          console.error("Failed to fetch options:", err);
          setAsyncOptions([]);
        } finally {
          setLoading(false);
        }
      }, 300);
      return () => clearTimeout(searchTimer);
    } else if (isOpen && !isAsync && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen, searchQuery, fetchOptions, isAsync]);

  const computeMenuPosition = (rect) => {
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 12);
    const spaceAbove = Math.max(0, rect.top - 12);
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(320, Math.max(160, openUpward ? spaceAbove : spaceBelow));
    return {
      top: openUpward ? Math.max(12, rect.top - maxHeight - 4) : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
      left: rect.left,
      width: rect.width,
      maxHeight,
      openUpward,
    };
  };

  // Align the portal dropdown under the trigger whenever it opens, and
  // re-measure it so its rect reflects the trigger, not the stale portal root.
  useEffect(() => {
    if (!isOpen) return;
    const trigger = triggerRef.current;
    if (!trigger) return;
    setDropdownPosition(computeMenuPosition(trigger.getBoundingClientRect()));
  }, [isOpen]);

  // Keep the dropdown anchored to the trigger while scrolling or resizing.
  // Tracks the page scroll container and any nested scroll container that
  // moves content (e.g. overflow-y: auto/hidden), and re-measures on resize.
  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();

      // Trigger fully out of the viewport: drop the floating panel instead
      // of leaving it detached at a stale position.
      if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
        setIsVisible(false);
        return;
      }
      setIsVisible(true);
      setDropdownPosition(computeMenuPosition(rect));
    };

    // rAF-throttled to avoid layout thrashing on high-frequency scroll.
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updatePosition();
      });
    };

    // Collect the page scroll container(s) plus any nested scrollable
    // ancestors so scrolling inside a panel still repositions the menu.
    const scrollContainers = [window];
    let node = document.body;
    while (node && node !== document.documentElement) {
      if (node.scrollHeight > node.clientHeight + 1) {
        const style = window.getComputedStyle(node);
        if (style.overflowY === "auto" || style.overflowY === "scroll" || style.overflowY === "hidden") {
          scrollContainers.push(node);
        }
      }
      node = node.parentElement;
    }

    const listeners = [];
    for (const target of scrollContainers) {
      target.addEventListener("scroll", schedule, { passive: true, capture: true });
      listeners.push([target, schedule]);
    }
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);

    updatePosition();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      for (const [target, fn] of listeners) {
        target.removeEventListener("scroll", fn, { capture: true });
      }
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
    };
  }, [isOpen]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;

      // Trigger and its clear button toggle/keep the dropdown open themselves.
      if (triggerRef.current && triggerRef.current.contains(target)) return;

      // The list is portaled to <body>, so the wrapper ref cannot contain it.
      // Match the portaled dropdown explicitly by its marker attribute.
      const clickedDropdown = target.closest("[data-searchable-dropdown]");
      if (clickedDropdown) return;

      setIsOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleSelect = (optionValue) => {
    const chosen =
      activeOptions.find((opt) => String(opt.value) === String(optionValue)) ||
      null;
    onChange({ target: { value: optionValue, name }, option: chosen });
    setIsOpen(false);
    setSearchQuery("");
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange({ target: { value: "", name }, option: null });
    setSearchQuery("");
  };

  const selectedOption = activeOptions.find((opt) => String(opt.value) === String(value));
  const displayText = selectedOption?.label || (value ? selectedLabel : "") || placeholder;

  const filteredOptions = isAsync
    ? activeOptions
    : searchQuery
    ? activeOptions.filter((opt) => {
        const q = searchQuery.toLowerCase();
        const matchLabel = (opt.label || "").toLowerCase().includes(q);
        const matchSub = (opt.subLabel || "").toLowerCase().includes(q);
        const matchKeywords = (opt.keywords || "").toLowerCase().includes(q);
        return matchLabel || matchSub || matchKeywords;
      })
    : activeOptions;

  const dropdownMenu = (
    <AnimatePresence>
      {isOpen && isVisible && (
        <MotionDiv
          data-searchable-dropdown="true"
          variants={dropdownVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          style={{
            position: "fixed",
            ...(dropdownPosition.openUpward
              ? { bottom: `${dropdownPosition.bottom}px` }
              : { top: `${dropdownPosition.top}px` }),
            left: `${dropdownPosition.left}px`,
            width: `${dropdownPosition.width}px`,
            maxWidth: "100vw",
            backgroundColor: "white",
            border: "2px solid #e2e8f0",
            borderRadius: "12px",
            boxShadow: "0 10px 40px rgba(0, 0, 0, 0.15)",
            zIndex: 99999,
            overflow: "hidden",
            maxHeight: `${dropdownPosition.maxHeight || 320}px`,
          }}
        >
          <div style={{ padding: "8px", borderBottom: "1px solid #f1f5f9" }}>
            <div style={{ position: "relative" }}>
              <FaSearch
                size={14}
                style={{
                  position: "absolute",
                  left: "12px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "#64748b",
                }}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={ariaLabel ? `${ariaLabel} search` : "Search options"}
                style={{
                  width: "100%",
                  padding: "8px 12px 8px 36px",
                  border: "1px solid #e2e8f0",
                  borderRadius: "8px",
                  fontSize: "0.9rem",
                  outline: "none",
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  style={{
                    position: "absolute",
                    right: "8px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "none",
                    border: "none",
                    color: "#64748b",
                    cursor: "pointer",
                    padding: "4px",
                  }}
                >
                  <FaTimes size={12} />
                </button>
              )}
            </div>
          </div>

          <div
            style={{
              maxHeight: "240px",
              overflowY: "auto",
            }}
          >
            {loading ? (
              <div
                style={{
                  padding: "16px",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "0.9rem",
                }}
              >
                Loading...
              </div>
            ) : filteredOptions.length === 0 ? (
              <div
                style={{
                  padding: "16px",
                  textAlign: "center",
                  color: "#64748b",
                  fontSize: "0.9rem",
                }}
              >
                No results found
              </div>
            ) : (
              filteredOptions.map((option, index) =>
                renderOption ? (
                  renderOption(
                    option,
                    String(value) === String(option.value),
                    () => handleSelect(option.value)
                  )
                ) : (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleSelect(option.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      border: "none",
                      borderBottom:
                        index < filteredOptions.length - 1
                          ? "1px solid #f1f5f9"
                          : "none",
                      backgroundColor:
                        String(value) === String(option.value) ? "#f0f9ff" : "transparent",
                      color: "#1e293b",
                      fontSize: "0.92rem",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.75rem",
                      textAlign: "left",
                    }}
                    onMouseEnter={(e) => {
                      if (String(value) !== String(option.value)) {
                        e.currentTarget.style.backgroundColor = "#f8fafc";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (String(value) !== String(option.value)) {
                        e.currentTarget.style.backgroundColor = "transparent";
                      }
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.5rem",
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontWeight: String(value) === String(option.value) ? 600 : 500,
                            color: "#0c2b47",
                          }}
                        >
                          {option.label}
                        </span>
                        {option.badge && (
                          <span
                            style={{
                              fontSize: "0.72rem",
                              fontWeight: 600,
                              padding: "2px 8px",
                              borderRadius: "999px",
                              backgroundColor: option.badgeBg || "#eef2f6",
                              color: option.badgeColor || "#55677c",
                            }}
                          >
                            {option.badge}
                          </span>
                        )}
                      </div>
                      {option.subLabel && (
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "#64748b",
                            marginTop: "2px",
                          }}
                        >
                          {option.subLabel}
                        </div>
                      )}
                    </div>
                    {String(value) === String(option.value) && (
                      <FaCheck
                        style={{
                          fontSize: "0.85rem",
                          flexShrink: 0,
                          color: "#0e93ab",
                        }}
                      />
                    )}
                  </button>
                )
              )
            )}
          </div>
        </MotionDiv>
      )}
    </AnimatePresence>
  );

  return (
    <div
      ref={dropdownRef}
      className={`searchable-select-wrapper ${className}`}
      style={{
        position: "relative",
        width: "100%",
        maxWidth: "100%",
        overflow: "visible",
        ...style,
      }}
    >
      <button
        ref={setMergedTriggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setIsOpen(!isOpen);
        }}
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        style={{
          width: "100%",
          padding: "0.75rem 0.9rem 0.75rem 1rem",
          border: isInvalid ? "2px solid #e5484d" : "2px solid #e2e8f0",
          borderRadius: "10px",
          fontSize: "0.95rem",
          backgroundColor: disabled ? "#f8fafc" : "white",
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.7 : 1,
          transition: "all 0.25s ease",
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
          textAlign: "left",
          minHeight: "44px",
        }}
        onMouseEnter={(e) => {
          if (!disabled && !isInvalid) {
            e.currentTarget.style.borderColor = "#1a4b6d";
          }
        }}
        onMouseLeave={(e) => {
          if (!disabled && !isInvalid) {
            e.currentTarget.style.borderColor = "#e2e8f0";
          }
        }}
      >
        <span
          style={{
            color: value ? "#1e293b" : "#64748b",
            fontWeight: value ? 500 : 400,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: 1,
            paddingRight: value && !disabled ? "28px" : "4px",
          }}
        >
          {displayText}
        </span>
        <FaChevronDown
          style={{
            fontSize: "0.75rem",
            color: "#64748b",
            transition: "transform 0.2s ease",
            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
            flexShrink: 0,
          }}
        />
      </button>
      {value && !disabled && (
        <button
          type="button"
          onClick={handleClear}
          aria-label={ariaLabel ? `Clear ${ariaLabel}` : "Clear selection"}
          style={{
            position: "absolute",
            right: "34px",
            top: "50%",
            transform: "translateY(-50%)",
            padding: "4px",
            background: "none",
            border: "none",
            color: "#64748b",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1,
          }}
        >
          <FaTimes size={12} />
        </button>
      )}

{typeof window !== "undefined" && isOpen
          ? createPortal(dropdownMenu, document.body)
          : null}
     </div>
   );
 }
