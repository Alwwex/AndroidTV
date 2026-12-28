'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('ws');
const { startServer } = require('../src/server');
const { Controller } = require('../src/controller');

function setup() {
  const log = [];
  const bounds = { dip: {}, physical: { x: 0, y: 0, width: 1920, height: 1080 } };
  let visible = true;
  const external = {
    current: null,
    async open(app) { this.current = app; log.push(`open ${app.id}`); return null; },
    async close() { if (this.current) log.push('close'); this.current = null; },
    focus() { log.push('focus'); },
  };
  const input = { key: (k) => log.push(`key ${k}`), text: (t) => log.push(`text ${t}`), move: (x, y) => log.push(`move ${x},${y}`), click: (b) => log.push(`click ${b}`), scroll() {} };
  const googleTv = { visible: false, installed: true, key: (k) => log.push(`tv ${k}`), text: (t) => log.push(`tvtext ${t}`) };
  const launcher = { base() { visible = true; }, openGoogleTv() { googleTv.visible = true; }, isVisible: () => visible, show() { visible = true; }, onTop() {}, send: (c, d) => log.push(`ui ${c}${d ? ` ${d}` : ''}`), bounds: () => bounds, refresh() {} };
  const config = { data: { hidden: [], custom: [] }, save() {} };
  const power = { sleep: () => log.push('sleep'), shutdown: () => log.push('shutdown') };
  const controller = new Controller({ config, input, external, launcher, googleTv, power, onChange() {} });
  const take = () => log.splice(0);
  return { googleTv, controller, take, config, hide: () => { visible = false; } };
}

test('klávesy jdou na domovskou obrazovku, nebo do otevřené aplikace', async () => {
  const { controller, take, hide } = setup();
  await controller.key('up');
  assert.deepEqual(take(), ['ui key up']);
  hide();
  await controller.key('ok');
  assert.deepEqual(take(), [], 'první stisk jen rozsvítí televizi');
  await controller.open('netflix');
  take();
  await controller.key('back');
  assert.deepEqual(take(), ['focus', 'key browserback']);
  await controller.open('youtube');
  take();
  await controller.key('back');
  assert.deepEqual(take(), ['focus', 'key escape']);
  await controller.key('volup');
  assert.deepEqual(take(), ['key volup']);
  await controller.key('home');
  assert.deepEqual(take(), ['close']);
});

test('Google TV: klávesy, text i tahy jdou přímo do něj', async () => {
  const { controller, take } = setup();
  await controller.handle({ t: 'open', id: 'googletv' });
  assert.equal(controller.state().current.id, 'googletv');
  for (const k of ['down', 'ok', 'back', 'playpause', 'home']) await controller.handle({ t: 'key', k });
  assert.deepEqual(take(), ['tv down', 'tv ok', 'tv back', 'tv playpause', 'tv home']);
  await controller.key('volup');
  await controller.handle({ t: 'text', v: 'ahoj' });
  await controller.handle({ t: 'click' });
  await controller.handle({ t: 'move', dx: 100, dy: 5 });
  await controller.handle({ t: 'move', dx: 100, dy: 5 });
  assert.deepEqual(take(), ['key volup', 'tvtext ahoj', 'tv ok', 'tv right']);
});

test('nesmyslné příkazy nic neudělají', async () => {
  const { controller, take, config } = setup();
  await controller.handle({ t: 'key', k: 'constructor' });
  await controller.handle({ t: 'power', a: 'format' });
  await controller.handle({ t: 'xyz' });
  assert.deepEqual(take(), []);
  await controller.handle({ t: 'move', dx: 'x', dy: 1e9 });
  assert.deepEqual(take(), ['move 0,2000']);
  assert.ok(await controller.handle({ t: 'add', name: 'x', url: 'file:///C:/a.exe', exe: 'C:/a.exe' }));
  await controller.handle({ t: 'add', name: 'ČSFD', url: 'csfd.cz', exe: 'C:/a.exe' });
  assert.equal(config.data.custom.length, 1);
  assert.equal(config.data.custom[0].exe, undefined, 'z mobilu nejde spustit program');
});

test('bez správného kódu ovladač nic nepustí', async (t) => {
  const actions = [];
  const token = 'a'.repeat(32);
  const server = await startServer({ port: 18420, getToken: () => token, getState: () => ({ t: 'state' }), onAction: (m) => { actions.push(m); return null; }, onPaired() {} });
  t.after(() => server.close());
  const open = async (first) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await once(ws, 'open');
    ws.send(JSON.stringify(first));
    return ws;
  };
  for (const first of [{ t: 'key', k: 'up' }, { t: 'auth', token: 'b'.repeat(32) }, { t: 'auth' }]) {
    const [code] = await once(await open(first), 'close');
    assert.equal(code, 4001);
  }
  assert.deepEqual(actions, []);

  const ws = await open({ t: 'auth', token });
  await once(ws, 'message');
  ws.send(JSON.stringify({ t: 'key', k: 'up' }));
  ws.send('{"t":"ping"}');
  await once(ws, 'message');
  assert.deepEqual(actions, [{ t: 'key', k: 'up' }]);

  const base = `http://127.0.0.1:${server.port}`;
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.equal((await fetch(`${base}/icon.png`)).status, 200);
  assert.equal((await fetch(`${base}/..%2fmain.js`)).status, 404);
  assert.equal((await fetch(`${base}/config.js`)).status, 404);
});
