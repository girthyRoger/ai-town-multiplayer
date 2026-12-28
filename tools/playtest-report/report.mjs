#!/usr/bin/env node
// Playtest report (town-a4x.11): per CLI player over a time window, how they played and the
// salience scores of what they were told; and by town day, for the town when it had bought all it wants
// of each good, and for each character their coins, sales, offers, trades, store, board readings and what
// they took from others (town-3fb.10). Tokens are not seen by the town: read them from each agent's
// transcript, and set them against the commands and wakes given here. Runs playtestReport:report on the deployment the
// Convex CLI is pointed at (CONVEX_SELF_HOSTED_URL and CONVEX_SELF_HOSTED_ADMIN_KEY, or .env.local).
//
//   node tools/playtest-report/report.mjs [--from <ISO time>] [--to <ISO time>] [--hours N] [--json]
//
// Defaults: the last 24 hours. Compare with the 16 Dec 2026 baselines (town-a4x.11).

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const to = flag('to') ? Date.parse(flag('to')) : Date.now();
const from = flag('from') ? Date.parse(flag('from')) : to - Number(flag('hours') ?? 24) * 3600_000;
if (!Number.isFinite(from) || !Number.isFinite(to)) {
  console.error('Usage: report.mjs [--from <ISO time>] [--to <ISO time>] [--hours N] [--json]');
  process.exit(2);
}
// The Convex CLI's own entry point, run with this node: no shell, so the JSON is passed as is.
const convex = fileURLToPath(new URL('../../node_modules/convex/bin/main.js', import.meta.url));
const out = execFileSync(process.execPath, [convex, 'run', 'playtestReport:report', JSON.stringify({ from, to })], {
  encoding: 'utf8',
});
const report = JSON.parse(out.slice(out.indexOf('{')));
if (args.includes('--json')) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const q = (s) => (s ? `${s.p50} (p90 ${s.p90}, max ${s.max})` : '-');
console.log(`Playtest report ${new Date(report.from).toISOString()} to ${new Date(report.to).toISOString()}`);
const some = (counts) => Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || '-';
// A day's name; `whole` is false for one that began before the window or was not over in it.
const dayName = (i) => `${report.days[i].called}${report.days[i].whole ? '' : ' (part)'}`;
const time = (ms) => new Date(ms).toISOString().slice(11, 19);
if (report.days.length) console.log('\n== The town, by town day: bought, and when the limit was reached, as a share of the day');
report.days.forEach((d, i) => {
  const limits = d.limits.map((l) => `${l.good} ${l.bought}, ${l.reached === null ? 'not reached' : `reached at ${l.reached}`}`);
  console.log(`  ${dayName(i)}, ${time(d.from)} to ${time(d.to)}: ${limits.join('; ')}`);
});
for (const p of report.players) {
  console.log(`\n== ${p.name} (contract ${p.contract ?? 'older'})`);
  const m = p.minutes;
  console.log(`  time (min): ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`);
  console.log(`  idle fraction: ${p.idleFraction ?? '-'}; longest gap between own commands: ${p.longestGapMinutes} min; commands: ${p.commands}`);
  console.log(`  told ${p.told} events; ${p.wakes} wakes (${p.wakesPerHour ?? '-'} per hour in town, heartbeat only ${p.heartbeatOnlyShare ?? '-'}; ${Object.entries(p.wakeReasons).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}); size ${q(p.wakeSize)} chars; one-shot timeouts ${p.timeouts}`);
  const c = p.conversations;
  console.log(`  conversations: ${c.talked} (${c.turns} turns) with ${c.partners.join(', ') || 'nobody'}; invites sent ${c.invitesSent}, accepted ${c.invitesAccepted}, declined ${c.invitesDeclined}`);
  console.log(`  needs: hungry ${p.needs.hungry}, lonely ${p.needs.lonely}, fainted ${p.needs.faints}, died ${p.needs.deaths}`);
  if (p.repeated.length) console.log(`  repeated (3+ in 10 min): ${p.repeated.join('; ')}`);
  p.days.forEach((d, i) => {
    console.log(`  ${dayName(i)}: coins at its end ${d.coins ?? '-'}${d.goodDays === undefined ? '' : `, good days so far ${d.goodDays}`}${d.trade ? `, ${d.trade}` : ''}; earned ${some(d.earned)}; commands ${d.commands}, wakes ${d.wakes}`);
    console.log(`    sales refused for the limit ${d.sales.refused}, cut short by it ${d.sales.cutShort}; board readings ${d.boardReadings}; store uses ${d.store.uses} (put ${some(d.store.put)}; taken ${some(d.store.taken)})`);
    const { count: made, ...ends } = d.offersMade;
    const { count: got, ...answers } = d.offersReceived;
    console.log(`    offers made ${made} (${some(ends)}), received ${got} (${some(answers)})`);
    for (const [name, t] of Object.entries(d.trades)) console.log(`    trades with ${name} ${t.count}: gave ${some(t.gave)}; got ${some(t.got)}`);
    const from = Object.entries(d.tookFromOthers.from).map(([name, goods]) => `${name}: ${some(goods)}`).join('; ');
    console.log(`    stacks picked up that another put down ${d.tookFromOthers.stacks}${from ? ` (${from})` : ''}; loaves baked ${d.loaves.baked}, from another's flour ${d.loaves.fromOthersFlour}${d.loaves.fromOthersFlour ? ` (${some(d.loaves.flourOf)})` : ''}; fish caught ${d.fishCaught ?? 0}, cooked ${d.cookedFish?.cooked ?? 0}, cooked fish eaten ${d.cookedFish?.eaten ?? 0}; trees felled ${d.trees?.felled ?? 0} (wood ${d.trees?.wood ?? 0}); wood put on fires ${some(d.woodBurned ?? {})}`);
    const h = d.health;
    if (h) console.log(`    deaths ${h.deaths}; minutes weak ${h.weakMinutes}, dying ${h.dyingMinutes}`);
    const b = d.debts;
    if (b) {
      const two = (s) => `${s.owing}/${s.owed}`;
      console.log(`    debts (owing/owed): made ${two(b.made)}, paid on time ${two(b.paidOnTime)}, paid late ${two(b.paidLate)}, overdue at its end ${two(b.overdueAtEnd)}, unpaid at the chapter's end ${two(b.unpaidAtChapterEnd)}`);
      console.log(`    payments through the town ${two(b.paymentsThroughTown)}; collections ${b.collected.times} (${some(b.collected.goods)}); kept for them and spoiled ${some(b.keptSpoiled)}`);
    }
  });
  console.log('  scores by kind: n | base p50 | novelty p50 | final p50 (p90, max) | woke');
  for (const [kind, s] of Object.entries(p.scores)) {
    console.log(`    ${kind.padEnd(16)} ${String(s.final?.n ?? s.novelty?.n ?? 0).padStart(4)} | ${s.base?.p50 ?? '-'} | ${s.novelty?.p50 ?? '-'} | ${q(s.final)} | ${s.woke}`);
  }
}
