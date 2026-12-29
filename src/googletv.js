'use strict';
// Opravdový Google TV (Android 13) v oficiálním emulátoru od Googlu, který běží vedle Windows.
// Nic z toho není součástí instalátoru: stahuje se od Googlu až po souhlasu s jeho licencí.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');
const { spawn, execFile } = require('node:child_process');

const REPO = 'https://dl.google.com/android/repository/';
const LICENSE_URL = 'https://developer.android.com/studio/terms';
const PACKAGES = [
  { name: 'emulátor', url: `${REPO}emulator-windows_x64-16970787.zip`, size: 456613348, sha1: '7599293267e61ce67423f87848ff8219da09258b', into: '.', check: 'emulator/emulator.exe' },
  { name: 'nástroje', url: `${REPO}platform-tools_r37.0.3-win.zip`, size: 8188601, sha1: '7fea85bc18d0480bc81d3603952d666f49496e5a', into: '.', check: 'platform-tools/adb.exe' },
  { name: 'Google TV', url: `${REPO}sys-img/google-tv/x86-33_r05.zip`, size: 882045478, sha1: 'f3daa88193001319f5bf2e20256675b9d6031d96', into: 'system-images/android-33/google-tv', check: 'system-images/android-33/google-tv/x86/system.img' },
];
const NEEDED_BYTES = 14e9;
const AVD = 'televize';
const PORT = 5580;
const SERIAL = `emulator-${PORT}`;
const ADB_PORT = 5589; // vlastní, ať se nehádáme s případným Android Studiem

const KEYCODES = {
  up: 19, down: 20, left: 21, right: 22, ok: 23, back: 4, home: 3, menu: 82, backspace: 67,
  tab: 61, playpause: 85, stop: 86, next: 87, prev: 88, enter: 66,
};

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const run = (file, args, options = {}) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout: 20000, ...options }, (error, stdout, stderr) => {
    resolve({ code: error ? (typeof error.code === 'number' ? error.code : -1) : 0, out: `${stdout}${stderr}` });
  });
});

/** Emulátor má potíže s cestou, kde je diakritika nebo mezera (třeba jméno uživatele). */
function pickDir(preferred, fallback) {
  return /^[\x21-\x7e]+$/.test(preferred) ? preferred : fallback;
}

/** Text bezpečný pro `input text` v příkazové řádce Androidu; ta neumí diakritiku. */
function shellText(text) {
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '');
  return `'${plain.replace(/'/g, "'\\''").replace(/%s/g, '% s').replace(/ /g, '%s')}'`;
}

function avdConfig({ ramMb, cores }) {
  return Object.entries({
    'AvdId': AVD,
    'avd.ini.displayname': 'Google TV',
    'avd.ini.encoding': 'UTF-8',
    'PlayStore.enabled': 'true',
    'abi.type': 'x86',
    'hw.cpu.arch': 'x86',
    'hw.cpu.ncore': cores,
    'hw.ramSize': ramMb,
    'vm.heapSize': 512,
    'disk.dataPartition.size': '16G',
    'fastboot.forceColdBoot': 'yes',
    'hw.gpu.enabled': 'yes',
    'hw.gpu.mode': 'auto',
    'hw.lcd.width': 1920,
    'hw.lcd.height': 1080,
    'hw.lcd.density': 320,
    'hw.initialOrientation': 'landscape',
    'hw.keyboard': 'yes',
    'hw.dPad': 'yes',
    'hw.mainKeys': 'yes',
    'hw.audioInput': 'no',
    'hw.audioOutput': 'yes',
    'hw.camera.back': 'none',
    'hw.camera.front': 'none',
    'hw.gps': 'no',
    'hw.battery': 'no',
    'hw.accelerometer': 'no',
    'hw.sdCard': 'no',
    'showDeviceFrame': 'no',
    'skin.name': '1920x1080',
    'skin.path': '_no_skin',
    'image.sysdir.1': 'system-images\\android-33\\google-tv\\x86\\',
    'tag.id': 'google-tv',
    'tag.display': 'Google TV',
  }).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
}

