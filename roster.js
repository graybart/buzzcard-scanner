// Optional import of active members from a roster database.
// Off unless ROSTER_URL and ROSTER_TOKEN are set; see "Advanced: import members from a roster database" in the README.
const crypto = require('crypto');

const TIMEOUT_MS = 8000;
const MAX_PEOPLE = 5000;

function parseConfig(env) {
  const url = (env.ROSTER_URL || '').trim(), token = (env.ROSTER_TOKEN || '').trim();
  if (!url || !token) return null;
  try { if (!['http:', 'https:'].includes(new URL(url).protocol)) return null; } catch { return null; }
  return { url, token };
}
const config = parseConfig(process.env);

/** [{name, id}] from the answer, or an error: a broken answer is refused rather than half-imported. */
function parse(body) {
  const rows = body && body.members;
  if (!Array.isArray(rows) || rows.length > MAX_PEOPLE) throw new Error('unexpected answer');
  const seen = new Set();
  return rows.map(row => {
    const { name: rawName, id: rawId } = row || {};
    const name = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 200) throw new Error('a member has no usable name');
    if (rawId != null && typeof rawId !== 'string') throw new Error("an ID isn't text");
    const id = (rawId || '').replace(/\D/g, '') || null;
    if (id && seen.has(id)) throw new Error('two members share an ID');
    if (id) seen.add(id);
    return { name, id };
  });
}

async function load() {
  const r = await fetch(config.url, {
    headers: { Authorization: `Bearer ${config.token}` },
    redirect: 'error', // never pass the token on to another address
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return parse(await r.json());
}

/**
 * What an import would do to `people`, without doing it. People are matched on ID only.
 * `key` changes whenever any of it does, so an import can only save what the admin was shown.
 */
function plan(members, people) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const byId = new Map(people.map(p => [p.gtid, p]));
  const names = new Set(members.filter(m => !m.id).map(m => m.name.toLowerCase()));
  const out = {
    add: [], change: [], unchanged: 0,
    noId: members.filter(m => !m.id).map(m => m.name).sort((a, b) => a.localeCompare(b)),
  };
  const found = new Set();
  for (const m of members) {
    if (!m.id) continue;
    const p = byId.get(m.id);
    if (!p) { out.add.push({ name: m.name, id: m.id }); continue; }
    found.add(p.uid);
    if (p.name === m.name) out.unchanged++;
    else out.change.push({ uid: p.uid, name: p.name, newName: m.name });
  }
  // Someone active whose ID is only missing from the database shouldn't look like they've left.
  out.missing = people.filter(p => !found.has(p.uid) && !names.has(p.name.toLowerCase())).map(p => ({ uid: p.uid, name: p.name }));
  out.add.sort(byName); out.change.sort(byName); out.missing.sort(byName);
  out.key = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex');
  return out;
}

module.exports = { config, load, parse, parseConfig, plan };
