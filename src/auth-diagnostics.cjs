'use strict';
const fs = require('node:fs');
const path = require('node:path');

function maxAuthError(message) {
  if (typeof message !== 'string') return;
  // Only known codes from MAX's own login response log. Discard all free text.
  return /^\[\d+\] cmd errored \[0x13 (login\.token|login\.blocked|login\.flood|user\.not\.found)\](?:\s|$)/.exec(message)?.[1];
}

function createAuthDiagnostics(directory, version, platform = process.platform) {
  const file = path.join(directory, 'auth-diagnostics.json');
  let records = [];
  try {
    const saved = fs.readFileSync(file, 'utf8');
    if (saved.length <= 32768) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) records = parsed.slice(-64).filter(row => row &&
        typeof row.time === 'string' && typeof row.accountId === 'string' && row.accountId.length <= 64 &&
        typeof row.version === 'string' && row.version.length <= 40 && ['darwin', 'win32', 'linux'].includes(row.platform) &&
        ['login.token', 'login.blocked', 'login.flood', 'user.not.found'].includes(row.code))
        .map(({ time, accountId, code, version, platform }) => ({ time, accountId, code, version, platform }));
    }
  } catch { /* No diagnostic history yet. */ }
  const recent = new Map();
  return (accountId, message) => {
    const code = maxAuthError(message);
    if (!code) return;
    const now = Date.now(), key = `${accountId}:${code}`;
    if (now - (recent.get(key) || 0) < 60000) return;
    recent.set(key, now);
    records.push({ time: new Date(now).toISOString(), accountId, code, version, platform });
    records = records.slice(-64);
    try { fs.writeFileSync(file, JSON.stringify(records, null, 2), { mode: 0o600 }); }
    catch { /* Diagnostics must never affect the session. */ }
  };
}

module.exports = { maxAuthError, createAuthDiagnostics };
