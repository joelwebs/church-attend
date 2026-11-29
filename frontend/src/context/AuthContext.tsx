
import {
  useEffect,
  useState,
  type ReactNode,
} from "react";

import type {
  AuthContextType,
  StaffUser,
  LoginCredentials,
} from "../types/auth";

import {
  loginStaff,
  getCurrentStaff,
  logoutStaff,
} from "../api/auth";

import { AuthContext } from "./auth-context";

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    getCurrentStaff()
      .then((staff) => {
        if (mounted) setUser(staff);
      })
      .catch(() => {
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const login = async (credentials: LoginCredentials) => {
    setIsLoading(true);

    try {
      const staff = await loginStaff(credentials);
      setUser(staff);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      await logoutStaff();
    } finally {
      setUser(null);
    }
  };

  const value: AuthContextType = {
    user,
    isAuthenticated: user !== null,
    isLoading,
    login,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
