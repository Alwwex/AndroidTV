'use strict';
// Android TV z vlastního ISO (sestavení typu Android-x86) ve virtuálním počítači QEMU.
// Proti emulátoru Googlu bere míň paměti. ISO se nemění a z Windows vidí jen svůj datový disk.
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { GoogleTv } = require('./googletv');

const MIN_RAM = 1024;
const DEFAULT_RAM = 3072; // s 1536 MB se po přihlášení ke Googlu zasekává, s 512 MB ani nenaběhne
const SMALL_RAM = 2048; // počítač s méně než 8 GB

// Názvy kláves v QEMU (QKeyCode)
const QCODES = {
  up: 'up', down: 'down', left: 'left', right: 'right', ok: 'ret', enter: 'ret', back: 'esc', home: 'ac_home',
  menu: 'compose', backspace: 'backspace', tab: 'tab',
  playpause: 'audioplay', stop: 'audiostop', next: 'audionext', prev: 'audioprev',
};
// Klávesy z klávesnice počítače (KeyboardEvent.key)
const KEYBOARD = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back', BrowserBack: 'back',
  Home: 'home', BrowserHome: 'home', ContextMenu: 'menu', F1: 'menu', Backspace: 'backspace', Tab: 'tab',
  MediaPlayPause: 'playpause', MediaStop: 'stop', MediaTrackNext: 'next', MediaTrackPrevious: 'prev',
};
const CHARS = {
  ' ': 'spc', '-': 'minus', '=': 'equal', '[': 'bracket_left', ']': 'bracket_right', ';': 'semicolon', "'": 'apostrophe',
  '`': 'grave_accent', '\\': 'backslash', ',': 'comma', '.': 'dot', '/': 'slash',
};
const SHIFTED = {
  '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', _: '-', '+': '=',
  '{': '[', '}': ']', ':': ';', '"': "'", '~': '`', '|': '\\', '<': ',', '>': '.', '?': '/',
};

/** Text na stisky kláves americké klávesnice; háčky a čárky se zahodí. */
function textKeys(text) {
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const keys = [];
  for (const ch of plain) {
    if (/[a-z0-9]/.test(ch)) keys.push([ch]);
    else if (/[A-Z]/.test(ch)) keys.push(['shift', ch.toLowerCase()]);
    else if (CHARS[ch]) keys.push([CHARS[ch]]);
    else if (SHIFTED[ch]) keys.push(['shift', CHARS[SHIFTED[ch]] || SHIFTED[ch]]);
  }
  return keys;
}

/** Přidá za původní ramdisk další archiv (cpio) s naším skriptem. */
function addToRamdisk(ramdisk, script) {
  const entry = (name, data, mode, ino) => {
    const n = Buffer.from(`${name}\0`);
    const head = [ino, mode, 0, 0, 1, 0, data.length, 0, 0, 0, 0, n.length, 0].map((v) => v.toString(16).padStart(8, '0')).join('');
    const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
    return Buffer.concat([pad(Buffer.concat([Buffer.from(`070701${head}`), n])), pad(data)]);
  };
  const cpio = Buffer.concat([entry('scripts/9-televize', script, 0o100755, 900001), entry('TRAILER!!!', Buffer.alloc(0), 0, 0)]);
  return Buffer.concat([ramdisk, Buffer.alloc((4 - (ramdisk.length % 4)) % 4), zlib.gzipSync(cpio)]);
}

/** Paměť pro Android; bez nastavení podle počítače, ať na malém zbyde i pro Windows. */
const ramMb = (value, total = os.totalmem()) => Math.max(MIN_RAM, Math.min(8192,
  Math.round(Number(value) || (total < 7 * 1024 ** 3 ? SMALL_RAM : DEFAULT_RAM))));

/** Přenosný balíček má ISO a QEMU ve složce Android vedle programu. */
function findBundle(exeDir) {
  const dir = path.join(exeDir, 'Android');
  let iso = null;
  try { iso = fs.readdirSync(dir).find((f) => /\.iso$/i.test(f)); } catch { /* není to balíček */ }
  return iso ? { dir, iso: path.join(dir, iso) } : null;
}

function qemuArgs({ dir, iso, ram, width, height, pipe }) {
  // V cestách se čárka zdvojuje, jinak by ji QEMU bral jako oddělovač.
  const file = (p) => p.replace(/\\/g, '/').replace(/,/g, ',,');
  return [
    '-name', 'Televize', '-nodefaults', '-accel', 'whpx', '-machine', 'q35', '-cpu', 'max', '-smp', String(Math.max(2, Math.min(4, os.cpus().length))), '-m', String(ram),
    '-kernel', path.join(dir, 'kernel'), '-initrd', path.join(dir, 'initrd-televize.img'),
    '-append', `root=/dev/ram0 quiet androidboot.selinux=permissive vmalloc=256M buildvariant=userdebug SRC= DATA=vdb${ram < 4096 ? ' LOWRAM=1' : ''}`,
    '-drive', `file=${file(iso)},if=virtio,format=raw,readonly=on`,
    '-drive', `file=${file(path.join(dir, 'data.qcow2'))},if=virtio,format=qcow2`,
    '-device', `virtio-vga-gl,xres=${width},yres=${height}`, '-display', 'sdl,gl=on,window-close=off',
    '-netdev', 'user,id=net', '-device', 'e1000,netdev=net',
    '-device', 'qemu-xhci',
    '-audiodev', 'dsound,id=zvuk,timer-period=2000', '-device', 'AC97,audiodev=zvuk',
    '-chardev', `pipe,id=ser,path=${pipe}`, '-serial', 'chardev:ser',
    // Ne přes stdio: z něj QEMU ve Windows občas ztratí znaky.
    '-chardev', `pipe,id=qmp,path=${pipe}-qmp`, '-qmp', 'chardev:qmp',
  ];
}

