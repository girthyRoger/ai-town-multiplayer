// HTML for the sign-in page (/login) and the host page (/host), bead town-3e9. Plain forms, no
// scripts: every value is escaped, and the routes in convex/http.ts send a strict Content Security
// Policy. Kept free of Convex server imports.

import { MAX_CHARACTERS_PER_PERSON, escapeHtml as e } from './util/signIn';

export const PAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

const STYLE = `
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 44rem; margin: 2rem auto; padding: 0 1rem; color: #1d1d1f; background: #faf8f3; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.1rem; margin-top: 2rem; }
  .who { color: #666; font-size: .9rem; }
  .box { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 1rem 1.25rem; margin: 1rem 0; }
  .warn { background: #fff7e0; border-color: #e8c25a; }
  .err { background: #fdecec; border-color: #e0a0a0; }
  .ok { background: #eaf6ea; border-color: #9cc89c; }
  .code { font: 600 1.6rem/1 ui-monospace, monospace; letter-spacing: .15em; }
  input[type=text], input[type=email] { font: inherit; padding: .4rem .5rem; border: 1px solid #bbb; border-radius: 6px; }
  input.codein { font: 600 1.3rem ui-monospace, monospace; letter-spacing: .12em; width: 11rem; text-transform: uppercase; }
  button { font: inherit; padding: .4rem .9rem; border-radius: 6px; border: 1px solid #888; background: #fff; cursor: pointer; }
  button.primary { background: #2d6a3e; color: #fff; border-color: #2d6a3e; }
  button.danger { color: #a12; border-color: #c99; }
  label { display: block; margin: .35rem 0; }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: .3rem .4rem; border-bottom: 1px solid #eee; vertical-align: top; }
  form.inline { display: inline; }
  .muted { color: #777; font-size: .9rem; }
`;

function page(title: string, who: string | null, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${e(title)}</title><style>${STYLE}</style></head><body><h1>${e(title)}</h1>${who ? `<p class="who">Signed in as ${e(who)}</p>` : ''}${body}</body></html>`;
}

const csrfField = (csrf: string) => `<input type="hidden" name="csrf" value="${e(csrf)}">`;
const notice = (kind: 'err' | 'ok' | 'warn', text: string) => `<div class="box ${kind}">${e(text)}</div>`;

export function messagePage(title: string, text: string, who: string | null = null) {
  return page(title, who, `<div class="box">${e(text)}</div>`);
}

// ---------------------------------------------------------------------------
// /login
// ---------------------------------------------------------------------------

export function notInvitedPage(email: string) {
  return page(
    'You are not invited to this town',
    email,
    `<div class="box err">This town's host has not approved ${e(email)}. Ask them to add it on their host page, then run <code>town login</code> again.</div>`,
  );
}

export function enterCodePage(opts: { email: string; csrf: string; error?: string; host: boolean }) {
  return page(
    'Sign a town CLI in',
    opts.email,
    `${opts.error ? notice('err', opts.error) : ''}
<div class="box">
  <p>Type the code that <code>town login</code> shows in your terminal.</p>
  <form method="post" action="login">${csrfField(opts.csrf)}<input type="hidden" name="step" value="code">
    <input class="codein" type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="XXXX-XXXX" required autofocus>
    <button class="primary" type="submit">Continue</button>
  </form>
</div>
<p class="muted">Only continue with a code you got from <code>town login</code> yourself, just now. Never type a code someone sent you: approving it would let them play as your character.</p>
${opts.host ? '<p class="muted">You are a host: <a href="host">host page</a>.</p>' : ''}`,
  );
}

export type CharacterChoice = { id: string; name: string; look: string | null; inTown: boolean };

export function approvePage(opts: {
  email: string;
  csrf: string;
  code: string;
  characters: CharacterChoice[];
  maxCharacters: number;
  looks: string[];
  error?: string;
}) {
  const canCreate = opts.characters.length < opts.maxCharacters;
  const choices = opts.characters
    .map(
      (c, i) =>
        `<label><input type="radio" name="characterId" value="${e(c.id)}"${i === 0 ? ' checked' : ''}> ${e(c.name)}${c.inTown ? ' <span class="muted">(in the town now)</span>' : ''}</label>`,
    )
    .join('');
  const lookOptions = ['<option value="">Let the town choose</option>']
    .concat(opts.looks.map((l, i) => `<option value="${e(l)}">Look ${i + 1}</option>`))
    .join('');
  const create = canCreate
    ? `<label><input type="radio" name="characterId" value="new"${opts.characters.length === 0 ? ' checked' : ''}> A new character:</label>
       <div style="margin-left:1.6rem">
         <label>Name <input type="text" name="newName" maxlength="24" autocomplete="off"></label>
         <label>Look <select name="look">${lookOptions}</select></label>
       </div>`
    : `<p class="muted">You have ${opts.maxCharacters} characters, the most one person may have.</p>`;
  return page(
    'Approve this sign-in?',
    opts.email,
    `${opts.error ? notice('err', opts.error) : ''}
<div class="box warn">
  <p>A town CLI showing <span class="code">${e(opts.code)}</span> asks to play as one of your characters.</p>
  <p><strong>Approve only if you ran <code>town login</code> yourself just now</strong> and your terminal shows this code. Whoever ran it will play as the character you pick.</p>
</div>
<form method="post" action="login" class="box">${csrfField(opts.csrf)}
  <input type="hidden" name="code" value="${e(opts.code)}">
  <p>Play as:</p>
  ${choices}
  ${create}
  <p><button class="primary" type="submit" name="step" value="approve">Approve</button>
     <button class="danger" type="submit" name="step" value="deny">Deny</button></p>
</form>`,
  );
}

