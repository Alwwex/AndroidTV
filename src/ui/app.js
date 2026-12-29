'use strict';
const api = window.televize;
const $ = (sel) => document.querySelector(sel);
const AMBIENT_AFTER = 5 * 60 * 1000;

let data = null;
let rows = []; // [{ el, strip, tiles: [{ el, item }] }]
let focus = { row: 0, col: 0 };
let running = null;
let confirming = null;

const settingItems = (s) => [
  { id: 'phone', name: 'Mobil jako ovladač', value: 'Ukázat QR kód', desc: 'Naskenuj kód a ovládej televizi mobilem' },
  { id: 'display', name: 'Obrazovka', value: s.display, desc: 'Na které obrazovce se má televize ukazovat' },
  s.canAutostart && { id: 'autostart', name: 'Spouštět s Windows', value: s.autostart ? 'Zapnuto' : 'Vypnuto', desc: 'Po zapnutí počítače je televize hned připravená' },
  s.googleTv !== null && { id: 'googleTv', name: 'Po zapnutí ukázat', value: s.googleTv ? 'Google TV' : 'Tenhle přehled', desc: 'Co se na televizi objeví jako první' },
  { id: 'keepAwake', name: 'Nechat počítač vzhůru', value: s.keepAwake ? 'Zapnuto' : 'Vypnuto', desc: 'Obraz na HDMI nezhasne, dokud je televize zobrazená' },
  { id: 'forget', name: 'Odpojit mobily', value: 'Vytvořit nový kód', desc: 'Všechny spárované mobily se budou muset připojit znovu', confirm: true },
  { id: 'hide', name: 'Skrýt', value: 'Zpět na plochu Windows', desc: 'Vrátíš se přes ikonu u hodin nebo tlačítkem Domů v mobilu' },
  { id: 'sleep', name: 'Uspat počítač', value: 'Režim spánku', desc: 'Počítač se uspí', confirm: true },
  { id: 'shutdown', name: 'Vypnout počítač', value: 'Vypnout', desc: 'Počítač se úplně vypne', confirm: true },
].filter(Boolean).map((i) => ({ ...i, setting: true, color: '#39415a' }));

function render() {
  document.body.classList.toggle('iso', data.settings.iso); // s vlastním ISO je vidět jen Android TV
  const groups = new Map();
  for (const app of data.apps) {
    if (!groups.has(app.row)) groups.set(app.row, []);
    groups.get(app.row).push(app);
  }
  groups.set('Nastavení', settingItems(data.settings));

  const track = document.createElement('div');
  track.id = 'track';
  rows = [...groups].map(([title, items], r) => {
    const el = document.createElement('section');
    const h = document.createElement('h2');
    h.textContent = title;
    const strip = document.createElement('div');
    strip.className = 'strip';
    const tiles = items.map((item, c) => {
      const b = document.createElement('button');
      b.className = item.setting ? 'tile setting' : 'tile';
      b.tabIndex = -1;
      b.append(item.name);
      if (item.setting) {
        const small = document.createElement('small');
        small.textContent = item.value;
        b.append(small);
      } else b.style.setProperty('--tile', item.color);
      b.addEventListener('mousemove', (e) => { if ((e.movementX || e.movementY) && (focus.row !== r || focus.col !== c)) moveTo(r, c); });
      b.addEventListener('click', () => { moveTo(r, c); activate(); });
      strip.append(b);
      return { el: b, item };
    });
    el.append(h, strip);
    track.append(el);
    return { el, strip, tiles };
  });
  $('#rows').replaceChildren(track);

  const { remote } = data;
  $('#pair').hidden = data.paired || !remote;
  for (const img of document.querySelectorAll('img[alt^="QR"]')) { img.hidden = !remote; if (remote) img.src = remote.qr; }
  $('#phone-address').textContent = remote
    ? `Mobil se neumí připojit? Povol aplikaci Televize v bráně firewall systému Windows. Adresa: ${remote.address}`
    : 'Počítač teď není připojený k domácí síti.';
  moveTo(Math.min(focus.row, rows.length - 1), focus.col);
}

function moveTo(row, col) {
  confirming = null;
  document.querySelectorAll('.confirm').forEach((el) => {
    el.classList.remove('confirm');
    el.lastElementChild.textContent = settingItems(data.settings).find((i) => i.name === el.firstChild.data).value;
  });
  document.querySelector('.tile.focus')?.classList.remove('focus');
  document.querySelector('section.active')?.classList.remove('active');
  const current = rows[row];
  focus = { row, col: Math.max(0, Math.min(col, current.tiles.length - 1)) };
  const { el, item } = current.tiles[focus.col];
  el.classList.add('focus');
  current.el.classList.add('active');

  // Vybraná dlaždice zůstává celá na obrazovce.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const over = el.offsetLeft + el.offsetWidth + 6 * rem - innerWidth;
  current.shift = Math.max(0, over);
  current.strip.style.transform = `translateX(${-current.shift}px)`;
  // Nahoře je vždy celá řada; u poslední necháme vidět i tu nad ní.
  const top = rows[Math.max(0, Math.min(row, rows.length - 2))].el.offsetTop;
  $('#track').style.transform = `translateY(${-top}px)`;

  $('#hero-name').textContent = item.name;
  $('#hero-desc').textContent = item.desc || '';
  $('#wash').style.setProperty('--c', item.color);
}

