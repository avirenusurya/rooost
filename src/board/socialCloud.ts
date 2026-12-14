import { getSupabase } from './cloud';
import { uid } from './types';
import type { SharedMetric, WeekStats } from './social';

/** The database hasn't had supabase/social.sql run on it yet. */
export class CirclesNotSetUp extends Error {}

export type MyProfile = { userId: string; name: string; emoji: string; code: string; shareStats: boolean };
export type Person = { userId: string; name: string; emoji: string };
export type Member = Person & { joinedAt: string };
export type Circle = { id: string; name: string; ownerId: string; members: Member[]; pendingInvites: number };
export type Invite = { id: string; circleId: string; circleName: string; from: Person | null };
export type Message = { id: string; circleId: string; userId: string; body: string; pinned: boolean; createdAt: string };
export type SharedGoal = {
  id: string;
  circleId: string;
  title: string;
  metric: SharedMetric;
  target: number;
  year: number;
  createdBy: string;
  progress: { userId: string; value: number }[];
};
export type MemberStats = WeekStats & { userId: string };

type DbError = { code?: string; message?: string } | null;

function failed(error: DbError): never {
  // Missing table or function: Postgres 42P01 / 42883, or PostgREST's schema cache codes.
  if (error && ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code ?? '')) throw new CirclesNotSetUp();
  // Our own refusals (P0001) carry a message written for people; anything else gets a plain one.
  throw new Error(error?.code === 'P0001' && error.message ? error.message : 'Couldn’t reach your circles. Try again.');
}

const person = (row: { user_id: string; name: string; emoji: string }): Person => ({
  userId: row.user_id,
  name: row.name || 'Someone',
  emoji: row.emoji || '🌱',
});

const message = (row: Record<string, unknown>): Message => ({
  id: String(row.id),
  circleId: String(row.circle_id),
  userId: String(row.user_id),
  body: String(row.body ?? ''),
  pinned: Boolean(row.pinned),
  createdAt: String(row.created_at),
});

/** Makes your circle profile the first time, with a friend code. Later calls just read it. */
export async function ensureProfile(name: string, emoji: string): Promise<MyProfile> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('ensure_profile', { p_name: name, p_emoji: emoji }).single<{
    user_id: string;
    name: string;
    emoji: string;
    code: string;
    share_stats: boolean;
  }>();
  if (error || !data) failed(error);
  return { userId: data.user_id, name: data.name, emoji: data.emoji, code: data.code, shareStats: data.share_stats };
}

export async function updateProfile(userId: string, patch: { name?: string; emoji?: string; shareStats?: boolean }) {
  const supabase = await getSupabase();
  const row: Record<string, unknown> = {};
  if (patch.name !== undefined) row.name = patch.name.slice(0, 60);
  if (patch.emoji !== undefined) row.emoji = patch.emoji.slice(0, 16) || '🌱';
  if (patch.shareStats !== undefined) row.share_stats = patch.shareStats;
  const { error } = await supabase.from('profiles').update(row).eq('user_id', userId);
  if (error) failed(error);
}

async function profilesOf(ids: string[]): Promise<Map<string, Person>> {
  if (ids.length === 0) return new Map();
  const supabase = await getSupabase();
  const { data, error } = await supabase.from('profiles').select('user_id, name, emoji').in('user_id', ids);
  if (error) failed(error);
  return new Map((data ?? []).map((row) => [row.user_id, person(row)]));
}

export async function loadCircles(userId: string): Promise<{ circles: Circle[]; invites: Invite[] }> {
  const supabase = await getSupabase();
  const [circleResult, inviteResult] = await Promise.all([
    supabase.from('circles').select('id, name, owner_id, created_at, circle_members(user_id, joined_at)').order('created_at'),
    supabase.from('circle_invites').select('id, circle_id, invitee_id, invited_by'),
  ]);
  if (circleResult.error) failed(circleResult.error);
  if (inviteResult.error) failed(inviteResult.error);
  const rows = circleResult.data ?? [];
  const inviteRows = inviteResult.data ?? [];
  const people = await profilesOf([
    ...new Set([
      ...rows.flatMap((row) => row.circle_members.map((member) => member.user_id)),
      ...inviteRows.map((row) => row.invited_by),
    ]),
  ]);
  const mine = inviteRows.filter((row) => row.invitee_id === userId);
  return {
    // A circle you're only invited to is visible to you, but it isn't yours until you accept.
    circles: rows
      .filter((row) => row.circle_members.some((member) => member.user_id === userId))
      .map((row) => ({
        id: row.id,
        name: row.name,
        ownerId: row.owner_id,
        members: row.circle_members
          .map((member) => ({
            ...(people.get(member.user_id) ?? { userId: member.user_id, name: 'Someone', emoji: '🌱' }),
            joinedAt: member.joined_at,
          }))
          .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)),
        pendingInvites: inviteRows.filter((invite) => invite.circle_id === row.id && invite.invitee_id !== userId).length,
      })),
    invites: mine.map((row) => ({
      id: row.id,
      circleId: row.circle_id,
      circleName: rows.find((circle) => circle.id === row.circle_id)?.name ?? 'A circle',
      from: people.get(row.invited_by) ?? null,
    })),
  };
}

export async function createCircle(name: string): Promise<string> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('create_circle', { p_name: name.trim() });
  if (error) failed(error);
  return data as string;
}

export async function renameCircle(id: string, name: string) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('circles').update({ name: name.trim().slice(0, 60) }).eq('id', id);
  if (error) failed(error);
}

