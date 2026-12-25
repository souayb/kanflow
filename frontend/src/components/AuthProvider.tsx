/**
 * AuthProvider — initialises Keycloak, handles redirect-login, refreshes tokens.
 * Renders a branded loading screen while KC bootstraps.
 * Exposes `useAuth()` so any component can call `logout()` or read `kcUser`.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Kanban } from 'lucide-react';
import keycloak from '../lib/keycloak';
import { clearCalendarSession } from '../lib/calendarSources';
import { setTokenGetter } from '../lib/api';
import { MOCK_USERS } from '../constants';
import type { User } from '../types';

// ── Auth context ──────────────────────────────────────────────────────────

interface AuthContextValue {
  authenticated: boolean;
  kcUser: User | null;
  logout: () => void;
  manageAccount: () => void;
  updatePassword: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  authenticated: false,
  kcUser: null,
  logout: () => {},
  manageAccount: () => {},
  updatePassword: () => {},
});

export function calendarOwner() {
  return JSON.stringify([keycloak.tokenParsed?.iss, keycloak.subject]);
}

async function endSession() {
  try {
    await clearCalendarSession(calendarOwner());
  } finally {
    await keycloak.logout({ redirectUri: window.location.origin });
  }
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Map Keycloak login to Postgres seed UUIDs when emails match `constants.ts` / demo migration. */
function stableUserIdForEmail(email: string | undefined, fallbackSub: string): string {
  if (!email?.trim()) return fallbackSub;
  const e = email.trim().toLowerCase();
  const row = MOCK_USERS.find((u) => u.email.toLowerCase() === e);
  return row?.id ?? fallbackSub;
}

function kcUserFromToken(): User | null {
  const p = keycloak.tokenParsed as Record<string, any> | undefined;
  if (!p) return null;
  const roles: string[] = p['realm_access']?.roles ?? [];
  const sub = (p['sub'] as string) ?? 'kc-user';
  const email = (p['email'] as string) ?? '';
  return {
    id: stableUserIdForEmail(email, sub),
    name: (p['name'] as string) ?? (p['preferred_username'] as string) ?? 'User',
    email,
    role: roles.includes('admin') ? 'Admin' : 'Member',
  };
}

// ── Loading screen ────────────────────────────────────────────────────────

function LoadingScreen({ message }: { message: string }) {
  return (
    <div className="flex h-screen items-center justify-center bg-kf-soft-gray">
      <div className="text-center">
        <div className="w-14 h-14 rounded-[16px] bg-kf-meta-blue flex items-center justify-center mx-auto mb-5 animate-pulse shadow-lg">
          <Kanban className="w-7 h-7 text-kf-white" strokeWidth={2} />
        </div>
        <p className="text-kf-slate text-sm font-medium">{message}</p>
      </div>
    </div>
  );
}

// ── Provider ──────────────────────────────────────────────────────────────

// StrictMode replays effects, but the Keycloak singleton can only initialize once.
let initialization: Promise<boolean> | undefined;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [kcUser, setKcUser] = useState<User | null>(null);
  const refreshIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Register token getter so api.ts can attach Bearer headers
    setTokenGetter(() => keycloak.token);

    let active = true;
    initialization ??= keycloak.init({
      onLoad: 'login-required',
      checkLoginIframe: false,
      pkceMethod: 'S256',
    });
    initialization
      .then((authenticated) => {
        if (!active) return;
        if (authenticated) {
          setKcUser(kcUserFromToken());

          // Refresh token 60 s before it expires, every 30 s
          refreshIntervalRef.current = setInterval(() => {
            keycloak
              .updateToken(60)
              .then((refreshed) => {
                if (refreshed) setKcUser(kcUserFromToken());
              })
              .catch(endSession);
          }, 30_000);
        }
        setStatus('ok');
      })
      .catch(() => { if (active) setStatus('error'); });

    return () => {
      active = false;
      if (refreshIntervalRef.current) clearInterval(refreshIntervalRef.current);
    };
  }, []);

  const logout = endSession;
  const manageAccount = () => {
    void keycloak.accountManagement();
  };
  const updatePassword = () => {
    void keycloak.login({ action: 'UPDATE_PASSWORD' });
  };

  if (status === 'loading') {
    return <LoadingScreen message="Connecting to Keycloak…" />;
  }
  if (status === 'error') {
    return <LoadingScreen message="Could not reach the identity provider. Check your Keycloak configuration." />;
  }

  return (
    <AuthContext.Provider
      value={{ authenticated: !!kcUser, kcUser, logout, manageAccount, updatePassword }}
    >
      {children}
    </AuthContext.Provider>
  );
}
