// LeadBridge debug logger - PATCH (added 2026-11-30).
// Writes every important event to a text file INSIDE the data folder this process owns:
//   <data>\outreach-debug.log   (gateway: data\, a client: data\clients\<id>\)
// The file is created the first time the process runs after this patch.
// It never throws: if the file cannot be written, logging is silently skipped
// so a logging failure can never stop a campaign.
const fs = require('fs');
const path = require('path');
const paths = require('./paths');

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB, then rotate to .old.log once

// Resolved on every write: the data folder is fixed per process at start-up,
// but keeping it lazy means the log always follows paths.DATA.
function logFile() { return path.join(paths.DATA, 'outreach-debug.log'); }

function pad(n) { return String(n).padStart(2, '0'); }
function ts() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}
function fmt(v) {
  if (v instanceof Error) return v.message + (v.stack ? '\n' + v.stack : '');
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v); } catch (e) { return String(v); }
}
function rotateIfNeeded(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_BYTES) fs.renameSync(file, file + '.old');
  } catch (e) { /* file does not exist yet, or rename failed - ignore */ }
}
function write(level, args) {
  try {
    const file = logFile();
    rotateIfNeeded(file);
    const line = '[' + ts() + '] [' + level + '] ' + args.map(fmt).join(' ') + '\n';
    fs.appendFileSync(file, line, 'utf8');
  } catch (e) { /* never crash the app because of logging */ }
  // Keep the old console behaviour: console only when OUTREACH_LOG=1,
  // except errors/warnings which are always worth showing in the terminal.
  if (process.env.OUTREACH_LOG === '1' || level === 'ERROR' || level === 'WARN') {
    try { console.log('[outreach][' + level + ']', ...args); } catch (e) {}
  }
}
function log(...args) { write('INFO', args); }
log.info = (...args) => write('INFO', args);
log.warn = (...args) => write('WARN', args);
log.error = (...args) => write('ERROR', args);
// Direct access to the `log` function plus the file path, for server.js startup.
log.file = () => logFile();
Object.defineProperty(log, 'LOG_FILE', { get: logFile, enumerable: true });
module.exports = log;
