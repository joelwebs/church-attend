import { useEffect, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ClipboardList,
  Filter,
  RefreshCw,
  Search,
  Users,
  AlertCircle,
} from "lucide-react";

import { getAttendance } from "../api/attendance";
import { getServices } from "../api/services";

import type {
  AttendanceRecord,
  AttendanceServiceOption,
  PaginatedResponse,
} from "../types/attendance";

import "../styles/attendance.css";
import BackButton from "../components/common/BackButton";

interface AttendanceSummary {
  total: number;
  thisMonth: number;
  today: number;
  pending: number;
}

const EMPTY_SUMMARY: AttendanceSummary = {
  total: 0,
  thisMonth: 0,
  today: 0,
  pending: 0,
};

const getCurrentMonth = (): string => {
  const now = new Date();

  return `${now.getFullYear()}-${String(
    now.getMonth() + 1,
  ).padStart(2, "0")}`;
};

const getToday = (): string => {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const formatNumber = (value: number | undefined): string => {
  return (Number(value) || 0).toLocaleString();
};

const formatDate = (value?: string | null): string => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-GH", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatTime = (value?: string | null): string => {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleTimeString("en-GH", {
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getErrorMessage = (error: unknown): string => {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (
      error as {
        response?: {
          data?: {
            detail?: string;
            message?: string;
          };
        };
      }
    ).response;

    if (response?.data?.detail) {
      return response.data.detail;
    }

    if (response?.data?.message) {
      return response.data.message;
    }
  }

  return "Unable to load attendance records. Please try again.";
};

const getRecordSyncStatus = (
  status?: string | null,
): "synced" | "pending" | "failed" => {
  if (status === "synced") return "synced";
  if (status === "pending") return "pending";
  return "failed";
};

