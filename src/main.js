'use strict';
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  app, BrowserWindow, Tray, Menu, dialog, ipcMain, screen, globalShortcut, powerSaveBlocker, nativeImage,
} = require('electron');
const QRCode = require('qrcode');
const { loadConfig } = require('./config');
const { pickTv } = require('./displays');
const { createInput } = require('./input');
const { External } = require('./external');
const { Controller } = require('./controller');
const { startServer, pickLanIp } = require('./server');
const { startCec } = require('./cec');
const { makeCustom } = require('./apps');
const { GoogleTv, pickDir, LICENSE_URL } = require('./googletv');
const { IsoTv, findBundle } = require('./isotv');
const fs = require('node:fs');

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const GOOGLE_TV_IDLE = 30 * 60000; // bez televize ho po půl hodině vypneme, ať nezabírá paměť
const TV_LOST_DELAY = 5000; // krátké zablikání HDMI nesmí ukončit film

if (process.env.TELEVIZE_DATA) app.setPath('userData', process.env.TELEVIZE_DATA);
if (!app.requestSingleInstanceLock() || process.argv.includes('--ukoncit')) app.quit();
else app.whenReady().then(main).catch((err) => { dialog.showErrorBox('Televize se nespustila', String(err.stack || err)); app.exit(1); });

