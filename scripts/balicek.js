'use strict';
// Přenosný balíček pro jiný počítač: aplikace, QEMU a ISO v jedné složce.
//   node scripts/balicek.js <iso> <složka s QEMU> [kam]
// Data z Androidu (přihlášení) se do něj nikdy nekopírují, nový počítač začíná s prázdným diskem.
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const [iso, qemu, out = path.join(root, 'dist', 'Televize-prenosna')] = process.argv.slice(2);
if (!iso || !qemu || !fs.existsSync(iso) || !fs.existsSync(path.join(qemu, 'qemu-system-x86_64.exe'))) {
  console.error('Použití: node scripts/balicek.js <iso> <složka s QEMU> [kam]');
  process.exit(1);
}
// Z QEMU stačí jeden virtuální počítač, jeho knihovny a pár firmwarů (1,2 GB -> 170 MB).
const FIRMWARE = ['bios-256k.bin', 'kvmvapic.bin', 'linuxboot_dma.bin', 'pvh.bin', 'vgabios-virtio.bin', 'vgabios-stdvga.bin', 'efi-e1000.rom'];

execSync('npx electron-builder --win dir --publish never', { cwd: root, stdio: 'inherit' });
const app = path.join(out, 'Televize');
fs.rmSync(app, { recursive: true, force: true });
fs.cpSync(path.join(root, 'dist', 'win-unpacked'), app, { recursive: true });

const android = path.join(app, 'Android');
fs.mkdirSync(path.join(android, 'qemu', 'share'), { recursive: true });
for (const f of fs.readdirSync(qemu)) {
  if (/\.dll$/i.test(f) || /^COPYING|^VERSION|^README/.test(f) || f === 'qemu-system-x86_64.exe') fs.copyFileSync(path.join(qemu, f), path.join(android, 'qemu', f));
}
for (const f of FIRMWARE) fs.copyFileSync(path.join(qemu, 'share', f), path.join(android, 'qemu', 'share', f));
fs.cpSync(path.join(qemu, 'share', 'keymaps'), path.join(android, 'qemu', 'share', 'keymaps'), { recursive: true });
fs.copyFileSync(iso, path.join(android, path.basename(iso)));

for (const [from, to] of [[path.join(__dirname, 'balicek', 'SPUSTIT.cmd'), 'SPUSTIT.cmd'], [path.join(root, 'NAVOD.md'), 'NAVOD.txt']]) {
  fs.writeFileSync(path.join(out, to), fs.readFileSync(from, 'utf8').replace(/\r?\n/g, '\r\n'));
}
console.log('Hotovo:', out);
