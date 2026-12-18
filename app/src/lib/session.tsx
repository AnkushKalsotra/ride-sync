import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import { ApiError, createUser, getMe, setApiToken, type User } from './api';

// Who is using this phone. The rider enters a name once; the server returns a
// token, which is kept in the phone's secure storage (Keychain on iPhone).

type Session = {
  user: User | null;
  token: string | null;
  loading: boolean; // reading saved session at startup
  signIn: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const STORE_KEY = 'ridesync.session';
const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  function apply(next: { user: User; token: string } | null) {
    setApiToken(next?.token ?? null);
    setUser(next?.user ?? null);
    setToken(next?.token ?? null);
  }

  // At startup: load the saved session. If the server no longer knows the token
  // (for example the database was reset), forget it so the rider signs in again.
  useEffect(() => {
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(STORE_KEY);
        if (!saved) return;
        const parsed = JSON.parse(saved) as { user: User; token: string };
        apply(parsed);
        try {
          const fresh = await getMe();
          apply({ user: fresh, token: parsed.token });
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) {
            await SecureStore.deleteItemAsync(STORE_KEY);
            apply(null);
          }
          // Server unreachable: keep the saved session and try again later.
        }
      } catch {
        apply(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function signIn(name: string) {
    const next = await createUser(name.trim());
    await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(next));
    apply(next);
  }

  async function signOut() {
    await SecureStore.deleteItemAsync(STORE_KEY);
    apply(null);
  }

  return (
    <SessionContext.Provider value={{ user, token, loading, signIn, signOut }}>{children}</SessionContext.Provider>
  );
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}
