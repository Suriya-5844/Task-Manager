import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, supabase } from '../lib/supabase';

interface AuthValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  recovery: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
}

const AuthContext = createContext<AuthValue | undefined>(undefined);

function authError(message: string): string {
  if (message.toLowerCase().includes('invalid login credentials')) return 'Email or password is incorrect.';
  if (message.toLowerCase().includes('user already registered')) return 'An account with this email already exists.';
  if (message.toLowerCase().includes('password')) return 'Password must be at least 8 characters and include a number.';
  return message;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovery, setRecovery] = useState(() => sessionStorage.getItem('taskflow-recovery') === 'true');

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.error('Unable to restore the saved session:', error.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, current) => {
      setSession(current);
      if (event === 'PASSWORD_RECOVERY') {
        sessionStorage.setItem('taskflow-recovery', 'true');
        setRecovery(true);
      } else if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
        sessionStorage.removeItem('taskflow-recovery');
        setRecovery(false);
      }
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  const value = useMemo<AuthValue>(() => ({
    user: session?.user ?? null,
    session,
    loading,
    recovery,
    async signIn(email, password) {
      const { error } = await getSupabaseClient().auth.signInWithPassword({ email, password });
      if (error) throw new Error(authError(error.message));
      sessionStorage.removeItem('taskflow-recovery');
      setRecovery(false);
    },
    async signUp(name, email, password) {
      if (password.length < 8 || !/\d/.test(password)) throw new Error('Use at least 8 characters and include a number in your password.');
      const { data, error } = await getSupabaseClient().auth.signUp({
        email,
        password,
        options: { data: { display_name: name.trim() }, emailRedirectTo: window.location.origin },
      });
      if (error) throw new Error(authError(error.message));
      if (!data.session) throw new Error('Check your email for a confirmation link, then sign in.');
    },
    async signOut() {
      const { error } = await getSupabaseClient().auth.signOut();
      if (error) throw new Error(error.message);
    },
    async resetPassword(email) {
      const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/login` });
      if (error) throw new Error(error.message);
    },
    async updatePassword(password) {
      if (password.length < 8 || !/\d/.test(password)) throw new Error('Use at least 8 characters and include a number in your password.');
      const { error } = await getSupabaseClient().auth.updateUser({ password });
      if (error) throw new Error(authError(error.message));
      sessionStorage.removeItem('taskflow-recovery');
      setRecovery(false);
    },
  }), [session, loading, recovery]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