async function main() {
  const config = loadConfig(path.join(app.getPath('userData'), 'nastaveni.json'));
  const input = createInput();
  let win = null;
  let ready = false;
  let tv = null; // připojená televize, nebo null
  let wanted = false; // má být domovská obrazovka vidět?
  let topmost = false;
  let lostTimer = null;
  let idleTimer = null;
  let googleTvPending = false; // ukázat Google TV, hned jak naběhne
  let blocker = null;
  let server = null;
  let cec = { available: false, stop() {} };
  let quitting = false;
  let tray = null;

  // --- Spouštění s Windows ---------------------------------------------------
  const loginOptions = { path: process.execPath, args: ['--autostart'] };
  const autostart = {
    get: () => app.isPackaged && app.getLoginItemSettings(loginOptions).openAtLogin,
    set: (on) => { if (app.isPackaged) app.setLoginItemSettings({ ...loginOptions, openAtLogin: on }); },
  };
  if (config.fresh) autostart.set(true);

  // --- Domovská obrazovka ----------------------------------------------------
  const targetDisplay = () => tv || screen.getPrimaryDisplay();
  const launcher = {
    isVisible: () => wanted,
    bounds() {
      const dip = targetDisplay().bounds;
      return { dip, physical: process.platform === 'win32' ? screen.dipToScreenRect(null, dip) : dip };
    },
    /** To, co má být na televizi vidět jako první: Google TV, nebo náš přehled. */
    base() {
      const { state } = googleTv.status;
      if (config.data.googleTv && ['stopped', 'starting', 'running'].includes(state)) this.openGoogleTv();
      else this.show();
    },
    openGoogleTv() {
      if (!googleTv.running) {
        this.show();
        if (googleTv.installed) {
          googleTvPending = true;
          googleTv.start(this.bounds().physical);
        }
        sendGoogleTv(true);
        return;
      }
      googleTvPending = false;
      const hadFocus = input.foreground() === hwnd();
      if (!wanted) this.show();
      this.onTop(false);
      googleTv.show(this.bounds().physical);
      if (hadFocus) input.focus(iso ? hwnd() : googleTv.hwnd);
      sendGoogleTv();
      changed();
    },
    show() {
      wanted = true;
      googleTvPending = false;
      googleTv.hide();
      this.place();
      if (ready) {
        if (!win.isVisible()) win.show();
        win.setFullScreen(true);
        this.onTop(true);
        win.focus();
        if (input.supported) {
          input.focus(hwnd());
          // Windows po zavření aplikace vytáhnou nahoru hlavní panel, a to se zpožděním.
          for (const delay of [0, 300, 1000, 2500]) {
            setTimeout(() => {
              if (wanted && topmost && !external.current && !googleTv.visible) input.raise(hwnd(), this.bounds().physical);
            }, delay);
          }
        }
      }
      updateBlocker();
    },
    onTop(on) { topmost = on; win.setAlwaysOnTop(on, 'screen-saver'); },
    hide() {
      wanted = false;
      googleTvPending = false;
      googleTv.hide();
      this.onTop(false);
      win.setFullScreen(false);
      win.hide();
      updateBlocker();
    },
    place() {
      const { bounds } = targetDisplay();
      const now = win.getBounds();
      if (['x', 'y', 'width', 'height'].every((k) => now[k] === bounds[k])) return;
      if (win.isFullScreen()) win.setFullScreen(false);
      win.setBounds(bounds);
    },
    send: (channel, data) => { if (!win.isDestroyed()) win.webContents.send(channel, data); },
    refresh() { viewData().then((data) => this.send('data', data)); },
  };

  const hwnd = () => (input.supported ? Number(win.getNativeWindowHandle().readBigUInt64LE()) : -1);

  // --- Google TV -----------------------------------------------------------------
  const bundle = findBundle(process.env.TELEVIZE_BALICEK || path.dirname(process.execPath));
  const iso = config.data.iso && fs.existsSync(config.data.iso) ? config.data.iso : bundle && bundle.iso;
  const tvDir = process.env.TELEVIZE_GTV_DIR || config.data.tvDir
      || pickDir(path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Televize-GoogleTV'), 'C:\\ProgramData\\Televize-GoogleTV');
  const tvOptions = {
    input,
    extraArgs: (process.env.TELEVIZE_GTV_ARGS || '').split(' ').filter(Boolean),
    onChange: () => googleTvChanged(),
  };
  const googleTv = iso
    ? new IsoTv({ ...tvOptions, dir: path.join(tvDir, 'iso'), iso, bundle: bundle && bundle.dir, ram: config.data.isoRam, onFocus: () => input.focus(hwnd()) })
    : new GoogleTv({ ...tvOptions, dir: tvDir });
  let lastState = googleTv.status.state;
  function googleTvChanged() {
    const { state } = googleTv.status;
    sendGoogleTv();
    if (state === lastState) return;
    const before = lastState;
    lastState = state;
    if (state === 'running' && googleTvPending) launcher.openGoogleTv();
    // Po stažení ho rovnou spustíme, pokud se zrovna na nic nekouká.
    else if (state === 'stopped' && before === 'installing' && wanted && !external.current) launcher.openGoogleTv();
    else if (state === 'error' && before === 'running' && wanted && !external.current) launcher.show();
    launcher.refresh();
    updateTray();
    changed();
  }
  /** asked = člověk o Google TV právě teď stojí, takže mu ukaž i nabídku stažení nebo chybu. */
  function sendGoogleTv(asked = false) {
    launcher.send('googletv', { ...googleTv.status, pending: googleTvPending, asked, license: LICENSE_URL, iso: !!iso });
  }

  function updateBlocker() {
    const on = wanted && config.data.keepAwake;
    if (on && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
    if (!on && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
  }

  const external = new External({
    input,
    profilesDir: path.join(app.getPath('userData'), 'profily'),
    onClosed: () => { if (wanted) launcher.base(); changed(); },
  });
  const power = {
    sleep: () => input.sleep(),
    shutdown: async () => { await googleTv.stop(); if (process.platform === 'win32') spawn('shutdown', ['/s', '/t', '0'], { windowsHide: true, stdio: 'ignore' }); },
  };
  const controller = new Controller({ config, input, external, launcher, googleTv, power, onChange: () => changed() });
  function changed() {
    if (server) server.broadcast();
    launcher.send('current', external.current ? external.current.id : null);
  }

  const remoteUrl = () => {
    const ip = pickLanIp();
    return ip && server ? `http://${ip}:${server.port}/#${config.data.token}` : null;
  };

  async function viewData() {
    const url = remoteUrl();
    return {
      apps: controller.apps().filter((a) => !a.hidden).map(({ id, name, desc, color, row }) => ({ id, name, desc, color, row })),
      remote: url ? { address: url.split('/#')[0], qr: await QRCode.toDataURL(url, { margin: 0, width: 640, errorCorrectionLevel: 'M' }) } : null,
      paired: config.data.paired,
      settings: {
        display: config.data.tvDisplay || `Automaticky${tv && tv.label ? ` (${tv.label})` : ''}`,
        autostart: autostart.get(),
        canAutostart: app.isPackaged,
        keepAwake: config.data.keepAwake,
        cec: cec.available,
        iso: !!iso,
        googleTv: googleTv.installed ? config.data.googleTv : null,
      },
    };
  }

  win = new BrowserWindow({
    ...targetDisplay().bounds,
    show: false,
    frame: false,
    backgroundColor: '#0b0d12',
    title: 'Televize',
    icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); stopAndHide(); } });
  win.once('ready-to-show', () => {
    ready = true;
    if (!wanted || googleTv.visible) return;
    const pending = googleTvPending;
    launcher.show();
    googleTvPending = pending;
  });
  // Android z ISO nemá vlastní aktivní okno, klávesnici mu předáváme odsud.
  win.webContents.on('before-input-event', (e, press) => {
    if (!iso || !googleTv.visible || external.current) return;
    if (press.type !== 'keyDown' || googleTv.keyboard(press)) e.preventDefault();
  });
  win.on('query-session-end', () => { googleTv.stop(); });

  async function stopAndHide() {
    launcher.hide();
    await external.close();
    changed();
  }

  // --- Připojení a odpojení televize -----------------------------------------
  function checkDisplays(moved) {
    const found = pickTv(screen.getAllDisplays(), screen.getPrimaryDisplay().id, config.data.tvDisplay);
    const appeared = found && !tv;
    if (found) {
      clearTimeout(lostTimer);
      lostTimer = null;
      tv = found;
      clearTimeout(idleTimer);
      if (appeared) launcher.base();
      else if (wanted && moved) {
        launcher.place();
        if (googleTv.visible) googleTv.show(launcher.bounds().physical);
      }
      if (wanted && ready && !external.current) win.setFullScreen(true);
    } else if (tv && !lostTimer) {
      lostTimer = setTimeout(() => {
        lostTimer = null;
        tv = null;
        stopAndHide();
        idleTimer = setTimeout(() => { if (!wanted) googleTv.stop(); }, GOOGLE_TV_IDLE);
      }, TV_LOST_DELAY);
    }
    launcher.refresh();
  }
  screen.on('display-added', () => checkDisplays(true));
  screen.on('display-removed', () => checkDisplays(true));
  screen.on('display-metrics-changed', () => checkDisplays(true));

  // --- Komunikace s obrazovkou -----------------------------------------------
  ipcMain.handle('data', () => viewData());
  ipcMain.handle('open', (_e, id) => controller.open(String(id)));
  ipcMain.handle('googletv', async (_e, action) => {
    config.data.googleTvOffered = true;
    config.save();
    if (action === 'install') { config.data.googleTv = true; config.save(); googleTv.install(); }
    else if (action === 'accelerate') { launcher.onTop(false); await googleTv.enableAcceleration(); launcher.show(); sendGoogleTv(true); }
    else if (action === 'cancel') { googleTvPending = false; sendGoogleTv(); }
  });
  ipcMain.handle('setting', async (_e, name) => {
    if (name === 'display') {
      const names = [null, ...new Set(screen.getAllDisplays().map((d) => d.label).filter(Boolean))];
      config.data.tvDisplay = names[(names.indexOf(config.data.tvDisplay) + 1) % names.length];
      config.save();
      tv = pickTv(screen.getAllDisplays(), screen.getPrimaryDisplay().id, config.data.tvDisplay);
      launcher.show();
    } else if (name === 'autostart') autostart.set(!autostart.get());
    else if (name === 'googleTv') { config.data.googleTv = !config.data.googleTv; config.save(); }
    else if (name === 'keepAwake') { config.data.keepAwake = !config.data.keepAwake; config.save(); updateBlocker(); }
    else if (name === 'forget') { config.resetToken(); server.disconnectAll(); }
    else if (name === 'hide') await stopAndHide();
    else if (name === 'sleep') power.sleep();
    else if (name === 'shutdown') power.shutdown();
    updateTray();
    return viewData();
  });

  // --- Ikona u hodin -----------------------------------------------------------
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }));
  tray.setToolTip('Televize');
  tray.on('click', () => controller.home());
  async function addProgram() {
    launcher.onTop(false); // jinak by okno s výběrem bylo schované
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Vyber program, který chceš mít na televizi',
      properties: ['openFile'],
      filters: [{ name: 'Programy', extensions: ['exe'] }],
    });
    if (canceled || !filePaths.length) return;
    const exe = filePaths[0];
    controller.addCustom(makeCustom(config.data, { name: path.basename(exe, path.extname(exe)), exe }));
  }
  async function pickIso() {
    launcher.onTop(false);
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Vyber ISO s Android TV pro počítače',
      properties: ['openFile'],
      filters: [{ name: 'Obraz disku', extensions: ['iso'] }],
    });
    if (!canceled && filePaths.length) await setIso(filePaths[0]);
  }
  async function setIso(file) {
    config.data.iso = file;
    config.data.googleTv = true;
    config.save();
    app.relaunch();
    app.quit();
  }
  async function removeGoogleTv() {
    launcher.show();
    launcher.onTop(false);
    const { response } = await dialog.showMessageBox({
      type: 'warning', buttons: ['Odstranit', 'Zrušit'], defaultId: 1, cancelId: 1,
      message: 'Odstranit Google TV?', detail: 'Smažou se i aplikace, které sis v něm stáhl, a přihlášení.',
    });
    if (response === 0) await googleTv.remove();
  }
  function updateTray() {
    if (!tray) return;
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Zobrazit na televizi', click: () => controller.home() },
      { label: 'Připojit mobil (QR kód)', click: async () => { await external.close(); launcher.show(); launcher.send('phone'); changed(); } },
      { label: 'Skrýt', click: () => stopAndHide() },
      { type: 'separator' },
      { label: 'Přidat program z počítače…', click: () => addProgram() },
      { label: iso ? 'Vybrat jiné ISO s Android TV…' : 'Použít vlastní ISO s Android TV…', click: () => pickIso() },
      { label: 'Zpět na oficiální Google TV', visible: !!config.data.iso && !bundle, click: () => setIso(null) },
      { label: 'Vypnout Google TV', enabled: googleTv.running, click: async () => { launcher.show(); await googleTv.stop(); } },
      { label: 'Odstranit Google TV z počítače…', enabled: googleTv.installed && !googleTv.busy, click: () => removeGoogleTv() },
      { label: 'Spouštět s Windows', type: 'checkbox', enabled: app.isPackaged, checked: autostart.get(), click: (item) => { autostart.set(item.checked); launcher.refresh(); } },
      { type: 'separator' },
      { label: 'Ukončit', click: () => app.quit() },
    ]));
  }
  updateTray();

  // --- Ovladače ----------------------------------------------------------------
  server = await startServer({
    port: config.data.port,
    getToken: () => config.data.token,
    getState: () => controller.state(),
    onAction: (msg) => controller.handle(msg),
    onPaired: () => {
      if (!config.data.paired) { config.data.paired = true; config.save(); }
      launcher.send('paired');
    },
  });
  cec = startCec((event) => {
    if (event.type === 'key') controller.key(event.key);
    else if (event.type === 'selected') { if (!external.current && !googleTv.visible) launcher.base(); }
    else if (event.type === 'standby' && external.current) controller.home();
  });
  globalShortcut.register('Control+Alt+H', () => controller.home());
  // Tlačítko Domů na bezdrátových ovladačích; mimo televizi ho necháváme být.
  let homeDown = false;
  setInterval(() => {
    const down = input.homePressed();
    if (down && !homeDown && wanted) controller.home();
    homeDown = down;
  }, 80).unref();
  // Adresa v síti se může změnit, tak ať je QR kód vždy platný.
  let lastUrl = remoteUrl();
  setInterval(() => { const url = remoteUrl(); if (url !== lastUrl) { lastUrl = url; launcher.refresh(); } }, 10000).unref();

  // `Televize --ukoncit` slušně vypne běžící aplikaci i Android.
  app.on('second-instance', (_e, argv) => { if (argv.includes('--ukoncit')) app.quit(); else controller.home(); });
  app.on('window-all-closed', () => {});
  app.on('before-quit', async (e) => {
    if (quitting) return;
    quitting = true;
    e.preventDefault();
    cec.stop();
    server.close();
    await external.close();
    await googleTv.stop();
    app.exit(0);
  });

  await win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  checkDisplays(false);
  // Ruční spuštění ukáže domovskou obrazovku vždy, i bez televize.
  if (!process.argv.includes('--autostart') && !wanted) launcher.base();
  if (wanted && !googleTv.installed && !config.data.googleTvOffered) sendGoogleTv(true);
}
