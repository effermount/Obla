'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
if (!process.versions.electron) {
  const temporary = fs.realpathSync.native(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(temporary, 'obla-letters-'));
  let status = 1;
  try {
    const result = require('node:child_process').spawnSync(require('electron'), [__filename, ...process.argv.slice(2)], {
      stdio: 'inherit', timeout: 25000, env: { ...process.env, OBLA_LETTERS_FIXTURE: profile }
    });
    status = result.status ?? 1;
  } finally {
    const resolved = fs.realpathSync.native(profile), relative = path.relative(temporary, resolved);
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.equal(path.dirname(resolved), temporary);
    assert(path.basename(resolved).startsWith('obla-letters-'));
    assert(!fs.lstatSync(profile).isSymbolicLink());
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  process.exit(status);
}
const { app, BrowserWindow, nativeImage } = require('electron');
const profile = process.env.OBLA_LETTERS_FIXTURE;
assert(profile, 'Run this fixture through Node so its private profile is cleaned up');
app.setPath('userData', profile);
BrowserWindow.prototype.show = function () {};
assert.equal(require('../src/feature-flags.json').profileAvatars, false);
const cached = nativeImage.createFromBitmap(Buffer.alloc(16, 110), { width: 2, height: 2 }).toDataURL();
const records = [
  { id: 'default', service: 'max', name: 'Old MAX', customName: false, avatar: cached },
  { id: '11111111-1111-4111-8111-111111111111', service: 'telegram', name: 'Old TG', customName: false, avatar: cached },
  { id: '22222222-2222-4222-8222-222222222222', service: 'whatsapp', name: 'Old WA', customName: false, avatar: cached },
  { id: '33333333-3333-4333-8333-333333333333', service: 'vk', name: 'Old VK', customName: false, avatar: cached }
];
require('../src/store.cjs').createStore(profile).set({ accounts: records });
const names = ['Анна MAX', 'Борис Telegram', 'Вера WhatsApp', 'Глеб VK'];
const fixtures = {
  'web.max.ru': `const r=indexedDB.open('max-db-26-123',1);r.onupgradeneeded=()=>r.result.createObjectStore('viewer',{keyPath:'id'});r.onsuccess=()=>{const db=r.result,tx=db.transaction('viewer','readwrite');tx.objectStore('viewer').put({id:'',model:{contact:{id:'123',names:[{type:'ONEME',firstName:'Анна',lastName:'MAX'}],baseUrl:'https://web.max.ru/obla-avatar.png'}}});tx.oncomplete=()=>db.close();};`,
  'web.telegram.org': `window.rootScope={myId:'123',managers:{appUsersManager:{getSelf:async()=>({id:'123',first_name:'Борис',last_name:'Telegram',photo:{_:'userProfilePhoto',photo_id:'photo'}})},appAvatarsManager:{loadAvatar:()=>{window.avatarLoads++;throw Error('Avatar disabled');}}}};`,
  'web.whatsapp.com': `window.wid={_serialized:'123@c.us',toString(){return this._serialized;}};window.require=name=>{if(/ProfilePic|Collections/.test(name)){window.avatarLoads++;throw Error('Avatar disabled');}if(name==='WAWebUserPrefsMeUser')return {getMaybeMePnUser:()=>window.wid};if(name==='WAWebUserPrefsGeneral')return {getPushname:()=>'Вера WhatsApp'};throw Error('Unexpected module');};`,
  'web.vk.me': `window.vkmeConfig={vkid:123,user:{id:123,first_name:'Глеб',last_name:'VK',photo_100:'https://sun.userapi.com/obla-avatar.png'}};`
};
let photoRequests = 0, nativeRequests = 0;
globalThis.fetch = async () => { nativeRequests++; throw Error('Fixture must not fetch native avatars'); };
app.on('session-created', ses => ses.protocol.handle('https', request => {
  const url = new URL(request.url);
  if (url.pathname.includes('obla-avatar')) { photoRequests++; return new Response(null, { status: 403 }); }
  assert(fixtures[url.hostname], 'No external fixture traffic');
  return new Response(`<!doctype html><meta charset="utf-8"><body><script>window.avatarLoads=0;${fixtures[url.hostname]}</script>`, { headers: { 'content-type': 'text/html;charset=utf-8' } });
}));
const client = require(process.argv.includes('--packaged')
  ? (process.platform === 'darwin' ? '../dist/mac-universal/Maxweb.app/Contents/Resources/app.asar/src/main.cjs'
    : '../dist/windows/win-unpacked/resources/app.asar/src/main.cjs') : '../src/main.cjs');
const deadline = setTimeout(() => app.exit(1), 20000);
async function wait(check, label) { for (let i=0;i<300;i++){if(await check())return;await new Promise(r=>setTimeout(r,25));}throw Error(label); }
client.ready.then(async () => {
  const shell=client.getMainWindow().webContents;
  await wait(()=>!shell.isLoading(),'Shell did not load');
  await wait(()=>client.getState().accounts.every((a,i)=>a.name===names[i]),'Automatic names must still update in all four services');
  assert.equal(client.getState().features.profileAvatars, false);
  assert(client.getState().accounts.every(a=>a.avatar===''), 'Cached photos must not enter the sidebar state');
  for(const record of records){const contents=client.getAccountContents(record.id);assert.equal(await contents.executeJavaScript('window.avatarLoads'),0);}
  const vk=client.getAccountContents(records[3].id);
  await assert.rejects(vk.executeJavaScript('window.__maxwebProfile.readAvatar("https://sun.userapi.com/obla-avatar.png")'),/отключено/);
  await assert.rejects(vk.executeJavaScript('Promise.resolve().then(()=>window.__maxwebProfile.localAvatar("blob:https://web.vk.me/fixture"))'),/disabled/);
  // Even an old cached image sent to the renderer cannot replace the initials.
  for(const collapsed of [false,true]){
    await shell.executeJavaScript(`window.maxwebShell.collapse(${collapsed})`);
    shell.send('shell:state',{...client.getState(),accounts:client.getState().accounts.map(a=>({...a,avatar:cached}))});
    await wait(()=>shell.executeJavaScript(`document.querySelectorAll('.account-row').length===4&&document.body.classList.contains('collapsed')===${collapsed}`),'Sidebar layout did not settle');
    assert.equal(await shell.executeJavaScript('document.querySelectorAll(".avatar img").length'),0);
    assert.deepEqual(await shell.executeJavaScript('Array.from(document.querySelectorAll(".avatar-initials"),el=>el.textContent)'),['АM','БT','ВW','ГV']);
  }
  client.renameAccount('default','Моё имя');
  await client.getAccountContents('default').executeJavaScript('new Promise(r=>setTimeout(r,5100))');
  assert.equal(client.getState().accounts[0].name,'Моё имя','Manual name must retain priority');
  assert.equal(photoRequests,0);assert.equal(nativeRequests,0);
  assert(require('../src/store.cjs').createStore(profile).get().accounts.every(a=>a.avatar===cached),'Feature switch must preserve cached data for later re-enabling');
  console.log('PASS: all four names update; no photo requests/loaders/IPC/decoding; cached photos stay hidden in both layouts; initials and manual names remain');
  clearTimeout(deadline);app.quit();
}).catch(error=>{console.error(error);app.exit(1);});
