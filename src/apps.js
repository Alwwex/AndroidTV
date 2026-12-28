'use strict';

// Přednastavené aplikace. `tv: true` = stránka má vlastní televizní rozhraní,
// které se odemkne až s user-agentem televize a celé se ovládá šipkami.
const PRESETS = [
  { id: 'googletv', row: 'Filmy a videa', name: 'Google TV', desc: 'Opravdový Google TV s Obchodem Play', color: '#1f5fbf' },
  { id: 'youtube', row: 'Filmy a videa', name: 'YouTube', desc: 'Televizní verze, celá na šipky', url: 'https://www.youtube.com/tv', color: '#c4161c', tv: true, back: 'escape' },
  { id: 'netflix', row: 'Filmy a videa', name: 'Netflix', desc: 'Filmy a seriály', url: 'https://www.netflix.com/browse', color: '#8f0d14' },
  { id: 'hbomax', row: 'Filmy a videa', name: 'HBO Max', desc: 'Filmy a seriály', url: 'https://play.hbomax.com', color: '#3d2bb0' },
  { id: 'disney', row: 'Filmy a videa', name: 'Disney+', desc: 'Disney, Pixar, Marvel, Star Wars', url: 'https://www.disneyplus.com', color: '#0f4c81' },
  { id: 'prime', row: 'Filmy a videa', name: 'Prime Video', desc: 'Filmy a seriály od Amazonu', url: 'https://www.primevideo.com', color: '#0b6e99' },
  { id: 'skyshowtime', row: 'Filmy a videa', name: 'SkyShowtime', desc: 'Filmy a seriály', url: 'https://www.skyshowtime.com', color: '#5a2a86' },
  { id: 'appletv', row: 'Filmy a videa', name: 'Apple TV', desc: 'Filmy a seriály od Applu', url: 'https://tv.apple.com', color: '#4a4f57' },

  { id: 'ivysilani', row: 'Česká televize a živě', name: 'iVysílání', desc: 'Živě i archiv České televize', url: 'https://www.ceskatelevize.cz/ivysilani/', color: '#1d3f8f' },
  { id: 'prima', row: 'Česká televize a živě', name: 'prima+', desc: 'Prima živě a pořady', url: 'https://www.iprima.cz', color: '#b3204d' },
  { id: 'oneplay', row: 'Česká televize a živě', name: 'Oneplay', desc: 'Živá televize, seriály a sport', url: 'https://www.oneplay.cz', color: '#5b21b6' },
  { id: 'sledovanitv', row: 'Česká televize a živě', name: 'SledovaniTV', desc: 'Živá televize', url: 'https://sledovanitv.cz', color: '#0e7490' },
  { id: 'seznam', row: 'Česká televize a živě', name: 'Televize Seznam', desc: 'Živě a pořady zdarma', url: 'https://www.televizeseznam.cz', color: '#a31515' },

  { id: 'spotify', row: 'Hudba a internet', name: 'Spotify', desc: 'Hudba a podcasty', url: 'https://open.spotify.com', color: '#14713a' },
  { id: 'ytmusic', row: 'Hudba a internet', name: 'YouTube Music', desc: 'Hudba a klipy', url: 'https://music.youtube.com', color: '#96281b' },
  { id: 'twitch', row: 'Hudba a internet', name: 'Twitch', desc: 'Živé streamy', url: 'https://www.twitch.tv', color: '#6b3fc4' },
  { id: 'web', row: 'Hudba a internet', name: 'Internet', desc: 'Vyhledávání na webu', url: 'https://www.google.com', color: '#2b5c8a' },
];

const CUSTOM_ROW = 'Moje aplikace';
const CUSTOM_COLORS = ['#8a5a12', '#2f6b4f', '#7a3550', '#34507a', '#6a5a2a', '#4b4470'];

function allApps(config) {
  const hidden = new Set(config.hidden);
  return [
    ...PRESETS,
    ...config.custom.map((a) => ({ ...a, row: CUSTOM_ROW, custom: true })),
  ].map((a) => ({ ...a, hidden: hidden.has(a.id) }));
}

/** Z toho, co člověk napíše do mobilu, udělá bezpečnou webovou adresu, nebo null. */
function normalizeUrl(input) {
  let text = String(input || '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^/:]+:\d+/.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
  return url.href;
}

function makeCustom(config, { name, url, exe }) {
  const cleanName = String(name || '').trim().slice(0, 40);
  if (!cleanName) return null;
  let n = 1;
  while (config.custom.some((a) => a.id === `custom-${n}`)) n += 1;
  const base = { id: `custom-${n}`, name: cleanName, color: CUSTOM_COLORS[n % CUSTOM_COLORS.length] };
  if (exe) return { ...base, exe, desc: 'Program v počítači' };
  const clean = normalizeUrl(url);
  return clean ? { ...base, url: clean, desc: new URL(clean).hostname } : null;
}

module.exports = { PRESETS, CUSTOM_ROW, allApps, normalizeUrl, makeCustom };