function fileSha1(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

/** Stáhne soubor, po přerušení naváže tam, kde skončil. */
async function download(pkg, file, onBytes, signal) {
  const part = `${file}.part`;
  for (let attempt = 1; ; attempt += 1) {
    let have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    try {
      if (have < pkg.size) {
        const res = await fetch(pkg.url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (res.status !== 206) have = 0;
        onBytes(have);
        const count = new Transform({ transform(chunk, _e, cb) { have += chunk.length; onBytes(have); cb(null, chunk); } });
        await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }), { signal });
      }
      if (await fileSha1(part) !== pkg.sha1) { fs.rmSync(part); throw new Error('poškozený soubor'); }
      fs.renameSync(part, file);
      return;
    } catch (err) {
      if (signal.aborted) throw err;
      if (attempt >= 5) throw new Error(`Stahování (${pkg.name}) se nedaří. Zkontroluj internet a zkus to znovu.`, { cause: err });
      await wait(3000 * attempt);
    }
  }
}

class GoogleTv {
  constructor({ dir, input, onChange = () => {}, extraArgs = [] }) {
    Object.assign(this, { dir, input, onChange, extraArgs });
    this.sdk = path.join(dir, 'sdk');
    this.avdHome = path.join(dir, 'avd');
    this.status = { state: this.installed ? 'stopped' : 'missing', text: '' };
    this.child = null;
    this.shell = null;
    this.hwnd = 0;
    this.bounds = null;
    this.visible = false;
  }

  get installed() { return fs.existsSync(path.join(this.dir, 'hotovo.json')); }
  get running() { return this.status.state === 'running'; }
  get busy() { return ['installing', 'starting'].includes(this.status.state); }

  setStatus(state, text = '') { this.status = { state, text }; this.onChange(); }

  get env() {
    return {
      ...process.env,
      ANDROID_HOME: this.sdk,
      ANDROID_SDK_ROOT: this.sdk,
      ANDROID_USER_HOME: path.join(this.dir, 'user'),
      ANDROID_EMULATOR_HOME: path.join(this.dir, 'user'),
      ANDROID_AVD_HOME: this.avdHome,
      ANDROID_ADB_SERVER_PORT: String(ADB_PORT),
      ADB_VENDOR_KEYS: path.join(this.dir, 'user', 'adbkey'),
    };
  }

  // --- Instalace ---------------------------------------------------------------
  async install() {
    if (this.busy || this.installed) return;
    this.abort = new AbortController();
    this.setStatus('installing', 'Připravuji…');
    try {
      const downloads = path.join(this.dir, 'stazeno');
      fs.mkdirSync(downloads, { recursive: true });
      const space = fs.statfsSync(this.dir);
      if (space.bavail * space.bsize < NEEDED_BYTES) throw new Error('Na disku je málo místa. Google TV potřebuje aspoň 14 GB volných.');

      const total = PACKAGES.reduce((sum, p) => sum + p.size, 0);
      let before = 0;
      let shown = -1;
      for (const pkg of PACKAGES) {
        const done = path.join(this.sdk, pkg.check);
        const zip = path.join(downloads, path.basename(pkg.url));
        if (!fs.existsSync(done)) {
          if (!fs.existsSync(zip)) {
            const base = before;
            await download(pkg, zip, (bytes) => {
              const percent = Math.floor(((base + bytes) / total) * 100);
              if (percent !== shown) { shown = percent; this.setStatus('installing', `Stahuji Google TV: ${percent} %`); }
            }, this.abort.signal);
          }
          this.setStatus('installing', `Rozbaluji: ${pkg.name}`);
          const target = path.join(this.sdk, pkg.into);
          const temp = path.join(this.dir, 'rozbaleno');
          fs.rmSync(temp, { recursive: true, force: true });
          fs.mkdirSync(temp, { recursive: true });
          // tar je součástí Windows 10 i 11 a zip umí taky.
          const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
          const res = await run(tar, ['-xf', zip, '-C', temp], { timeout: 15 * 60000 });
          if (res.code !== 0) throw new Error(`Rozbalení (${pkg.name}) se nepovedlo.`, { cause: res.out });
          fs.mkdirSync(target, { recursive: true });
          for (const entry of fs.readdirSync(temp)) {
            fs.rmSync(path.join(target, entry), { recursive: true, force: true });
            fs.renameSync(path.join(temp, entry), path.join(target, entry));
          }
        }
        fs.rmSync(zip, { force: true });
        before += pkg.size;
      }
      this.#createAvd();
      fs.rmSync(path.join(this.dir, 'rozbaleno'), { recursive: true, force: true });
      fs.rmSync(downloads, { recursive: true, force: true });
      fs.writeFileSync(path.join(this.dir, 'hotovo.json'), JSON.stringify({ verze: 1 }));
      this.setStatus('stopped');
    } catch (err) {
      console.error('Instalace Google TV:', err);
      this.setStatus(this.abort.signal.aborted ? 'missing' : 'error', this.abort.signal.aborted ? '' : err.message);
    }
  }

