'use strict';
const { app, BrowserWindow, shell, dialog } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'obla-attachments-'));
app.setPath('userData', profile);
BrowserWindow.prototype.show = function () {};
const external = [], requests = [], downloads = [];
shell.openExternal = async url => { external.push(url); };
dialog.showMessageBox = async () => ({ response: 0 });
const fixture = '<!doctype html><meta charset="utf-8"><title>Download fixture</title><body>Attachment fixture</body>';
app.on('session-created', ses => {
  ses.protocol.handle('https', request => {
    const url = new URL(request.url);
    if (url.hostname === 'web.max.ru') return new Response(fixture, { headers: { 'content-type': 'text/html' } });
    requests.push({ session: ses, url: request.url });
    if (url.pathname === '/redirect') return new Response(null, { status: 302, headers: { location: 'https://files.fixture.invalid/report' } });
    return new Response('Attachment fixture bytes', { headers: { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="server.txt"' } });
  });
  ses.on('will-download', (_event, item) => {
    const target = path.join(profile, `download-${downloads.length}.txt`);
    const record = { target, options: null, urls: item.getURLChain() };
    downloads.push(record); item.setSavePath(target);
    queueMicrotask(() => { record.options = item.getSaveDialogOptions(); });
    item.once('done', (_event, state) => { record.state = state; });
  });
});
const client = require(process.argv.includes('--packaged')
  ? (process.platform === 'darwin' ? '../dist/mac-universal/Maxweb.app/Contents/Resources/app.asar/src/main.cjs'
    : '../dist/windows/win-unpacked/resources/app.asar/src/main.cjs') : '../src/main.cjs');
const deadline = setTimeout(() => { console.error('FAIL: attachment test timeout'); app.exit(1); }, 40000);
async function wait(check, label) { for (let n = 0; n < 200; n++) { if (await check()) return; await new Promise(r => setTimeout(r, 30)); } throw Error('Timed out: ' + label); }
async function download(contents, expression, bytes = 'Attachment fixture bytes') {
  const n = downloads.length;
  await contents.executeJavaScript(expression);
  await wait(() => downloads[n]?.state, 'download');
  assert.equal(downloads[n].state, 'completed');
  assert.equal(fs.readFileSync(downloads[n].target, 'utf8'), bytes);
  assert.equal(contents.getURL(), 'https://web.max.ru/');
  return downloads[n];
}
const anchor = (url, filename, target = '_self') => `(()=>{const a=document.createElement('a');a.href=${JSON.stringify(url)};a.download=${JSON.stringify(filename)};a.target=${JSON.stringify(target)};document.body.append(a);a.click();a.remove()})()`;
client.ready.then(async () => {
  const primary = client.getAccountContents();
  await wait(() => !primary.isLoading(), 'primary MAX fixture');
  const first = await download(primary, anchor('https://files.fixture.invalid/report', 'Отчёт.pdf'));
  assert.equal(path.basename(first.options.defaultPath), 'Отчёт.pdf');
  const secondID = client.addAccount('Другой MAX').activeAccountId, second = client.getAccountContents(secondID);
  await wait(() => !second.isLoading(), 'second MAX fixture');
  const redirected = await download(second, anchor('https://files.fixture.invalid/redirect', 'Вложение.txt', '_blank'));
  assert.equal(path.basename(redirected.options.defaultPath), 'Вложение.txt');
  assert.equal(requests[0].session, client.getSession('default'));
  assert.equal(requests.at(-1).session, client.getSession(secondID));
  await download(primary, `(()=>{const url=URL.createObjectURL(new Blob(['local blob'],{type:'text/plain'}));${anchor('PLACEHOLDER', 'Локальный.txt').replace('"PLACEHOLDER"', 'url')};URL.revokeObjectURL(url)})()`, 'local blob');
  await download(primary, `(()=>{const url=URL.createObjectURL(new Blob(['popup blob'],{type:'text/plain'}));window.open(url,'_blank')})()`, 'popup blob');
  assert.deepEqual(external, [], 'Attachments must not open a browser');
  await primary.executeJavaScript(`(()=>{const a=document.createElement('a');a.href='https://example.com/ordinary';a.target='_blank';document.body.append(a);a.click()})()`);
  await wait(() => external.length === 1, 'ordinary external link');
  assert.equal(external[0], 'https://example.com/ordinary');
  assert.equal(downloads.length, 4, 'Exactly one download per click');
  client.getSecurity().locked = true;
  await primary.executeJavaScript(anchor('https://files.fixture.invalid/blocked', 'blocked.txt'));
  await new Promise(r => setTimeout(r, 150));
  assert.equal(downloads.length, 4, 'Locked app must not initiate an attachment download');
  assert.equal(external.length, 1, 'Locked download must not fall back to the browser');
  console.log('PASS: cross-origin MAX attachments, suggested Unicode names, redirects, account sessions, native blobs/revocation, blob popups, ordinary browser links and locked app');
  clearTimeout(deadline); app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