function moveRow(step) {
  const row = focus.row + step;
  if (row < 0 || row >= rows.length) return;
  // Skočí na dlaždici, která je na obrazovce nejblíž pod/nad tou současnou.
  const from = rows[focus.row];
  const x = from.tiles[focus.col].el.offsetLeft - (from.shift || 0);
  const to = rows[row];
  let best = 0;
  to.tiles.forEach((t, i) => {
    const d = (j) => Math.abs(to.tiles[j].el.offsetLeft - (to.shift || 0) - x);
    if (d(i) < d(best)) best = i;
  });
  moveTo(row, best);
}

async function activate() {
  const { el, item } = rows[focus.row].tiles[focus.col];
  if (!item.setting) { api.open(item.id); return; }
  if (item.id === 'phone') { $('#phone').hidden = false; return; }
  if (item.confirm && confirming !== item.id) {
    confirming = item.id;
    el.classList.add('confirm');
    el.lastElementChild.textContent = 'Potvrď dalším stiskem OK';
    return;
  }
  confirming = null;
  data = await api.setting(item.id);
  render();
}

function press(key) {
  const asleep = !$('#ambient').hidden;
  wake();
  if (asleep) return;
  if (!$('#googletv').hidden) { noteKey(key); return; }
  if (!$('#phone').hidden) { if (key === 'back' || key === 'ok') $('#phone').hidden = true; return; }
  if (!$('#opening').hidden) {
    if (key === 'back' && tvStatus.pending && !tvStatus.iso) api.googleTv('cancel');
    return;
  }
  if (key === 'left') moveTo(focus.row, focus.col - 1);
  else if (key === 'right') moveTo(focus.row, focus.col + 1);
  else if (key === 'up') moveRow(-1);
  else if (key === 'down') moveRow(1);
  else if (key === 'ok') activate();
  else if (key === 'back') moveTo(0, 0);
  else if (key === 'menu') moveTo(rows.length - 1, 0);
}

const KEYMAP = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'ok', ' ': 'ok',
  Escape: 'back', Backspace: 'back', BrowserBack: 'back', ContextMenu: 'menu',
};
addEventListener('keydown', (e) => {
  const key = KEYMAP[e.key];
  if (!key) return;
  e.preventDefault();
  if (!e.repeat || ['left', 'right', 'up', 'down'].includes(key)) press(key);
});
addEventListener('contextmenu', (e) => e.preventDefault());

// Klidový režim: tmavé hodiny, které se posouvají, aby se obraz nevypálil.
let ambientTimer;
function wake() {
  $('#ambient').hidden = true;
  clearTimeout(ambientTimer);
  ambientTimer = setTimeout(() => { if (!running) { $('#ambient').hidden = false; tick(); } }, AMBIENT_AFTER);
}
addEventListener('mousemove', (e) => { if (e.movementX || e.movementY) wake(); });

let lastMinute = -1;
function tick() {
  const now = new Date();
  const time = now.toLocaleTimeString('cs-CZ', { hour: 'numeric', minute: '2-digit' });
  const date = now.toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' });
  for (const box of ['#clock', '#ambient']) {
    $(`${box} time`).textContent = time;
    $(`${box} span`).textContent = date;
  }
  if (now.getMinutes() !== lastMinute) {
    lastMinute = now.getMinutes();
    $('#ambient').style.setProperty('--x', `${5 + Math.random() * 45}%`);
    $('#ambient').style.setProperty('--y', `${8 + Math.random() * 50}%`);
  }
}
setInterval(tick, 1000);