export default function AttendancePage() {
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);

  const [services, setServices] = useState<AttendanceServiceOption[]>([]);

  const [summary, setSummary] =
    useState<AttendanceSummary>(EMPTY_SUMMARY);

  const [search, setSearch] = useState("");
  const [month, setMonth] = useState(getCurrentMonth());
  const [serviceFilter, setServiceFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [syncFilter, setSyncFilter] = useState("");

  const [page, setPage] = useState(1);

  const [pagination, setPagination] =
    useState<PaginatedResponse<AttendanceRecord> | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);

  // Load attendance records.
  useEffect(() => {
    let cancelled = false;

    const loadAttendance = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await getAttendance({
          page,
          search: search.trim() || undefined,
          month: month || undefined,
          service: serviceFilter || undefined,
          method: methodFilter as "self" | "assisted" | "",
          sync_status: syncFilter as
            | "pending"
            | "synced"
            | "failed"
            | "",
        });

        if (cancelled) return;

        const results = Array.isArray(response?.results)
          ? response.results
          : [];

        setAttendance(results);

        setPagination({
          count: Number(response?.count) || 0,
          next: response?.next ?? null,
          previous: response?.previous ?? null,
          results,
        });
      } catch (err) {
        if (!cancelled) {
          setError(getErrorMessage(err));
          setAttendance([]);
          setPagination(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    };

    void loadAttendance();

    return () => {
      cancelled = true;
    };
  }, [
    page,
    search,
    month,
    serviceFilter,
    methodFilter,
    syncFilter,
    refreshKey,
  ]);

  // Load dashboard summary and service options.
  useEffect(() => {
    let cancelled = false;

    const loadSummary = async () => {
      try {
        const today = getToday();

        const [
          allRecords,
          monthlyRecords,
          todayRecords,
          pendingRecords,
        ] = await Promise.all([
          getAttendance({ page: 1 }),
          getAttendance({
            page: 1,
            month: getCurrentMonth(),
          }),
          getAttendance({
            page: 1,
            date_from: today,
            date_to: today,
          }),
          getAttendance({
            page: 1,
            sync_status: "pending",
          }),
        ]);

        if (cancelled) return;

        setSummary({
          total: Number(allRecords?.count) || 0,
          thisMonth: Number(monthlyRecords?.count) || 0,
          today: Number(todayRecords?.count) || 0,
          pending: Number(pendingRecords?.count) || 0,
        });
      } catch {
        if (!cancelled) {
          setSummary(EMPTY_SUMMARY);
        }
      }
    };

    const loadServiceOptions = async () => {
      try {
        const response = await getServices("", 1);

        if (!cancelled) {
          setServices(
            Array.isArray(response?.results)
              ? response.results
              : [],
          );
        }
      } catch {
        if (!cancelled) {
          setServices([]);
        }
      }
    };

    void loadSummary();
    void loadServiceOptions();

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const handleRefresh = () => {
    setRefreshing(true);
    setRefreshKey((previous) => previous + 1);
  };

  const handleFilterChange = (
    setter: (value: string) => void,
    value: string,
  ) => {
    setter(value);
    setPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setMonth("");
    setServiceFilter("");
    setMethodFilter("");
    setSyncFilter("");
    setPage(1);
  };

  const hasFilters = Boolean(
    search || month || serviceFilter || methodFilter || syncFilter,
  );

  return (
    <div className="attendance-page">
        <BackButton/>
      {/* Page header */}
      <div className="attendance-page-header">
        <div>
          <h1>Attendance</h1>
          <p>View and monitor church attendance records.</p>
        </div>

        <button
          type="button"
          className="attendance-refresh-button"
          onClick={handleRefresh}
          disabled={loading || refreshing}
        >
          <RefreshCw
            size={17}
            className={
              refreshing || loading ? "attendance-spinning" : ""
            }
          />
          <span>Refresh</span>
        </button>
      </div>

      {/* Summary cards */}
      <div className="attendance-summary-grid">
        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Total attendance</span>
            <div className="attendance-summary-icon blue">
              <Users size={19} />
            </div>
          </div>
          <h2>{formatNumber(summary.total)}</h2>
          <p>All recorded attendance</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>This month</span>
            <div className="attendance-summary-icon gray">
              <CalendarDays size={19} />
            </div>
          </div>
          <h2>{formatNumber(summary.thisMonth)}</h2>
          <p>Attendance this month</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Today</span>
            <div className="attendance-summary-icon green">
              <CheckCircle2 size={19} />
            </div>
          </div>
          <h2>{formatNumber(summary.today)}</h2>
          <p>Today's attendance records</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Pending sync</span>
            <div className="attendance-summary-icon orange">
              <Clock3 size={19} />
            </div>
          </div>
          <h2>{formatNumber(summary.pending)}</h2>
          <p>Waiting for Google Sheets</p>
        </div>
      </div>

      {/* Filters */}
      <div className="attendance-filter-card">
        <div className="attendance-filter-heading">
          <div>
            <Filter size={18} />
            <h2>Filter attendance</h2>
          </div>

          {hasFilters && (
            <button
              type="button"
              className="attendance-clear-button"
              onClick={clearFilters}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="attendance-filter-grid">
          <div className="attendance-search-field">
            <label htmlFor="attendance-search">Search</label>

            <div className="attendance-input-wrapper">
              <Search size={17} />

              <input
                id="attendance-search"
                type="text"
                placeholder="Member name or membership number"
                value={search}
                onChange={(event) =>
                  handleFilterChange(setSearch, event.target.value)
                }
              />
            </div>
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-month">Month</label>

            <input
              id="attendance-month"
              type="month"
              value={month}
              onChange={(event) =>
                handleFilterChange(setMonth, event.target.value)
              }
            />
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-service">Service</label>

            <select
              id="attendance-service"
              value={serviceFilter}
              onChange={(event) =>
                handleFilterChange(setServiceFilter, event.target.value)
              }
            >
              <option value="">All services</option>

              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-method">Check-in method</label>

            <select
              id="attendance-method"
              value={methodFilter}
              onChange={(event) =>
                handleFilterChange(setMethodFilter, event.target.value)
              }
            >
              <option value="">All methods</option>
              <option value="self">Self check-in</option>
              <option value="assisted">Usher assisted</option>
            </select>
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-sync">Sync status</label>

            <select
              id="attendance-sync"
              value={syncFilter}
              onChange={(event) =>
                handleFilterChange(setSyncFilter, event.target.value)
              }
            >
              <option value="">All statuses</option>
              <option value="synced">Synced</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>
      </div>

      {/* Attendance table */}
      <div className="attendance-table-card">
        <div className="attendance-table-heading">
          <div>
            <h2>Attendance records</h2>

            <p>
              {pagination
                ? `${formatNumber(pagination.count)} record${
                    pagination.count === 1 ? "" : "s"
                  } found`
                : "View recorded attendance"}
            </p>
          </div>
        </div>

        {error && (
          <div className="attendance-error">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        <div className="attendance-table-scroll">
          <table className="attendance-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Service</th>
                <th>Date</th>
                <th>Check-in time</th>
                <th>Method</th>
                <th>GPS</th>
                <th>Google Sheets</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="attendance-table-message">
                    <RefreshCw
                      size={20}
                      className="attendance-spinning"
                    />
                    <span>Loading attendance records...</span>
                  </td>
                </tr>
              ) : attendance.length === 0 ? (
                <tr>
                  <td colSpan={7} className="attendance-table-message">
                    <ClipboardList size={28} />
                    <strong>No attendance records found</strong>
                    <span>
                      Try changing your search or filter settings.
                    </span>
                  </td>
                </tr>
              ) : (
                attendance.map((record) => {
                  const syncStatus = getRecordSyncStatus(
                    record.sync_status,
                  );

                  return (
                    <tr key={record.id}>
                      <td>
                        <div className="attendance-member-cell">
                          <strong>
                            {record.member_name || "Unknown member"}
                          </strong>
                          <span>{record.member || "—"}</span>
                        </div>
                      </td>

                      <td>{record.service_name || "—"}</td>

                      <td>{formatDate(record.check_in_time)}</td>

                      <td>{formatTime(record.check_in_time)}</td>

                      <td>
                        <span
                          className={`attendance-method-badge ${
                            record.check_in_method || "unknown"
                          }`}
                        >
                          {record.check_in_method === "self"
                            ? "Self check-in"
                            : record.check_in_method === "assisted"
                              ? "Assisted"
                              : "Unknown"}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`attendance-gps-badge ${
                            record.gps_verified
                              ? "verified"
                              : "not-verified"
                          }`}
                        >
                          {record.gps_verified ? "Verified" : "N/A"}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`attendance-sync-badge ${syncStatus}`}
                        >
                          {syncStatus === "synced"
                            ? "Synced"
                            : syncStatus === "pending"
                              ? "Pending"
                              : "Failed"}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="attendance-pagination">
          <span>
            {pagination
              ? `Showing ${attendance.length} of ${formatNumber(
                  pagination.count,
                )} records`
              : "No records"}
          </span>

          <div className="attendance-pagination-actions">
            <button
              type="button"
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
              }
              disabled={!pagination?.previous || loading}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
              Previous
            </button>

            <span>Page {page}</span>

            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
              disabled={!pagination?.next || loading}
              aria-label="Next page"
            >
              Next
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
