// The reference for the Rust slice: runs the town's own rules (the same functions the server deploys) from a saved town,
// with a clock and dice of its own, and writes down every command with its answer. The Rust server is played the same.
//   node record.mjs <folder of an export's tables> <out.jsonl> <seconds> <seed>
import { createHash } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { move, stop, look, listen, wait } from '../../convex/town';
import { latest } from '../../convex/news';
import { Game } from '../../convex/aiTown/game';
import { memoryDb } from './db';
import { mulberry } from './dice';

const [, , dir, out, seconds = '240', seed = '1'] = process.argv;
const CONTRACT = '0.4.32';
const quiet = () => undefined;
console.log = console.debug = console.warn = quiet;
const say = (s: string) => process.stderr.write(`${s}\n`);

const { db, load, rows } = memoryDb();
for (const table of ['characters', 'sessions', 'worlds', 'worldStatus', 'engines', 'maps', 'playerDescriptions', 'playerEvents', 'gameEvents', 'habituation', 'listeners', 'placed', 'soilBlocks', 'stored', 'counters', 'familiarity', 'playerMemories', 'playerMemoryCues', 'townClocks', 'wakeLog', 'activityLog', 'clearings', 'notices', 'boards', 'boardSeen', 'participatedTogether', 'archivedConversations', 'inputs']) {
  let text = '';
  try { text = readFileSync(join(dir, table, 'documents.jsonl'), 'utf8'); } catch { continue; }
  load(table, text.split('\n').filter(Boolean).map((l) => JSON.parse(l)));
}
const engineRow = rows('engines')[0];
const worldId = rows('worlds')[0]._id;
engineRow.running = true;
rows('worldStatus')[0].status = 'running';
delete rows('worlds')[0].historicalLocations;
const people = rows('characters').map((c) => ({ id: c._id as string, name: c.name as string }));
for (const s of rows('sessions')) {
  s.accessHash = createHash('sha256').update(`token-${s.characterId}`).digest('hex');
  s.accessExpires = 8.64e15;
}

let clock = Math.ceil(engineRow.currentTime / 1000) * 1000 + 1000;
Date.now = () => clock;
Math.random = mulberry(7);
const dice = mulberry(Number(seed));
const die = (n: number) => Math.floor(dice() * n);

const lines: string[] = [];
const write = (x: object) => lines.push(JSON.stringify(x));
const ctx: any = { db, scheduler: { runAfter: async () => 'scheduled', runAt: async () => 'scheduled' } };

const FNS: Record<string, any> = { move, stop, look, listen, wait, news: latest };
async function call(who: string, fn: string, args: Record<string, unknown> = {}) {
  let r: any;
  try {
    r = { ok: (await FNS[fn]._handler(ctx, { token: `token-${who}`, contract: CONTRACT, ...args })) ?? null };
  } catch (e: any) {
    if (e?.data === undefined) throw e;
    r = { error: e.data };
  }
  write({ at: clock, fn, who, args, ...r });
  return r.ok;
}

let game: Game;
async function start() {
  const { engine, gameState } = await Game.load(db as any, worldId, engineRow.generationNumber);
  game = new Game(engine as any, worldId, structuredClone(gameState) as any);
  // As a restart does: time while stopped never counts.
  game.engine.currentTime = clock;
  game.lastTick = clock;
  write({ at: clock, fn: 'start' });
}
async function step(from: number) {
  const run = {
    runQuery: async (_: unknown, { processedInputNumber = -1, max }: any) => rows('inputs').filter((i) => i.number > processedInputNumber).sort((a, b) => a.number - b.number).slice(0, max),
    runMutation: async (_: unknown, { engineUpdate, worldDiff }: any) => {
      await db.replace(engineRow._id, engineUpdate.engine);
      const { historicalLocations: _h, ...world } = worldDiff.world;
      await Game.saveDiff(ctx, worldId, structuredClone({ ...worldDiff, world }));
    },
  };
  await game.runStep(run as any, from);
  const { _id, _creationTime, ...world } = rows('worlds')[0];
  write({ at: clock, fn: 'step', world, engine: game.engine.currentTime });
}

const near = [[16, 28], [17, 26], [19, 27], [20, 28], [15, 23], [18, 29], [14, 28], [12, 30], [17, 31], [21, 32], [18, 25], [22, 27]];
const target = (): [number, number] => {
  const kind = die(10);
  if (kind < 6) { const [x, y] = near[die(near.length)]; return [x + die(5) - 2, y + die(5) - 2]; }
  if (kind < 9) return [die(64), die(48)];
  return [die(100) - 5, die(60) - 5];
};

async function main() {
  await start();
  const listening = new Map<string, { listener: string; after?: number; follow: boolean; calls: number }>();
  let n = 0;
  const waitings = ['someone', 'hungry', 'lonely', 'tired', 'while', 'berries'];
  for (let s = 0; s < Number(seconds); s++) {
    // Commands come a while after the last save, as they do.
    for (let part = 0; part < 4; part++) {
      clock += 200;
      for (const { id } of people) {
        const roll = die(100);
        if (roll < 5) { const [x, y] = target(); await call(id, 'move', { x, y, ...(die(3) ? {} : { because: 'to see what is there' }) }); }
        else if (roll < 6) await call(id, 'stop');
        else if (roll < 7) await call(id, 'wait', { until: waitings[die(waitings.length)] });
        else if (roll < 16) await call(id, 'look');
        else if (roll < 30) {
          await call(id, 'news', { listener: listening.get(id)?.listener ?? 'none' });
          let l = listening.get(id);
          const renew = !!l;
          if (!l) listening.set(id, (l = { listener: `listener-${++n}`, follow: die(4) === 0, calls: 0 }));
          const r = await call(id, 'listen', { listener: l.listener, follow: l.follow, observe: true, pausable: true, ...(renew ? { renew: true } : {}), ...(l.after !== undefined ? { after: l.after, afterWorld: worldId } : {}) });
          if (r.status !== 'ok') { listening.delete(id); continue; }
          if (r.events.length) l.after = r.upTo;
          if ((r.events.length && !l.follow) || ++l.calls > 12) {
            await call(id, 'listen', { listener: l.listener, follow: l.follow, observe: true, done: true, ...(l.after !== undefined ? { after: l.after, afterWorld: worldId } : {}), ...(l.calls > 12 && die(2) ? { timedOut: true } : {}) });
            listening.delete(id);
          }
        }
      }
    }
    clock += 200;
    await step(clock);
    if (s % 60 === 59) say(`${s + 1} s`);
  }
  writeFileSync(out, lines.join('\n') + '\n');
  const counts: Record<string, number> = {};
  for (const l of lines) { const { fn, error } = JSON.parse(l); counts[error ? `${fn} refused` : fn] = (counts[error ? `${fn} refused` : fn] ?? 0) + 1; }
  say(JSON.stringify(counts));
}
main().catch((e) => { say(e.stack); process.exit(1); });
