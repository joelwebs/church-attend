
import apiClient from "./client";
import type {
  AttendanceFilters,
  AttendanceRecord,
  PaginatedResponse,
} from "../types/attendance";

export async function getAttendance(
  filters: AttendanceFilters = {},
): Promise<PaginatedResponse<AttendanceRecord>> {
  const response = await apiClient.get<
    AttendanceRecord[] | PaginatedResponse<AttendanceRecord>
  >("/attendance/attendance/", {
    params: filters,
  });

  const data = response.data;

  // Support both paginated and non-paginated API responses.
  if (Array.isArray(data)) {
    return {
      count: data.length,
      next: null,
      previous: null,
      results: data,
    };
  }

  return data;
}

export interface BulkAssistedCheckInResult {
  member_id: string;
  member_name: string;
  status: "recorded" | "duplicate" | "error";
  sync_status?: "synced" | "failed";
  message: string;
}

export interface BulkAssistedCheckInResponse {
  message: string;
  total_selected: number;
  recorded: number;
  duplicates: number;
  errors: number;
  results: BulkAssistedCheckInResult[];
}

export async function bulkAssistedCheckIn(
  memberIds: string[],
  serviceId: string
): Promise<BulkAssistedCheckInResponse> {
  const response = await apiClient.post<BulkAssistedCheckInResponse>(
    "/attendance/attendance/assisted/",
    {
      member_ids: memberIds,
      service_id: serviceId,
    }
  );

  return response.data;
}
