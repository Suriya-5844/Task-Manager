import { getSupabaseClient } from '../lib/supabase';

const apiBase = import.meta.env.DEV ? 'http://localhost:3000/api' : '/api';

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  if (!session) throw new Error('Your session has expired. Please sign in again.');
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      ...init.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `Request failed (${response.status}).`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