const run = (file, args, options = {}) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, ...options }, (error, stdout, stderr) => resolve({ ok: !error, out: `${stdout}${stderr}` }));
});
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

class IsoTv extends GoogleTv {
  constructor({ iso, ram, onFocus, bundle, ...options }) {
    super(options);
    this.bundle = bundle || null;
    this.iso = iso;
    this.restarts = 0;
    this.onFocus = onFocus || (() => {});
    this.ram = ramMb(ram);
    this.status = { state: this.installed ? 'stopped' : 'missing', text: '' };
  }

  get qemu() {
    return [this.bundle, this.dir, process.env.ProgramFiles || 'C:\\Program Files'].filter(Boolean)
      .map((d) => path.join(d, 'qemu', 'qemu-system-x86_64.exe')).find((p) => fs.existsSync(p)) || null;
  }

  get installed() { return this.qemu !== null; }

  async install() {
    if (this.busy || this.installed) return;
    this.setStatus('installing', 'Instaluji QEMU. Windows se tě zeptají na svolení.');
    const { ok, out } = await run('winget', ['install', '--id', 'SoftwareFreedomConservancy.QEMU', '-e', '--silent',
      '--accept-source-agreements', '--accept-package-agreements'], { timeout: 20 * 60000 });
    if (this.installed) this.setStatus('stopped');
    else {
      console.error('Instalace QEMU:', ok, out);
      this.setStatus('error', 'Instalace QEMU se nepovedla. Stáhni ho z qemu.org a nainstaluj ručně.');
    }
  }

