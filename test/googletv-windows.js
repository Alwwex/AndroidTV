'use strict';
// Zkouška opravdového Google TV na Windows: stáhne ho, spustí a ovládá. Trvá několik minut.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { GoogleTv } = require('../src/googletv');
const { createInput } = require('../src/input');

const shots = path.resolve('dist/shots');
fs.mkdirSync(shots, { recursive: true });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const input = createInput();
const desktop = (name) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.join(shots, `${name}.png`)}'); \"$($b.Width)x$($b.Height)\"`], { encoding: 'utf8' }).trim();

(async () => {
  let last = '';
  const started = Date.now();
  const tv = new GoogleTv({
    dir: process.env.TELEVIZE_GTV_DIR || 'D:\\gtv',
    input,
    extraArgs: (process.env.TELEVIZE_GTV_ARGS || '').split(' ').filter(Boolean),
    onChange() { const t = `${tv.status.state} ${tv.status.text}`; if (t !== last && !/[1-9] %/.test(t)) console.log(`${Math.round((Date.now() - started) / 1000)} s`, t); last = t; },
  });
  await tv.install();
  const size = desktop('0-plocha');
  const [w, h] = size.split('x').map(Number);
  console.log('Obrazovka', size);
  tv.show({ x: 0, y: 0, width: w, height: h });
  const starting = tv.start();
  await wait(30000);
  console.log('Okna', JSON.stringify(input.windows().filter((x) => x.title && x.visible).map((x) => ({ ...x, rect: input.rect(x.hwnd) }))));
  desktop('1-start');
  await starting;
  console.log(tv.log.slice(-2500));
  if (!tv.running) process.exit(1);
  await wait(40000);
  desktop('2-domu');
  console.log('Okna', JSON.stringify(input.windows().filter((x) => x.title && x.visible).map((x) => ({ ...x, rect: input.rect(x.hwnd) }))));
  console.log((await tv.adb('shell', 'dumpsys window | grep -E mCurrentFocus; pm list packages | grep -E "vending|tvlauncher|tv.remote|netflix|youtube|setupwraith|widevine"; wm size; getprop ro.build.version.release')).out);
  for (const k of ['down', 'right', 'right']) { tv.key(k); await wait(700); }
  desktop('3-sipky');
  tv.key('home'); await wait(3000);
  await tv.adb('shell', 'am start -a android.intent.action.VIEW -d market://details?id=com.netflix.ninja');
  await wait(15000);
  desktop('4-obchod');
  console.log((await tv.adb('shell', 'dumpsys window | grep -E mCurrentFocus')).out);
  const t = Date.now();
  await tv.stop();
  console.log('Vypnuto za', Date.now() - t, 'ms', tv.status);
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
