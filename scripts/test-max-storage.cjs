'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const temporary = fs.realpathSync.native(os.tmpdir());
const profile = fs.mkdtempSync(path.join(temporary, 'obla-max-storage-'));
try {
  for (const phase of ['seed', 'verify']) {
    const result = spawnSync(require('electron'), [path.join(__dirname, '../tests/max-storage-runtime.cjs'), phase], {
      stdio: 'inherit', timeout: 25000, env: { ...process.env, OBLA_MAX_STORAGE_FIXTURE: profile }
    });
    assert.equal(result.status, 0, `MAX storage fixture failed in ${phase} phase`);
  }
} finally {
  const resolved = fs.realpathSync.native(profile), relative = path.relative(temporary, resolved);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert.equal(path.dirname(resolved), temporary);
  assert(path.basename(resolved).startsWith('obla-max-storage-'));
  assert(!fs.lstatSync(profile).isSymbolicLink());
  fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
