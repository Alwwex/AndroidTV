'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const newToken = () => crypto.randomBytes(16).toString('hex');

const DEFAULTS = {
  port: 8420,
  tvDisplay: null, // název obrazovky, null = vybrat automaticky
  keepAwake: true,
  paired: false,
  googleTv: true, // ukazovat Google TV hned po zapnutí (když je stažený)
  googleTvOffered: false,
  iso: null, // vlastní ISO s Android TV; null = oficiální Google TV
  isoRam: null, // paměť pro ISO v MB; null = podle počítače
  tvDir: null, // kam ukládat Google TV a data, null = výchozí složka
  hidden: [],
  custom: [],
};

function loadConfig(file) {
  let saved = {};
  let fresh = true;
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    fresh = false;
  } catch (err) {
    // Poškozený soubor si necháme stranou, ať se dá zachránit.
    if (err.code !== 'ENOENT') { try { fs.renameSync(file, `${file}.bak`); } catch { /* nevadí */ } }
  }
  const data = { ...DEFAULTS, ...saved };
  if (!Array.isArray(data.hidden)) data.hidden = [];
  if (!Array.isArray(data.custom)) data.custom = [];
  if (!/^[0-9a-f]{32}$/.test(data.token || '')) data.token = newToken();

  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };
  save();
  return { data, fresh, save, resetToken() { data.token = newToken(); data.paired = false; save(); } };
}

module.exports = { loadConfig };
