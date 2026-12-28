'use strict';
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// Kód necháváme i v adrese, aby fungovala stránka uložená na plochu (iPhone má pro ni zvláštní úložiště).
const storage = { get() { try { return localStorage.token; } catch { return ''; } }, set(v) { try { localStorage.token = v; } catch { /* anonymní režim */ } } };
let token = location.hash.slice(1) || storage.get() || '';

let ws = null;
let state = null;
let editing = false;
let retry = null;
let lastSeen = 0;

function lost(text) { $('#lost p').textContent = text; $('#lost').hidden = !text; }

function connect() {
  clearTimeout(retry);
  if (!token) { lost('Naskenuj QR kód na televizi. Najdeš ho v Nastavení → Mobil jako ovladač.'); return; }
  if (ws) { ws.onclose = null; ws.close(); }
  const socket = new WebSocket(`ws://${location.host}/ws`);
  ws = socket;
  lastSeen = Date.now();
  socket.onopen = () => socket.send(JSON.stringify({ t: 'auth', token }));
  socket.onmessage = (e) => {
    lastSeen = Date.now();
    const msg = JSON.parse(e.data);
    if (msg.t === 'state') { state = msg; storage.set(token); lost(''); render(); }
    if (msg.t === 'error') toast(msg.text);
  };
  socket.onclose = (e) => {
    ws = null;
    if (e.code === 4001) { token = ''; storage.set(''); lost('Tenhle mobil už není spárovaný. Naskenuj QR kód na televizi znovu.'); return; }
    lost('Počítač neodpovídá. Je zapnutý a mobil na stejné Wi‑Fi?');
    retry = setTimeout(connect, 2500);
  };
}

function send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
setInterval(() => {
  if (!ws) return;
  if (Date.now() - lastSeen > 12000) { ws.onclose({ code: 0 }); return; }
  send({ t: 'ping' });
}, 4000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
addEventListener('hashchange', () => { token = location.hash.slice(1) || token; connect(); });
$('#lost button').onclick = connect;

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4000);
}

function render() {
  $('#status').textContent = state.current ? state.current.name : 'Domovská obrazovka';
  const box = $('#apps');
  box.replaceChildren();
  let row = '';
  for (const app of state.apps) {
    if (app.hidden && !editing) continue;
    if (app.row !== row) { row = app.row; const h = document.createElement('h2'); h.textContent = row; box.append(h); }
    const b = document.createElement('button');
    b.textContent = app.name;
    b.style.setProperty('--tile', app.color);
    if (editing) {
      const small = document.createElement('small');
      small.textContent = app.custom ? 'Klepnutím smazat' : app.hidden ? 'Skryté' : 'Zobrazené';
      b.append(small);
      b.classList.toggle('off', app.hidden);
      b.onclick = () => {
        if (!app.custom) send({ t: 'hide', id: app.id, hidden: !app.hidden });
        else if (confirm(`Smazat ${app.name}?`)) send({ t: 'remove', id: app.id });
      };
    } else b.onclick = () => { send({ t: 'open', id: app.id }); tab('keys'); };
    box.append(b);
  }
  $('#edit').textContent = editing ? 'Hotovo' : 'Upravit seznam';
}

function tab(name) {
  for (const b of $$('nav button')) b.setAttribute('aria-current', b.dataset.tab === name);
  for (const s of $$('main > section')) s.hidden = s.id !== `tab-${name}`;
  $('#controls').hidden = name === 'apps';
}
for (const b of $$('nav button')) b.onclick = () => tab(b.dataset.tab);
$('#edit').onclick = () => { editing = !editing; render(); };

// Tlačítka: reagují hned při dotyku, šipky a hlasitost se při držení opakují.
for (const b of $$('[data-key]')) {
  let timer;
  const press = () => send({ t: 'key', k: b.dataset.key });
  const stop = () => { clearTimeout(timer); clearInterval(timer); b.classList.remove('down'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stop();
    b.classList.add('down');
    if (navigator.vibrate) navigator.vibrate(12);
    press();
    if ('repeat' in b.dataset) timer = setTimeout(() => { timer = setInterval(press, 130); }, 420);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(type, stop);
  b.addEventListener('click', (e) => { if (e.detail === 0) press(); }); // klávesnice a čtečky
}
addEventListener('contextmenu', (e) => e.preventDefault());

// Touchpad
const pad = $('#pad');
const fingers = new Map();
let moved = 0;
let started = 0;
let most = 0;
let dx = 0; let dy = 0; let sy = 0; let frame = 0;
function flush() {
  frame = 0;
  if (dx || dy) send({ t: 'move', dx: Math.round(dx), dy: Math.round(dy) });
  if (sy) send({ t: 'scroll', dy: Math.round(sy) });
  dx = 0; dy = 0; sy = 0;
}
pad.addEventListener('pointerdown', (e) => {
  pad.setPointerCapture(e.pointerId);
  if (!fingers.size) { moved = 0; most = 0; started = Date.now(); }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  most = Math.max(most, fingers.size);
});
pad.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const mx = e.clientX - f.x;
  const my = e.clientY - f.y;
  f.x = e.clientX; f.y = e.clientY;
  moved += Math.hypot(mx, my);
  if (moved < 6) return;
  if (most > 1) sy += my * 3;
  else {
    const speed = 1.6 + Math.min(3, Math.hypot(mx, my) / 8); // rychlejší tah = delší skok
    dx += mx * speed; dy += my * speed;
  }
  if (!frame) frame = requestAnimationFrame(flush);
});
const lift = (e) => {
  if (!fingers.delete(e.pointerId) || fingers.size || e.type === 'pointercancel') return;
  if (moved < 6 && Date.now() - started < 400) {
    if (navigator.vibrate) navigator.vibrate(12);
    send({ t: 'click', b: most > 1 ? 'right' : 'left' });
  }
};
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);

$('#type').onsubmit = (e) => {
  e.preventDefault();
  const field = e.target.elements.text;
  if (field.value) send({ t: 'text', v: field.value });
  else send({ t: 'key', k: 'ok' });
  field.value = '';
};
$('#add').onsubmit = (e) => {
  e.preventDefault();
  const { name, url } = e.target.elements;
  send({ t: 'add', name: name.value, url: url.value });
  e.target.reset();
};

$('#power').onclick = () => $('#power-menu').showModal();
for (const b of $$('[data-power]')) {
  b.onclick = () => { $('#power-menu').close(); if (b.dataset.power) send({ t: 'power', a: b.dataset.power }); };
}

connect();
