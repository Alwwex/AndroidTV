'use strict';
// Zkouška opravdového Google TV na Windows přes celou aplikaci: souhlas a stažení, spuštění,
// ovládání z „mobilu“, přepnutí do Edge a zpět, druhé spuštění. Trvá několik minut.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const WebSocket = require('ws');
const { GoogleTv } = require('../src/googletv');
const { createInput } = require('../src/input');

const shots = path.resolve('dist/shots');
fs.mkdirSync(shots, { recursive: true });
const dir = process.env.TELEVIZE_GTV_DIR || 'D:\\gtv';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'televize-'));
const env = { ...process.env, TELEVIZE_DATA: data, TELEVIZE_GTV_DIR: dir };
const input = createInput();
const started = Date.now();
const log = (...a) => console.log(`[${Math.round((Date.now() - started) / 1000)} s]`, ...a);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(what, fn, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* ještě ne */ }
    if (Date.now() > end) throw new Error(`Nedočkal jsem se: ${what}`);
    await wait(250);
  }
}
const screenshot = (name) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.join(shots, `${name}.png`)}')`]);
const tv = new GoogleTv({ dir, input });
const focus = async () => (/mCurrentFocus=.*?(\S+\/\S+)}/.exec((await tv.adb('shell', 'dumpsys window')).out) || [])[1] || '';

async function connect() {
  const { token } = await until('nastavení', () => JSON.parse(fs.readFileSync(path.join(data, 'nastaveni.json'), 'utf8')));
  const phone = { state: null };
  const ws = await until('ovladač', () => new Promise((resolve, reject) => {
    const s = new WebSocket('ws://127.0.0.1:8420/ws');
    s.on('error', reject);
    s.on('open', () => s.send(JSON.stringify({ t: 'auth', token })));
    s.on('message', (m) => { const msg = JSON.parse(m); if (msg.t === 'state') phone.state = msg; else log('zpráva', msg); resolve(s); });
  }));
  phone.send = (m) => ws.send(JSON.stringify(m));
  phone.current = (id, ms) => until(`na televizi je ${id}`, () => (phone.state.current || {}).id === id, ms);
  return phone;
}
const launch = () => spawn(path.resolve('node_modules/electron/dist/electron.exe'), ['.'], { env, stdio: 'inherit' });

(async () => {
  let app = launch();
  let phone = await connect();
  await wait(4000);
  screenshot('1-nabidka');
  phone.send({ t: 'key', k: 'ok' });
  log('souhlas a stahování');
  await wait(9000);
  screenshot('2-stahovani');
  await phone.current('googletv', 9 * 60000);
  log('Google TV je na televizi');
  await wait(25000);
  screenshot('3-google-tv');
  const foreground = input.foreground();
  const home = await focus();
  log('obrazovka', home);

  await tv.adb('shell', 'am start -a android.settings.SETTINGS');
  await until('nastavení Androidu', async () => /settings/i.test(await focus()));
  await wait(2000);
  for (const k of ['down', 'down', 'ok']) { phone.send({ t: 'key', k }); await wait(900); }
  screenshot('4-sipky');
  phone.send({ t: 'key', k: 'home' });
  await until('Domů v Google TV', async () => !/settings/i.test(await focus()));
  assert.equal(input.foreground(), foreground, 'ovládání z mobilu nesmí přepnout aktivní okno');
  log('šipky a Domů v pořádku');

  phone.send({ t: 'open', id: 'web' });
  await phone.current('web');
  await wait(8000);
  screenshot('5-edge');
  phone.send({ t: 'key', k: 'home' });
  await phone.current('googletv', 15000);
  await wait(4000);
  screenshot('6-zpet-v-google-tv');
  phone.send({ t: 'open', id: 'prehled' });
  await until('přehled', () => phone.state.current === null);
  await wait(3500);
  screenshot('7-prehled');
  log('přepínání v pořádku');

  const again = Date.now();
  execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  await wait(2000);
  app = launch();
  phone = await connect();
  await phone.current('googletv', 5 * 60000);
  log('druhé spuštění trvalo', Math.round((Date.now() - again) / 1000), 's');
  await wait(15000);
  screenshot('8-podruhe');
  for (const c of ['getprop persist.sys.locale', 'getprop ro.product.locale', 'settings put system system_locales cs-CZ; settings get system system_locales', 'cmd locale help 2>&1 | head -30', 'pm list packages | grep -iE "netflix|youtube|remote|drm"', 'dumpsys media.drm 2>&1 | head -20', 'free -m']) log(c, '\n', (await tv.adb('shell', c)).out.trim());
  log('HOTOVO');
  execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  process.exit(0);
})().catch((err) => {
  try { screenshot('chyba'); } catch { /* nevadí */ }
  console.error(err);
  process.exit(1);
});
