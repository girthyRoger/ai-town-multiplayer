// Playtest measurement (town-a4x.11): per CLI player, over a time window, the scores of what they
// were told (salience, town-a4x.5 and a4x.6) and how they played; and by town day, what they earned,
// sold, traded, stored and took, and when the town had bought all it wants (town-3fb.10,
// playtestDays.ts). Run by tools/playtest-report.
// Internal: only the host (with the admin key) can run it.

import { v } from 'convex/values';
import { internalQuery } from './_generated/server';
import type { Doc } from './_generated/dataModel';
import { dayCalled, loadChapter } from './aiTown/chapter';
import type { NetWorth } from './aiTown/worth';
import { characterDay, limitsReached, townDays } from './playtestDays';

const MIN = 60_000;
/** The same command and target this many times within REPEAT_WINDOW counts as a repeated action. */
const REPEATS = 3;
const REPEAT_WINDOW = 10 * MIN;
/** Inputs that are not the player's own choice. */
const NOT_CHOSEN = new Set(['touch', 'join', 'leave', 'setHunger', 'setSocial', 'setEnergy', 'startHealth', 'stopHealth', 'setHealth', 'setCondition', 'startMood', 'setMood', 'setStandard', 'addWork', 'setCoins', 'tellChapter', 'tellDebts', 'forgetCharacter', 'setStore', 'setClock', 'finishSendingMessage', 'startTyping']);

function quantiles(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { n: s.length, min: r(s[0]), p50: r(at(0.5)), p90: r(at(0.9)), max: r(s[s.length - 1]) };
}

/**
 * How long, of the stretches a character did nothing, it had no commitment open (town-w80.2), in
 * ms. `idle`: those stretches, as [from, to]. A commitment is open from when it was kept until it
 * was closed, or still.
 */
export function idleWithNoneOpen(idle: Array<[number, number]>, commitments: Array<{ keptAt: number; closedAt?: number }>) {
  let ms = 0;
  for (const [from, to] of idle) {
    const cuts = [from, to, ...commitments.flatMap((c) => [c.keptAt, c.closedAt ?? Infinity])]
      .filter((at) => at >= from && at <= to)
      .sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const mid = (cuts[i - 1] + cuts[i]) / 2;
      if (!commitments.some((c) => c.keptAt <= mid && mid < (c.closedAt ?? Infinity))) ms += cuts[i] - cuts[i - 1];
    }
  }
  return ms;
}

