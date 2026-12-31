import { NavLink, useLocation } from "react-router-dom";
import { useContext, useState, useEffect } from "react";
import { AuthContext } from "../../auth/AuthContext";
import api from "../../api/axios";
import { navigationConfig, getDashboardPath } from "./config/navigation.config";
import SidebarSection, { SidebarSubItem } from "./SidebarSection";

/**
 * SidebarNav - Primary navigation component (Refactored)
 * Enterprise SaaS Standard
 * 
 * Benefits after refactoring:
 * - 600+ lines → ~100 lines (83% reduction)
 * - Uses centralized navigation config
 * - Easy to add/remove menu items (3 lines vs 50+)
 * - Consistent structure across all roles
 */
export default function SidebarNav({
  role,
  openSections,
  setOpenSections,
  toggleSection,
  isMobileDevice,
  onClose,
  isCollapsed = false
}) {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const [children, setChildren] = useState([]);
  const [loadingChildren, setLoadingChildren] = useState(false);

  // Fetch children for parent users
  useEffect(() => {
    if (role === "PARENT_GUARDIAN") {
      fetchChildren();
    }
  }, [role]);

  const fetchChildren = async () => {
    try {
      setLoadingChildren(true);
      const response = await api.get("/parent/children");
      setChildren(response.data.children || []);
    } catch (error) {
      console.error("Error fetching children:", error);
      setChildren([]);
    } finally {
      setLoadingChildren(false);
    }
  };

  // Get navigation config for current role
  const navigation = navigationConfig[role] || navigationConfig.COLLEGE_ADMIN;

  useEffect(() => {
    if (!navigation) return;

    // Exam Coordinator: keep submenus independent - only auto-open based on route,
    // don't force-close others on navigation between child routes
    if (role === "EXAM_COORDINATOR") {
      const dashboardPath = navigation.dashboard?.path;
      // Do not auto-expand submenus when on dashboard
      if (dashboardPath && location.pathname === dashboardPath) {
        const allCollapsed = {};
        navigation.sections
          .filter((section) => section.items?.length > 1)
          .forEach((section) => {
            allCollapsed[section.id] = false;
          });
        setOpenSections(allCollapsed);
        return;
      }

      // Only auto-expand if route matches a specific child item (not dashboard, not section.matchPath alone)
      const expandedSection = navigation.sections.find(
        (section) =>
          section.items?.length > 1 &&
          section.items.some((item) => isNavigationItemActive(item, location.pathname)),
      );

      const matchesNavigationRoute =
        isActiveRoute(navigation.dashboard.path, location.pathname) ||
        navigation.sections.some((section) =>
          section.items?.some((item) =>
            isNavigationItemActive(item, location.pathname),
          ),
        );

      if (!expandedSection && !matchesNavigationRoute) return;

      // Only open the section that matches current route's child items; do not close other sections
      if (expandedSection) {
        setOpenSections((prev) => ({
          ...prev,
          [expandedSection.id]: true,
        }));
      }
      return;
    }

    const expandedSection = navigation.sections.find(
      (section) =>
        section.items?.length > 1 &&
        checkSectionActive(section, location.pathname),
    );
    const matchesNavigationRoute =
      isActiveRoute(navigation.dashboard.path, location.pathname) ||
      navigation.sections.some((section) =>
        section.items?.some((item) =>
          isNavigationItemActive(item, location.pathname),
        ),
      );

    // Detail/edit routes opened from list actions are not menu entries.
    // Keep the current dropdown in that case instead of closing every section.
    if (!expandedSection && !matchesNavigationRoute) return;

    const nextOpenSections = Object.fromEntries(
      navigation.sections
        .filter((section) => section.items?.length > 1)
        .map((section) => [section.id, section.id === expandedSection?.id]),
    );
    setOpenSections(nextOpenSections);
  }, [location.pathname, navigation, setOpenSections, role]);

  if (!navigation) return null;

  const handleNavClick = () => {
    if (isMobileDevice && onClose) {
      onClose();
    }
  };

  // Resolve dynamic paths for parent navigation
  const resolvePath = (item) => {
    if (!item.dynamic || role !== "PARENT_GUARDIAN") {
      return item.path;
    }

    // If we have children data and exactly one child, use it
    if (!loadingChildren && children.length === 1) {
      return item.path.replace(":childId", children[0]._id);
    }

    // Otherwise, redirect to children list (loading, no children, or multiple children)
    return "/dashboard/parent/children";
  };

  const preserveCourseDepartment = (path) => {
    if (role !== "COLLEGE_ADMIN") {
      return path;
    }

    const department = new URLSearchParams(location.search).get("department");
    if (!department) {
      return path;
    }

    const [pathname, search = ""] = path.split("?");
    const params = new URLSearchParams(search);
    params.set("department", department);
    return `${pathname}?${params.toString()}`;
  };

  const { dashboard, sections } = navigation;

  return (
    <nav className="sidebar-nav" role="menu" aria-label="Primary navigation">
      {/* DASHBOARD LINK - COMMON FOR ALL ROLES */}
      <NavLink
        to={preserveCourseDepartment(dashboard.path)}
        end={dashboard.exact ?? true}
        className={({ isActive }) =>
          `nav-link ${isActive ? "active-link" : ""}`
        }
        role="menuitem"
        aria-label={dashboard.label}
        onClick={handleNavClick}
      >
        {({ isActive }) => (
          <>
            <span className="nav-link-icon" aria-hidden="true">
              <dashboard.icon />
            </span>
            <span className="nav-link-text">
              <span>{dashboard.label}</span>
            </span>
            <span className="sr-only">
              {isActive ? "(current page)" : ""}
            </span>
          </>
        )}
      </NavLink>

      {/* DYNAMIC SECTIONS BASED ON ROLE */}

{sections.map((section) => {
  const hasSingleItem = section.items?.length === 1;

if (hasSingleItem) {
  const item = section.items[0];

  return (
    <SidebarSubItem
      key={section.id}
      to={preserveCourseDepartment(resolvePath(item))}
      icon={item.icon}
      label={item.label}
      exact={item.exact}
      onClick={handleNavClick}
      className="sidebar-direct-link"
    />
  );
}

  return (
    <SidebarSection
      key={section.id}
      title={section.title}
      icon={section.icon}
      isOpen={openSections[section.id]}
      onToggle={() => toggleSection(section.id)}
      sectionId={section.id}
      isActive={checkSectionActive(section, location.pathname)}
      isCollapsed={isCollapsed}
    >
      {section.items.map((item, index) => (
        <SidebarSubItem
          key={index}
          to={preserveCourseDepartment(resolvePath(item))}
          icon={item.icon}
          label={item.label}
          exact={item.exact}
          activePaths={item.activePaths}
          onClick={handleNavClick}
        />
      ))}
    </SidebarSection>
  );
})}

    </nav>
  );
}

