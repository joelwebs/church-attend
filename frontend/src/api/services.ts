
import apiClient from "./client";

import type {
  ChurchService,
  ServiceFormData,
  GeneratedQRCode,
} from "../types/service";

export interface PaginatedServices {
  count: number;
  next: string | null;
  previous: string | null;
  results: ChurchService[];
}

export async function getServices(
  search = "",
  page = 1
): Promise<PaginatedServices> {
  const response = await apiClient.get<PaginatedServices>("/services/", {
    params: {
      search: search || undefined,
      page,
    },
  });

  return response.data;
}

export async function createService(
  data: ServiceFormData
): Promise<ChurchService> {
  const response = await apiClient.post<ChurchService>("/services/", data);
  return response.data;
}

export async function updateService(
  id: string,
  data: ServiceFormData
): Promise<ChurchService> {
  const response = await apiClient.patch<ChurchService>(
    `/services/${id}/`,
    data
  );

  return response.data;
}

export async function openService(id: string) {
  const response = await apiClient.post(`/services/${id}/open/`);
  return response.data;
}

export async function closeService(id: string) {
  const response = await apiClient.post(`/services/${id}/close/`);
  return response.data;
}

export async function cancelService(id: string) {
  const response = await apiClient.post(`/services/${id}/cancel/`);
  return response.data;
}

export async function generateServiceQR(
  id: string
): Promise<GeneratedQRCode> {
  const response = await apiClient.post<GeneratedQRCode>(
    `/services/${id}/generate_qr/`
  );

  return response.data;
}

export async function revokeServiceQR(id: string) {
  const response = await apiClient.post(`/services/${id}/revoke_qr/`);
  return response.data;
}
