'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { trpc } from '../trpc/client';

interface User {
  id: string;
  name: string;
  email: string;
  organizationId: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (data: { name: string; email: string; password: string; organizationName: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const loginMutation = trpc.auth.login.useMutation();
  const signupMutation = trpc.auth.signup.useMutation();
  const logoutMutation = trpc.auth.logout.useMutation();
  const { data: meData } = trpc.auth.me.useQuery(undefined, {
    enabled: !!accessToken,
    retry: false,
  });

  // Load token from localStorage on mount (client-side only)
  useEffect(() => {
    const storedToken = localStorage.getItem('accessToken');
    if (storedToken) {
      setAccessToken(storedToken);
    }
    setIsLoading(false);
  }, []);

  // Update user when meData changes
  useEffect(() => {
    if (meData) {
      setUser({
        id: meData.id,
        name: meData.name,
        email: meData.email,
        organizationId: meData.organizationId,
        role: meData.role,
      });
    }
  }, [meData]);

  const login = async (email: string, password: string) => {
    const result = await loginMutation.mutateAsync({ email, password });
    
    // Store tokens securely (accessToken in memory/localStorage, refreshToken in httpOnly cookie on production)
    setAccessToken(result.accessToken);
    localStorage.setItem('accessToken', result.accessToken);
    localStorage.setItem('refreshToken', result.refreshToken);
    
    setUser({
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      organizationId: result.user.organizationId,
      role: result.user.role,
    });
  };

  const signup = async (data: { name: string; email: string; password: string; organizationName: string }) => {
    const result = await signupMutation.mutateAsync(data);
    
    // Auto-login after signup with returned tokens
    if (result.accessToken && result.refreshToken) {
      setAccessToken(result.accessToken);
      localStorage.setItem('accessToken', result.accessToken);
      localStorage.setItem('refreshToken', result.refreshToken);
    }
    
    setUser({
      id: result.user.id,
      name: result.user.name,
      email: result.user.email,
      organizationId: result.user.organizationId,
      role: result.user.role,
    });
  };

  const logout = async () => {
    const refreshToken = localStorage.getItem('refreshToken');
    if (refreshToken) {
      await logoutMutation.mutateAsync({ refreshToken });
    }
    
    // Clear all auth data
    setAccessToken(null);
    setUser(null);
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
