'use strict';
// Zkouška hotové aplikace na skutečných Windows: chová se jako mobil a ovládá testovací web v Edge.
// Použití: node test/windows-smoke.js [cesta k Televize.exe]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const WebSocket = require('ws');

const exe = path.resolve(process.argv[2] || 'dist/win-unpacked/Televize.exe');
const shots = path.resolve('dist/shots');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'televize-'));
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* ještě ne */ }
    if (Date.now() > end) throw new Error(`Nedočkal jsem se: ${what}`);
    await wait(200);
  }
}
function screenshot(name) {
  fs.mkdirSync(shots, { recursive: true });
  return execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.join(shots, `${name}.png`)}'); $p=$i.GetPixel($b.Width*0.9,$b.Height-12); $p.R+$p.G+$p.B`], { encoding: 'utf8' }).trim();
}

const events = [];
const page = (name, body) => `<!doctype html><meta charset=utf-8><title>${name}</title><body style="background:#264;color:#fff;font:40px sans-serif">${body}
<script>const say=(e)=>fetch('/log',{method:'POST',body:JSON.stringify({page:'${name}',...e})});
addEventListener('pageshow',()=>setTimeout(()=>say({e:'show',w:innerWidth,h:innerHeight,sw:screen.width,sh:screen.height}),300));
addEventListener('resize',()=>say({e:'size',w:innerWidth,h:innerHeight,sw:screen.width,sh:screen.height}));
addEventListener('keydown',(k)=>say({e:'key',k:k.key}));addEventListener('click',()=>say({e:'click'}));
addEventListener('mousemove',()=>{if(!window.m){window.m=1;say({e:'mouse'})}});
const i=document.querySelector('input');if(i){i.focus();i.oninput=()=>say({e:'text',v:i.value})}</script>`;
const site = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { events.push(JSON.parse(body)); res.end(); });
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(req.url === '/dalsi' ? page('dalsi', 'Druhá stránka') : page('prvni', 'První <input> <a href="/dalsi">dál</a>'));
});

(async () => {
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  const app = spawn(exe, [], { env: { ...process.env, TELEVIZE_DATA: data }, stdio: 'inherit' });
  let failed = null;
  try {
    const { token } = await until('nastavení', () => JSON.parse(fs.readFileSync(path.join(data, 'nastaveni.json'), 'utf8')), 40000);
    let state = null;
    const ws = await until('ovladač', () => new Promise((resolve, reject) => {
      const s = new WebSocket('ws://127.0.0.1:8420/ws');
      s.on('error', reject);
      s.on('open', () => s.send(JSON.stringify({ t: 'auth', token })));
      s.on('message', (m) => { const msg = JSON.parse(m); if (msg.t === 'state') state = msg; else console.log('zpráva', msg); resolve(s); });
    }), 40000);
    const send = (m) => ws.send(JSON.stringify(m));
    const seen = (match, what) => until(what, () => events.find((ev) => Object.entries(match).every(([k, v]) => ev[k] === v)));
    await wait(3000);
    screenshot('1-domu');

    send({ t: 'add', name: 'Zkouška', url: `http://localhost:${site.address().port}/` });
    const custom = await until('vlastní aplikace', () => state.apps.find((a) => a.custom));
    send({ t: 'open', id: custom.id });
    await seen({ page: 'prvni', e: 'show' }, 'web se otevřel');
    await wait(7000);
    const size = events.filter((e) => e.w).at(-1);
    console.log('Velikost okna', size);
    screenshot('2-web');
    assert.deepEqual([size.w, size.h], [size.sw, size.sh], 'web má být přes celou obrazovku');

    send({ t: 'text', v: 'Příliš žluťoučký' });
    await seen({ e: 'text', v: 'Příliš žluťoučký' }, 'text z mobilu');
    send({ t: 'key', k: 'backspace' });
    await seen({ e: 'text', v: 'Příliš žluťoučk' }, 'mazání');
    send({ t: 'key', k: 'down' });
    await seen({ e: 'key', k: 'ArrowDown' }, 'šipka');
    send({ t: 'move', dx: -300, dy: -300 });
    await seen({ e: 'mouse' }, 'myš');
    send({ t: 'click' });
    await seen({ e: 'click' }, 'kliknutí');
    console.log('Klávesy, text a myš: v pořádku');

    // Odkaz jen šipkami a OK, pak Zpět.
    events.length = 0;
    send({ t: 'key', k: 'tab' }); await wait(300);
    for (let i = 0; i < 3 && !events.some((e) => e.page === 'dalsi'); i += 1) { send({ t: 'key', k: 'ok' }); await wait(1500); if (!events.some((e) => e.page === 'dalsi')) { send({ t: 'key', k: 'tab' }); await wait(300); } }
    await seen({ page: 'dalsi', e: 'show' }, 'odkaz přes OK');
    events.length = 0;
    send({ t: 'key', k: 'back' });
    await seen({ page: 'prvni', e: 'show' }, 'tlačítko Zpět');
    console.log('Odkaz a Zpět: v pořádku');

    send({ t: 'key', k: 'home' });
    await until('návrat domů', () => state.current === null);
    await wait(3500);
    const corner = Number(screenshot('3-zpet-doma')); // jas dole, kde bývá hlavní panel
    assert.ok(corner < 150, `domovskou obrazovku překrývá hlavní panel (jas ${corner})`);

    send({ t: 'open', id: 'youtube' });
    await until('YouTube', () => state.current && state.current.id === 'youtube');
    await wait(15000);
    screenshot('4-youtube');
    // Zavření okna jinak než přes Domů nás taky vrátí na domovskou obrazovku.
    execFileSync('powershell', ['-NoProfile', '-Command', "(New-Object -ComObject WScript.Shell).SendKeys('%{F4}')"]);
    await until('návrat po zavření okna', () => state.current === null);
    console.log('Návrat na domovskou obrazovku: v pořádku');
    ws.close();
  } catch (err) {
    failed = err;
    try { screenshot('chyba'); } catch { /* nevadí */ }
    console.error('Poslední události:', events.slice(-15));
  }
  try { execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* už neběží */ }
  site.close();
  if (failed) { console.error(failed); process.exit(1); }
  console.log('HOTOVO');
  process.exit(0);
})();
