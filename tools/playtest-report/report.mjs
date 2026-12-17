#!/usr/bin/env node
// Playtest report (town-a4x.11): per CLI player over a time window, how they played and the
// salience scores of what they were told. Runs playtestReport:report on the deployment the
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
for (const p of report.players) {
  console.log(`\n== ${p.name} (contract ${p.contract ?? 'older'})`);
  const m = p.minutes;
  console.log(`  time (min): ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', ') || '-'}`);
  console.log(`  idle fraction: ${p.idleFraction ?? '-'}; longest gap between own commands: ${p.longestGapMinutes} min; commands: ${p.commands}`);
  console.log(`  told ${p.told} events; ${p.wakes} wakes (${p.wakesPerHour ?? '-'} per hour in town, heartbeat only ${p.heartbeatOnlyShare ?? '-'}; ${Object.entries(p.wakeReasons).map(([k, n]) => `${k} ${n}`).join(', ') || '-'}); size ${q(p.wakeSize)} chars; one-shot timeouts ${p.timeouts}`);
  const c = p.conversations;
  console.log(`  conversations: ${c.talked} (${c.turns} turns) with ${c.partners.join(', ') || 'nobody'}; invites sent ${c.invitesSent}, accepted ${c.invitesAccepted}, declined ${c.invitesDeclined}`);
  console.log(`  needs: hungry ${p.needs.hungry}, lonely ${p.needs.lonely}, fainted ${p.needs.faints}`);
  if (p.repeated.length) console.log(`  repeated (3+ in 10 min): ${p.repeated.join('; ')}`);
  console.log('  scores by kind: n | base p50 | novelty p50 | final p50 (p90, max) | woke');
  for (const [kind, s] of Object.entries(p.scores)) {
    console.log(`    ${kind.padEnd(16)} ${String(s.final?.n ?? s.novelty?.n ?? 0).padStart(4)} | ${s.base?.p50 ?? '-'} | ${s.novelty?.p50 ?? '-'} | ${q(s.final)} | ${s.woke}`);
  }
}
