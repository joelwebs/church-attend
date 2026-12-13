
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Users,
  CalendarDays,
  ClipboardCheck,
  Menu,
  X,
  Settings,
  LogOut,
} from "lucide-react";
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
}

interface ChurchService {
  id: string;
  status: string;
}

interface AttendanceRecord {
  id: number | string;
  sync_status: "pending" | "synced" | "failed";
}

interface DashboardStats {
  totalMembers: number;
  activeMembers: number;
  activeServices: number;
  syncIssues: number;
}

const navigation = [
  { label: "Dashboard", path: "/dashboard" },
  { label: "Members", path: "/members" },
  { label: "Attendance", path: "/attendance" },
  { label: "Services", path: "/services" },
  { label: "Check-In", path: "/check-in" },
  { label: "Settings", path: "/settings" },
];

async function getAllPages<T>(endpoint: string): Promise<T[]> {
  const records: T[] = [];
  let page = 1;

  while (true) {
    const response = await apiClient.get<
      PaginatedResponse<T> | T[]
    >(endpoint, {
      params: { page, page_size: 100 },
    });

    const data = response.data;

    if (Array.isArray(data)) {
      records.push(...data);
      break;
    }

    records.push(...data.results);

    if (!data.next) {
      break;
    }

    page += 1;
  }

  return records;
}

export default function DashboardPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [stats, setStats] = useState<DashboardStats>({
    totalMembers: 0,
    activeMembers: 0,
    activeServices: 0,
    syncIssues: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const { logout } = useAuth();
  const navigate = useNavigate();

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
        activeMembers: members.filter(
          (member) => member.is_active && !member.is_deleted
        ).length,
        activeServices: services.filter(
          (service) => service.status === "open"
        ).length,
        syncIssues: attendance.filter(
          (record) =>
            record.sync_status === "pending" ||
            record.sync_status === "failed"
        ).length,
      });
    } catch {
      setError("Unable to load dashboard statistics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadDashboard();
    }, 0);

    return () => clearTimeout(timer);
  }, [loadDashboard]);

  async function handleLogout() {
    closeMenu();

    try {
      await logout();
    } catch {
      // Continue to login even if logout fails.
    } finally {
      navigate("/login", { replace: true });
    }
  }

  const statCards = [
    {
      title: "Total Members",
      value: stats.totalMembers,
      icon: Users,
      color: "blue",
    },
    {
      title: "Active Members",
      value: stats.activeMembers,
      icon: Users,
      color: "green",
    },
    {
      title: "Active Services",
      value: stats.activeServices,
      icon: CalendarDays,
      color: "orange",
    },
    {
      title: "Sync Issues",
      value: stats.syncIssues,
      icon: ClipboardCheck,
      color: "purple",
    },
  ];

  return (
    <div className="dashboard">
      {menuOpen && (
        <button
          type="button"
          className="sidebar-overlay"
          aria-label="Close navigation menu"
          onClick={closeMenu}
        />
      )}

      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <img
            src="/church.png"
            alt="Church Attend"
            className="sidebar-logo"
          />
          <h2>ChurchAttend</h2>

          <button
            type="button"
            className="sidebar-close"
            onClick={closeMenu}
            aria-label="Close menu"
          >
            <X size={22} />
          </button>
        </div>

        <p className="nav-label">MAIN MENU</p>

        <nav>
          {navigation.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/dashboard"}
              onClick={closeMenu}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""}`
              }
            >
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <span>Church Administration</span>

          <button
            type="button"
            className="logout-button"
            onClick={handleLogout}
          >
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

          <div>
            <h1>Dashboard</h1>
            <p>Welcome back! Here's your church overview.</p>
          </div>

          <button
            type="button"
            className="notification-button"
            aria-label="Open church settings"
            title="Settings"
            onClick={() => navigate("/settings")}
          >
            <Settings size={22} />
          </button>
        </header>

        {error && (
          <div className="dashboard-error" role="alert">
            {error}
            <button type="button" onClick={loadDashboard}>
              Retry
            </button>
          </div>
        )}

        <section className="stats-grid">
          {statCards.map((stat, index) => {
            const Icon = stat.icon;

            return (
              <motion.div
                key={stat.title}
                className="stat-card"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
              >
                <div className={`stat-icon ${stat.color}`}>
                  <Icon size={23} />
                </div>

                <p>{stat.title}</p>

                <h2>
                  {loading ? "..." : stat.value.toLocaleString()}
                </h2>
              </motion.div>
            );
          })}
        </section>

        <section className="dashboard-content">
          <div className="content-card">
            <h2>Recent Activity</h2>
            <p className="empty-state">
              Attendance activity will appear here.
            </p>
          </div>

          <div className="content-card">
            <h2>Quick Actions</h2>

            <div className="quick-actions">
              <Link to="/members" className="action-button">
                Register Member
              </Link>

              <Link to="/services" className="action-button">
                Manage Services
              </Link>

              <Link to="/attendance" className="action-button">
                View Attendance
              </Link>

              <Link to="/check-in" className="action-button">
                Check-In
              </Link>

              <Link to="/members" className="action-button">
                View Members
              </Link>

              <Link to="/settings" className="action-button">
                Church Settings
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