/** 'sent' even for a code that doesn't exist, so codes can't be found by guessing. */
export async function inviteByCode(circleId: string, code: string): Promise<'sent' | 'full' | 'slow-down' | 'not-member'> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('invite_by_code', { p_circle: circleId, p_code: code });
  if (error) failed(error);
  return data as 'sent' | 'full' | 'slow-down' | 'not-member';
}

export async function acceptInvite(id: string): Promise<'joined' | 'gone' | 'full' | 'too-many'> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('accept_invite', { p_invite: id });
  if (error) failed(error);
  return data as 'joined' | 'gone' | 'full' | 'too-many';
}

export async function declineInvite(id: string) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('circle_invites').delete().eq('id', id);
  if (error) failed(error);
}

/** Leave yourself, or (as the owner) remove someone else. */
export async function leaveCircle(circleId: string, memberId?: string): Promise<string> {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc('leave_circle', { p_circle: circleId, p_member: memberId ?? null });
  if (error) failed(error);
  return data as string;
}

export const MESSAGES_SHOWN = 200;

export async function loadMessages(circleId: string): Promise<Message[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('messages')
    .select('id, circle_id, user_id, body, pinned, created_at')
    .eq('circle_id', circleId)
    .order('created_at', { ascending: false })
    .limit(MESSAGES_SHOWN);
  if (error) failed(error);
  return (data ?? []).map(message).reverse();
}

/** Pinned notes are kept separately, so an old note still shows after the chat moves on. */
export async function loadNotes(circleId: string): Promise<Message[]> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('messages')
    .select('id, circle_id, user_id, body, pinned, created_at')
    .eq('circle_id', circleId)
    .eq('pinned', true)
    .order('created_at', { ascending: false })
    .limit(MESSAGES_SHOWN);
  if (error) failed(error);
  return (data ?? []).map(message);
}

export async function sendMessage(circleId: string, body: string): Promise<Message> {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('messages')
    .insert({ circle_id: circleId, body })
    .select('id, circle_id, user_id, body, pinned, created_at')
    .single();
  if (error || !data) failed(error);
  return message(data);
}

export async function setPinned(id: string, pinned: boolean) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('messages').update({ pinned }).eq('id', id);
  if (error) failed(error);
}

export async function deleteMessage(id: string) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('messages').delete().eq('id', id);
  if (error) failed(error);
}

/**
 * Live chat. Realtime checks the same access rules, so a removed member stops getting
 * messages. Returns a function that stops listening.
 */
export async function watchMessages(
  circleId: string,
  onChange: (change: { type: 'upsert'; message: Message } | { type: 'delete'; id: string }) => void,
): Promise<() => void> {
  const supabase = await getSupabase();
  const channel = supabase
    // A fresh name each time: the old channel may still be closing when Chat and Notes swap.
    .channel(`circle-${circleId}-${uid()}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages', filter: `circle_id=eq.${circleId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          const id = (payload.old as { id?: string }).id;
          if (id) onChange({ type: 'delete', id });
        } else {
          onChange({ type: 'upsert', message: message(payload.new as Record<string, unknown>) });
        }
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function loadGoals(circleIds: string[]): Promise<SharedGoal[]> {
  if (circleIds.length === 0) return [];
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('shared_goals')
    .select('id, circle_id, title, metric, target, year, created_by, created_at, shared_progress(user_id, value)')
    .in('circle_id', circleIds)
    .order('created_at');
  if (error) failed(error);
  return (data ?? []).map((row) => ({
    id: row.id,
    circleId: row.circle_id,
    title: row.title,
    metric: row.metric as SharedMetric,
    target: Number(row.target),
    year: row.year,
    createdBy: row.created_by,
    progress: row.shared_progress.map((item) => ({ userId: item.user_id, value: Number(item.value) })),
  }));
}

export async function addGoal(goal: { circleId: string; title: string; metric: SharedMetric; target: number; year: number }) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('shared_goals').insert({
    circle_id: goal.circleId,
    title: goal.title.trim().slice(0, 60),
    metric: goal.metric,
    target: goal.target,
    year: goal.year,
  });
  if (error) failed(error);
}

export async function deleteGoal(id: string) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('shared_goals').delete().eq('id', id);
  if (error) failed(error);
}

export async function publishProgress(userId: string, values: { goalId: string; value: number }[]) {
  if (values.length === 0) return;
  const supabase = await getSupabase();
  const { error } = await supabase.from('shared_progress').upsert(
    values.map(({ goalId, value }) => ({ goal_id: goalId, user_id: userId, value, updated_at: new Date().toISOString() })),
    { onConflict: 'goal_id,user_id' },
  );
  if (error) failed(error);
}

export async function publishStats(userId: string, stats: WeekStats) {
  const supabase = await getSupabase();
  const { error } = await supabase.from('member_stats').upsert(
    {
      user_id: userId,
      week: stats.week,
      active_days: stats.activeDays,
      xp: stats.xp,
      streak: stats.streak,
      hours: stats.hours,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) failed(error);
}

/** Only people who share their stats come back (and you); the database decides. */
export async function loadStats(userIds: string[]): Promise<MemberStats[]> {
  if (userIds.length === 0) return [];
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from('member_stats')
    .select('user_id, week, active_days, xp, streak, hours')
    .in('user_id', userIds);
  if (error) failed(error);
  return (data ?? []).map((row) => ({
    userId: row.user_id,
    week: row.week,
    activeDays: row.active_days,
    xp: row.xp,
    streak: row.streak,
    hours: Number(row.hours),
  }));
}
