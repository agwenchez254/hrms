import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';

export interface Me { id: number; email: string; fullName: string; role: string; employeeId: number | null; permissions: string[] }
interface AuthCtx { me: Me | null; loading: boolean; login(email: string, password: string): Promise<void>; logout(): void; can(...p: string[]): boolean }
const Ctx = createContext<AuthCtx>(null as never);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!getToken());
  useEffect(() => { if (getToken()) api.get<Me>('/auth/me').then(setMe).catch(() => setToken(null)).finally(() => setLoading(false)); }, []);
  const login = async (email: string, password: string) => {
    const r = await api.post<{ token: string }>('/auth/login', { email, password });
    setToken(r.token);
    setMe(await api.get<Me>('/auth/me'));
  };
  const logout = () => { setToken(null); setMe(null); };
  const can = (...p: string[]) => !!me && p.some((x) => me.permissions.includes(x));
  return <Ctx.Provider value={{ me, loading, login, logout, can }}>{children}</Ctx.Provider>;
}