  #createAvd() {
    const avd = path.join(this.avdHome, `${AVD}.avd`);
    fs.mkdirSync(avd, { recursive: true });
    fs.mkdirSync(path.join(this.dir, 'user'), { recursive: true });
    const ramMb = Math.max(2048, Math.min(4096, Math.floor(os.totalmem() / 2 ** 20 / 4)));
    const cores = Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2)));
    fs.writeFileSync(path.join(avd, 'config.ini'), avdConfig({ ramMb, cores }));
    fs.writeFileSync(path.join(this.avdHome, `${AVD}.ini`), `avd.ini.encoding=UTF-8\npath=${avd}\ntarget=android-33\n`);
  }

  /** Zrychlení virtualizací je nutné, bez něj by se Google TV nedal používat. */
  async accelerated() {
    const { out } = await run(path.join(this.sdk, 'emulator', 'emulator-check.exe'), ['accel']);
    return /accel:\s*0\b/.test(out);
  }

  /** Zapne ve Windows potřebnou součást. Windows se samy zeptají na svolení správce. */
  async enableAcceleration() {
    const dism = '/online /enable-feature /featurename:HypervisorPlatform /all /norestart';
    const { code } = await run('powershell', ['-NoProfile', '-Command',
      `$p = Start-Process dism.exe -ArgumentList '${dism}' -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode`], { timeout: 10 * 60000 });
    if (code === 0 || code === 3010) this.setStatus('restart', 'Hotovo. Teď restartuj počítač a televize se spustí sama.');
    else this.setStatus('noaccel', 'Zapnutí se nepovedlo.');
  }

  async remove() {
    await this.stop();
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    this.setStatus('missing');
  }

  // --- Běh -----------------------------------------------------------------------
  adb(...args) { return run(path.join(this.sdk, 'platform-tools', 'adb.exe'), ['-s', SERIAL, ...args], { env: this.env }); }

  async start(bounds) {
    if (bounds) this.bounds = bounds;
    if (!this.installed || this.child || this.busy) return;
    this.setStatus('starting', 'Google TV se spouští…');
    if (!await this.accelerated()) { this.setStatus('noaccel', 'Ve Windows je vypnutá virtualizace.'); return; }

    // Klíč musí existovat před startem, emulátor ho Androidu předá při zapnutí.
    const adbExe = path.join(this.sdk, 'platform-tools', 'adb.exe');
    const key = path.join(this.dir, 'user', 'adbkey');
    fs.mkdirSync(path.dirname(key), { recursive: true });
    if (!fs.existsSync(`${key}.pub`)) await run(adbExe, ['keygen', key], { env: this.env });
    await run(adbExe, ['start-server'], { env: this.env });

    fs.rmSync(path.join(this.avdHome, `${AVD}.avd`, 'multiinstance.lock'), { force: true });
    const child = spawn(path.join(this.sdk, 'emulator', 'emulator.exe'), [
      '-avd', AVD, '-port', String(PORT), '-no-snapshot', '-no-boot-anim', '-no-location-ui',
      '-no-mouse-reposition', '-fixed-scale', '-crash-report-mode', 'never', ...this.extraArgs,
    ], { env: this.env, cwd: path.join(this.sdk, 'emulator'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;
    this.log = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { this.log = (this.log + d).slice(-20000); });
    child.on('error', () => {});
    child.on('exit', () => {
      if (this.child !== child) return;
      this.cleanup();
      this.setStatus(this.stopping ? 'stopped' : 'error', this.stopping ? '' : 'Google TV se vypnul.');
    });

    this.watchWindow(child);
    const end = Date.now() + 5 * 60000;
    while (this.child === child && Date.now() < end) {
      const { out } = await this.adb('shell', 'getprop', 'sys.boot_completed');
      if (/^1\s*$/m.test(out)) break;
      await wait(1500);
    }
    if (this.child !== child) return;
    if (Date.now() >= end) { await this.stop(); this.setStatus('error', 'Google TV se nepodařilo spustit.'); return; }
    this.openShell();
    this.command('settings put global stay_on_while_plugged_in 7');
    this.command('settings put system screen_off_timeout 2147483647');
    this.setStatus('running');
  }

  openShell() {
    const shell = spawn(path.join(this.sdk, 'platform-tools', 'adb.exe'), ['-s', SERIAL, 'shell'], { env: this.env, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    shell.stdin.on('error', () => {});
    shell.on('error', () => {});
    shell.on('exit', () => { if (this.shell === shell) this.shell = null; });
    this.shell = shell;
  }

  command(text) {
    if (!this.child) return;
    if (!this.shell) this.openShell();
    this.shell.stdin.write(`${text}\n`);
  }

  // Klávesy jdou rovnou do Androidu, takže neruší práci na monitoru.
  key(name) {
    const code = KEYCODES[name];
    if (!code) return false;
    this.command(`input keyevent ${code}`);
    return true;
  }

  text(value) { if (value) this.command(`input text ${shellText(value)}`); }

  // --- Okno ------------------------------------------------------------------------
  /** Okna emulátoru: hlavní obraz a plovoucí lišta, kterou na televizi nechceme. */
  windows() {
    const all = this.input.windows();
    const main = all.find((w) => w.title.startsWith('Android Emulator') && w.title.includes(`:${PORT}`));
    return main ? { main, others: all.filter((w) => w.pid === main.pid && w.hwnd !== main.hwnd && w.visible) } : null;
  }

  async watchWindow(child) {
    while (this.child === child) {
      if (this.bounds) this.arrange();
      await wait(this.running ? 2000 : 50);
    }
  }

  arrange() {
    const found = this.windows();
    if (!found) return;
    this.hwnd = found.main.hwnd;
    for (const w of found.others) this.input.hide(w.hwnd);
    if (this.visible) this.input.borderless(this.hwnd, this.bounds);
    else if (found.main.visible) this.input.hide(this.hwnd);
  }

  show(bounds) {
    this.bounds = bounds || this.bounds;
    this.visible = true;
    if (this.child) this.arrange();
    for (const delay of [0, 300, 1000, 2500]) {
      setTimeout(() => { if (this.visible && this.hwnd) this.input.top(this.hwnd); }, delay);
    }
  }

  hide() {
    if (this.visible && this.running) this.command('input keyevent 127'); // pozastavit přehrávání
    this.visible = false;
    if (this.hwnd) this.input.hide(this.hwnd);
  }

  cleanup() {
    const { shell } = this;
    this.visible = false;
    this.child = null; this.shell = null; this.hwnd = 0;
    if (shell) shell.kill();
  }

  async stop() {
    const { child } = this;
    if (this.abort) this.abort.abort();
    if (!child) return;
    this.stopping = true;
    // Slušné vypnutí, ať Android stihne uložit data.
    await this.adb('shell', 'sync');
    await this.adb('emu', 'kill');
    for (let i = 0; i < 100 && this.child === child; i += 1) await wait(100);
    if (this.child === child) await run('taskkill', ['/PID', String(child.pid), '/T', '/F']);
    this.cleanup();
    await run(path.join(this.sdk, 'platform-tools', 'adb.exe'), ['kill-server'], { env: this.env });
    this.stopping = false;
    this.setStatus('stopped');
  }
}

module.exports = { GoogleTv, pickDir, shellText, avdConfig, LICENSE_URL, PACKAGES };
