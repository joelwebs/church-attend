
import apiClient from "./client";
import type { LoginCredentials, StaffUser } from "../types/auth";

// Read a cookie from the browser.
const readCookie = (name: string): string | undefined => {
  const cookie = document.cookie
    .split("; ")
    .find((item) => item.startsWith(`${name}=`));

  return cookie
    ? decodeURIComponent(cookie.substring(name.length + 1))
    : undefined;
};

// Ask Django to issue the CSRF cookie.
export const getCsrfToken = async (): Promise<string> => {
  await apiClient.get("/auth/csrf/", {
    headers: {
      "Cache-Control": "no-cache",
    },
  });

  const token = readCookie("csrftoken");

  if (!token) {
    throw new Error(
      "CSRF cookie was not received. Check the Django CSRF endpoint and cookie settings."
    );
  }

  return token;
};

// Staff login.
export const loginStaff = async (
  credentials: LoginCredentials
): Promise<StaffUser> => {
  const csrfToken = await getCsrfToken();

  const response = await apiClient.post(
    "/auth/login/",
    credentials,
    {
      headers: {
        "X-CSRFToken": csrfToken,
      },
    }
  );

  return response.data;
};

// Get the currently authenticated staff member.
export const getCurrentStaff = async (): Promise<StaffUser> => {
  const response = await apiClient.get("/auth/me/");
  return response.data;
};

// Staff logout.
export const logoutStaff = async (): Promise<void> => {
  const csrfToken = await getCsrfToken();

  await apiClient.post(
    "/auth/logout/",
    {},
    {
      headers: {
        "X-CSRFToken": csrfToken,
      },
    }
  );
};
