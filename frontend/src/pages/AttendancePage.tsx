/**
 * AttendancePage.tsx — everything in ONE file:
 * helpers, API calls, debounce hook, bulk check-in and the page itself.
 *
 * Uses the existing attendance, members and services API modules.
 * Pass `canAssist` from your auth context to control assisted check-in UI.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Download,
  Filter,
  Radio,
  RefreshCw,
  ScanLine,
  Search,
  UserPlus,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import {
  getAttendance,
  bulkAssistedCheckIn,
  type BulkAssistedCheckInResponse,
} from "../api/attendance";
import { getServices } from "../api/services";
import { getMembers } from "../api/members";

import type { AttendanceRecord } from "../types/attendance";
import type { Member } from "../types/member";
import type { ChurchService } from "../types/service";

import BackButton from "../components/common/BackButton";
import "../styles/attendance.css";


// ======================================================================
// HELPERS
// ======================================================================

const getCurrentMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};

const getToday = (): string => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
};

const formatNumber = (value: number | undefined | null): string =>
  (Number(value) || 0).toLocaleString();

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
  if (typeof error === "string") return error;

  if (typeof error === "object" && error !== null) {
    const candidate = error as {
      message?: string;
      response?: {
        data?:
          | string
          | {
              detail?: string;
              message?: string;
              error?: string;
              [key: string]: unknown;
            };
      };
    };

    const data = candidate.response?.data;
    if (typeof data === "string" && data.trim()) return data;

    if (data && typeof data === "object") {
      const direct = data.detail ?? data.message ?? data.error;
      if (typeof direct === "string" && direct.trim()) return direct;

      const firstValue = Object.values(data).find((value) => value !== undefined);
      if (typeof firstValue === "string") return firstValue;
      if (Array.isArray(firstValue) && typeof firstValue[0] === "string") {
        return firstValue[0];
      }
    }

    if (candidate.message) return candidate.message;
  }

  return "Something went wrong. Please try again.";
};

const isNetworkError = (error: unknown): boolean => {
  if (typeof error === "object" && error !== null) {
    const candidate = error as { code?: string; response?: unknown };
    // A server response means this was not an offline/network failure.
    if (candidate.response) return false;
    if (["ERR_NETWORK", "ERR_INTERNET_DISCONNECTED"].includes(candidate.code ?? "")) {
      return true;
    }
  }

  return typeof navigator !== "undefined" && navigator.onLine === false;
};

const getRecordSyncStatus = (
  status?: string | null,
): "synced" | "pending" | "failed" => {
  if (status === "synced") return "synced";
  if (status === "pending") return "pending";
  return "failed";
};

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
};

const toCsv = (rows: (string | number)[][]): string =>
  rows
    .map((row) =>
      row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","),
    )
    .join("\r\n");

const downloadFile = (
  filename: string,
  content: string,
  type = "text/csv;charset=utf-8",
): void => {
  // BOM so Excel opens UTF-8 correctly.
  const blob = new Blob(["\uFEFF", content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

// ======================================================================
// API HELPERS — use only endpoints exposed by the Django attendance app.
// ======================================================================

type AttendanceQuery = Record<string, string | number | undefined>;

const queryAttendance = (params: AttendanceQuery) =>
  getAttendance(params as unknown as Parameters<typeof getAttendance>[0]);

async function fetchAllAttendance(
  params: AttendanceQuery,
): Promise<AttendanceRecord[]> {
  const all: AttendanceRecord[] = [];
  const visitedPages = new Set<number>();
  let page = 1;

  // Follow Django REST Framework page-number pagination until `next` is null.
  // The guard prevents a broken pagination response from looping forever.
  while (page <= 1000 && !visitedPages.has(page)) {
    visitedPages.add(page);

    const response = await queryAttendance({
      ...params,
      page,
      page_size: 100,
    });

    all.push(...(response.results ?? []));

    if (!response.next || response.results.length === 0) return all;
    page += 1;
  }

  if (page > 1000) {
    throw new Error("Attendance export exceeded the 1,000-page safety limit.");
  }

  return all;
}

async function countAttendance(params: AttendanceQuery = {}): Promise<number> {
  const response = await queryAttendance({ ...params, page: 1, page_size: 1 });
  return Number(response.count) || 0;
}

// ======================================================================
// HOOK
// ======================================================================


function useDebounce<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

// ======================================================================
// STYLES (additions to attendance.css)
// ======================================================================

const EXTRA_CSS = `
/* Additions for the upgraded Attendance page. Import after attendance.css.
   Colours use neutral fallbacks; swap for your own CSS variables. */

.attendance-header-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.attendance-refresh-button.live { border-color: #16a34a; color: #15803d; }
.attendance-refresh-button.live svg { animation: attendance-pulse 1.6s ease-in-out infinite; }
@keyframes attendance-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) {
  .attendance-refresh-button.live svg { animation: none; }
}

