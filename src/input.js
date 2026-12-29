'use strict';
// Posílání kláves a myši do Windows přes user32.dll, takže ovladač v mobilu
// funguje v jakékoli aplikaci, nejen v té naší.

const VK = {
  up: 0x26, down: 0x28, left: 0x25, right: 0x27, ok: 0x0d, escape: 0x1b,
  backspace: 0x08, tab: 0x09, f11: 0x7a, alt: 0x12, browserback: 0xa6, browserhome: 0xac,
  mute: 0xad, voldown: 0xae, volup: 0xaf, next: 0xb0, prev: 0xb1, stop: 0xb2, playpause: 0xb3,
};
const EXTENDED = new Set(['up', 'down', 'left', 'right', 'browserback', 'browserhome', 'mute', 'voldown', 'volup', 'next', 'prev', 'stop', 'playpause']);

function createWindowsInput() {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const powrprof = koffi.load('powrprof.dll');

  const MOUSEINPUT = koffi.struct('MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
  const KEYBDINPUT = koffi.struct('KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
  const INPUT_UNION = koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT });
  const INPUT = koffi.struct('INPUT', { type: 'uint32', u: INPUT_UNION });
  const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' });
  const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const EnumProc = koffi.proto('bool __stdcall EnumProc(intptr hwnd, intptr lParam)');

  const SendInput = user32.func('__stdcall', 'SendInput', 'uint32', ['uint32', koffi.pointer(INPUT), 'int']);
  const MapVirtualKeyW = user32.func('__stdcall', 'MapVirtualKeyW', 'uint32', ['uint32', 'uint32']);
  const GetAsyncKeyState = user32.func('__stdcall', 'GetAsyncKeyState', 'int16', ['int']);
  const GetCursorPos = user32.func('__stdcall', 'GetCursorPos', 'bool', [koffi.out(koffi.pointer(POINT))]);
  const SetCursorPos = user32.func('__stdcall', 'SetCursorPos', 'bool', ['int', 'int']);
  const GetForegroundWindow = user32.func('__stdcall', 'GetForegroundWindow', 'intptr', []);
  const SetForegroundWindow = user32.func('__stdcall', 'SetForegroundWindow', 'bool', ['intptr']);
  const ShowWindow = user32.func('__stdcall', 'ShowWindow', 'bool', ['intptr', 'int']);
  const IsIconic = user32.func('__stdcall', 'IsIconic', 'bool', ['intptr']);
  const IsWindow = user32.func('__stdcall', 'IsWindow', 'bool', ['intptr']);
  const IsWindowVisible = user32.func('__stdcall', 'IsWindowVisible', 'bool', ['intptr']);
  const GetWindowRect = user32.func('__stdcall', 'GetWindowRect', 'bool', ['intptr', koffi.out(koffi.pointer(RECT))]);
  const GetWindowLongW = user32.func('__stdcall', 'GetWindowLongW', 'int32', ['intptr', 'int']);
  const SetWindowLongW = user32.func('__stdcall', 'SetWindowLongW', 'int32', ['intptr', 'int', 'int32']);
  const GetWindowTextW = user32.func('__stdcall', 'GetWindowTextW', 'int', ['intptr', koffi.out('uint16 *'), 'int']);
  const SetWindowPos = user32.func('__stdcall', 'SetWindowPos', 'bool', ['intptr', 'intptr', 'int', 'int', 'int', 'int', 'uint32']);
  const GetWindowThreadProcessId = user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', ['intptr', koffi.out(koffi.pointer('uint32'))]);
  const EnumWindows = user32.func('__stdcall', 'EnumWindows', 'bool', [koffi.pointer(EnumProc), 'intptr']);
  const SetSuspendState = powrprof.func('__stdcall', 'SetSuspendState', 'bool', ['bool', 'bool', 'bool']);

  const INPUT_SIZE = koffi.sizeof(INPUT);
  const send = (events) => SendInput(events.length, events, INPUT_SIZE);
  const keyEvent = (vk, scan, flags) => ({ type: 1, u: { ki: { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } });
  const mouseEvent = (flags, data = 0) => ({ type: 0, u: { mi: { dx: 0, dy: 0, mouseData: data >>> 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } });

  const api = {
    supported: true,

    key(name) {
      const vk = VK[name];
      if (!vk) return false;
      const scan = MapVirtualKeyW(vk, 0);
      const ext = EXTENDED.has(name) ? 1 : 0;
      return send([keyEvent(vk, scan, ext), keyEvent(vk, scan, ext | 2)]) === 2;
    },

    text(str) {
      const events = [];
      for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        events.push(keyEvent(0, code, 4), keyEvent(0, code, 4 | 2));
      }
      return events.length === 0 || send(events) === events.length;
    },

    /** Posune kurzor, ale nepustí ho mimo televizi (bounds ve fyzických pixelech). */
    move(dx, dy, bounds) {
      const p = {};
      GetCursorPos(p);
      const right = bounds.x + bounds.width - 1;
      const bottom = bounds.y + bounds.height - 1;
      if (p.x < bounds.x || p.x > right || p.y < bounds.y || p.y > bottom) {
        p.x = bounds.x + bounds.width / 2;
        p.y = bounds.y + bounds.height / 2;
      }
      SetCursorPos(
        Math.round(Math.min(right, Math.max(bounds.x, p.x + dx))),
        Math.round(Math.min(bottom, Math.max(bounds.y, p.y + dy))),
      );
      // Samotné SetCursorPos ukázat schovaný kurzor nemusí, nulový pohyb ano.
      send([mouseEvent(0x0001)]);
    },
    parkCursor(bounds) { SetCursorPos(bounds.x + bounds.width - 1, bounds.y + bounds.height - 1); },
    cursor() { const p = {}; GetCursorPos(p); return p; },
    click(button) {
      const [down, up] = button === 'right' ? [0x0008, 0x0010] : [0x0002, 0x0004];
      send([mouseEvent(down), mouseEvent(up)]);
    },
    scroll(amount) { send([mouseEvent(0x0800, Math.round(amount))]); },

    foreground: () => Number(GetForegroundWindow()),
    focus(hwnd) {
      if (Number(GetForegroundWindow()) === hwnd) return true;
      if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
      // Windows jinak programu na pozadí nedovolí vzít si aktivní okno.
      const scan = MapVirtualKeyW(VK.alt, 0);
      send([keyEvent(VK.alt, scan, 0)]);
      SetForegroundWindow(hwnd);
      send([keyEvent(VK.alt, scan, 2)]);
      return Number(GetForegroundWindow()) === hwnd;
    },

    findWindow(pid) {
      let found = 0;
      let area = 0;
      EnumWindows((hwnd) => {
        const owner = [0];
        GetWindowThreadProcessId(hwnd, owner);
        if (owner[0] === pid && IsWindowVisible(hwnd)) {
          const r = api.rect(Number(hwnd));
          if (r.width * r.height > area) { area = r.width * r.height; found = Number(hwnd); }
        }
        return true;
      }, 0);
      return area > 40000 || (found && IsIconic(found)) ? found : 0;
    },
    exists: (hwnd) => IsWindow(hwnd) && IsWindowVisible(hwnd),
    rect(hwnd) {
      const r = {};
      if (!GetWindowRect(hwnd, r)) return { x: 0, y: 0, width: 0, height: 0 };
      return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
    },
    hasCaption: (hwnd) => (GetWindowLongW(hwnd, -16) & 0x00c00000) === 0x00c00000,
    place(hwnd, b) {
      ShowWindow(hwnd, 9);
      return SetWindowPos(hwnd, 0, b.x, b.y, b.width, b.height, 0x0004 | 0x0040);
    },
    /** Přesně přes celou obrazovku a nad hlavní panel (HWND_TOPMOST). */
    raise: (hwnd, b) => SetWindowPos(hwnd, -1, b.x, b.y, b.width, b.height, 0x0040),

    /** Všechna okna: { hwnd, pid, title, visible }. */
    windows() {
      const list = [];
      const text = new Uint16Array(256);
      EnumWindows((hwnd) => {
        const owner = [0];
        GetWindowThreadProcessId(hwnd, owner);
        const length = GetWindowTextW(hwnd, text, text.length);
        list.push({ hwnd: Number(hwnd), pid: owner[0], title: String.fromCharCode(...text.subarray(0, length)), visible: IsWindowVisible(hwnd) });
        return true;
      }, 0);
      return list;
    },
    hide: (hwnd) => ShowWindow(hwnd, 0),
    /** Okno bez rámečku přesně přes danou obrazovku; aktivní okno na monitoru zůstane. */
    borderless(hwnd, b) {
      const style = GetWindowLongW(hwnd, -16);
      const bare = style & ~0x00cf0000;
      if (style !== bare) {
        SetWindowLongW(hwnd, -16, bare);
        // Emulátor přepočítá obraz až při změně velikosti, tak mu ji nejdřív trochu změníme.
        SetWindowPos(hwnd, 0, b.x, b.y, b.width - 160, b.height - 90, 0x0004 | 0x0010 | 0x0020 | 0x0040);
        return;
      }
      if (!IsWindowVisible(hwnd)) ShowWindow(hwnd, 4);
      const r = api.rect(hwnd);
      if (r.x !== b.x || r.y !== b.y || r.width !== b.width || r.height !== b.height) {
        SetWindowPos(hwnd, 0, b.x, b.y, b.width, b.height, 0x0004 | 0x0010 | 0x0040);
      }
    },
    /** Kliknutí ani zobrazení z okna neudělá aktivní okno. */
    noActivate(hwnd) {
      const style = GetWindowLongW(hwnd, -20);
      if (!(style & 0x08000000)) SetWindowLongW(hwnd, -20, style | 0x08000000);
    },
    /** Nad hlavní panel, ale bez převzetí klávesnice. */
    top: (hwnd) => SetWindowPos(hwnd, -1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0040),

    homePressed: () => (GetAsyncKeyState(VK.browserhome) & 0x8000) !== 0,
    sleep: () => SetSuspendState(false, false, false),
  };
  return api;
}

/** Mimo Windows (vývoj) se vstupy jen zahodí. */
function createNullInput() {
  const no = () => false;
  return {
    supported: false, key: no, text: no, move: no, parkCursor: no, click: no, scroll: no,
    cursor: () => ({ x: 0, y: 0 }), foreground: () => 0, focus: no, findWindow: () => 0, exists: no,
    rect: () => ({ x: 0, y: 0, width: 0, height: 0 }), hasCaption: no, place: no, raise: no,
    windows: () => [], hide: no, borderless: no, top: no, homePressed: no, sleep: no,
  };
}

const createInput = () => (process.platform === 'win32' ? createWindowsInput() : createNullInput());

module.exports = { createInput, createNullInput, VK };
