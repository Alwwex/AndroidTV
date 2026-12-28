'use strict';
// Společná logika pro všechny ovladače (mobil, CEC): kam která klávesa patří.
const { allApps, makeCustom } = require('./apps');

const LAUNCHER_KEYS = new Set(['up', 'down', 'left', 'right', 'ok', 'back', 'menu']);
const SYSTEM_KEYS = new Set(['volup', 'voldown', 'mute', 'playpause', 'stop', 'next', 'prev']);
const TYPING_KEYS = new Set(['backspace', 'tab']);

const number = (v, max) => (Number.isFinite(v) ? Math.max(-max, Math.min(max, v)) : 0);

class Controller {
  constructor({ config, input, external, launcher, power, onChange }) {
    Object.assign(this, { config, input, external, launcher, power, onChange });
  }

  apps() { return allApps(this.config.data); }

  state() {
    const { current } = this.external;
    return {
      t: 'state',
      visible: this.launcher.isVisible(),
      current: current ? { id: current.id, name: current.name } : null,
      apps: this.apps().map(({ id, name, color, row, hidden, custom }) => ({ id, name, color, row, hidden, custom: !!custom })),
    };
  }

  async home() {
    this.launcher.show();
    if (this.external.current) {
      await this.external.close();
      if (!this.opening) this.launcher.show();
    }
    this.onChange();
  }

  async open(id) {
    const app = this.apps().find((a) => a.id === id);
    if (!app) return 'Tahle aplikace už neexistuje.';
    if (this.opening) return null;
    this.opening = true;
    try {
      // Televize je zobrazená i pod aplikací, takže po zavření není vidět plocha.
      this.launcher.show();
      this.launcher.send('opening', app.id);
      await this.external.close();
      this.launcher.onTop(false);
      const error = await this.external.open(app, this.launcher.bounds());
      if (error) { this.launcher.show(); this.launcher.send('toast', error); }
      return error;
    } finally {
      this.opening = false;
      this.onChange();
      this.launcher.send('opened');
    }
  }

  async key(name) {
    if (name === 'home') return this.home();
    if (SYSTEM_KEYS.has(name)) { this.input.key(name); return null; }
    const app = this.external.current;
    if (!app) {
      if (!LAUNCHER_KEYS.has(name)) return null;
      if (!this.launcher.isVisible()) { this.launcher.show(); return null; }
      this.launcher.send('key', name);
      return null;
    }
    this.external.focus();
    if (name === 'back') this.input.key(app.url && app.back !== 'escape' ? 'browserback' : 'escape');
    else if (name === 'menu') this.input.key('escape');
    else if (LAUNCHER_KEYS.has(name) || TYPING_KEYS.has(name)) this.input.key(name);
    return null;
  }

  async handle(msg) {
    switch (msg.t) {
      case 'key': return this.key(String(msg.k));
      case 'open': return this.open(String(msg.id));
      case 'text':
        if (!this.external.current) return 'Text jde psát, až když je otevřená aplikace.';
        this.external.focus();
        this.input.text(String(msg.v || '').slice(0, 2000));
        return null;
      case 'move':
        this.input.move(number(msg.dx, 2000), number(msg.dy, 2000), this.launcher.bounds().physical);
        return null;
      case 'click': this.input.click(msg.b === 'right' ? 'right' : 'left'); return null;
      case 'scroll': this.input.scroll(number(msg.dy, 2400)); return null;
      case 'add': {
        // Z mobilu jen webové adresy; programy se přidávají přímo v počítači.
        const app = makeCustom(this.config.data, { name: msg.name, url: msg.url });
        if (!app) return 'Zkontroluj název a adresu webu.';
        return this.addCustom(app);
      }
      case 'remove':
        this.config.data.custom = this.config.data.custom.filter((a) => a.id !== msg.id);
        return this.#saved();
      case 'hide': {
        const hidden = new Set(this.config.data.hidden);
        if (msg.hidden) hidden.add(String(msg.id)); else hidden.delete(String(msg.id));
        this.config.data.hidden = this.apps().map((a) => a.id).filter((id) => hidden.has(id));
        return this.#saved();
      }
      case 'power':
        if (msg.a === 'sleep') this.power.sleep();
        else if (msg.a === 'shutdown') this.power.shutdown();
        return null;
      default: return null;
    }
  }

  addCustom(app) {
    this.config.data.custom.push(app);
    return this.#saved();
  }

  #saved() {
    this.config.save();
    this.launcher.refresh();
    this.onChange();
    return null;
  }
}

module.exports = { Controller };
