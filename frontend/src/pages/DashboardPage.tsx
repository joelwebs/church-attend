import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Users, CalendarDays, ClipboardCheck, Menu, X, Settings, LogOut } from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import apiClient from "../api/client";
import "../styles/dashboard.css";

interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

interface Member {
  id: string;
  is_active: boolean;
  is_deleted?: boolean;
  full_name?: string;
  created_at?: string;
  date_joined?: string;
}

interface ChurchService {
  id: string;
  status: string;
  name?: string;
  created_at?: string;
}

interface Activity {
  key: string;
  title: string;
  detail: string;
  time: string;
}

interface AttendanceRecord {
  id: number | string;
  sync_status: "pending" | "synced" | "failed";
  member_name?: string;
  service_name?: string;
  check_in_time: string;
}

interface AuthUser {
  full_name?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  email?: string;
  role?: string;
}

const navigation = [
  { label: "Dashboard", path: "/dashboard" },
  { label: "Members", path: "/members" },
  { label: "Attendance", path: "/attendance" },
  { label: "Services", path: "/services" },
  { label: "Check-In", path: "/check-in" },
  { label: "Settings", path: "/settings" },
];

const actions = [
  { label: "Register member", path: "/members" },
  { label: "Manage services", path: "/services" },
  { label: "View attendance", path: "/attendance" },
];

const getFullName = (user?: AuthUser | null) =>
  user?.full_name ||
  user?.name ||
  [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
  user?.username ||
  user?.email?.split("@")[0] ||
  "";

const getInitials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");

const getGreeting = () => {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

async function getAllPages<T>(endpoint: string): Promise<T[]> {
  const records: T[] = [];
  let page = 1;

  while (true) {
    const { data } = await apiClient.get<PaginatedResponse<T> | T[]>(endpoint, {
      params: { page, page_size: 100 },
    });

    if (Array.isArray(data)) return data;

    records.push(...data.results);
    if (!data.next) return records;
    page += 1;
  }
}

export default function DashboardPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [stats, setStats] = useState({
    totalMembers: 0,
    activeMembers: 0,
    activeServices: 0,
    syncIssues: 0,
  });
  const [recent, setRecent] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const auth = useAuth();
  const { user } = auth as unknown as { user?: AuthUser | null };
  const navigate = useNavigate();

  const fullName = getFullName(user);
  const firstName = user?.first_name || fullName.split(" ")[0];
  const closeMenu = () => setMenuOpen(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [members, services, attendance] = await Promise.all([
        getAllPages<Member>("/members/"),
        getAllPages<ChurchService>("/services/"),
        getAllPages<AttendanceRecord>("/attendance/attendance/"),
      ]);

      setStats({
        totalMembers: members.length,
        activeMembers: members.filter((m) => m.is_active && !m.is_deleted).length,
        activeServices: services.filter((s) => s.status === "open").length,
        syncIssues: attendance.filter((r) => r.sync_status !== "synced").length,
      });

      const activity: Activity[] = [
        ...attendance.map((r) => ({
          key: `attendance-${r.id}`,
          title: r.member_name || "Unknown member",
          detail: `Checked in to ${r.service_name || "a service"}`,
          time: r.check_in_time,
        })),
        ...members
          .filter((m) => !m.is_deleted)
          .map((m) => ({
            key: `member-${m.id}`,
            title: m.full_name || "New member",
            detail: "New member registered",
            time: m.created_at || m.date_joined || "",
          })),
        ...services.map((service) => ({
          key: `service-${service.id}`,
          title: service.name || "Service",
          detail: "Service created",
          time: service.created_at || "",
        })),
      ];

      setRecent(
        activity
          .filter((item) => !Number.isNaN(Date.parse(item.time)))
          .sort((x, y) => Date.parse(y.time) - Date.parse(x.time))
          .slice(0, 6),
      );
    } catch {
      setError("Unable to load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void loadDashboard(), 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  async function handleLogout() {
    closeMenu();
    try {
      await auth.logout();
    } catch {
      // Continue to login even if logout fails.
    } finally {
      navigate("/login", { replace: true });
    }
  }

  const statCards = [
    { title: "Total members", value: stats.totalMembers, icon: Users, color: "blue" },
    { title: "Active members", value: stats.activeMembers, icon: Users, color: "green" },
    { title: "Open services", value: stats.activeServices, icon: CalendarDays, color: "orange" },
    { title: "Waiting to sync", value: stats.syncIssues, icon: ClipboardCheck, color: "purple" },
  ];

  const avatar = (
    <span className="avatar" aria-hidden="true">
      {getInitials(fullName) || <Users size={18} />}
    </span>
  );

  return (
    <div className="dashboard">
      {menuOpen && (
        <button type="button" className="sidebar-overlay" aria-label="Close navigation menu" onClick={closeMenu} />
      )}

      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <p id="splash-title">CHURCHASSIST</p>
          <button type="button" className="sidebar-close" onClick={closeMenu} aria-label="Close menu">
            <X size={22} />
          </button>
        </div>

        <nav>
          {navigation.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/dashboard"}
              onClick={closeMenu}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <Link to="/settings" className="sidebar-profile" onClick={closeMenu}>
            {avatar}
            <span>
              <strong>{fullName || "My profile"}</strong>
              <small>{user?.role || "View profile"}</small>
            </span>
          </Link>
          <button type="button" className="logout-button" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-header">
          <button
            type="button"
            className="mobile-menu"
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={24} />
          </button>

          <p id="splash-title">CHURCHASSIST</p>

          <button type="button" className="notification-button" aria-label="Settings" onClick={() => navigate("/settings")}>
            <Settings size={22} />
          </button>
        </header>

        <motion.section className="hero" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <div>
            <h2>
              {getGreeting()}
              {firstName ? `, ${firstName}` : ""}
            </h2>
            <p>{new Date().toLocaleDateString("en-GH", { weekday: "long", day: "numeric", month: "long" })}</p>
          </div>
        </motion.section>

        {error && (
          <div className="dashboard-error" role="alert">
            {error}
            <button type="button" onClick={loadDashboard}>Retry</button>
          </div>
        )}

        <section className="stats-grid">
          {statCards.map(({ title, value, icon: Icon, color }) => (
            <div key={title} className="stat-card">
              <div className={`stat-icon ${color}`}>
                <Icon size={23} />
              </div>
              <p>{title}</p>
              <h2>{loading ? "..." : error ? "—" : value.toLocaleString()}</h2>
            </div>
          ))}
        </section>

        <section className="dashboard-content">
          <div className="content-card">
            <h2>Recent activity</h2>
            {loading ? (
              <p className="empty-state">Loading...</p>
            ) : recent.length === 0 ? (
              <p className="empty-state">{error ? "Activity could not be loaded." : "No activity yet."}</p>
            ) : (
              <ul className="activity-list">
                {recent.map((item) => (
                  <li key={item.key}>
                    <span className="avatar" aria-hidden="true">
                      {getInitials(item.title)}
                    </span>
                    <span>
                      <strong>{item.title}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <time dateTime={item.time}>
                      {new Date(item.time).toLocaleString("en-GH", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="content-card">
            <h2>Quick actions</h2>
            <div className="quick-actions">
              {actions.map((action) => (
                <Link key={action.path} to={action.path} className="action-button">
                  {action.label}
                </Link>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
