import apiClient from "./client";

export interface ChurchConfiguration {
  id: number;
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  check_in_radius_meters: number;
  max_gps_accuracy_meters: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export const getChurchConfiguration = async () => {
  const response = await apiClient.get<ChurchConfiguration[]>(
    "/church/"
  );
  return response.data[0] ?? null;
};

export const updateChurchConfiguration = async (
  id: number,
  data: Partial<ChurchConfiguration>
) => {
  const response = await apiClient.patch<ChurchConfiguration>(
    `/church/${id}/`,
    data
  );
  return response.data;
};
