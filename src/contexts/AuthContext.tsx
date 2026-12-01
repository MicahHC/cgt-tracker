import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

// Email domains that can create their own account (mirrors cgt_allowed_domains).
export const ALLOWED_DOMAINS = ['precisionformedicine.com', 'supremeopti.com'];
import type { CgtUser, UserRole } from '../types/database';

interface AuthContextType {
  user: User | null;
  profile: CgtUser | null;
  role: UserRole;
  loading: boolean;
  // True after the user follows a password-reset or invite link: the app asks
  // them to choose a password before anything else.
  needsPassword: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, name: string) => Promise<{ error: Error | null }>;
  sendPasswordReset: (email: string) => Promise<{ error: Error | null }>;
  setPassword: (password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Invite and reset links arrive with type=invite or type=recovery in the URL hash.
const arrivedFromLink = () => /type=(recovery|invite)/.test(window.location.hash);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CgtUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsPassword, setNeedsPassword] = useState(arrivedFromLink);

  const loadProfile = useCallback(async (u: User | null) => {
    if (!u) { setProfile(null); return; }
    const { data } = await supabase.from('cgt_users').select('*').eq('id', u.id).maybeSingle();
    setProfile((data as CgtUser | null) ?? null);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setUser(data.session?.user ?? null);
      await loadProfile(data.session?.user ?? null);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setNeedsPassword(true);
      setUser(session?.user ?? null);
      // Profile loads outside the auth callback, as Supabase recommends.
      setTimeout(() => { loadProfile(session?.user ?? null); }, 0);
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const value: AuthContextType = {
    user,
    profile,
    role: (profile?.role ?? 'viewer') as UserRole,
    loading,
    needsPassword,
    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      return { error: error ? new Error(error.message === 'Invalid login credentials' ? 'Email or password is incorrect' : error.message) : null };
    },
    // Self sign-up is open to approved email domains; the database refuses
    // any other address. A confirmation email completes the account.
    signUp: async (email, password, name) => {
      const address = email.trim().toLowerCase();
      if (!ALLOWED_DOMAINS.some((d) => address.endsWith(`@${d}`))) {
        return { error: new Error('Use your Precision for Medicine or Supreme email address') };
      }
      const { error } = await supabase.auth.signUp({ email: address, password, options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin } });
      if (!error) return { error: null };
      return { error: new Error(/database error|approved organization/i.test(error.message) ? 'Use your Precision for Medicine or Supreme email address' : /already registered/i.test(error.message) ? 'An account with this email exists. Sign in or reset your password.' : error.message) };
    },
    sendPasswordReset: async (email) => {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
      return { error: error ? new Error(error.message) : null };
    },
    setPassword: async (password) => {
      const { error } = await supabase.auth.updateUser({ password });
      if (!error) {
        setNeedsPassword(false);
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
      }
      return { error: error ? new Error(error.message) : null };
    },
    signOut: async () => { await supabase.auth.signOut(); setProfile(null); },
    refreshProfile: async () => { await loadProfile(user); },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
