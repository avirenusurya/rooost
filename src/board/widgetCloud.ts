import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase, SUPABASE_KEY, SUPABASE_URL } from './cloud';
import type { WidgetAction, WidgetSummary } from './widget';

/** The database hasn't had supabase/widget.sql run on it yet. */
export class WidgetsNotSetUp extends Error {}

export type WidgetLink = { id: string; name: string; canWrite: boolean; createdAt: string; lastUsedAt: string | null };

function failed(error: { code?: string; message?: string } | null): never {
  // Missing table or function: Postgres 42P01 / 42883, or PostgREST's schema cache codes.
  if (error && ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code ?? '')) throw new WidgetsNotSetUp();
  throw new Error(error?.message ?? 'Widget request failed');
}

/** 32 random bytes, URL-safe. Shown once; only its hash is stored. */
export function makeToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The token sits after #, so it never reaches a server log or a Referer header. */
export function widgetUrl(token: string): string {
  return `${window.location.origin}/?widget#t=${token}`;
}

export async function listLinks(): Promise<WidgetLink[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('widget_links')
    .select('id, name, can_write, created_at, last_used_at')
    .is('revoked_at', null)
    .order('created_at');
  if (error) failed(error);
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    canWrite: row.can_write,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
}

export async function createLink(name: string, canWrite: boolean): Promise<string> {
  const supabase = await getSupabase();
  const token = makeToken();
  const { error } = await supabase
    .from('widget_links')
    .insert({ name: name.trim().slice(0, 60) || 'Widget', can_write: canWrite, token_hash: await hashToken(token) });
  if (error) failed(error);
  return token;
}

export async function updateLink(id: string, patch: { canWrite?: boolean; revoked?: boolean }) {
  const supabase = await getSupabase();
  const { error } = await supabase
    .from('widget_links')
    .update({
      ...(patch.canWrite === undefined ? {} : { can_write: patch.canWrite }),
      ...(patch.revoked ? { revoked_at: new Date().toISOString() } : {}),
    })
    .eq('id', id);
  if (error) failed(error);
}

export async function pushSummary(userId: string, summary: WidgetSummary) {
  const supabase = await getSupabase();
  const { error } = await supabase
    .from('widget_summaries')
    .upsert({ user_id: userId, summary, updated_at: new Date().toISOString() });
  if (error) failed(error);
}

/**
 * Takes waiting requests out of the inbox. Deleting and reading in one step means two
 * open tabs can't both apply the same request.
 */
export async function claimInbox(): Promise<unknown[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('widget_inbox').select('id').order('created_at').limit(100);
  if (error) failed(error);
  const ids = (data ?? []).map((row) => row.id as string);
  if (ids.length === 0) return [];
  const claimed = await supabase.from('widget_inbox').delete().in('id', ids).select('action, created_at');
  if (claimed.error) failed(claimed.error);
  return (claimed.data ?? [])
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((row) => row.action);
}

// The widget page never signs in: it only ever uses its link.
let widgetClient: Promise<SupabaseClient> | null = null;
function getWidgetClient() {
  widgetClient ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
  );
  return widgetClient;
}

export type Feed = {
  name: string;
  canWrite: boolean;
  summary: WidgetSummary | null;
  updatedAt: string | null;
  pending: WidgetAction[];
};

export async function fetchFeed(token: string): Promise<Feed | 'bad-link'> {
  const supabase = await getWidgetClient();
  const { data, error } = await supabase.rpc('widget_feed', { p_token: token });
  if (error) failed(error);
  if (data?.error) return 'bad-link';
  return data as Feed;
}

export async function submitAction(token: string, action: WidgetAction): Promise<'ok' | string> {
  const supabase = await getWidgetClient();
  const { data, error } = await supabase.rpc('widget_submit', { p_token: token, p_action: action });
  if (error) failed(error);
  return data?.ok ? 'ok' : String(data?.error ?? 'failed');
}