// Google TV: nabídka stažení, průběh a chyby.
let tvStatus = { state: '', text: '', pending: false };
let note = null; // { actions: [fn, fn], index }
const NOTES = {
  missing: (s) => (s.iso ? {
    title: 'Android TV z tvého ISO',
    text: 'Chybí už jen QEMU, program, ve kterém ISO poběží vedle Windows. Nainstaluju ho přes winget (190 MB) a Windows se tě zeptají na svolení.',
    small: 'QEMU je zdarma a s otevřeným kódem.',
    buttons: [['Nainstalovat', () => api.googleTv('install')], ['Teď ne', () => api.googleTv('later')]],
  } : {
    title: 'Opravdový Google TV',
    text: 'Stáhne se přímo od Googlu (1,3 GB) a poběží vedle Windows, takže počítač můžeš dál používat. Potřebuje 14 GB místa na disku a aspoň 8 GB paměti.',
    small: `Je to oficiální emulátor, který Google vydává pro vývojáře aplikací. Jeho licence ho povoluje jen k vývoji, ne k běžnému domácímu sledování, takže je na tobě, jestli ho chceš. Celé znění: ${s.license.replace('https://', '')}`,
    buttons: [['Souhlasím a stáhnout', () => api.googleTv('install')], ['Teď ne', () => api.googleTv('later')]],
  }),
  noaccel: (s) => ({
    title: `${s.iso ? 'Android TV' : 'Google TV'} potřebuje virtualizaci`,
    text: `${s.text} Můžu ji zapnout, Windows se tě zeptají na svolení. Potom počítač restartuj.`,
    small: 'Když to nepomůže ani po restartu, je virtualizace vypnutá v BIOSu. Jmenuje se tam Intel VT-x, AMD-V nebo SVM Mode.',
    buttons: [['Zapnout', () => api.googleTv('accelerate')], ['Teď ne', () => {}]],
  }),
  restart: (s) => ({ title: 'Skoro hotovo', text: s.text, small: '', buttons: [['Rozumím', () => {}]] }),
  error: (s) => ({
    title: `${s.iso ? 'Android TV' : 'Google TV'} nejde spustit`, text: s.text, small: '',
    buttons: [['Zkusit znovu', () => (data.settings.googleTv === null ? api.googleTv('install') : api.open('googletv'))], ['Zavřít', () => {}]],
  }),
};
function showNote({ title, text, small, buttons }) {
  $('#googletv h2').textContent = title;
  const [main, extra] = document.querySelectorAll('#googletv p');
  main.textContent = text;
  extra.textContent = small;
  const els = document.querySelectorAll('#googletv button');
  els.forEach((b, i) => {
    b.hidden = !buttons[i];
    if (buttons[i]) { [b.textContent] = buttons[i]; b.onclick = () => { note.index = i; noteKey('ok'); }; }
    b.classList.toggle('focus', i === 0);
  });
  note = { actions: buttons.map((b) => b[1]), index: 0 };
  $('#googletv').hidden = false;
}
function noteKey(key) {
  if (key === 'left' || key === 'right') {
    note.index = Math.max(0, Math.min(note.actions.length - 1, note.index + (key === 'right' ? 1 : -1)));
    document.querySelectorAll('#googletv button').forEach((b, i) => b.classList.toggle('focus', i === note.index));
  } else if (key === 'ok' || key === 'back') {
    $('#googletv').hidden = true;
    note.actions[key === 'ok' ? note.index : note.actions.length - 1]();
  }
}
let toastTimer;
api.on('googletv', (s) => {
  const changed = s.state !== tvStatus.state;
  tvStatus = s;
  if (s.pending) {
    $('#opening p').textContent = s.iso ? 'Android TV se spouští… Poprvé to může trvat pár minut.' : 'Google TV se spouští… Poprvé to může trvat pár minut.';
    $('#opening').hidden = false;
  } else if (!running) $('#opening').hidden = true;
  const item = data && data.apps.find((a) => a.id === 'googletv');
  if (item) {
    item.desc = s.state === 'installing' ? s.text : s.state === 'missing' ? 'Opravdový Google TV s Obchodem Play. Stiskni OK a stáhni ho.' : 'Opravdový Google TV s Obchodem Play';
    const now = rows[focus.row].tiles[focus.col].item;
    if (now.id === 'googletv') $('#hero-desc').textContent = now.desc = item.desc;
  }
  if (NOTES[s.state] && (s.asked || (changed && s.state !== 'missing'))) showNote(NOTES[s.state](s));
  else if (s.state === 'installing') $('#googletv').hidden = true;
});
api.on('data', (d) => { data = d; render(); });
api.on('key', press);
api.on('phone', () => { wake(); $('#phone').hidden = false; });
api.on('opening', (id) => {
  wake();
  $('#phone').hidden = true;
  const app = data.apps.find((a) => a.id === id);
  $('#opening p').textContent = `Otevírám ${app ? app.name : 'aplikaci'}…`;
  $('#opening').hidden = false;
});
api.on('opened', () => setTimeout(() => { $('#opening').hidden = true; }, running ? 6000 : 0));
api.on('current', (id) => { running = id; if (!id) $('#opening').hidden = true; wake(); });
api.on('paired', () => { data.paired = true; $('#pair').hidden = true; $('#phone').hidden = true; });
api.on('toast', (text) => {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 7000);
});

tick();
wake();
api.data().then((d) => { data = d; render(); });