  async #prepare() {
    fs.mkdirSync(this.dir, { recursive: true });
    const { size, mtimeMs } = fs.statSync(this.iso);
    const stamp = JSON.stringify([this.iso, size, mtimeMs]);
    const stampFile = path.join(this.dir, 'iso.json');
    const boot = ['kernel', 'initrd.img'].map((f) => path.join(this.dir, f));
    const same = fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8') === stamp;
    if (!same || !boot.every((f) => fs.existsSync(f))) {
      const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      await run(tar, ['-xf', this.iso, '-C', this.dir, 'kernel', 'initrd.img'], { timeout: 120000 });
      if (!boot.every((f) => fs.existsSync(f))) throw new Error('Tohle ISO neumím spustit. Musí to být Android-x86 pro počítače.');
      fs.writeFileSync(stampFile, stamp);
    }
    const script = Buffer.from(fs.readFileSync(path.join(__dirname, 'iso-init.sh'), 'utf8').replace(/\r/g, ''));
    fs.writeFileSync(path.join(this.dir, 'initrd-televize.img'), addToRamdisk(fs.readFileSync(boot[1]), script));
    const disk = path.join(this.dir, 'data.qcow2');
    if (!fs.existsSync(disk)) {
      fs.writeFileSync(`${disk}.part`, zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'assets', 'data-prazdna.qcow2.gz'))));
      fs.renameSync(`${disk}.part`, disk);
    }
  }

  async start(bounds) {
    if (bounds) this.bounds = bounds;
    if (!this.installed || this.child || this.busy) return;
    this.setStatus('starting', 'Android TV se spouští…');
    try { await this.#prepare(); } catch (err) { this.setStatus('error', err.message); return; }

    const pipe = `televize-${crypto.randomBytes(12).toString('hex')}`;
    const { width = 1920, height = 1080 } = this.bounds || {};
    const child = spawn(this.qemu, [...qemuArgs({ dir: this.dir, iso: this.iso, ram: this.ram, width, height, pipe }), ...this.extraArgs],
      { cwd: path.dirname(this.qemu), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    this.log = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { this.log = (this.log + d).slice(-20000); });
    child.on('error', () => {});
    child.on('close', () => {
      if (this.child !== child) return;
      this.cleanup();
      if (this.stopping) this.setStatus('stopped');
      else if (this.stuck && this.restarts < 8) { this.restarts += 1; this.setStatus('stopped'); this.start(); }
      else if (/WHPX: No accelerator|failed to initialize whpx|WinHvPlatform/i.test(this.log)) this.setStatus('noaccel', 'Ve Windows je vypnutá virtualizace.');
      else { console.error('QEMU:', this.log); this.setStatus('error', 'Android TV se vypnul.'); }
    });
    this.#connect(child, `${pipe}-qmp`, (socket) => { this.monitor = socket; this.#qmp('qmp_capabilities'); this.#watchdog(child, socket); });
    this.watchWindow(child);

    let ready = false;
    this.#connectSerial(child, pipe, () => { ready = true; });
    const end = Date.now() + 5 * 60000; // první start si připravuje aplikace a trvá déle
    while (this.child === child && !ready && Date.now() < end) await wait(300);
    if (this.child !== child) return;
    if (!ready) { await this.stop(); this.setStatus('error', 'Android TV se nepodařilo spustit.'); return; }
    // Myš až teď: kdyby ji Android zapnul s aktivním oknem QEMU, QEMU se zablokuje.
    this.arrange();
    this.restarts = 0;
    this.#qmp('device_add', { driver: 'usb-tablet', id: 'mys' });
    this.setStatus('running');
  }

  /** QEMU se umí zablokovat samo o sebe. Když přestane odpovídat, spustíme ho znovu. */
  async #watchdog(child, socket) {
    let alive = Date.now();
    socket.on('data', () => { alive = Date.now(); });
    this.stuck = false;
    while (this.child === child) {
      this.#qmp('query-status');
      await wait(3000);
      if (this.child !== child || this.stopping || Date.now() - alive < 12000) continue;
      this.stuck = true;
      console.error('Android TV se zasekl, spouštím ho znovu.');
      child.kill();
      return;
    }
  }

  #qmp(execute, args) {
    if (this.monitor) this.monitor.write(`${JSON.stringify({ execute, arguments: args })}\n`);
  }

  /** Připojí se na rouru, kterou QEMU otevře chvíli po startu. */
  async #connect(child, pipe, onConnect) {
    while (this.child === child) {
      const socket = net.connect(`\\\\.\\pipe\\${pipe}`);
      const connected = await new Promise((r) => { socket.once('connect', () => r(true)); socket.once('error', () => r(false)); });
      if (connected) { socket.on('error', () => {}); onConnect(socket); return; }
      await wait(100);
    }
  }

  /** Sériový port: Android přes něj ohlásí start a přijme příkaz k vypnutí. */
  #connectSerial(child, pipe, onReady) {
    let text = '';
    return this.#connect(child, pipe, (socket) => {
      this.serial = socket;
      socket.on('data', (d) => {
        text = (text + d).slice(-4000);
        if (text.includes('TELEVIZE-READY')) onReady();
      });
    });
  }

  // Linka po nečinnosti ztrácí první znak, proto ta výplň na začátku.
  command(text) { if (this.serial && this.running) this.serial.write(`\n   ${text}\n`); }

  #send(keys) {
    if (!this.child) return;
    const list = keys.map((data) => ({ type: 'qcode', data }));
    this.#qmp('send-key', { keys: list, 'hold-time': 40 });
  }

  key(name) {
    if (!QCODES[name]) return false;
    this.#send([QCODES[name]]);
    return true;
  }

  /** Klávesa z klávesnice počítače; vrací, jestli jsme ji poslali do Androidu. */
  keyboard({ key, control, alt, meta }) {
    if (alt || meta || control) return false;
    if (KEYBOARD[key]) return this.key(KEYBOARD[key]);
    if ([...key].length !== 1) return false;
    this.text(key);
    return true;
  }

  async text(value) {
    for (const keys of textKeys(value || '')) { this.#send(keys); await wait(60); }
  }

  windows() {
    const { child } = this;
    const main = child && this.input.windows().find((w) => w.pid === child.pid && w.title.startsWith('QEMU'));
    return main ? { main, others: [] } : null;
  }

  /**
   * Okno s Androidem nesmí být aktivní: ovladače NVIDIA by v něm na druhém monitoru
   * zastavily obraz. Klávesnici proto obsluhuje okno Televize.
   */
  arrange() {
    super.arrange();
    if (!this.hwnd) return;
    this.input.noActivate(this.hwnd);
    if (this.visible && this.input.foreground() === this.hwnd) this.onFocus();
  }

  hide() {
    if (this.visible) this.command('pause');
    this.visible = false;
    if (this.hwnd) this.input.hide(this.hwnd);
  }

  async stop() {
    const { child } = this;
    if (!child) return;
    this.stopping = true;
    this.command('poweroff'); // slušné vypnutí, ať Android stihne uložit data
    for (let i = 0; i < 300 && this.running && this.child === child; i += 1) await wait(100);
    if (this.child === child) this.#qmp('quit');
    for (let i = 0; i < 30 && this.child === child; i += 1) await wait(100);
    if (this.child === child) { child.kill(); this.cleanup(); }
    this.stopping = false;
    this.setStatus('stopped');
  }

  cleanup() {
    if (this.serial) this.serial.destroy();
    if (this.monitor) this.monitor.destroy();
    this.serial = null;
    this.monitor = null;
    super.cleanup();
  }
}

module.exports = { IsoTv, textKeys, addToRamdisk, qemuArgs, ramMb, findBundle };
