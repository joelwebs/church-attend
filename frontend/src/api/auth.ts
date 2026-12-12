
import apiClient from "./client";
import type { LoginCredentials, StaffUser } from "../types/auth";

// Obtain Django's CSRF cookie
export const getCsrfToken = async (): Promise<void> => {
  await apiClient.get("/auth/csrf/");
};

// Staff login
export const loginStaff = async (
  credentials: LoginCredentials
): Promise<StaffUser> => {
  // Get CSRF cookie before submitting login credentials
  await getCsrfToken();

  const response = await apiClient.post(
    "/auth/login/",
    credentials
  );

  return response.data;
};

// Get currently authenticated staff member
export const getCurrentStaff = async (): Promise<StaffUser> => {
  const response = await apiClient.get("/auth/me/");
  return response.data;
};

// Staff logout
export const logoutStaff = async (): Promise<void> => {
  await apiClient.post("/auth/logout/");
};
