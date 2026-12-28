// Vykreslí assets/icon.png (potřebuje Playwright, spouští se jen při změně ikony).
const path = require('node:path');
const { chromium } = require('playwright');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<rect x="16" y="16" width="480" height="480" rx="112" fill="#1d3f8f"/>
<rect x="88" y="124" width="336" height="220" rx="34" fill="#f3f1ec"/>
<path d="M222 178v112l98-56z" fill="#1d3f8f"/>
<path d="M176 400h160" stroke="#f3f1ec" stroke-width="32" stroke-linecap="round"/></svg>`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`);
  await page.screenshot({ path: path.join(__dirname, '..', 'assets', 'icon.png'), omitBackground: true });
  await browser.close();
})();
