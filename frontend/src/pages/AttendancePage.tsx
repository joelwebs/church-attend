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
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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

      const firstValue = Object.values(data).find(
        (value) => value !== undefined,
      );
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
    if (candidate.response) return false;
    if (
      ["ERR_NETWORK", "ERR_INTERNET_DISCONNECTED"].includes(
        candidate.code ?? "",
      )
    ) {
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
    /* Storage unavailable. */
  }
};

const toCsv = (rows: (string | number)[][]): string =>
  rows
    .map((row) =>
      row
        .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\r\n");

const downloadFile = (
  filename: string,
  content: string,
  type = "text/csv;charset=utf-8",
): void => {
  const blob = new Blob(["\uFEFF", content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};


type AttendanceQuery = Record<string, string | number | undefined>;

const queryAttendance = (params: AttendanceQuery) =>
  getAttendance(params as unknown as Parameters<typeof getAttendance>[0]);

async function fetchAllAttendance(
  params: AttendanceQuery,
): Promise<AttendanceRecord[]> {
  const all: AttendanceRecord[] = [];
  const visitedPages = new Set<number>();
  let page = 1;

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

async function countAttendance(
  params: AttendanceQuery = {},
): Promise<number> {
  const response = await queryAttendance({
    ...params,
    page: 1,
    page_size: 1,
  });
  return Number(response.count) || 0;
}


function useDebounce<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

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

  const selectedIds = useMemo(
    () => new Set(selected.map((member) => member.id)),
    [selected],
  );

  const activeServiceId = openServices.some(
    (service) => service.id === serviceId,
  )
    ? serviceId
    : "";

  const serviceById = (id: string) => openServices.find((s) => s.id === id);

  // Search active members.
  useEffect(() => {
    if (debouncedQuery.length < 2) {
      return;
    }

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

  const addMembers = useCallback((members: Member[]) => {
    setSelected((previous) => {
      const existing = new Set(previous.map((member) => member.id));
      return [
        ...previous,
        ...members.filter((member) => !existing.has(member.id)),
      ];
    });

    setError("");
    setNotice("");
    setResult(null);
  }, []);

  const toggleMember = (member: Member, checked: boolean) => {
    if (checked) {
      addMembers([member]);
    } else {
      setSelected((previous) =>
        previous.filter((item) => item.id !== member.id),
      );
      setResult(null);
    }
  };

  const clearSelection = () => {
    setSelected([]);
    setResult(null);
    setError("");
    setNotice("");
    setConfirming(false);
  };

  const saveRecent = (members: Member[]) => {
    const merged = [
      ...members,
      ...recent.filter(
        (recentMember) =>
          !members.some((member) => member.id === recentMember.id),
      ),
    ].slice(0, 8);

    setRecent(merged);
    writeJson(RECENT_KEY, merged);
  };

  const showRecent = memberSearch.trim().length < 2 && recent.length > 0;
  const list = showRecent
    ? recent
    : debouncedQuery.length >= 2
      ? results
      : [];

  const availableMembers = list.filter(
    (member) => !selectedIds.has(member.id),
  );

  const allVisibleSelected =
    list.length > 0 && list.every((member) => selectedIds.has(member.id));

  const selectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleIds = new Set(list.map((member) => member.id));
      setSelected((previous) =>
        previous.filter((member) => !visibleIds.has(member.id)),
      );
    } else {
      addMembers(list);
    }
  };

  // --------------------------------------------------------------------
  // OFFLINE QUEUE
  // This sends saved check-ins to the backend. Google Sheets synchronization
  // remains controlled by the backend's 24-hour eligibility rule.
  // --------------------------------------------------------------------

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
            memberIds:
              failedIds.length > 0 ? failedIds : queue[i].memberIds,
          });
          remaining.push(...queue.slice(i + 1));

          setNotice(
            `${response.errors} saved check-in(s) could not be recorded. The affected batch remains queued.`,
          );
          break;
        }

        sent++;
      } catch (err) {
        remaining.push(...queue.slice(i));

        if (!isNetworkError(err)) {
          setNotice(
            `A saved batch could not be sent: ${getErrorMessage(err)}. It remains queued for review.`,
          );
        }

        break;
      }
    }

    writeJson(QUEUE_KEY, remaining);
    setQueueCount(remaining.length);
    flushing.current = false;

    if (sent > 0) {
      setNotice(
        `Sent ${sent} saved batch${sent === 1 ? "" : "es"} to the server. Google Sheets synchronization follows the backend's 24-hour policy.`,
      );
      onDone();
    }
  }, [onDone]);

  useEffect(() => {
    Promise.resolve().then(() => void flushQueue());
    window.addEventListener("online", flushQueue);

    return () => window.removeEventListener("online", flushQueue);
  }, [flushQueue]);



  const submit = async () => {
    if (!activeServiceId || selected.length === 0) return;

    setConfirming(false);
    setLoading(true);
    setError("");
    setNotice("");
    setResult(null);

    const members = selected;
    const ids = members.map((member) => member.id);

    try {
      const response = await bulkAssistedCheckIn(ids, activeServiceId);
      setResult(response);

      const failedIds = new Set(
        response.results
          .filter((item) => isFailure(item.status))
          .map((item) => item.member_id),
      );

      const successfulOrDuplicate = members.filter(
        (member) => !failedIds.has(member.id),
      );

      saveRecent(successfulOrDuplicate);

      // Keep only failed members selected so staff can retry them.
      setSelected(
        members.filter((member) => failedIds.has(member.id)),
      );

      if (response.duplicates > 0) {
        setNotice(
          `${response.duplicates} member(s) had already been checked in. The server prevented duplicate attendance.`,
        );
      }

      onDone();
    } catch (err) {
      if (isNetworkError(err)) {
        const queue = readJson<QueuedCheckIn[]>(QUEUE_KEY, []);

        queue.push({
          memberIds: ids,
          serviceId: activeServiceId,
          queuedAt: new Date().toISOString(),
        });

        writeJson(QUEUE_KEY, queue);
        setQueueCount(queue.length);
        setSelected([]);

        setNotice(
          "No connection. These check-ins are saved on this device and will be sent to the server when you're back online. Google Sheets synchronization happens separately.",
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



  const handleQuickEntry = async () => {
    const value = quickEntry.trim();
    if (!value) return;

    setQuickBusy(true);
    setError("");

    try {
      const response = await getMembers(value, 1);
      const active = (response.results || []).filter(
        (member) => member.is_active && !member.is_deleted,
      );

      const exact = active.find(
        (member) =>
          member.membership_number?.toLowerCase() === value.toLowerCase(),
      );

      const match =
        exact ?? (active.length === 1 ? active[0] : undefined);

      if (!match) {
        setError(`No single member matches "${value}".`);
      } else if (selectedIds.has(match.id)) {
        setError(`${match.full_name} is already selected.`);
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

  return (
    <section className="attendance-bulk-card" aria-labelledby="bulk-head">
      <div className="attendance-bulk-heading">
        <div className="attendance-bulk-title">
          <div className="attendance-bulk-icon">
            <UserPlus size={20} />
          </div>
          <div>
            <h2 id="bulk-head">Bulk assisted check-in</h2>
            <p>
              Tick the members you want to check in for the selected service.
            </p>
          </div>
        </div>

        <span className="attendance-selected-count" aria-live="polite">
          {selected.length} selected
        </span>
      </div>

      {queueCount > 0 && (
        <div className="attendance-notice warn" role="status">
          <WifiOff size={17} />
          <span>
            {queueCount} saved batch{queueCount === 1 ? "" : "es"} waiting to
            be sent to the server.
          </span>
          <button
            type="button"
            className="attendance-clear-button"
            onClick={() => void flushQueue()}
            disabled={loading}
          >
            Send now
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
              placeholder="Search by name or membership number"
              value={memberSearch}
              onChange={(event) => {
                const value = event.target.value;
                setMemberSearch(value);
                setMemberLoading(value.trim().length >= 2);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && availableMembers[0]) {
                  event.preventDefault();
                  toggleMember(availableMembers[0], true);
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
                  ? "Recently checked-in members"
                  : "Search using at least two characters."}
          </p>

          {list.length > 0 && (
            <div className="attendance-checkbox-list">
              <div className="attendance-checkbox-toolbar">
                <label className="attendance-select-all">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={selectAllVisible}
                    aria-label="Select all visible members"
                  />
                  <span>
                    {allVisibleSelected
                      ? "Deselect visible"
                      : `Select all ${list.length} visible`}
                  </span>
                </label>

                <span className="attendance-member-hint">
                  {availableMembers.length} available
                </span>
              </div>

              <div className="attendance-member-results">
                {list.map((member) => {
                  const isSelected = selectedIds.has(member.id);

                  return (
                    <label
                      key={member.id}
                      className={`attendance-member-result attendance-checkbox-result ${isSelected ? "selected" : ""
                        }`}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(event) =>
                          toggleMember(member, event.target.checked)
                        }
                      />

                      <span className="attendance-member-result-info">
                        <strong>{member.full_name}</strong>
                        <small>
                          {member.membership_number ||
                            "No membership number"}
                        </small>
                      </span>

                      {isSelected && (
                        <Check size={18} aria-hidden="true" />
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="attendance-bulk-service">
          <label htmlFor="bulk-service">Currently open service</label>

          <select
            id="bulk-service"
            value={activeServiceId}
            onChange={(event) => {
              setServiceId(event.target.value);
              setResult(null);
              setError("");
              setNotice("");
            }}
            disabled={openServices.length === 0}
          >
            <option value="">Choose an open service</option>
            {openServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} — {formatDate(service.date)}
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
              onChange={(event) => setQuickEntry(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleQuickEntry();
                }
              }}
            />
          </div>

          <p className="attendance-member-hint">
            Scanned members are added to your checkbox selection.
          </p>
        </div>
      </div>

      <div className="attendance-selected-members">
        <div className="attendance-selected-heading">
          <h3>Selection</h3>

          {selected.length > 0 && (
            <button
              type="button"
              onClick={clearSelection}
              className="attendance-clear-button"
            >
              Clear selection
            </button>
          )}
        </div>

        {selected.length === 0 ? (
          <p className="attendance-empty-selected">
            No members selected. Tick members above to add them to this
            check-in.
          </p>
        ) : (
          <p className="attendance-empty-selected">
            {selected.length} member{selected.length === 1 ? "" : "s"} selected
            for check-in.
          </p>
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
            disabled={loading}
          >
            Confirm
          </button>
          <button
            type="button"
            className="attendance-clear-button"
            onClick={() => setConfirming(false)}
            disabled={loading}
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
              {result.recorded} recorded · {result.duplicates} already
              recorded · {result.errors} errors
            </p>
            {result.errors > 0 && (
              <p>Failed members remain selected so you can retry them.</p>
            )}
          </div>

          <div className="attendance-bulk-result-list">
            {result.results.map((item) => {
              const reason = item as unknown as {
                detail?: string;
                message?: string;
                error?: string;
              };

              const why =
                reason.detail ?? reason.message ?? reason.error;

              return (
                <div
                  key={item.member_id}
                  className="attendance-bulk-result-item"
                >
                  <span>
                    {item.member_name}
                    {isFailure(item.status) && why ? (
                      <small className="attendance-reason"> {why}</small>
                    ) : null}
                  </span>

                  <span
                    className={`attendance-bulk-status ${item.status}`}
                  >
                    {item.status === "recorded"
                      ? "Recorded"
                      : item.status === "duplicate"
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
        <p>
          Duplicate check-ins are verified by the server, including when
          multiple ushers are checking in members.
        </p>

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
              Check in selected ({selected.length})
            </>
          )}
        </button>
      </div>
    </section>
  );
}


interface AttendanceSummary {
  total: number;
  thisMonth: number;
  today: number;
  pending: number;
}

type SortKey = "check_in_time" | "member_name" | "service_name";
type SyncCounts = { synced: number; pending: number; failed: number };
type DateMode = "today" | "month" | "all" | "custom";

const EMPTY_SUMMARY: AttendanceSummary = {
  total: 0,
  thisMonth: 0,
  today: 0,
  pending: 0,
};

const EMPTY_SYNC: SyncCounts = { synced: 0, pending: 0, failed: 0 };
const PAGE_SIZES = [10, 25, 50, 100];
const LIVE_INTERVAL_MS = 20_000;

const DATE_PILLS: readonly (readonly [DateMode, string])[] = [
  ["today", "Today"],
  ["month", "This month"],
  ["all", "All time"],
  ["custom", "Custom"],
];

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

function SortHeader({
  label,
  field,
  sortKey,
  sortDir,
  onSort,
}: SortHeaderProps) {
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
  // --------------------------------------------------------------------
  // FILTERS
  // --------------------------------------------------------------------

  const [initial] = useState(() => readUrl());
  const [search, setSearch] = useState(initial.get("search") ?? "");
  const [month, setMonth] = useState(
    initial.has("month")
      ? (initial.get("month") ?? "")
      : getCurrentMonth(),
  );
  const [dateFrom, setDateFrom] = useState(initial.get("from") ?? "");
  const [dateTo, setDateTo] = useState(initial.get("to") ?? "");
  const [customDates, setCustomDates] = useState(
    () => Boolean(initial.get("from") || initial.get("to")),
  );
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


  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [hasPrev, setHasPrev] = useState(false);

  const [allServices, setAllServices] = useState<ChurchService[]>([]);
  const openServices = useMemo(
    () => allServices.filter((service) => service.status === "open"),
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



  const todayStr = getToday();
  const currentMonth = getCurrentMonth();

  const dateMode: DateMode = customDates
    ? "custom"
    : dateFrom === todayStr && dateTo === todayStr
      ? "today"
      : !dateFrom && !dateTo && month === currentMonth
        ? "month"
        : !dateFrom && !dateTo && !month
          ? "all"
          : "custom";

  const pickDate = (mode: DateMode) => {
    setCustomDates(mode === "custom");

    if (mode === "today") {
      setMonth("");
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (mode === "month") {
      setMonth(currentMonth);
      setDateFrom("");
      setDateTo("");
    } else if (mode === "all") {
      setMonth("");
      setDateFrom("");
      setDateTo("");
    } else {
      setMonth("");
    }

    setPage(1);
  };


  const baseParams = useMemo<AttendanceQuery>(
    () => ({
      search: debouncedSearch.trim() || undefined,
      month: dateFrom || dateTo ? undefined : month || undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
      service: serviceFilter || undefined,
      method: methodFilter || undefined,
    }),
    [
      debouncedSearch,
      month,
      dateFrom,
      dateTo,
      serviceFilter,
      methodFilter,
    ],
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

  // Keep URL in sync with filters.
  useEffect(() => {
    const params = new URLSearchParams();

    if (search) params.set("search", search);
    params.set("month", month);
    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    if (serviceFilter) params.set("service", serviceFilter);
    if (methodFilter) params.set("method", methodFilter);
    if (syncFilter) params.set("sync", syncFilter);
    if (sortKey !== "check_in_time") params.set("sort", sortKey);
    if (sortDir === "asc") params.set("dir", "asc");
    if (page > 1) params.set("page", String(page));
    if (pageSize !== 25) params.set("size", String(pageSize));

    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${params.toString()}`,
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

        const status = (
          err as { response?: { status?: number } }
        )?.response?.status;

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


  useEffect(() => {
    let cancelled = false;

    const count = (status: string) =>
      queryAttendance({
        ...baseParams,
        sync_status: status,
        page: 1,
        page_size: 1,
      }).then((response) => Number(response?.count) || 0);

    Promise.all([count("synced"), count("pending"), count("failed")])
      .then(([synced, pending, failed]) => {
        if (!cancelled) {
          setSyncCounts({ synced, pending, failed });
        }
      })
      .catch(() => {
        if (!cancelled) setSyncCounts(EMPTY_SYNC);
      });

    return () => {
      cancelled = true;
    };
  }, [baseParams, refreshKey]);


  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const day = getToday();

        const [totalCount, monthCount, todayCount, pendingCount] =
          await Promise.all([
            countAttendance(),
            countAttendance({ month: getCurrentMonth() }),
            countAttendance({ date_from: day, date_to: day }),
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


  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const all: ChurchService[] = [];

        for (let currentPage = 1; currentPage <= 20; currentPage++) {
          const response = await getServices("", currentPage);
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


  const openIds = openServices.map((service) => service.id).join(",");

  useEffect(() => {
    if (!openIds) {
      return;
    }

    let cancelled = false;

    Promise.all(
      openIds.split(",").map((id) =>
        queryAttendance({
          service: id,
          page: 1,
          page_size: 1,
        }).then(
          (response) => [id, Number(response?.count) || 0] as const,
        ),
      ),
    )
      .then((pairs) => {
        if (!cancelled) {
          setLiveCounts(Object.fromEntries(pairs));
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [openIds, refreshKey]);

  useEffect(() => {
    if (!liveOn) return;

    const timer = setInterval(() => {
      silentRef.current = true;
      setRefreshKey((current) => current + 1);
    }, LIVE_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [liveOn]);



  const refresh = useCallback(
    () => setRefreshKey((current) => current + 1),
    [],
  );

  const handleRefresh = () => {
    setRefreshing(true);
    refresh();
  };

  const change = (setter: (value: string) => void, value: string) => {
    setter(value);
    setPage(1);
  };

  const changeDate = (setter: (value: string) => void, value: string) => {
    setter(value);
    if (value) setMonth("");
    setPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setMonth(getCurrentMonth());
    setDateFrom("");
    setDateTo("");
    setCustomDates(false);
    setServiceFilter("");
    setMethodFilter("");
    setSyncFilter("");
    setPage(1);
  };

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((direction) =>
        direction === "asc" ? "desc" : "asc",
      );
    } else {
      setSortKey(key);
      setSortDir(key === "check_in_time" ? "desc" : "asc");
    }

    setPage(1);
  };

  // --------------------------------------------------------------------
  // CSV EXPORT
  // --------------------------------------------------------------------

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
        ...all.map((record) => [
          record.member_name ?? "",
          record.member ?? "",
          record.service_name ?? "",
          formatDate(record.check_in_time),
          formatTime(record.check_in_time),
          record.check_in_method ?? "",
          record.gps_verified ? "Yes" : "No",
          getRecordSyncStatus(record.sync_status),
        ]),
      ];

      downloadFile(`attendance-${getToday()}.csv`, toCsv(rows));

      setNotice(
        `Exported ${all.length} retained record${all.length === 1 ? "" : "s"}.`,
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  // --------------------------------------------------------------------
  // DISPLAY HELPERS
  // --------------------------------------------------------------------

  const hasFilters = Boolean(
    search ||
    dateFrom ||
    dateTo ||
    serviceFilter ||
    methodFilter ||
    syncFilter ||
    month !== currentMonth,
  );

  const summaryValue = (value: number) =>
    summaryError ? "—" : formatNumber(value);

  const displayRecords = useMemo(() => {
    const copy = [...records];

    copy.sort((a, b) => {
      let comparison: number;

      if (sortKey === "member_name") {
        comparison = (a.member_name ?? "").localeCompare(
          b.member_name ?? "",
        );
      } else if (sortKey === "service_name") {
        comparison = (a.service_name ?? "").localeCompare(
          b.service_name ?? "",
        );
      } else {
        comparison =
          new Date(a.check_in_time).getTime() -
          new Date(b.check_in_time).getTime();
      }

      return sortDir === "asc" ? comparison : -comparison;
    });

    return copy;
  }, [records, sortKey, sortDir]);

  const syncChips: {
    value: string;
    label: string;
    count: number;
  }[] = [
      {
        value: "",
        label: "All",
        count:
          syncCounts.synced + syncCounts.pending + syncCounts.failed,
      },
      { value: "synced", label: "Synced", count: syncCounts.synced },
      { value: "pending", label: "Pending", count: syncCounts.pending },
      { value: "failed", label: "Failed", count: syncCounts.failed },
    ];

  // --------------------------------------------------------------------
  // RENDER
  // --------------------------------------------------------------------

  return (
    <div className="attendance-page">
      <BackButton />

      <div className="attendance-page-header">
        <div>
          <h1>Attendance</h1>
          <p>
            Monitor attendance records currently retained for
            synchronization.
          </p>
        </div>

        <div className="attendance-header-actions">
          <button
            type="button"
            className={`attendance-refresh-button ${liveOn ? "live" : ""}`}
            onClick={() => setLiveOn((value) => !value)}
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
              className={
                refreshing || loading ? "attendance-spinning" : ""
              }
            />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {openServices.length > 0 && (
        <div className="attendance-live-strip" aria-live="polite">
          {openServices.map((service) => (
            <button
              type="button"
              key={service.id}
              className="attendance-live-item"
              onClick={() => change(setServiceFilter, service.id)}
              title="Filter records to this service"
            >
              <strong>{formatNumber(liveCounts[service.id])}</strong>
              <span>retained in Attendance List· {service.name}</span>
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
          <p>Currently Stored.</p>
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
            <small>
              Select multiple members using checkboxes
            </small>
          </summary>

          <BulkCheckInCard
            openServices={openServices}
            canAssist={canAssist}
            onDone={refresh}
          />
        </details>
      )}

      {/* FILTERS */}
      <div className="att-f">
        <div className="att-f-row">
          <div className="attendance-input-wrapper att-f-search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search attendance"
              placeholder="Search member name or number"
              value={search}
              onChange={(event) =>
                change(setSearch, event.target.value)
              }
            />

            {search && (
              <button
                type="button"
                className="att-f-x"
                aria-label="Clear search"
                onClick={() => change(setSearch, "")}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <select
            className="att-f-select"
            aria-label="Service"
            value={serviceFilter}
            onChange={(event) =>
              change(setServiceFilter, event.target.value)
            }
          >
            <option value="">All services</option>
            {allServices.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} — {formatDate(service.date)}
                {service.status === "open" ? " (open)" : ""}
              </option>
            ))}
          </select>

          <select
            className="att-f-select"
            aria-label="Check-in method"
            value={methodFilter}
            onChange={(event) =>
              change(setMethodFilter, event.target.value)
            }
          >
            <option value="">All methods</option>
            <option value="self">Self check-in</option>
            <option value="assisted">Usher assisted</option>
          </select>
        </div>

        <div className="att-f-row att-f-pills">
          <div className="att-f-group" role="group" aria-label="Date">
            {DATE_PILLS.map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`att-f-pill ${dateMode === key ? "active" : ""
                  }`}
                aria-pressed={dateMode === key}
                onClick={() => pickDate(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className="att-f-group"
            role="group"
            aria-label="Sync status"
          >
            {syncChips.map((chip) => (
              <button
                type="button"
                key={chip.value || "all"}
                className={`att-f-pill ${syncFilter === chip.value ? "active" : ""
                  }`}
                aria-pressed={syncFilter === chip.value}
                onClick={() => change(setSyncFilter, chip.value)}
              >
                {chip.label}
                <span>{formatNumber(chip.count)}</span>
              </button>
            ))}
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

        {dateMode === "custom" && (
          <div className="att-f-row att-f-dates">
            <label>
              From
              <input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) =>
                  changeDate(setDateFrom, event.target.value)
                }
              />
            </label>

            <label>
              To
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) =>
                  changeDate(setDateTo, event.target.value)
                }
              />
            </label>
          </div>
        )}
      </div>

      {/* ATTENDANCE TABLE */}
      <div className="attendance-table-card">
        <div className="attendance-table-heading">
          <div>
            <h2>Attendance records</h2>
            <p>
              {formatNumber(total)} record{total === 1 ? "" : "s"} found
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
                <SortHeader
                  label="Member"
                  field="member_name"
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSort={toggleSort}
                />
                <SortHeader
                  label="Service"
                  field="service_name"
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSort={toggleSort}
                />
                <SortHeader
                  label="Date"
                  field="check_in_time"
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSort={toggleSort}
                />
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
              ) : displayRecords.length === 0 ? (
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
                displayRecords.map((record) => {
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
                          <span title={`Member ID: ${record.member}`}>
                            ID:{" "}
                            {record.member
                              ? `${record.member.slice(0, 8)}…`
                              : "—"}
                          </span>
                        </div>
                      </td>

                      <td>{record.service_name || "—"}</td>
                      <td>{formatDate(record.check_in_time)}</td>
                      <td>{formatTime(record.check_in_time)}</td>

                      <td>
                        <span
                          className={`attendance-method-badge ${record.check_in_method || "unknown"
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
                          className={`attendance-gps-badge ${record.gps_verified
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

        {/* PAGINATION */}
        <div className="attendance-pagination">
          <span>
            {total > 0
              ? `Showing ${records.length} of ${formatNumber(total)} records`
              : "No records"}
          </span>

          <div className="attendance-pagination-actions">
            <label className="attendance-page-size">
              <span className="attendance-visually-hidden">
                Rows per page
              </span>

              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size} / page
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() =>
                setPage((current) => Math.max(1, current - 1))
              }
              disabled={!hasPrev || loading}
              aria-label="Previous page"
            >
              <ChevronLeft size={17} />
              Previous
            </button>

            <span>Page {page}</span>

            <button
              type="button"
              onClick={() => setPage((current) => current + 1)}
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
