'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { normalizeUrl, makeCustom, allApps, PRESETS } = require('../src/apps');
const { pickTv } = require('../src/displays');
const { createCecParser } = require('../src/cec');
const { loadConfig } = require('../src/config');
const { browserArgs } = require('../src/external');
const { pickLanIp } = require('../src/server');
const { pickDir, shellText } = require('../src/googletv');
const { textKeys, addToRamdisk, qemuArgs, ramMb } = require('../src/isotv');

test('adresy z mobilu: jen web, nic nebezpečného', () => {
  assert.equal(normalizeUrl('www.csfd.cz'), 'https://www.csfd.cz/');
  assert.equal(normalizeUrl(' http://192.168.1.5:8096/web '), 'http://192.168.1.5:8096/web');
  assert.equal(normalizeUrl('192.168.1.5:8096'), 'https://192.168.1.5:8096/');
  for (const bad of ['', 'ahoj', 'file:///C:/x', 'javascript:alert(1)', 'ms-settings:x', null]) assert.equal(normalizeUrl(bad), null, String(bad));
});

test('vlastní aplikace dostane volné id a jde skrýt', () => {
  const config = { hidden: ['netflix'], custom: [{ id: 'custom-1', name: 'A' }] };
  const app = makeCustom(config, { name: ' ČSFD ', url: 'csfd.cz' });
  assert.equal(app.id, 'custom-2');
  assert.equal(app.name, 'ČSFD');
  assert.equal(makeCustom(config, { name: '', url: 'csfd.cz' }), null);
  assert.equal(allApps(config).find((a) => a.id === 'netflix').hidden, true);
  assert.equal(new Set(PRESETS.map((a) => a.id)).size, PRESETS.length);
});

test('výběr televize', () => {
  const laptop = { id: 1, label: 'Built-in', internal: true };
  const monitor = { id: 2, label: 'DELL U2720Q', internal: false };
  const tv = { id: 3, label: 'BLAUPUNKT', internal: false };
  assert.equal(pickTv([laptop], 1, null), null);
  assert.equal(pickTv([monitor], 2, null), null, 'jediný monitor není televize');
  assert.equal(pickTv([tv], 3, null), tv, 'jediná obrazovka, ale televize');
  assert.equal(pickTv([laptop, monitor, tv], 1, null), tv);
  assert.equal(pickTv([laptop, monitor], 1, null), monitor);
  assert.equal(pickTv([monitor, tv], 2, 'DELL U2720Q'), monitor, 'ruční volba má přednost');
  assert.equal(pickTv([laptop, monitor], 1, 'JINÁ'), null, 'zvolená obrazovka není připojená');
});

test('HDMI-CEC: tlačítka a přepnutí vstupu', () => {
  const parse = createCecParser();
  const line = (s) => parse(`TRAFFIC: [            1234]\t${s}`);
  assert.deepEqual(line('>> 04:44:01'), { type: 'key', key: 'up' });
  assert.deepEqual(line('>> 04:44:0d'), { type: 'key', key: 'back' });
  assert.equal(line('>> 04:45'), null);
  assert.equal(line('<< 4f:84:20:00:04'), null);
  assert.deepEqual(line('>> 0f:86:20:00'), { type: 'selected' });
  assert.deepEqual(line('>> 0f:86:10:00'), { type: 'deselected' });
  assert.deepEqual(line('>> 0f:80:00:00:20:00'), { type: 'selected' });
  assert.deepEqual(line('>> 0f:36'), { type: 'standby' });
  assert.equal(parse('waiting for input'), null);
});

test('nastavení přežije restart i poškozený soubor', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tv-')), 'nastaveni.json');
  const a = loadConfig(file);
  assert.equal(a.fresh, true);
  const { token } = a.data;
  a.data.hidden.push('netflix');
  a.save();
  const b = loadConfig(file);
  assert.equal(b.fresh, false);
  assert.equal(b.data.token, token);
  assert.deepEqual(b.data.hidden, ['netflix']);
  b.resetToken();
  assert.notEqual(loadConfig(file).data.token, token);
  fs.writeFileSync(file, '{rozbité');
  assert.match(loadConfig(file).data.token, /^[0-9a-f]{32}$/);
  assert.ok(fs.existsSync(`${file}.bak`));
});

test('prohlížeč: televizní režim jen tam, kde má být', () => {
  const b = { x: 1920, y: 0, width: 1920, height: 1080 };
  const youtube = browserArgs(PRESETS.find((a) => a.id === 'youtube'), 'p', b);
  assert.ok(youtube.some((x) => x.startsWith('--user-agent=') && x.includes('SMART-TV')));
  const netflix = browserArgs(PRESETS.find((a) => a.id === 'netflix'), 'p', b);
  assert.ok(!netflix.some((x) => x.startsWith('--user-agent=')));
  assert.ok(netflix.includes('--window-position=1920,0'));
});

test('adresa v domácí síti, ne virtuální karta', () => {
  const v4 = (address) => [{ family: 'IPv4', internal: false, address }];
  assert.equal(pickLanIp({ 'vEthernet (WSL)': v4('172.20.0.1'), 'VirtualBox Host-Only': v4('192.168.56.1'), 'Wi-Fi': v4('192.168.0.12') }), '192.168.0.12');
  assert.equal(pickLanIp({ Ethernet: v4('169.254.3.3') }), null);
});

test('Google TV: bezpečný text a cesta bez diakritiky', () => {
  assert.equal(shellText('Žluťoučký kůň'), "'Zlutoucky%skun'");
  assert.equal(shellText("a'; reboot; '"), "'a'\\'';%sreboot;%s'\\'''");
  assert.equal(shellText('a\nreboot'), "'areboot'");
  assert.equal(pickDir('C:\\Users\\jan\\x', 'F'), 'C:\\Users\\jan\\x');
  assert.equal(pickDir('C:\\Users\\Jiří\\x', 'F'), 'F');
  assert.equal(pickDir('C:\\Users\\Jan Novak\\x', 'F'), 'F');
});

test('Android TV z ISO: klávesy, ramdisk a paměť', () => {
  assert.deepEqual(textKeys('Kůň 1?'), [['shift', 'k'], ['u'], ['n'], ['spc'], ['1'], ['shift', 'slash']]);
  assert.deepEqual(textKeys('\n\u0007'), []);
  assert.equal(ramMb(500), 1024);
  assert.equal(ramMb(undefined, 8 * 1024 ** 3), 3072);
  assert.equal(ramMb(undefined, 7.8 * 1024 ** 3), 3072); // část paměti si bere grafika
  assert.equal(ramMb(undefined, 4 * 1024 ** 3), 2048);
  assert.equal(ramMb(4096, 4 * 1024 ** 3), 4096);
  const out = addToRamdisk(Buffer.from('abcde'), Buffer.from('echo ahoj\n'));
  assert.equal(out.subarray(0, 8).toString(), 'abcde\0\0\0');
  const cpio = require('node:zlib').gunzipSync(out.subarray(8)).toString();
  assert.ok(cpio.startsWith('070701') && cpio.includes('scripts/9-televize\0') && cpio.includes('echo ahoj') && cpio.includes('TRAILER!!!'));
  const args = qemuArgs({ dir: 'D:\\tv', iso: 'D:\\a,b.iso', ram: 1536, width: 1920, height: 1080, pipe: 'x' });
  assert.ok(args.includes('file=D:/a,,b.iso,if=virtio,format=raw,readonly=on'));
  assert.ok(!args.join(' ').includes('hostfwd'), 'zvenku se do Androidu nesmí nikdo připojit');
});
