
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
