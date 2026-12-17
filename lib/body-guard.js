// A request body that is not valid JSON must never print a stack into the
// console window, and must never send a page of that stack back to the browser.
//
// Express only does that when nothing handles the error: body-parser passes the
// failure on, no error middleware is registered, so Express's own handler prints
// the parser's stack to the console and answers with an HTML page containing the
// same stack. That is what Amer saw in the window he runs LeadBridge from
// ("SyntaxError: Unexpected end of JSON input ... at body-parser/lib/types/json.js:96").
//
// This is the one place that answers instead: one short sentence in the app's own
// words, and one line in the debug log this process already writes
// (data\outreach-debug.log for the gateway, the client's own folder for a client's
// app). The body itself is never written to the log: on a sign-in it can hold a
// password.
//
// It touches only a request whose body could not be read. A body that parsed is
// never seen here, and nothing in here can throw into the app.
const log = require('./outreach-log');

const UNREADABLE = 'The request could not be read. Try again.';
const TOO_LARGE = 'That request is too large.';
const BAD_ENCODING = 'That request used an encoding this app does not read.';

// body-parser's error types, and the answer each one gets.
function answer(err) {
  const type = err && err.type;
  if (type === 'entity.too.large') return { status: 413, message: TOO_LARGE };
  if (type === 'encoding.unsupported' || type === 'charset.unsupported') return { status: 415, message: BAD_ENCODING };
  if (type === 'entity.parse.failed' ||   // not JSON, or JSON that stops in the middle
      type === 'request.aborted' ||       // the body stopped arriving
      type === 'request.size.invalid' ||  // fewer bytes than the request declared
      type === 'entity.verify.failed') return { status: 400, message: UNREADABLE };
  return null;                            // not a body problem: leave it to Express
}

// One log line that names the request without quoting what it carried.
function line(req, err) {
  const h = (req && req.headers) || {};
  return 'type=' + ((err && err.type) || 'unknown') +
    ' route=' + String((req && req.method) || '') + ' ' + String((req && (req.originalUrl || req.url)) || '') +
    ' content-length=' + (h['content-length'] === undefined ? 'none' : h['content-length']) +
    ' content-type=' + (h['content-type'] || 'none') +
    ' user-agent=' + String(h['user-agent'] || 'none').slice(0, 120);
}

// Register this last, after every route (and after the gateway's proxy), so an
// error raised anywhere in front of it lands here.
function jsonErrors(where) {
  return function (err, req, res, next) {
    const a = answer(err);
    if (!a) return next(err);
    try { log.info('unreadable request body (' + where + ')', line(req, err)); } catch (e) { /* logging never breaks the answer */ }
    if (res.headersSent) return res.end();
    res.status(a.status).json({ error: a.message });
  };
}

module.exports = { jsonErrors, answer, line };
