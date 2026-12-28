'use strict';
// Ovladač v mobilu: malý web v domácí síti + WebSocket s příkazy.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');

const ROOT = path.join(__dirname, 'remote');
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/remote.css': ['remote.css', 'text/css; charset=utf-8'],
  '/remote.js': ['remote.js', 'text/javascript; charset=utf-8'],
  '/icon.png': ['../../assets/icon.png', 'image/png'],
};

const VIRTUAL = /vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|tailscale|zerotier|tun|tap|vpn|loopback|bluetooth/i;

/** Adresa počítače v domácí síti (bez virtuálních karet a VPN). */
function pickLanIp(interfaces = os.networkInterfaces()) {
  const list = Object.entries(interfaces).flatMap(([name, addrs]) => (addrs || [])
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => ({
      address: a.address,
      score: (VIRTUAL.test(name) ? 0 : 10)
        + (a.address.startsWith('192.168.') ? 3 : a.address.startsWith('10.') ? 2 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 1 : 0),
    })));
  list.sort((a, b) => b.score - a.score);
  return list.length ? list[0].address : null;
}

function sameToken(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

async function startServer({ port, getToken, getState, onAction, onPaired }) {
  const server = http.createServer((req, res) => {
    const entry = req.method === 'GET' && FILES[req.url.split('?')[0]];
    if (!entry) { res.writeHead(404).end(); return; }
    fs.readFile(path.join(ROOT, entry[0]), (err, body) => {
      if (err) { res.writeHead(500).end(); return; }
      res.writeHead(200, {
        'Content-Type': entry[1],
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws:; frame-ancestors 'none'",
        'Referrer-Policy': 'no-referrer',
      }).end(body);
    });
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
  wss.on('error', () => {}); // chyby portu řeší listen níže
  const clients = new Set();

  wss.on('connection', (ws) => {
    let authed = false;
    const timer = setTimeout(() => ws.close(4001), 5000);
    ws.on('error', () => {});
    ws.on('close', () => { clearTimeout(timer); clients.delete(ws); });
    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (!authed) {
        // Bez kódu z televize nejde počítač ovládat.
        if (msg.t !== 'auth' || !sameToken(msg.token, getToken())) { ws.close(4001); return; }
        authed = true;
        clearTimeout(timer);
        clients.add(ws);
        onPaired();
        ws.send(JSON.stringify(getState()));
        return;
      }
      if (msg.t === 'ping') { ws.send('{"t":"pong"}'); return; }
      try {
        const error = await onAction(msg);
        if (error) ws.send(JSON.stringify({ t: 'error', text: error }));
      } catch (err) {
        console.error('Příkaz z mobilu selhal:', err);
        ws.send(JSON.stringify({ t: 'error', text: 'Tohle se nepovedlo.' }));
      }
    });
  });

  let actualPort = null;
  for (let p = port; p < port + 10 && !actualPort; p += 1) {
    actualPort = await new Promise((resolve, reject) => {
      const onError = (err) => (['EADDRINUSE', 'EACCES'].includes(err.code) ? resolve(null) : reject(err));
      server.once('error', onError);
      server.listen(p, '0.0.0.0', () => { server.off('error', onError); resolve(server.address().port); });
    });
  }
  if (!actualPort) throw new Error('Všechny porty pro ovladač jsou obsazené.');

  return {
    port: actualPort,
    broadcast() {
      const text = JSON.stringify(getState());
      for (const ws of clients) ws.send(text);
    },
    disconnectAll() { for (const ws of clients) ws.close(4001); },
    close() { for (const ws of wss.clients) ws.terminate(); server.close(); },
  };
}

module.exports = { startServer, pickLanIp };