/**
 * Check if current route matches or is a child of the target path.
 * Uses React Router's location (kept reactive across SPA navigations).
 * @param {string} path - Path to check (may contain dynamic segments like :id)
 * @param {string} currentPath - Current pathname from useLocation()
 * @returns {boolean} True if route is active
 */
function isActiveRoute(path, currentPath) {
  if (!path) return false;

  // Exact match
  if (currentPath === path) return true;

  // Handle dynamic routes (e.g., /subjects/course/:courseId)
  if (path.includes(':')) {
    return isDynamicRouteMatch(path, currentPath);
  }

  // Check if current path starts with the target path (for child routes)
  return currentPath.startsWith(path + '/');
}

/**
 * Check if any item in a section is active
 * @param {Object} section - Section object with items array
 * @param {string} currentPath - Current pathname from useLocation()
 * @returns {boolean} True if section should be highlighted
 */
function checkSectionActive(section, currentPath) {
  if (!section?.items || !Array.isArray(section.items)) {
    return false;
  }

  if (section.matchPath && isActiveRoute(section.matchPath, currentPath)) {
    return true;
  }

  return section.items.some(item => isNavigationItemActive(item, currentPath));
}

function isNavigationItemActive(item, currentPath) {
  return (
    isActiveRoute(item.path, currentPath) ||
    (item.activePaths || []).some(({ path, exact }) =>
      exact ? currentPath === path : isActiveRoute(path, currentPath),
    )
  );
}

/**
 * Helper: Check if a dynamic route pattern matches the current path
 * e.g., /subjects/course/:courseId matches /subjects/course/123
 * @param {string} pattern - Route pattern with dynamic segments
 * @param {string} pathname - Current pathname
 * @returns {boolean} True if pattern matches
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