export const report = internalQuery({
  args: { from: v.optional(v.number()), to: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const to = args.to ?? Date.now();
    const from = args.from ?? to - 24 * 60 * MIN;
    const worldStatus = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .first();
    if (!worldStatus) return { from, to, days: [], players: [] };
    const worldId = worldStatus.worldId;

    // The window's events, newest first until before it.
    const events: Doc<'gameEvents'>[] = [];
    for await (const e of ctx.db.query('gameEvents').withIndex('worldId', (q) => q.eq('worldId', worldId)).order('desc')) {
      if (e.at < from) break;
      if (e.at <= to) events.push(e);
    }
    events.reverse();
    const inputs = await ctx.db
      .query('inputs')
      .withIndex('by_creation_time', (q) => q.gte('_creationTime', from).lte('_creationTime', to))
      .collect();
    const conversations = (
      await ctx.db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', worldId))
        .collect()
    ).filter((c) => c.ended >= from && c.ended <= to);

    // Coins, the stand, stores, the board, trades and what is taken from another, by town day (town-3fb.10).
    const days = townDays(events, from, to);
    // By the days of the chapter there is, as its players were told them.
    const chapter = loadChapter((await ctx.db.get(worldId))?.chapter);

    const characters = await ctx.db.query('characters').collect();
    const nameOf = (id: string | undefined) => characters.find((c) => c._id === id)?.name ?? 'someone unknown';
    const players = [];
    for (const character of characters) {
      const rows = await ctx.db
        .query('playerEvents')
        .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', character._id))
        .collect();
      const activity = await ctx.db
        .query('activityLog')
        .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', character._id).lte('at', to))
        .collect();
      if (!rows.length && !activity.length) continue;
      // Wakes (contract 0.4, town-a4x.9) and one-shot observes that gave up waiting.
      const wakeRows = await ctx.db
        .query('wakeLog')
        .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', character._id).eq('kind', 'wake').gte('at', from).lte('at', to))
        .collect();
      const timeouts = await ctx.db
        .query('wakeLog')
        .withIndex('player', (q) => q.eq('worldId', worldId).eq('player', character._id).eq('kind', 'timeout').gte('at', from).lte('at', to))
        .collect();
      const ids = new Set(rows.map((r) => r.playerId as string));

      // What they were told: scores by kind, for deliveries in the window.
      const delivered = rows.filter((r) => r.deliveredAt !== undefined && r.deliveredAt >= from && r.deliveredAt <= to);
      const kinds = new Map<string, { base: number[]; novelty: number[]; final: number[]; woke: number }>();
      for (const r of delivered) {
        const doc = await ctx.db.get(r.event);
        const kind = doc?.kind ?? '?';
        const k = kinds.get(kind) ?? { base: [], novelty: [], final: [], woke: 0 };
        if (r.score) k.base.push(r.score.base);
        if (r.novelty !== undefined) k.novelty.push(r.novelty);
        if (r.final !== undefined) k.final.push(r.final);
        if (r.woke) k.woke += 1;
        kinds.set(kind, k);
      }
      const scores = Object.fromEntries(
        [...kinds].map(([kind, k]) => [kind, { base: quantiles(k.base), novelty: quantiles(k.novelty), final: quantiles(k.final), woke: k.woke }]),
      );

      // Time per activity in the window (idle fraction: doing nothing), away left out.
      const time: Record<string, number> = {};
      // The stretches of doing nothing, for how long of them no commitment was open (town-w80.2).
      const idle: Array<[number, number]> = [];
      let current: string | null = null;
      let since = from;
      const spent = (until: number) => {
        time[current!] = (time[current!] ?? 0) + (until - since);
        if (current === 'nothing' && until > since) idle.push([since, until]);
      };
      for (const a of activity) {
        if (a.at > from && current) spent(a.at);
        current = a.activity;
        since = Math.max(from, a.at);
      }
      if (current) spent(to);
      // Commitments (town-w80.2): how many they opened and closed in the window. Counts only:
      // what a commitment says is its character's own, and is not read here.
      const pledged = (
        await ctx.db
          .query('playerMemories')
          .withIndex('player', (q) => q.eq('player', character._id))
          .collect()
      ).filter((m) => m.open !== undefined);
      const within = (at: number | undefined) => at !== undefined && at >= from && at <= to;
      // Plans (town-w80.8): commitments with steps, and those for a step of another's plan. Counts only, likewise.
      const plans = await ctx.db
        .query('plans')
        .withIndex('n', (q) => q.eq('player', character._id))
        .collect();
      const withSteps = plans.filter((p) => p.steps.length);
      const takenByOthers = (await Promise.all(withSteps.map((p) => ctx.db.query('plans').withIndex('takes', (q) => q.eq('takes.plan', p._id)).collect()))).flat();
      delete time.away;
      const present = Object.values(time).reduce((a, b) => a + b, 0);
      const minutes = Object.fromEntries(Object.entries(time).map(([k, ms]) => [k, Math.round(ms / MIN)]));

      // Their own commands: the longest gap between two, and repeats.
      const mine = inputs.filter((i) => ids.has(i.args?.playerId) && !NOT_CHOSEN.has(i.name));
      let longestGap = 0;
      for (let i = 1; i < mine.length; i++) longestGap = Math.max(longestGap, mine[i]._creationTime - mine[i - 1]._creationTime);
      const byTarget = new Map<string, number[]>();
      for (const i of mine) {
        const { playerId: _, because: __, label: ___, ...target } = i.args ?? {};
        const key = `${i.name} ${JSON.stringify(target)}`;
        byTarget.set(key, [...(byTarget.get(key) ?? []), i._creationTime]);
      }
      const repeated: string[] = [];
      for (const [key, times] of byTarget) {
        for (let i = REPEATS - 1; i < times.length; i++) {
          if (times[i] - times[i - REPEATS + 1] <= REPEAT_WINDOW) {
            repeated.push(key);
            break;
          }
        }
      }

      // Conversations and invites.
      const talks = conversations.filter((c) => c.participants.some((p) => ids.has(p)));
      const talked = talks.filter((c) => c.reached === 'talking');
      const partners = new Set<string>();
      for (const c of talked) for (const p of c.participants) if (!ids.has(p)) partners.add(p);
      const partnerNames = [];
      for (const p of partners) {
        const d = await ctx.db
          .query('playerDescriptions')
          .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', p))
          .first();
        partnerNames.push(d?.name ?? p);
      }
      const count = (pred: (e: Doc<'gameEvents'>) => boolean) => events.filter(pred).length;
      players.push({
        name: character.name,
        contract: character.contract ?? null,
        told: delivered.length,
        woke: delivered.filter((r) => r.woke).length,
        wakes: wakeRows.length,
        wakesPerHour: present ? Math.round((wakeRows.length / (present / (60 * MIN))) * 10) / 10 : null,
        heartbeatOnlyShare: wakeRows.length
          ? Math.round((wakeRows.filter((w) => w.reasons.length === 1 && w.reasons[0] === 'heartbeat').length / wakeRows.length) * 100) / 100
          : null,
        wakeReasons: wakeRows.reduce<Record<string, number>>((acc, w) => {
          for (const r of w.reasons) acc[r] = (acc[r] ?? 0) + 1;
          return acc;
        }, {}),
        wakeSize: quantiles(wakeRows.map((w) => w.size)),
        timeouts: timeouts.length,
        scores,
        minutes,
        idleFraction: present ? Math.round(((time.nothing ?? 0) / present) * 100) / 100 : null,
        commitments: {
          opened: pledged.filter((m) => within(m.keptAt)).length,
          closed: pledged.filter((m) => within(m.closedAt)).length,
          openAtEnd: pledged.filter((m) => m.keptAt <= to && (m.closedAt === undefined || m.closedAt > to)).length,
          idleNoneOpenMinutes: Math.round(idleWithNoneOpen(idle, pledged) / MIN),
        },
        plans: {
          opened: withSteps.filter((p) => within(p.openedAt)).length,
          stepsDone: withSteps.flatMap((p) => p.steps).filter((step) => within(step.doneAt)).length,
          // Steps of their plans that others took, and steps of others' plans that they took.
          stepsTakenByOthers: takenByOthers.filter((p) => within(p.openedAt)).length,
          stepsTaken: plans.filter((p) => p.takes && within(p.openedAt)).length,
          closed: withSteps.filter((p) => within(p.closedAt)).length,
        },
        longestGapMinutes: Math.round(longestGap / MIN),
        commands: mine.length,
        repeated,
        conversations: {
          talked: talked.length,
          turns: talked.reduce((n, c) => n + c.numMessages, 0),
          partners: partnerNames,
          invitesSent: count((e) => e.kind === 'invited' && ids.has(e.data.inviter)),
          invitesAccepted: count((e) => e.kind === 'accepted' && ids.has(e.data.inviter)),
          invitesDeclined: count((e) => e.kind === 'ended' && e.data.reason === 'declined' && ids.has(e.data.creator)),
        },
        needs: {
          faints: count((e) => e.kind === 'fainted' && ids.has(e.data.playerId)),
          hungry: count((e) => e.kind === 'hunger' && ids.has(e.data.playerId)),
          lonely: count((e) => e.kind === 'social' && ids.has(e.data.playerId)),
          // Rest (town-4rn): recorded only for CLIs that know these kinds.
          tired: count((e) => e.kind === 'energy' && ids.has(e.data.playerId)),
          deaths: count((e) => e.kind === 'death' && ids.has(e.data.playerId)),
          collapses: count((e) => e.kind === 'fellAsleep' && ids.has(e.data.playerId)),
        },
        days: days.map((d) => ({
          ...characterDay(d, character._id, nameOf),
          // Of the town's own, to set tokens against (read from each agent's transcript).
          commands: mine.filter((i) => i._creationTime >= d.from && i._creationTime < d.to).length,
          wakes: wakeRows.filter((w) => w.at >= d.from && w.at < d.to).length,
        })),
      });
    }
    return { from, to, days: days.map((d) => ({ day: d.day, called: dayCalled(chapter, d.day), from: d.from, to: d.to, whole: d.whole, limits: limitsReached(d) })), players };
  },
});

/** What each character's own was worth at the end of each town day, by name, and the town's (aiTown/worth.ts), the last `days` of them, oldest first. Told to nobody in the town. */
export const netWorth = internalQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { days = 14 }) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .first();
    if (!worldStatus) return [];
    const { worldId } = worldStatus;
    const chapter = loadChapter((await ctx.db.get(worldId))?.chapter);
    const names = new Map((await ctx.db.query('characters').collect()).map((c) => [c._id as string, c.name]));
    const rows = await ctx.db
      .query('gameEvents')
      .withIndex('kind', (q) => q.eq('worldId', worldId).eq('kind', 'netWorth'))
      .order('desc')
      .take(days);
    return rows.reverse().map(({ at, data }) => ({
      day: data.day as number,
      called: dayCalled(chapter, data.day),
      at,
      town: data.town as number,
      people: (data.people as NetWorth[]).map(({ character, ...has }) => ({ name: names.get(character) ?? character, ...has })),
    }));
  },
});