.attendance-live-strip { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
.attendance-live-item {
  display: flex; align-items: baseline; gap: 8px; padding: 10px 14px;
  border: 1px solid #bbf7d0; background: #f0fdf4; border-radius: 10px;
  cursor: pointer; font: inherit; color: inherit;
}
.attendance-live-item strong { font-size: 1.4rem; line-height: 1; }
.attendance-live-item span { font-size: .85rem; color: #166534; }

.attendance-notice {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 12px 0; padding: 10px 14px; border-radius: 10px;
  background: #f0fdf4; color: #166534; font-size: .9rem;
}
.attendance-notice.warn { background: #fffbeb; color: #92400e; }
.attendance-notice > span { flex: 1; min-width: 160px; }

.attendance-quick-label { margin-top: 14px; display: block; }
.attendance-reason { color: #b91c1c; margin-left: 6px; }

.attendance-chip-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 16px; }
.attendance-chip {
  display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px;
  border: 1px solid #d4d4d8; border-radius: 999px; background: transparent;
  font: inherit; font-size: .88rem; cursor: pointer; color: inherit;
}
.attendance-chip span { font-variant-numeric: tabular-nums; opacity: .7; }
.attendance-chip.active { background: #1e293b; border-color: #1e293b; color: #fff; }
.attendance-chip.failed:not(.active) span { color: #b91c1c; opacity: 1; }
.attendance-chip.pending:not(.active) span { color: #b45309; opacity: 1; }

.attendance-sort-button {
  display: inline-flex; align-items: center; gap: 4px; background: none;
  border: 0; padding: 0; font: inherit; font-weight: inherit; color: inherit; cursor: pointer;
}

.attendance-row-actions { display: flex; gap: 6px; justify-content: flex-end; }
.attendance-row-actions button {
  display: grid; place-items: center; width: 30px; height: 30px;
  border: 1px solid #d4d4d8; border-radius: 8px; background: transparent;
  color: inherit; cursor: pointer;
}
.attendance-row-actions button.danger:hover { color: #b91c1c; border-color: #fca5a5; }
.attendance-row-actions button:disabled { opacity: .5; cursor: not-allowed; }

.attendance-page-size select { padding: 6px 8px; }

.attendance-visually-hidden {
  position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); white-space: nowrap;
}


/* Clean assisted check-in layout */
.attendance-bulk-card {
  margin-top: 14px;
  padding: 20px;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 4px 18px rgba(15, 23, 42, .045);
}
.attendance-bulk-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 18px;
}
.attendance-bulk-title { display: flex; align-items: center; gap: 12px; min-width: 0; }
.attendance-bulk-icon {
  display: grid; place-items: center; flex: 0 0 42px; height: 42px;
  border-radius: 12px; background: #eff6ff; color: #1d4ed8;
}
.attendance-bulk-title h2 { margin: 0; font-size: 1.05rem; }
.attendance-bulk-title p { margin: 4px 0 0; color: #64748b; font-size: .88rem; }
.attendance-selected-count {
  flex: 0 0 auto; padding: 6px 10px; border-radius: 999px;
  background: #eff6ff; color: #1d4ed8; font-size: .82rem; font-weight: 650;
}
.attendance-bulk-form { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(260px, .85fr); gap: 18px; align-items: start; }
.attendance-bulk-search, .attendance-bulk-service {
  min-width: 0; padding: 16px; border: 1px solid #e2e8f0; border-radius: 12px; background: #f8fafc;
}
.attendance-bulk-search > label, .attendance-bulk-service > label { display: block; margin-bottom: 8px; font-size: .88rem; font-weight: 650; color: #334155; }
.attendance-bulk-service select { width: 100%; min-height: 42px; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #0f172a; }
.attendance-member-results { display: grid; gap: 6px; max-height: 240px; overflow-y: auto; margin-top: 10px; }
.attendance-member-result { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 9px; background: #fff; color: #0f172a; text-align: left; cursor: pointer; }
.attendance-member-result:hover:not(:disabled) { border-color: #93c5fd; background: #eff6ff; }
.attendance-member-result:disabled { cursor: default; opacity: .7; }
.attendance-member-result-info { display: grid; gap: 3px; min-width: 0; }
.attendance-member-result-info small { color: #64748b; }
.attendance-selected-members { margin-top: 16px; padding: 15px; border: 1px solid #e2e8f0; border-radius: 12px; }
.attendance-selected-heading { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.attendance-selected-heading h3 { margin: 0; font-size: .95rem; }
.attendance-selected-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin-top: 12px; }
.attendance-selected-member { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px; border: 1px solid #e2e8f0; border-radius: 9px; background: #f8fafc; }
.attendance-selected-member > div { display: grid; gap: 3px; min-width: 0; }
.attendance-selected-member small { color: #64748b; }
.attendance-selected-member button { display: grid; place-items: center; width: 30px; height: 30px; flex: 0 0 30px; border: 0; border-radius: 7px; background: #fee2e2; color: #b91c1c; cursor: pointer; }
.attendance-bulk-actions { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 16px; }
.attendance-bulk-actions p { margin: 0; color: #64748b; font-size: .82rem; }
.attendance-bulk-submit { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 42px; padding: 9px 16px; border: 0; border-radius: 9px; background: #1d4ed8; color: #fff; font: inherit; font-weight: 650; cursor: pointer; }
.attendance-bulk-submit:disabled { opacity: .5; cursor: not-allowed; }
@media (max-width: 700px) {
  .attendance-bulk-card { padding: 14px; }
  .attendance-bulk-form { grid-template-columns: 1fr; }
  .attendance-bulk-heading, .attendance-bulk-actions { align-items: stretch; flex-direction: column; }
  .attendance-selected-count { align-self: flex-start; }
  .attendance-bulk-submit { width: 100%; }
}

`;

// ======================================================================
// BULK ASSISTED CHECK-IN
// ======================================================================



const QUEUE_KEY = "attendance.offlineQueue";
const RECENT_KEY = "attendance.recentMembers";
const CONFIRM_THRESHOLD = 10;

interface QueuedCheckIn {
  memberIds: string[];
  serviceId: string;
  queuedAt: string;
}

interface BulkProps {
  openServices: ChurchService[];
  /** Pass false for users who are not authorised ushers/staff. */
  canAssist?: boolean;
  onDone: () => void;
}

const isFailure = (status: string) =>
  status !== "recorded" && status !== "duplicate";

function BulkCheckInCard({
  openServices,
  canAssist = true,
  onDone,
}: BulkProps) {
  const [memberSearch, setMemberSearch] = useState("");
  const [results, setResults] = useState<Member[]>([]);
  const [selected, setSelected] = useState<Member[]>([]);
  const [recent, setRecent] = useState<Member[]>(() =>
    readJson<Member[]>(RECENT_KEY, []),
  );
  const [serviceId, setServiceId] = useState("");
  const [checkedIn, setCheckedIn] = useState<Set<string>>(new Set());
  const [checkedInServiceId, setCheckedInServiceId] = useState("");

  const [memberLoading, setMemberLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<BulkAssistedCheckInResponse | null>(
    null,
  );
  const [queueCount, setQueueCount] = useState(
    () => readJson<QueuedCheckIn[]>(QUEUE_KEY, []).length,
  );

  const [quickEntry, setQuickEntry] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  const debouncedQuery = useDebounce(memberSearch.trim());
  const flushing = useRef(false);

  const selectedIds = new Set(selected.map((m) => m.id));
  const activeServiceId = openServices.some((service) => service.id === serviceId)
    ? serviceId
    : "";
  const serviceById = (id: string) => openServices.find((s) => s.id === id);

  // Debounced member search. Loading is set by the input handler, not here.
  useEffect(() => {
    if (debouncedQuery.length < 2) return;

    let cancelled = false;
    getMembers(debouncedQuery, 1)
      .then((response) => {
        if (cancelled) return;
        setResults(
          (response.results || []).filter(
            (member) => member.is_active && !member.is_deleted,
          ),
        );
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setMemberLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [debouncedQuery]);

  // Which members are already checked in for the chosen service?
  useEffect(() => {
    if (!activeServiceId) return;
    let cancelled = false;

    fetchAllAttendance({ service: activeServiceId })
      .then((records) => {
        if (!cancelled) {
          setCheckedIn(new Set(records.map((record) => String(record.member))));
          setCheckedInServiceId(activeServiceId);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [activeServiceId]);

  const checkedInForService =
    checkedInServiceId === activeServiceId && activeServiceId
      ? checkedIn
      : new Set<string>();

  const addMembers = useCallback((members: Member[]) => {
    setSelected((prev) => {
      const have = new Set(prev.map((m) => m.id));
      return [...prev, ...members.filter((m) => !have.has(m.id))];
    });
    setError("");
    setResult(null);
    setNotice("");
  }, []);

  const removeMember = (id: string) => {
    setSelected((prev) => prev.filter((m) => m.id !== id));
    setResult(null);
  };

  const clearAll = () => {
    setSelected([]);
    setResult(null);
    setError("");
    setNotice("");
    setConfirming(false);
  };

  const addable = results.filter(
    (m) => !selectedIds.has(m.id) && !checkedInForService.has(m.id),
  );

  const saveRecent = (members: Member[]) => {
    const merged = [
      ...members,
      ...recent.filter((r) => !members.some((m) => m.id === r.id)),
    ].slice(0, 8);
    setRecent(merged);
    writeJson(RECENT_KEY, merged);
  };

  // ---- Offline queue -------------------------------------------------
  const flushQueue = useCallback(async () => {
    if (flushing.current) return;
    const queue = readJson<QueuedCheckIn[]>(QUEUE_KEY, []);
    if (queue.length === 0) return;

    flushing.current = true;
    const remaining: QueuedCheckIn[] = [];
    let sent = 0;

    for (let i = 0; i < queue.length; i++) {
      try {
        const response = await bulkAssistedCheckIn(
          queue[i].memberIds,
          queue[i].serviceId,
        );

        if (response.errors > 0) {
          const failedIds = response.results
            .filter((item) => item.status === "error")
            .map((item) => item.member_id);

          remaining.push({
            ...queue[i],
            memberIds: failedIds.length > 0 ? failedIds : queue[i].memberIds,
          });
          remaining.push(...queue.slice(i + 1));
          setNotice(
            `${response.errors} saved check-in(s) could not be recorded. The affected batch remains queued.`,
          );
          break;
        }

        sent++;
      } catch (err) {
        if (isNetworkError(err)) {
          remaining.push(...queue.slice(i));
          break;
        }
        // Keep server-rejected batches for staff review instead of silently losing them.
        remaining.push(...queue.slice(i));
        setNotice(
          `A saved batch could not be synced: ${getErrorMessage(err)}. It remains queued for review.`,
        );
        break;
      }
    }

    writeJson(QUEUE_KEY, remaining);
    setQueueCount(remaining.length);
    flushing.current = false;

    if (sent > 0) {
      setNotice(`Synced ${sent} saved check-in${sent === 1 ? "" : "s"}.`);
      onDone();
    }
  }, [onDone]);

  useEffect(() => {
    Promise.resolve().then(() => void flushQueue());
    window.addEventListener("online", flushQueue);
    return () => window.removeEventListener("online", flushQueue);
  }, [flushQueue]);

  // ---- Submit --------------------------------------------------------
  const submit = async () => {
    setConfirming(false);
    setLoading(true);
    setError("");
    setNotice("");
    setResult(null);

    const members = selected;
    const ids = members.map((m) => m.id);

    try {
      const response = await bulkAssistedCheckIn(ids, activeServiceId);
      setResult(response);

      const failed = new Set(
        response.results
          .filter((r) => isFailure(r.status))
          .map((r) => r.member_id),
      );
      const ok = members.filter((m) => !failed.has(m.id));

      saveRecent(ok);
      setCheckedIn((prev) => new Set([...prev, ...ok.map((m) => m.id)]));
      // Keep only failed members so staff can retry them.
      setSelected(members.filter((m) => failed.has(m.id)));
      onDone();
    } catch (err) {
      if (isNetworkError(err)) {
        const queue = readJson<QueuedCheckIn[]>(QUEUE_KEY, []);
        queue.push({
          memberIds: ids,
          serviceId,
          queuedAt: new Date().toISOString(),
        });
        writeJson(QUEUE_KEY, queue);
        setQueueCount(queue.length);
        setSelected([]);
        setNotice(
          "No connection. These check-ins are saved on this device and will sync automatically when you're back online.",
        );
      } else {
        setError(getErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitClick = () => {
    if (selected.length === 0) {
      setError("Select at least one member.");
      return;
    }
    if (!activeServiceId || !serviceById(activeServiceId)) {
      setError("Choose an open service.");
      return;
    }
    if (selected.length > CONFIRM_THRESHOLD && !confirming) {
      setConfirming(true);
      return;
    }
    void submit();
  };

  // ---- Quick entry (barcode / QR scanner / typed membership number) ----
  const handleQuickEntry = async () => {
    const value = quickEntry.trim();
    if (!value) return;

    setQuickBusy(true);
    setError("");

    try {
      const response = await getMembers(value, 1);
      const active = (response.results || []).filter(
        (m) => m.is_active && !m.is_deleted,
      );
      const exact = active.find(
        (m) =>
          m.membership_number?.toLowerCase() === value.toLowerCase(),
      );
      const match = exact ?? (active.length === 1 ? active[0] : undefined);

      if (!match) {
        setError(`No single member matches "${value}".`);
      } else if (checkedInForService.has(match.id)) {
        setError(`${match.full_name} is already checked in for this service.`);
      } else {
        addMembers([match]);
        setQuickEntry("");
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setQuickBusy(false);
    }
  };

  if (!canAssist) {
    return (
      <div className="attendance-bulk-card">
        <p className="attendance-member-hint">
          Assisted check-in is limited to authorised church staff.
        </p>
      </div>
    );
  }

  const showRecent = memberSearch.trim().length < 2 && recent.length > 0;
  const list = showRecent
    ? recent
    : debouncedQuery.length >= 2
      ? results
      : [];

  return (
    <section
      className="attendance-bulk-card"
      aria-labelledby="bulk-head"
    >
      <div className="attendance-bulk-heading">
        <div className="attendance-bulk-title">
          <div className="attendance-bulk-icon">
            <UserPlus size={20} />
          </div>
          <div>
            <h2 id="bulk-head">Bulk assisted check-in</h2>
            <p>Select multiple members to record their attendance.</p>
          </div>
        </div>
        <span className="attendance-selected-count">
          {selected.length} selected
        </span>
      </div>

      {queueCount > 0 && (
        <div className="attendance-notice warn" role="status">
          <WifiOff size={17} />
          <span>
            {queueCount} check-in batch{queueCount === 1 ? "" : "es"} waiting
            to sync.
          </span>
          <button
            type="button"
            className="attendance-clear-button"
            onClick={() => void flushQueue()}
          >
            Sync now
          </button>
        </div>
      )}

      <div className="attendance-bulk-form">
        <div className="attendance-bulk-search">
          <label htmlFor="bulk-member-search">Search members</label>

          <div className="attendance-input-wrapper">
            <Search size={17} />
            <input
              id="bulk-member-search"
              type="text"
              placeholder="Name or number. Press Enter to add the first result"
              value={memberSearch}
              onChange={(e) => {
                const value = e.target.value;
                setMemberSearch(value);
                setMemberLoading(value.trim().length >= 2);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && addable[0]) {
                  e.preventDefault();
                  addMembers([addable[0]]);
                }
              }}
            />
          </div>

          <p className="attendance-member-hint" aria-live="polite">
            {memberLoading
              ? "Searching members..."
              : debouncedQuery.length >= 2 && results.length === 0
                ? "No active members found."
                : showRecent
                  ? "Recently checked in"
                  : ""}
          </p>

          {list.length > 0 && (
            <>
              {!showRecent && addable.length > 1 && (
                <button
                  type="button"
                  className="attendance-clear-button"
                  onClick={() => addMembers(addable)}
                >
                  Add all {addable.length} results
                </button>
              )}

              <div className="attendance-member-results">
                {list.map((member) => {
                  const isSelected = selectedIds.has(member.id);
                  const already = checkedInForService.has(member.id);

                  return (
                    <button
                      type="button"
                      key={member.id}
                      className={`attendance-member-result ${
                        isSelected || already ? "selected" : ""
                      }`}
                      onClick={() => addMembers([member])}
                      disabled={isSelected || already}
                    >
                      <span className="attendance-member-result-info">
                        <strong>{member.full_name}</strong>
                        <small>
                          {member.membership_number || "No membership number"}
                          {already ? " · Already checked in" : ""}
                        </small>
                      </span>
                      {isSelected || already ? (
                        <Check size={18} />
                      ) : (
                        <UserPlus size={18} />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="attendance-bulk-service">
          <label htmlFor="bulk-service">Currently open service</label>

          <select
            id="bulk-service"
            value={activeServiceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setResult(null);
              setError("");
            }}
            disabled={openServices.length === 0}
          >
            <option value="">Choose an open service</option>
            {openServices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} — {formatDate(s.date)}
              </option>
            ))}
          </select>

          {openServices.length === 0 && (
            <p className="attendance-member-hint">
              No open services. Open a service before taking attendance.
            </p>
          )}

          <label htmlFor="bulk-quick" className="attendance-quick-label">
            Scan or type a membership number
          </label>
          <div className="attendance-input-wrapper">
            <ScanLine size={17} />
            <input
              id="bulk-quick"
              type="text"
              placeholder="Scan, then press Enter"
              value={quickEntry}
              disabled={quickBusy}
              onChange={(e) => setQuickEntry(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleQuickEntry();
                }
              }}
            />
          </div>
        </div>
      </div>

      <div className="attendance-selected-members">
        <div className="attendance-selected-heading">
          <h3>Selected members</h3>
          {selected.length > 0 && (
            <button
              type="button"
              onClick={clearAll}
              className="attendance-clear-button"
            >
              Clear all
            </button>
          )}
        </div>

        {selected.length === 0 ? (
          <p className="attendance-empty-selected">
            No members selected yet. Search and add members above.
          </p>
        ) : (
          <div className="attendance-selected-list">
            {selected.map((member) => (
              <div key={member.id} className="attendance-selected-member">
                <div>
                  <strong>{member.full_name}</strong>
                  <small>
                    {member.membership_number || "No membership number"}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => removeMember(member.id)}
                  aria-label={`Remove ${member.full_name}`}
                  title="Remove member"
                >
                  <X size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="attendance-error" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="attendance-notice" role="status">
          <CheckCircle2 size={17} />
          <span>{notice}</span>
        </div>
      )}

      {confirming && (
        <div className="attendance-notice warn" role="alertdialog">
          <span>
            Check in {selected.length} members for{" "}
            {serviceById(activeServiceId)?.name}?
          </span>
          <button
            type="button"
            className="attendance-clear-button"
            onClick={() => void submit()}
          >
            Confirm
          </button>
          <button
            type="button"
            className="attendance-clear-button"
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
        </div>
      )}

      {result && (
        <div className="attendance-bulk-result" aria-live="polite">
          <div className="attendance-bulk-result-summary">
            <strong>{result.message}</strong>
            <p>
              {result.recorded} recorded · {result.duplicates} duplicates ·{" "}
              {result.errors} errors
            </p>
            {result.errors > 0 && (
              <p>Failed members stay selected so you can retry them.</p>
            )}
          </div>

          <div className="attendance-bulk-result-list">
            {result.results.map((r) => {
              const reason = (
                r as unknown as {
                  detail?: string;
                  message?: string;
                  error?: string;
                }
              );
              const why = reason.detail ?? reason.message ?? reason.error;

              return (
                <div
                  key={r.member_id}
                  className="attendance-bulk-result-item"
                >
                  <span>
                    {r.member_name}
                    {isFailure(r.status) && why ? (
                      <small className="attendance-reason"> {why}</small>
                    ) : null}
                  </span>
                  <span className={`attendance-bulk-status ${r.status}`}>
                    {r.status === "recorded"
                      ? "Recorded"
                      : r.status === "duplicate"
                        ? "Already recorded"
                        : "Failed"}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="attendance-bulk-actions">
        <p>Only authorised church staff can perform assisted check-in.</p>

        <button
          type="button"
          className="attendance-bulk-submit"
          onClick={handleSubmitClick}
          disabled={
            loading ||
            selected.length === 0 ||
            !activeServiceId ||
            openServices.length === 0
          }
        >
          {loading ? (
            <>
              <RefreshCw size={17} className="attendance-spinning" />
              Processing...
            </>
          ) : (
            <>
              <CheckCircle2 size={17} />
              Check in {selected.length} member
              {selected.length === 1 ? "" : "s"}
            </>
          )}
        </button>
      </div>
    </section>
  );
}

// ======================================================================
// PAGE
// ======================================================================






interface AttendanceSummary {
  total: number;
  thisMonth: number;
  today: number;
  pending: number;
}

type SortKey = "check_in_time" | "member_name" | "service_name";
type SyncCounts = { synced: number; pending: number; failed: number };

const EMPTY_SUMMARY: AttendanceSummary = {
  total: 0,
  thisMonth: 0,
  today: 0,
  pending: 0,
};
const EMPTY_SYNC: SyncCounts = { synced: 0, pending: 0, failed: 0 };
const PAGE_SIZES = [10, 25, 50, 100];
const LIVE_INTERVAL_MS = 20_000;

// Optional: pass `canAssist` from your auth context, e.g.
// <AttendancePage canAssist={user.role === "admin" || user.role === "usher"} />
interface Props {
  canAssist?: boolean;
}

const readUrl = () => new URLSearchParams(window.location.search);

interface SortHeaderProps {
  label: string;
  field: SortKey;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (field: SortKey) => void;
}

function SortHeader({ label, field, sortKey, sortDir, onSort }: SortHeaderProps) {
  return (
    <th
      aria-sort={
        sortKey === field
          ? sortDir === "asc"
            ? "ascending"
            : "descending"
          : "none"
      }
    >
      <button
        type="button"
        className="attendance-sort-button"
        onClick={() => onSort(field)}
      >
        {label}
        {sortKey === field &&
          (sortDir === "asc" ? (
            <ArrowUp size={14} />
          ) : (
            <ArrowDown size={14} />
          ))}
      </button>
    </th>
  );
}

export default function AttendancePage({ canAssist = true }: Props) {
  // ---- Filters (initialised from the URL so views are shareable) ----
  const [initial] = useState(() => readUrl());
  const [search, setSearch] = useState(initial.get("search") ?? "");
  const [month, setMonth] = useState(
    initial.has("month") ? (initial.get("month") ?? "") : getCurrentMonth(),
  );
  const [dateFrom, setDateFrom] = useState(initial.get("from") ?? "");
  const [dateTo, setDateTo] = useState(initial.get("to") ?? "");
  const [serviceFilter, setServiceFilter] = useState(
    initial.get("service") ?? "",
  );
  const [methodFilter, setMethodFilter] = useState(
    initial.get("method") ?? "",
  );
  const [syncFilter, setSyncFilter] = useState(initial.get("sync") ?? "");
  const [sortKey, setSortKey] = useState<SortKey>(
    (initial.get("sort") as SortKey) || "check_in_time",
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">(
    initial.get("dir") === "asc" ? "asc" : "desc",
  );
  const [page, setPage] = useState(Number(initial.get("page")) || 1);
  const [pageSize, setPageSize] = useState(
    Number(initial.get("size")) || 25,
  );

  const debouncedSearch = useDebounce(search);

  // ---- Data ----
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);

  const [allServices, setAllServices] = useState<ChurchService[]>([]);
  const openServices = useMemo(
    () => allServices.filter((s) => s.status === "open"),
    [allServices],
  );

  const [summary, setSummary] = useState<AttendanceSummary>(EMPTY_SUMMARY);
  const [summaryError, setSummaryError] = useState(false);
  const [syncCounts, setSyncCounts] = useState<SyncCounts>(EMPTY_SYNC);
  const [liveCounts, setLiveCounts] = useState<Record<string, number>>({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [liveOn, setLiveOn] = useState(false);
  const silentRef = useRef(false);

  // ---- Query params shared by list, chips and export ----
  const baseParams = useMemo<AttendanceQuery>(
    () => ({
      search: debouncedSearch.trim() || undefined,
      month: dateFrom || dateTo ? undefined : month || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      service: serviceFilter || undefined,
      method: methodFilter || undefined,
    }),
    [debouncedSearch, month, dateFrom, dateTo, serviceFilter, methodFilter],
  );

  const listParams = useMemo<AttendanceQuery>(
    () => ({
      ...baseParams,
      sync_status: syncFilter || undefined,
      page,
      page_size: pageSize,
    }),
    [baseParams, syncFilter, page, pageSize],
  );

  // Keep the URL in sync with the filters.
  useEffect(() => {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    p.set("month", month);
    if (dateFrom) p.set("from", dateFrom);
    if (dateTo) p.set("to", dateTo);
    if (serviceFilter) p.set("service", serviceFilter);
    if (methodFilter) p.set("method", methodFilter);
    if (syncFilter) p.set("sync", syncFilter);
    if (sortKey !== "check_in_time") p.set("sort", sortKey);
    if (sortDir === "asc") p.set("dir", "asc");
    if (page > 1) p.set("page", String(page));
    if (pageSize !== 25) p.set("size", String(pageSize));
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${p.toString()}`,
    );
  }, [
    search,
    month,
    dateFrom,
    dateTo,
    serviceFilter,
    methodFilter,
    syncFilter,
    sortKey,
    sortDir,
    page,
    pageSize,
  ]);

  // ---- Load records ----
  useEffect(() => {
    let cancelled = false;
    const silent = silentRef.current;
    silentRef.current = false;

    (async () => {
      if (!silent) setLoading(true);
      setError("");

      try {
        const response = await queryAttendance(listParams);
        if (cancelled) return;

        const results = Array.isArray(response?.results)
          ? response.results
          : [];

        // Page no longer exists (records shrank): go back to page 1.
        if (results.length === 0 && page > 1) {
          setPage(1);
          return;
        }

        setRecords(results);
        setTotal(Number(response?.count) || 0);
        setHasNext(Boolean(response?.next));
        setHasPrev(Boolean(response?.previous));
      } catch (err) {
        if (cancelled) return;
        const status = (err as { response?: { status?: number } })?.response
          ?.status;
        if (status === 404 && page > 1) {
          setPage(1);
          return;
        }
        setError(getErrorMessage(err));
        setRecords([]);
        setTotal(0);
        setHasNext(false);
        setHasPrev(false);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listParams, refreshKey]);

  // ---- Sync-status chip counts (respect the other active filters) ----
  useEffect(() => {
    let cancelled = false;
    const count = (status: string) =>
      queryAttendance({
        ...baseParams,
        sync_status: status,
        page: 1,
        page_size: 1,
      }).then((r) => Number(r?.count) || 0);

    Promise.all([count("synced"), count("pending"), count("failed")])
      .then(([synced, pending, failed]) => {
        if (!cancelled) setSyncCounts({ synced, pending, failed });
      })
      .catch(() => !cancelled && setSyncCounts(EMPTY_SYNC));

    return () => {
      cancelled = true;
    };
  }, [baseParams, refreshKey]);

  // ---- Summary cards: use the supported attendance list endpoint.
  // These counts represent records currently retained in Neon. The backend
  // removes successfully synced rows after writing them to Google Sheets.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const today = getToday();
        const [totalCount, monthCount, todayCount, pendingCount] =
          await Promise.all([
            countAttendance(),
            countAttendance({ month: getCurrentMonth() }),
            countAttendance({ date_from: today, date_to: today }),
            countAttendance({ sync_status: "pending" }),
          ]);

        if (!cancelled) {
          setSummary({
            total: totalCount,
            thisMonth: monthCount,
            today: todayCount,
            pending: pendingCount,
          });
          setSummaryError(false);
        }
      } catch {
        if (!cancelled) setSummaryError(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  // ---- All services (open and closed), every page ----
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const all: ChurchService[] = [];
        for (let p = 1; p <= 20; p++) {
          const response = await getServices("", p);
          all.push(...(response?.results ?? []));
          if (!response?.next) break;
        }
        if (!cancelled) setAllServices(all);
      } catch {
        if (!cancelled) setAllServices([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  // ---- Live counts for open services ----
  const openIds = openServices.map((s) => s.id).join(",");
  useEffect(() => {
    let cancelled = false;
    if (!openIds) return;

    Promise.all(
      openIds.split(",").map((id) =>
        queryAttendance({ service: id, page: 1, page_size: 1 }).then(
          (r) => [id, Number(r?.count) || 0] as const,
        ),
      ),
    )
      .then((pairs) => !cancelled && setLiveCounts(Object.fromEntries(pairs)))
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [openIds, refreshKey]);

  // ---- Live auto-refresh ----
  useEffect(() => {
    if (!liveOn) return;
    const timer = setInterval(() => {
      silentRef.current = true;
      setRefreshKey((k) => k + 1);
    }, LIVE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [liveOn]);

  // ---- Handlers ----
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  const handleRefresh = () => {
    setRefreshing(true);
    refresh();
  };

  const change = (setter: (v: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };

  const changeDate = (setter: (v: string) => void, value: string) => {
    setter(value);
    if (value) setMonth("");
    setPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setMonth("");
    setDateFrom("");
    setDateTo("");
    setServiceFilter("");
    setMethodFilter("");
    setSyncFilter("");
    setPage(1);
  };

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "check_in_time" ? "desc" : "asc");
    }
    setPage(1);
  };

  const handleExport = async () => {
    setExporting(true);
    setError("");
    try {
      const all = await fetchAllAttendance({
        ...baseParams,
        sync_status: syncFilter || undefined,
      });

      const rows: (string | number)[][] = [
        [
          "Member",
          "Member ID",
          "Service",
          "Date",
          "Check-in time",
          "Method",
          "GPS verified",
          "Sync status",
        ],
        ...all.map((r) => {
          return [
            r.member_name ?? "",
            r.member ?? "",
            r.service_name ?? "",
            formatDate(r.check_in_time),
            formatTime(r.check_in_time),
            r.check_in_method ?? "",
            r.gps_verified ? "Yes" : "No",
            getRecordSyncStatus(r.sync_status),
          ];
        }),
      ];

      downloadFile(`attendance-${getToday()}.csv`, toCsv(rows));
      setNotice(`Exported ${all.length} record${all.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const hasFilters = Boolean(
    search ||
      month ||
      dateFrom ||
      dateTo ||
      serviceFilter ||
      methodFilter ||
      syncFilter,
  );

  const summaryValue = (value: number) =>
    summaryError ? "—" : formatNumber(value);

  // The backend does not enable DRF OrderingFilter, so sorting is local to
  // the currently displayed page rather than sent as an unsupported query.
  const displayRecords = useMemo(() => {
    const copy = [...records];
    copy.sort((a, b) => {
      let comparison: number;
      if (sortKey === "member_name") {
        comparison = (a.member_name ?? "").localeCompare(b.member_name ?? "");
      } else if (sortKey === "service_name") {
        comparison = (a.service_name ?? "").localeCompare(b.service_name ?? "");
      } else {
        comparison =
          new Date(a.check_in_time).getTime() -
          new Date(b.check_in_time).getTime();
      }
      return sortDir === "asc" ? comparison : -comparison;
    });
    return copy;
  }, [records, sortKey, sortDir]);



  const syncChips: { value: string; label: string; count: number }[] = [
    {
      value: "",
      label: "All",
      count: syncCounts.synced + syncCounts.pending + syncCounts.failed,
    },
    { value: "synced", label: "Synced (retained)", count: syncCounts.synced },
    { value: "pending", label: "Pending", count: syncCounts.pending },
    { value: "failed", label: "Failed", count: syncCounts.failed },
  ];

  return (
    <div className="attendance-page">
      <style>{EXTRA_CSS}</style>
      <BackButton />

      <div className="attendance-page-header">
        <div>
          <h1>Attendance</h1>
          <p>Monitor attendance records currently retained for synchronization.</p>
        </div>

        <div className="attendance-header-actions">
          <button
            type="button"
            className={`attendance-refresh-button ${liveOn ? "live" : ""}`}
            onClick={() => setLiveOn((v) => !v)}
            aria-pressed={liveOn}
            title="Refresh automatically every 20 seconds"
          >
            <Radio size={17} />
            <span>{liveOn ? "Live: on" : "Live: off"}</span>
          </button>

          <button
            type="button"
            className="attendance-refresh-button"
            onClick={handleRefresh}
            disabled={loading || refreshing}
          >
            <RefreshCw
              size={17}
              className={refreshing || loading ? "attendance-spinning" : ""}
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live counters for open services */}
      {openServices.length > 0 && (
        <div className="attendance-live-strip" aria-live="polite">
          {openServices.map((s) => (
            <button
              type="button"
              key={s.id}
              className="attendance-live-item"
              onClick={() => change(setServiceFilter, s.id)}
              title="Filter records to this service"
            >
              <strong>{formatNumber(liveCounts[s.id])}</strong>
              <span>retained in Neon · {s.name}</span>
            </button>
          ))}
        </div>
      )}

      {summaryError && (
        <div className="attendance-error" role="alert">
          <AlertCircle size={18} />
          <span>Summary numbers could not be loaded.</span>
        </div>
      )}

      <div className="attendance-summary-grid">
        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Retained records</span>
            <div className="attendance-summary-icon blue">
              <Users size={19} />
            </div>
          </div>
          <h2>{summaryValue(summary.total)}</h2>
          <p>Currently stored in Neon</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>This month</span>
            <div className="attendance-summary-icon gray">
              <CalendarDays size={19} />
            </div>
          </div>
          <h2>{summaryValue(summary.thisMonth)}</h2>
          <p>Retained records this month</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Today</span>
            <div className="attendance-summary-icon green">
              <CheckCircle2 size={19} />
            </div>
          </div>
          <h2>{summaryValue(summary.today)}</h2>
          <p>Retained records today</p>
        </div>

        <div className="attendance-summary-card">
          <div className="attendance-summary-top">
            <span>Pending sync</span>
            <div className="attendance-summary-icon orange">
              <Clock3 size={19} />
            </div>
          </div>
          <h2>{summaryValue(summary.pending)}</h2>
          <p>Waiting for Google Sheets</p>
        </div>
      </div>

      {canAssist && (
        <details className="attendance-collapsible attendance-bulk-toggle">
          <summary>
            <span>Assisted check-in</span>
            <small>Add attendance for members without self check-in</small>
          </summary>
          <BulkCheckInCard
            openServices={openServices}
            canAssist={canAssist}
            onDone={refresh}
          />
        </details>
      )}



      {/* Filters */}
      <details className="attendance-collapsible attendance-filter-toggle" open={hasFilters}>
        <summary>
          <span>Search and filters</span>
          <small>{hasFilters ? "Filters are active" : "Find specific attendance records"}</small>
        </summary>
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
                onChange={(e) => change(setSearch, e.target.value)}
              />
            </div>
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-month">Month</label>
            <input
              id="attendance-month"
              type="month"
              value={month}
              onChange={(e) => {
                change(setMonth, e.target.value);
                if (e.target.value) {
                  setDateFrom("");
                  setDateTo("");
                }
              }}
            />
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-from">From</label>
            <input
              id="attendance-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) => changeDate(setDateFrom, e.target.value)}
            />
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-to">To</label>
            <input
              id="attendance-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) => changeDate(setDateTo, e.target.value)}
            />
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-service">Service</label>
            <select
              id="attendance-service"
              value={serviceFilter}
              onChange={(e) => change(setServiceFilter, e.target.value)}
            >
              <option value="">All services</option>
              {allServices.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {formatDate(s.date)}
                  {s.status === "open" ? " (open)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="attendance-filter-field">
            <label htmlFor="attendance-method">Check-in method</label>
            <select
              id="attendance-method"
              value={methodFilter}
              onChange={(e) => change(setMethodFilter, e.target.value)}
            >
              <option value="">All methods</option>
              <option value="self">Self check-in</option>
              <option value="assisted">Usher assisted</option>
            </select>
          </div>
        </div>

        <div
          className="attendance-chip-row"
          role="group"
          aria-label="Filter by Google Sheets sync status"
        >
          {syncChips.map((chip) => (
            <button
              type="button"
              key={chip.value || "all"}
              className={`attendance-chip ${
                syncFilter === chip.value ? "active" : ""
              } ${chip.value}`}
              aria-pressed={syncFilter === chip.value}
              onClick={() => change(setSyncFilter, chip.value)}
            >
              {chip.label}
              <span>{formatNumber(chip.count)}</span>
            </button>
          ))}
        </div>
        </div>
      </details>

      {/* Table */}
      <div className="attendance-table-card">
        <div className="attendance-table-heading">
          <div>
            <h2>Attendance records</h2>
            <p>
              {`${formatNumber(total)} record${total === 1 ? "" : "s"} found`}
            </p>
          </div>

          <button
            type="button"
            className="attendance-refresh-button"
            onClick={handleExport}
            disabled={exporting || total === 0}
          >
            <Download size={17} />
            <span>{exporting ? "Exporting..." : "Export CSV"}</span>
          </button>
        </div>

        {error && (
          <div className="attendance-error" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="attendance-notice" role="status">
            <CheckCircle2 size={17} />
            <span>{notice}</span>
            <button
              type="button"
              className="attendance-clear-button"
              onClick={() => setNotice("")}
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="attendance-table-scroll">
          <table className="attendance-table">
            <thead>
              <tr>
                <SortHeader label="Member" field="member_name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortHeader label="Service" field="service_name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                <SortHeader label="Date" field="check_in_time" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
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
                    <RefreshCw size={20} className="attendance-spinning" />
                    <span>Loading attendance records...</span>
                  </td>
                </tr>
              ) : displayRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="attendance-table-message">
                    <ClipboardList size={28} />
                    <strong>No attendance records found</strong>
                    <span>Try changing your search or filter settings.</span>
                  </td>
                </tr>
              ) : (
                displayRecords.map((record) => {
                  const syncStatus = getRecordSyncStatus(record.sync_status);

                  return (
                    <tr key={record.id}>
                      <td>
                        <div className="attendance-member-cell">
                          <strong>
                            {record.member_name || "Unknown member"}
                          </strong>
                          <span title={`Member ID: ${record.member}`}>
                            ID: {record.member ? `${record.member.slice(0, 8)}…` : "—"}
                          </span>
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
                            record.gps_verified ? "verified" : "not-verified"
                          }`}
                        >
                          {record.gps_verified ? "Verified" : "N/A"}
                        </span>
                      </td>

                      <td>
                        <span className={`attendance-sync-badge ${syncStatus}`}>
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

        <div className="attendance-pagination">
          <span>
            {total > 0
              ? `Showing ${records.length} of ${formatNumber(total)} records`
              : "No records"}
          </span>

          <div className="attendance-pagination-actions">
            <label className="attendance-page-size">
              <span className="attendance-visually-hidden">Rows per page</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={!hasPrev || loading}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
              Previous
            </button>

            <span>Page {page}</span>

            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={!hasNext || loading}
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