'use strict';

const TV_NAME = /blaupunkt|\btv\b|televi|hdmi|beyond/i;

/**
 * Vybere obrazovku, která je televize. Vrací null, když žádná není připojená –
 * samotný monitor za televizi nepovažujeme, aby aplikace nezakrývala plochu.
 */
function pickTv(displays, primaryId, savedName) {
  if (savedName) {
    const saved = displays.find((d) => d.label === savedName);
    if (saved) return saved;
  }
  const external = displays.filter((d) => !d.internal);
  return external.find((d) => TV_NAME.test(d.label || ''))
    || (savedName ? null : external.find((d) => d.id !== primaryId))
    || null;
}

module.exports = { pickTv };
