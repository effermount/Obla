'use strict';
// Offline fixture only: never uses an installed profile or real MAX credentials.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict');
const phase = process.argv[2] || 'seed';
const profile = process.env.OBLA_MAX_STORAGE_FIXTURE || fs.mkdtempSync(path.join(os.tmpdir(), 'obla-max-storage-'));
app.setPath('userData', profile);
BrowserWindow.prototype.show = function () {};
let resolveAvatar;
const avatarReady = new Promise(resolve => { resolveAvatar = resolve; });
let avatarRequested = false;
const png = nativeImage.createFromBitmap(Buffer.alloc(16, 120), { width: 2, height: 2 }).toPNG();
const seed = `
localStorage.setItem('__oneme_device_id','synthetic-device');
localStorage.setItem('__oneme_auth','synthetic-auth');
const r=indexedDB.open('max-db-22-1234',1);
r.onupgradeneeded=()=>{r.result.createObjectStore('viewer',{keyPath:'id'});r.result.createObjectStore('auth-fixture');};
r.onsuccess=()=>{const db=r.result;const tx=db.transaction(['viewer','auth-fixture'],'readwrite');tx.objectStore('viewer').put({id:'',model:{contact:{id:'1234',names:[{type:'ONEME',firstName:'Fixture'}],baseUrl:'https://web.max.ru/slow-avatar.png'}}});tx.objectStore('auth-fixture').put('synthetic-cache','fixture');tx.oncomplete=()=>{db.close();window.fixtureReady=true;};};
`;
const fixture = `<!doctype html><meta charset="utf-8"><title>Offline MAX storage fixture</title><body>Fixture<script>
${phase === 'seed' ? seed : 'window.fixtureReady=true;'}
</script>`;
app.on('session-created', ses => ses.protocol.handle('https', async request => {
  const url = new URL(request.url);
  assert.equal(url.origin, 'https://web.max.ru', 'Fixture must not contact external servers');
  if (url.pathname === '/diagnostic.js') return new Response("console.error('[0] cmd errored [0x13 login.token] SYNTHETIC_PRIVATE_DETAIL');console.error('[0] cmd errored [0x13 login.token] DUPLICATE_DETAIL')", { headers: { 'content-type': 'text/javascript' } });
  if (url.pathname === '/slow-avatar.png') { avatarRequested = true; if (phase === 'seed') await avatarReady; return new Response(png, { headers: { 'content-type': 'image/png' } }); }
  return new Response(fixture, { headers: { 'content-type': 'text/html;charset=utf-8' } });
}));
// Exercise the retained avatar implementation explicitly in this fixture.
require('../src/feature-flags.json').profileAvatars = true;
const client = require('../src/main.cjs');
const deadline = setTimeout(() => app.exit(1), 20000);
async function wait(check, timeout, label) { const start=Date.now();while(Date.now()-start<timeout){if(await check())return;await new Promise(r=>setTimeout(r,25));}throw Error(label); }
client.ready.then(async () => {
  const contents = client.getAccountContents();
  await wait(() => !contents.isLoading(), 4000, 'Fixture did not load');
  await wait(() => contents.executeJavaScript('window.fixtureReady===true'), 2000, 'Fixture storage not ready');
  if (phase === 'seed') {
    await client.getSession().cookies.set({ url: 'https://web.max.ru/', name: 'synthetic-session', value: 'retained', secure: true, expirationDate: Date.now()/1000+3600 });
    await wait(() => avatarRequested, 8000, 'Own profile adapter did not request the slow avatar');
    await contents.executeJavaScript(`(()=>{const r=indexedDB.open('max-db-22-1234',2);r.onblocked=()=>{window.upgradeBlocked=true;};r.onupgradeneeded=()=>r.result.createObjectStore('migration-marker');r.onsuccess=()=>{r.result.close();window.upgradeCompleted=true;};})()`);
    await wait(() => contents.executeJavaScript('window.upgradeCompleted===true'), 1000, 'MAX database upgrade is blocked while Obla waits for the avatar');
    assert.equal(await contents.executeJavaScript('window.upgradeBlocked===true'), false);
    assert.deepEqual(await contents.executeJavaScript(`[localStorage.getItem('__oneme_device_id'),localStorage.getItem('__oneme_auth')]`), ['synthetic-device','synthetic-auth']);
    resolveAvatar();
  } else {
    assert.equal((await client.getSession().cookies.get({name:'synthetic-session'}))[0]?.value,'retained');
    assert.deepEqual(await contents.executeJavaScript(`[localStorage.getItem('__oneme_device_id'),localStorage.getItem('__oneme_auth')]`), ['synthetic-device','synthetic-auth']);
  }
  await wait(() => client.getState().accounts[0].avatar, 3000, 'Avatar must still load after releasing the DB');
  const cached = await contents.executeJavaScript(`new Promise((resolve,reject)=>{const r=indexedDB.open('max-db-22-1234');r.onsuccess=()=>{const db=r.result;const tx=db.transaction('auth-fixture','readonly');const get=tx.objectStore('auth-fixture').get('fixture');get.onsuccess=()=>resolve(get.result);tx.oncomplete=()=>db.close();};r.onerror=()=>reject(r.error);})`);
  assert.equal(cached,'synthetic-cache');
  if (phase === 'seed') {
    await contents.executeJavaScript(`(()=>{const script=document.createElement('script');script.src='https://web.max.ru/diagnostic.js';document.body.append(script);})()`);
    const logFile = path.join(profile, 'auth-diagnostics.json');
    await wait(() => fs.existsSync(logFile), 1000, 'Redacted auth diagnostic was not recorded');
    await contents.executeJavaScript(`(()=>{const frame=document.createElement('iframe');frame.onload=()=>{window.frameFixtureReady=true;};frame.srcdoc='<script>console.error("[0] cmd errored [0x13 login.flood] IFRAME_PRIVATE_DETAIL")</script>';document.body.append(frame);})()`);
    await wait(() => contents.executeJavaScript('window.frameFixtureReady===true'), 1000, 'Iframe fixture did not load');
    const text = fs.readFileSync(logFile, 'utf8'), rows = JSON.parse(text);
    assert.equal(rows.length, 1, 'Duplicate errors and iframe logs must be ignored');
    assert.equal(rows[0].code, 'login.token');
    assert.deepEqual(Object.keys(rows[0]).sort(), ['accountId','code','platform','time','version']);
    assert(!/PRIVATE|DETAIL|synthetic-auth|synthetic-device/.test(text), 'No raw console text or auth values in diagnostics');
    console.log('PASS: real console diagnostics redact private text, deduplicate and reject iframe logs');
  }

  console.log(phase === 'seed' ? 'PASS: MAX schema upgrade remains unblocked during slow avatar fetch; device ID, auth and cache untouched; avatar still loads' : 'PASS: normal app restart retains the synthetic MAX device ID, auth, cookie and migrated cache');
  clearTimeout(deadline);app.quit();
}).catch(error=>{resolveAvatar();console.error(error);app.exit(1);});
