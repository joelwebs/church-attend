
export type CheckInMethod = "self" | "assisted";

export type SyncStatus = "pending" | "synced" | "failed";

export interface AttendanceRecord {
  id: string;
  member: string;
  member_name: string;
  service: string;
  service_name: string;
  check_in_method: CheckInMethod;
  recorded_by: string | null;
  check_in_time: string;
  gps_verified: boolean;
  gps_accuracy_meters: string | null;
  sync_status: SyncStatus;
  synced_at: string | null;
  sync_attempts: number;
  created_at: string;
}

export interface AttendanceFilters {
  page?: number;
  search?: string;
  service?: string;
  method?: CheckInMethod | "";
  sync_status?: SyncStatus | "";
  month?: string;
  date_from?: string;
  date_to?: string;
}

export interface AttendanceServiceOption {
  id: string;
  name: string;
}

export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

