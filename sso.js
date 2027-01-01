// Optional single sign-on (OpenID Connect: authorization code flow with PKCE).
// Off unless the OIDC_* settings are present; see "Advanced: single sign-on" in the README.
const crypto = require('crypto');

const TIMEOUT_MS = 8000;              // give up quickly so the password form appears
const PENDING_MS = 10 * 60e3;         // time allowed to finish signing in
const MAX_PENDING = 1000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** null when nothing is set; throws when the settings are incomplete or wrong. */
function parseConfig(env) {
  const get = k => (env[k] || '').trim();
  const required = ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_GROUP', 'OIDC_APP_URL'];
  const missing = required.filter(k => !get(k));
  if (missing.length === required.length) return null;
  if (missing.length) throw new Error(`missing ${missing.join(', ')}`);
  // The ID token is trusted because it comes straight from the issuer over TLS,
  // so plain HTTP is only acceptable on this machine.
  for (const k of ['OIDC_ISSUER', 'OIDC_APP_URL']) {
    const u = new URL(get(k));
    if (u.protocol !== 'https:' && !LOCAL_HOSTS.includes(u.hostname)) throw new Error(`${k} must use https`);
  }
  const hours = Number(get('OIDC_SESSION_HOURS') || 8);
  if (!(hours > 0)) throw new Error('OIDC_SESSION_HOURS must be a positive number');
  const appUrl = new URL(get('OIDC_APP_URL')).origin;
  return {
    issuer: get('OIDC_ISSUER'), clientId: get('OIDC_CLIENT_ID'), clientSecret: get('OIDC_CLIENT_SECRET'),
    group: get('OIDC_GROUP'), name: get('OIDC_NAME') || 'single sign-on', sessionMs: hours * 3600e3,
    redirectUri: appUrl + '/login/sso/callback', secure: appUrl.startsWith('https:'),
  };
}

let config = null;
try { config = parseConfig(process.env); }
catch (e) { console.error(`Single sign-on is off: ${e.message}`); } // password logins still work

async function getJson(url, options = {}) {
  const r = await fetch(url, { redirect: 'error', ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`${new URL(url).pathname} answered ${r.status}`);
  return r.json();
}

let provider = null; // the issuer's published endpoints, kept after the first success
async function discover() {
  if (provider) return provider;
  const d = await getJson(config.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration');
  if (d.issuer !== config.issuer) throw new Error(`OIDC_ISSUER should be ${d.issuer}`);
  return (provider = d);
}

const random = () => crypto.randomBytes(32).toString('hex');
const pending = new Map(); // browser key (cookie) -> sign-in that hasn't finished yet

/** Starts a sign-in. Returns the address to send the browser to and the key for its cookie. */
async function begin(next) {
  const d = await discover();
  for (const [k, v] of pending) if (v.expires < Date.now() || pending.size >= MAX_PENDING) pending.delete(k);
  const key = random(), state = random(), nonce = random(), verifier = random();
  pending.set(key, { state, nonce, verifier, next, expires: Date.now() + PENDING_MS });
  const url = new URL(d.authorization_endpoint);
  for (const [k, v] of Object.entries({
    response_type: 'code', client_id: config.clientId, redirect_uri: config.redirectUri,
    scope: 'openid profile email groups', state, nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })) url.searchParams.set(k, v);
  return { url: url.href, key };
}

/** Finishes a sign-in. Returns {user, next}; user is null when they aren't in the group. Throws on anything odd. */
async function finish(query, key) {
  const tx = key && pending.get(key);
  pending.delete(key); // one use only
  if (!tx || tx.expires < Date.now()) throw new Error('no sign-in in progress in this browser');
  if (query.get('state') !== tx.state) throw new Error('state does not match');
  if (query.has('iss') && query.get('iss') !== config.issuer) throw new Error('answer came from another issuer');
  if (query.has('error')) throw new Error(`provider said ${query.get('error').slice(0, 80)}`);
  if (!query.get('code')) throw new Error('no code in the answer');

  const d = await discover();
  const form = {
    grant_type: 'authorization_code', code: query.get('code'), redirect_uri: config.redirectUri, code_verifier: tx.verifier,
  };
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const methods = d.token_endpoint_auth_methods_supported || ['client_secret_basic'];
  if (methods.includes('client_secret_basic')) {
    headers.Authorization = 'Basic ' + Buffer.from(
      `${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString('base64');
  } else {
    Object.assign(form, { client_id: config.clientId, client_secret: config.clientSecret });
  }
  const tokens = await getJson(d.token_endpoint, { method: 'POST', headers, body: new URLSearchParams(form) });

  const claims = JSON.parse(Buffer.from(String(tokens.id_token).split('.')[1] || '', 'base64url').toString());
  const aud = [].concat(claims.aud);
  if (claims.iss !== config.issuer) throw new Error('ID token is from another issuer');
  if (!aud.includes(config.clientId) || (aud.length > 1 && claims.azp !== config.clientId)) throw new Error('ID token is for another app');
  if (!(claims.exp * 1000 > Date.now() - 60e3)) throw new Error('ID token has expired');
  if (claims.nonce !== tx.nonce) throw new Error('nonce does not match');

  // Groups come from here, as not every provider repeats them in the ID token.
  const info = await getJson(d.userinfo_endpoint, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!claims.sub || info.sub !== claims.sub) throw new Error('profile is for someone else');
  const allowed = Array.isArray(info.groups) && info.groups.includes(config.group);
  const name = String(info.name || info.preferred_username || 'Signed-in user').trim().slice(0, 80);
  return { user: allowed ? { sub: claims.sub, name } : null, next: tx.next };
}

module.exports = { config, begin, finish };
