'use strict';
// Spouštění webových služeb v Edge/Chrome a programů z počítače na obrazovce televize.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const TV_USER_AGENT = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function findBrowser() {
  if (process.env.TELEVIZE_BROWSER) return process.env.TELEVIZE_BROWSER;
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  // Edge první: je v každých Windows a Netflix v něm umí nejlepší kvalitu.
  const candidates = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe']
    .flatMap((rel) => roots.map((r) => path.join(r, rel)));
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function browserArgs(app, profileDir, bounds) {
  const args = [
    `--app=${app.url}`,
    `--user-data-dir=${profileDir}`,
    `--window-position=${bounds.x},${bounds.y}`,
    `--window-size=${bounds.width},${bounds.height}`,
    '--start-fullscreen',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--hide-crash-restore-bubble',
    '--autoplay-policy=no-user-gesture-required',
    '--lang=cs',
  ];
  if (app.tv) args.push(`--user-agent=${TV_USER_AGENT}`);
  else args.push('--enable-spatial-navigation'); // šipky skáčou po odkazech i na běžném webu
  return args;
}

const covers = (r, b) => Math.abs(r.x - b.x) <= 2 && Math.abs(r.y - b.y) <= 2
  && Math.abs(r.width - b.width) <= 4 && Math.abs(r.height - b.height) <= 4;

class External {
  /** onClosed(app) se zavolá, když aplikace skončí sama (ne přes close()). */
  constructor({ input, profilesDir, onClosed }) {
    this.input = input;
    this.profilesDir = profilesDir;
    this.onClosed = onClosed;
    this.session = null;
  }

  get current() { return this.session ? this.session.app : null; }

  /** Vrací null, nebo text chyby pro uživatele. */
  async open(app, { dip, physical }) {
    await this.close();
    let command;
    let args = [];
    const options = { stdio: 'ignore' };
    if (app.exe) {
      if (!fs.existsSync(app.exe)) return `Program ${app.name} v počítači není.`;
      command = app.exe;
      options.cwd = path.dirname(app.exe);
    } else {
      command = findBrowser();
      if (!command) return 'Není nainstalovaný Microsoft Edge ani Google Chrome.';
      // Vlastní profil pro každou službu: přihlášení vydrží a nemíchá se s běžným prohlížečem.
      const profile = path.join(this.profilesDir, app.id);
      fs.mkdirSync(profile, { recursive: true });
      args = browserArgs(app, profile, dip);
    }

    const session = { app, child: null, hwnd: 0, exited: false, closing: false };
    try {
      session.child = spawn(command, args, options);
      await new Promise((resolve, reject) => {
        session.child.once('spawn', resolve);
        session.child.once('error', reject);
      });
    } catch (err) {
      return `${app.name} se nepodařilo spustit (${err.code || err.message}).`;
    }
    this.session = session;
    session.child.on('error', () => {});
    session.child.on('exit', () => { session.exited = true; this.#ended(session); });
    if (this.input.supported) this.#attach(session, physical);
    return null;
  }

  #ended(session) {
    if (session.closing || this.session !== session) return;
    // Některé programy jen spustí jiný proces a skončí. Okno pak už neumíme hlídat,
    // ale z televize ho nesundáme – vrátí se tlačítkem Domů.
    if (session.app.exe && !session.hwnd) return;
    this.session = null;
    this.onClosed(session.app);
  }

  async #attach(session, physical) {
    const { input } = this;
    const alive = () => this.session === session && !session.closing;
    for (let i = 0; i < 80 && alive() && !session.hwnd; i += 1) {
      await wait(250);
      if (alive()) session.hwnd = input.findWindow(session.child.pid);
    }
    if (!session.hwnd || !alive()) return;
    input.parkCursor(physical);
    input.focus(session.hwnd);
    if (!session.app.exe) await this.#fullscreen(session, physical, alive);

    while (alive()) {
      await wait(1000);
      if (alive() && !input.exists(session.hwnd)) {
        // Okno mohlo jen vyměnit jiné (úvodní obrazovka programu).
        const next = input.findWindow(session.child.pid);
        if (next) { session.hwnd = next; continue; }
        this.#ended(session);
        if (!session.app.exe) this.#kill(session, true);
      }
    }
  }

  async #fullscreen(session, target, alive) {
    const { input } = this;
    await wait(1200);
    for (let attempt = 0; attempt < 3 && alive(); attempt += 1) {
      if (covers(input.rect(session.hwnd), target) && !input.hasCaption(session.hwnd)) return;
      input.focus(session.hwnd);
      if (!input.hasCaption(session.hwnd)) { // celá obrazovka, ale na špatném monitoru
        input.key('f11');
        await wait(700);
      }
      input.place(session.hwnd, target);
      await wait(300);
      input.focus(session.hwnd);
      input.key('f11');
      await wait(1200);
    }
  }

  focus() {
    if (this.session && this.session.hwnd) this.input.focus(this.session.hwnd);
  }

  #kill(session, force) {
    const { pid } = session.child;
    if (process.platform !== 'win32') {
      if (!session.exited) session.child.kill(force ? 'SIGKILL' : 'SIGTERM');
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      execFile('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])], { windowsHide: true }, () => resolve());
    });
  }

  async close() {
    const { session } = this;
    if (!session) return;
    session.closing = true;
    this.session = null;
    if (session.exited) return;
    // Nejdřív slušně, ať si prohlížeč stihne uložit přihlášení.
    await this.#kill(session, false);
    for (let i = 0; i < 25 && !session.exited; i += 1) await wait(100);
    if (!session.exited && !session.app.exe) {
      await this.#kill(session, true);
      for (let i = 0; i < 20 && !session.exited; i += 1) await wait(100);
    }
  }
}

module.exports = { External, browserArgs, findBrowser, covers };
