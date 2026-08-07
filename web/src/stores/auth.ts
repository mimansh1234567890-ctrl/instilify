import { create } from "zustand";
import { persist } from "zustand/middleware";
import api from "@/lib/api";

interface User {
  id: string;
  email: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  role: "CREATOR" | "BRAND" | "AGENCY" | "ADMIN" | "SUPER_ADMIN";
  verified: boolean;
  onboarded: boolean;
  orgId: string | null;
  creatorProfile?: any;
  brandProfile?: any;
}

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  login: (email: string, password: string) => Promise<void>;
  register: (data: { name: string; email: string; password: string; role: string }) => Promise<void>;
  logout: () => void;
  fetchUser: () => Promise<void>;
  setUser: (user: User | null) => void;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,

      login: async (email, password) => {
        set({ isLoading: true, error: null });
        try {
          const { accessToken, refreshToken } = await api.auth.login({ email, password });
          api.setTokens(accessToken, refreshToken);
          const user = await api.users.me();
          set({ user, isAuthenticated: true, isLoading: false });
        } catch (err: any) {
          set({ error: err.message || "Login failed", isLoading: false });
          throw err;
        }
      },

      register: async (data) => {
        set({ isLoading: true, error: null });
        try {
          const { accessToken, refreshToken } = await api.auth.register(data);
          api.setTokens(accessToken, refreshToken);
          const user = await api.users.me();
          set({ user, isAuthenticated: true, isLoading: false });
        } catch (err: any) {
          set({ error: err.message || "Registration failed", isLoading: false });
          throw err;
        }
      },

      logout: () => {
        api.clearTokens();
        set({ user: null, isAuthenticated: false });
      },

      fetchUser: async () => {
        try {
          const user = await api.users.me();
          set({ user, isAuthenticated: true });
        } catch {
          set({ user: null, isAuthenticated: false });
        }
      },

      setUser: (user) => set({ user, isAuthenticated: !!user }),
      clearError: () => set({ error: null }),
    }),
    {
      name: "instilify-auth",
      partialize: (state) => ({
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
