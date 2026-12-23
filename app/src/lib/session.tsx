import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { ApiError, createUser, endSession, finishGoogle, getMe, renameMe, setApiToken, startGoogle, type User } from './api';
import { appLink } from './links';

// Who is using this phone: signed in with Google, or a guest with just a name.
// The server's token is kept in the phone's secure storage (Keychain on iPhone).

type Session = {
  user: User | null;
  token: string | null;
  loading: boolean; // reading saved session at startup
  isGuest: boolean;
  signInAsGuest: (name: string) => Promise<void>;
  signInWithGoogle: () => Promise<User | null>; // null: closed the Google page
  finishGoogleSignIn: (url: string) => Promise<User>; // for the /auth screen
  rename: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
};

type Saved = { user: User; token: string };

const STORE_KEY = 'ridesync.session';
const VERIFIER_KEY = 'ridesync.google-verifier';
const SessionContext = createContext<Session | null>(null);

// The way back from Google can arrive twice on Android (browser result and app link).
// The code works once, so both share one request.
const finishing = new Map<string, Promise<Saved>>();

async function redeem(url: string): Promise<Saved> {
  const query = new URLSearchParams(url.split('?')[1] ?? '');
  const code = query.get('code');
  if (!code) throw new Error("Google sign-in didn't finish. Please try again.");
  let result = finishing.get(code);
  if (!result) {
    result = (async () => {
      const verifier = await SecureStore.getItemAsync(VERIFIER_KEY);
      if (!verifier) throw new Error('This sign-in has expired. Please try again.');
      const next = await finishGoogle(code, verifier);
      await SecureStore.deleteItemAsync(VERIFIER_KEY);
      return next;
    })();
    finishing.set(code, result);
  }
  return result;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [loading, setLoading] = useState(true);

  const apply = useCallback((next: Saved | null) => {
    setApiToken(next?.token ?? null);
    setSaved(next);
  }, []);

  const store = useCallback(
    async (next: Saved | null) => {
      if (next) await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(next));
      else await SecureStore.deleteItemAsync(STORE_KEY);
      apply(next);
    },
    [apply],
  );

  // At startup: show the saved session at once, then check it with the server in the
  // background. If the server no longer knows the token, sign in again.
  useEffect(() => {
    (async () => {
      let found: Saved | null = null;
      try {
        found = JSON.parse((await SecureStore.getItemAsync(STORE_KEY)) ?? 'null');
      } catch {
        // Unreadable: treat as signed out.
      }
      apply(found);
      setLoading(false);
      if (!found) return;
      const { token } = found;
      try {
        const user = await getMe();
        setSaved((now) => (now?.token === token ? { user, token } : now));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) await store(null);
        // Server unreachable: keep the saved session.
      }
    })();
  }, [apply, store]);

  const value = useMemo<Session>(() => {
    const finishGoogleSignIn = async (url: string) => {
      const next = await redeem(url);
      await store(next);
      return next.user;
    };
    return {
      user: saved?.user ?? null,
      token: saved?.token ?? null,
      loading,
      isGuest: !!saved && !saved.user.email,
      finishGoogleSignIn,
      signInAsGuest: async (name) => store(await createUser(name.trim())),
      signInWithGoogle: async () => {
        const bytes = await Crypto.getRandomBytesAsync(32);
        const verifier = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
        await SecureStore.setItemAsync(VERIFIER_KEY, verifier);
        const redirect = appLink('auth');
        const { url } = await startGoogle(redirect, challenge);
        const result = await WebBrowser.openAuthSessionAsync(url, redirect);
        if (result.type !== 'success' || result.url.includes('error=cancelled')) return null;
        return finishGoogleSignIn(result.url);
      },
      rename: async (name) => {
        const user = await renameMe(name.trim());
        if (saved) await store({ ...saved, user });
      },
      signOut: async () => {
        await endSession().catch(() => {}); // offline: still sign out on this phone
        await store(null);
      },
    };
  }, [saved, loading, store]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside <SessionProvider>');
  return session;
}
