import { NavLink, useLocation } from "react-router-dom";
import { FaChevronDown, FaChevronRight } from "react-icons/fa";

/**
 * SidebarSection - Collapsible navigation section with submenu
 * Enterprise SaaS Standard:
 * - Full row clickability (button element)
 * - Visible keyboard focus state
 * - Smooth caret rotation animation
 * - Proper active state inheritance from child routes
 */
export default function SidebarSection({
  title,
  icon: Icon,
  isOpen,
  onToggle,
  sectionId,
  children,
  ariaLabel,
  isActive = false,
  isCollapsed = false,

}) {
  const handleKeyDown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onToggle();
    }
  };

  const handleSubmenuTransitionEnd = (event) => {
    if (!isOpen || event.target !== event.currentTarget || event.propertyName !== "grid-template-rows") {
      return;
    }

    const submenu = event.currentTarget;
    const submenuBounds = submenu.getBoundingClientRect();
    let scrollContainer = submenu.parentElement;

    while (scrollContainer) {
      const overflowY = window.getComputedStyle(scrollContainer).overflowY;
      if (
        (overflowY === "auto" || overflowY === "scroll") &&
        scrollContainer.scrollHeight > scrollContainer.clientHeight
      ) {
        const containerBounds = scrollContainer.getBoundingClientRect();
        const scrollOffset =
          submenuBounds.bottom > containerBounds.bottom
            ? submenuBounds.bottom - containerBounds.bottom
            : submenuBounds.top < containerBounds.top
              ? submenuBounds.top - containerBounds.top
              : 0;

        if (scrollOffset) {
          scrollContainer.scrollBy({ top: scrollOffset, behavior: "smooth" });
        }
        return;
      }
      scrollContainer = scrollContainer.parentElement;
    }
  };

  return (
    <div className={`sidebar-section-wrapper ${isActive ? 'section-active' : ''}`}>
      {/* Full row clickable button */}
      <button
        type="button"
        className={`sidebar-section-title ${isOpen ? "open" : ""} ${isActive ? "active-section" : ""}`}
        onClick={onToggle}
        onKeyDown={handleKeyDown}
        aria-expanded={isOpen}
        aria-controls={`${sectionId}-menu`}
        aria-label={ariaLabel || title}
        disabled={isCollapsed}
      >
        <div className="section-title-content">
          {Icon && <span className="section-icon"><Icon aria-hidden="true" /></span>}
          <span className="section-title-text">
            <span>{title}</span>
          </span>
        </div>
        <span 
          className={`section-caret ${isOpen ? "caret-open" : ""}`} 
          aria-hidden="true"
        >
          <FaChevronRight size={12} />
        </span>
      </button>

      <div
        id={`${sectionId}-menu`}
        className={`submenu ${isOpen ? "open" : ""}`}
        role="group"
        aria-label={`${title} submenu`}
        onTransitionEnd={handleSubmenuTransitionEnd}
      >
        <div className="submenu-inner">
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * SidebarSubItem - Submenu navigation link
 * Enterprise SaaS Standard:
 * - Proper active route matching with partial path support
 * - Full row clickability
 * - Visible focus state
 * - Consistent indentation
 */
export function SidebarSubItem({
  to,
  icon: Icon,
  label,
  ariaLabel,
  onClick,
  exact = false,
  activePaths = [],
  className = "",
}) {
  const location = useLocation();

  // Check if current route matches or is a child of the target path
  const isActive =
    checkRouteActive(to, location.pathname, exact) ||
    activePaths.some(({ path, exact: activePathExact }) =>
      activePathExact
        ? location.pathname === path
        : checkRouteActive(path, location.pathname, false),
    );

  return (
    <NavLink
      to={to}
      end={exact}
className={({ isActive: linkIsActive }) =>
  `sub-link ${className} ${
    linkIsActive || isActive ? "active-sublink" : ""
  }`.trim()
}
      role="menuitem"
      aria-label={ariaLabel || label}
      aria-current={isActive ? "page" : undefined}
      onClick={onClick}
    >
      {Icon && <span className="sub-link-icon"><Icon aria-hidden="true" /></span>}
      <span className="sub-link-text">
        <span>{label}</span>
      </span>
    </NavLink>
  );
}

/**
 * Check if a route is active based on exact or partial matching
 * @param {string} route - Route to check
 * @param {string} currentPath - Current pathname
 * @param {boolean} exact - Whether to use exact matching
 * @returns {boolean} True if route is active
 */
function checkRouteActive(route, currentPath, exact) {
  // Exact match
  if (currentPath === route) return true;
  
  // Handle dynamic routes (e.g., /subjects/course/:courseId)
  if (route.includes(':')) {
    return isDynamicRouteMatch(route, currentPath);
  }
  
  // For non-exact matching, check if current path starts with route
  if (!exact) {
    return currentPath.startsWith(route + '/');
  }
  
  return false;
}

/**
 * Helper: Check if a dynamic route pattern matches the current path
 * e.g., /subjects/course/:courseId matches /subjects/course/123
 */
function isDynamicRouteMatch(pattern, pathname) {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) return false;

  return patternParts.every((part, index) => {
    // Dynamic segment (starts with :) matches anything
    if (part.startsWith(':')) return true;
    // Static segment must match exactly
    return part === pathParts[index];
  });
}
