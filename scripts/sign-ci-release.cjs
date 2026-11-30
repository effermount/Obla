'use strict';
// Sign native CI-built archives locally, without sending the private key to CI.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash, createPrivateKey, createPublicKey, sign } = require('node:crypto');
const { canonicalManifest, verifyManifest } = require('../src/update-core.cjs');
const { releaseNotes } = require('./release-notes.cjs');
const root = path.join(__dirname, '..'), { version } = require('../package.json');
const repository = require('../src/release-config.json').repository;
const release = JSON.parse(fs.readFileSync(path.join(root, 'dist/ci-release-assets.json')));
assert.equal(release.tag_name, `v${version}`);
assert.equal(release.url, `https://api.github.com/repos/${repository}/releases/${release.id}`);
if (!release.draft) assert.equal(release.html_url, `https://github.com/${repository}/releases/tag/v${version}`);
const key = createPrivateKey(fs.readFileSync(path.join(root, '.release/signing-private.pem')));
const publicKey = fs.readFileSync(path.join(root, 'assets/release-public.pem'));
assert.equal(createPublicKey(key).export({ type: 'spki', format: 'pem' }), publicKey.toString());
const notes = releaseNotes(fs.readFileSync(path.join(root, 'RELEASE_NOTES.md'), 'utf8'), version).slice(0, 12000);
const publishedAt = new Date().toISOString();
for (const [platform, arch, file, outputs] of [
  ['darwin', 'universal', `dist/Obla-${version}-universal.zip`, [['dist/latest-mac.json', 'universal'], ['dist/latest.json', 'arm64']]],
  ['win32', 'x64', `dist/windows/Obla-${version}-windows-x64.exe`, [['dist/windows/latest-windows.json', 'x64']]]
]) {
  const bytes = fs.readFileSync(path.join(root, file)), url = path.basename(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const asset = release.assets.find(asset => asset.name === url);
  assert(asset, `Missing CI asset: ${url}`);
  assert.equal(asset.size, bytes.length);
  assert.equal(asset.digest, `sha256:${sha256}`);
  assert.equal(asset.url, `https://api.github.com/repos/${repository}/releases/assets/${asset.id}`);
  if (!release.draft) assert.equal(asset.browser_download_url, `https://github.com/${repository}/releases/download/v${version}/${url}`);
  const base = { schema: 1, version, platform, arch, url, size: bytes.length, sha256, publishedAt, notes };
  for (const [output, targetArch] of outputs) {
    const manifest = { ...base, arch: targetArch };
    manifest.signature = sign(null, canonicalManifest(manifest), key).toString('base64');
    verifyManifest(manifest, publicKey, `https://github.com/${repository}/releases/download/v${version}/${path.basename(output)}`, { platform, arch: platform === 'win32' ? 'x64' : 'arm64' });
    fs.writeFileSync(path.join(root, output), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Signed and verified ${path.basename(output)} for ${version}`);
  }
}