export function approvedPage(email: string, name: string) {
  return page(
    'Signed in',
    email,
    `<div class="box ok">Approved: the CLI is now signed in as <strong>${e(name)}</strong>. You can close this page and go back to your terminal.</div>`,
  );
}

export function deniedPage(email: string) {
  return page('Sign-in denied', email, notice('ok', 'Denied. The CLI that showed this code is not signed in.'));
}

// ---------------------------------------------------------------------------
// /host
// ---------------------------------------------------------------------------

export type HostInfo = {
  hosts: string[];
  people: Array<{
    email: string;
    approved: boolean;
    characters: Array<{ id: string; name: string; inTown: boolean; signedIn: number; lastPlayed: number | null }>;
  }>;
  log: Array<{ at: number; host: string; action: string; detail: string }>;
  sync: { ok: boolean; at: number; error: string | null } | null;
  syncConfigured: boolean;
};

const when = (t: number | null) => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : 'never');

function hostButton(csrf: string, action: string, value: string, label: string, danger = false) {
  return `<form method="post" action="host" class="inline">${csrfField(csrf)}<input type="hidden" name="action" value="${e(action)}"><input type="hidden" name="value" value="${e(value)}"><button type="submit"${danger ? ' class="danger"' : ''}>${e(label)}</button></form>`;
}

export function hostPage(opts: { email: string; csrf: string; info: HostInfo; message?: { ok: boolean; text: string } }) {
  const { info, csrf } = opts;
  const syncLine = !info.syncConfigured
    ? notice(
        'warn',
        'Cloudflare list sync is not set up on this deployment: Access will not know about emails added here, so also add them in Cloudflare (deploy/README.md).',
      )
    : info.sync && !info.sync.ok
      ? notice('err', `Cloudflare list sync failed at ${when(info.sync.at)}: ${info.sync.error ?? ''}`)
      : '';
  const rows = info.people
    .map((p) => {
      const chars = p.characters.length
        ? p.characters
            .map(
              (c) =>
                `<div>${e(c.name)} <span class="muted">${c.inTown ? 'in the town' : 'not in the town'}, ${c.signedIn} sign-in${c.signedIn === 1 ? '' : 's'}, last played ${when(c.lastPlayed)}</span> ${hostButton(csrf, 'signOut', c.id, 'Sign out')} ${hostButton(csrf, 'deleteCharacter', c.id, 'Delete', true)}</div>`,
            )
            .join('')
        : '<span class="muted">no characters yet</span>';
      const host = info.hosts.includes(p.email);
      const status = host ? 'host' : p.approved ? 'approved' : '<strong>removed</strong>';
      const action = host
        ? ''
        : p.approved
          ? hostButton(csrf, 'removeEmail', p.email, 'Remove', true)
          : hostButton(csrf, 'addEmail', p.email, 'Approve again');
      return `<tr><td>${e(p.email)}<br><span class="muted">${status}</span></td><td>${chars}</td><td>${action}</td></tr>`;
    })
    .join('');
  const log = info.log.length
    ? `<table><tr><th>When</th><th>Host</th><th>What</th></tr>${info.log
        .map((l) => `<tr><td>${e(when(l.at))}</td><td>${e(l.host)}</td><td>${e(l.action)}: ${e(l.detail)}</td></tr>`)
        .join('')}</table>`
    : '<p class="muted">Nothing yet.</p>';
  return page(
    'Host page',
    opts.email,
    `${opts.message ? notice(opts.message.ok ? 'ok' : 'err', opts.message.text) : ''}${syncLine}
<div class="box">
  <form method="post" action="host">${csrfField(csrf)}<input type="hidden" name="action" value="addEmail">
    <label>Approve an email <input type="email" name="value" required maxlength="254" placeholder="friend@example.com"> <button class="primary" type="submit">Approve</button></label>
  </form>
  <p class="muted">Then tell them: install the town CLI and run <code>town login &lt;this town's address&gt;</code>. They sign in with their email and can make up to ${MAX_CHARACTERS_PER_PERSON} characters.</p>
</div>
<h2>People</h2>
${rows ? `<table><tr><th>Email</th><th>Characters</th><th></th></tr>${rows}</table>` : '<p class="muted">Nobody approved yet.</p>'}
<h2>Host log</h2>
${log}`,
  );
}
