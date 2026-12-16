// Which browser Origins may POST to a client's app.
//
// The app is reached two ways: directly on this computer (http://localhost:PORT)
// and through the public link (the Cloudflare tunnel, https://app.odirhr.com).
// A browser sends the address it loaded the page from as the Origin header, so
// both addresses have to be allowed or the buttons that send a POST - Open
// window, Connect account, collect leads - are refused with "Invalid origin."
//
// localhost and 127.0.0.1 are always allowed, so the app keeps working on the
// machine it runs on. The public address comes from OUTREACH_ALLOWED_ORIGINS
// (comma-separated full origins, e.g. "https://app.odirhr.com,https://other.example"),
// so a new hostname needs the variable changed, not the code. When it is not
// set, the default below is used.
const DEFAULT_PUBLIC_ORIGINS = 'https://app.odirhr.com';
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

// One origin as it should be compared: scheme and host in lower case, no
// trailing slash, no default port. Anything that is not a bare http(s) origin
// (a path, a query, user:pass, "null", junk) becomes '' and never matches.
function normalizeOrigin(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  if (u.username || u.password || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return '';
  return u.protocol + '//' + u.host.toLowerCase();
}

// The public origins that are allowed right now, read on every call so a
// changed variable applies without a code change (still needs a restart).
function allowedOrigins(env) {
  const source = env || process.env;
  const raw = source.OUTREACH_ALLOWED_ORIGINS;
  const list = String(raw === undefined || raw === null || String(raw).trim() === '' ? DEFAULT_PUBLIC_ORIGINS : raw).split(',');
  const out = [];
  for (const item of list) {
    const origin = normalizeOrigin(item);
    if (origin && out.indexOf(origin) < 0) out.push(origin);
  }
  return out;
}

// A request with no Origin header keeps the old behaviour (allowed): that is a
// same-origin POST from an older browser or a non-browser client, which the
// X-Feed-Action header already covers.
function isAllowedOrigin(origin, env) {
  const o = String(origin == null ? '' : origin).trim();
  if (!o) return true;
  if (LOCAL_ORIGIN.test(o)) return true;
  const normalized = normalizeOrigin(o);
  return !!normalized && allowedOrigins(env).indexOf(normalized) >= 0;
}

module.exports = { isAllowedOrigin, allowedOrigins, normalizeOrigin, DEFAULT_PUBLIC_ORIGINS };
