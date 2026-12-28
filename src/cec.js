'use strict';
// Volitelné: ovladač od televize přes HDMI-CEC. Grafické karty v PC CEC neumí,
// takže je potřeba USB-CEC adaptér Pulse-Eight a jeho program cec-client.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const KEYS = {
  0x00: 'ok', 0x01: 'up', 0x02: 'down', 0x03: 'left', 0x04: 'right',
  0x09: 'home', 0x0a: 'menu', 0x0d: 'back', 0x2b: 'ok',
  0x41: 'volup', 0x42: 'voldown', 0x43: 'mute',
  0x44: 'playpause', 0x45: 'stop', 0x46: 'playpause', 0x61: 'playpause',
  0x4b: 'next', 0x4c: 'prev', 0x48: 'prev', 0x49: 'next',
};

/** Vrací funkci, která z řádků logu cec-client dělá události. */
function createCecParser() {
  let ownAddress = null;
  return (line) => {
    const m = /(<<|>>)\s*((?:[0-9a-f]{2})(?::[0-9a-f]{2})*)\s*$/i.exec(line);
    if (!m) return null;
    const bytes = m[2].split(':').map((h) => parseInt(h, 16));
    const [, opcode, ...args] = bytes;
    if (m[1] === '<<') {
      if (opcode === 0x84 && args.length >= 2) ownAddress = (args[0] << 8) | args[1];
      return null;
    }
    if (opcode === 0x44 && args.length) {
      const key = KEYS[args[0]];
      return key ? { type: 'key', key } : null;
    }
    // 0x86 = televize přepnula na vstup, 0x80 = změna cesty (nová adresa je druhá)
    const target = opcode === 0x86 ? args : opcode === 0x80 ? args.slice(2) : null;
    if (target && target.length >= 2) {
      const address = (target[0] << 8) | target[1];
      if (ownAddress === null || address === ownAddress) return { type: 'selected' };
      return { type: 'deselected' };
    }
    if (opcode === 0x36) return { type: 'standby' };
    return null;
  };
}

function findCecClient() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean);
  const dirs = roots.flatMap((r) => [
    path.join(r, 'Pulse-Eight', 'USB-CEC Adapter'),
    path.join(r, 'Pulse-Eight', 'USB-CEC Adapter', 'x64'),
  ]);
  return dirs.map((d) => path.join(d, 'cec-client.exe')).find((p) => fs.existsSync(p)) || null;
}

function startCec(onEvent) {
  const exe = findCecClient();
  if (!exe) return { available: false, stop() {} };
  let child;
  let timer;
  let stopped = false;
  const run = () => {
    const parse = createCecParser();
    let rest = '';
    child = spawn(exe, ['-t', 'p', '-o', 'Televize', '-d', '8'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) {
        const event = parse(line);
        if (event) onEvent(event);
      }
    });
    child.stdin.on('error', () => {});
    child.on('error', () => {});
    // Adaptér může být zrovna odpojený, zkusíme to znovu.
    child.on('close', () => { if (!stopped) timer = setTimeout(run, 30000); });
  };
  run();
  return { available: true, stop() { stopped = true; clearTimeout(timer); child.kill(); } };
}

module.exports = { createCecParser, startCec };
