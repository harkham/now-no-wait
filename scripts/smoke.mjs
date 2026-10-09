// Test de bout en bout : deux navigateurs jouent une manche complète et prennent des captures.
// Usage : CT_DEBUG=1 PORT=3100 npm start   puis   node scripts/smoke.mjs
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { findChrome } from './chrome.mjs';

const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || 'shots';
const CHROME = findChrome();
const W = Number(process.env.W || 1600), H = Number(process.env.H || 900);
const STEPS = (process.env.STEPS || 'all').split(',');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [`--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
});

async function page(name) {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  p.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      console.log(`[${name}] ${m.type()}: ${m.text()}`);
      if (m.type() === 'error') errors.push(`${name}: ${m.text()}`);
    }
  });
  p.on('pageerror', (e) => {
    console.log(`[${name}] PAGEERROR ${e.message}`);
    errors.push(`${name}: ${e.message}`);
  });
  return p;
}

const shot = async (p, name) => {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('📸', name);
};

const cell = (p, x, y) =>
  p.evaluate(
    (x, y) => {
      const st = window.__editor.stage;
      const r = st.canvas.getBoundingClientRect();
      return { x: r.left + st.ox + (x + 0.5) * st.scale, y: r.top + st.oy + (y + 0.5) * st.scale };
    },
    x,
    y,
  );

async function drag(p, pts, button = 'left') {
  const a = await cell(p, ...pts[0]);
  await p.mouse.move(a.x, a.y);
  await p.mouse.down({ button });
  for (const q of pts.slice(1)) {
    const b = await cell(p, ...q);
    await p.mouse.move(b.x, b.y, { steps: 8 });
  }
  await p.mouse.up({ button });
  await sleep(150);
}

async function click(p, x, y) {
  const a = await cell(p, x, y);
  await p.mouse.click(a.x, a.y);
  await sleep(120);
}

async function tool(p, key) {
  await p.keyboard.press(key);
  await sleep(60);
}

const A = await page('A');
await A.goto(BASE);
await sleep(1800);
await shot(A, '01-home');
await A.type('.home-card input.input', 'Alice');
await A.click('.home-card .btn.primary');
await sleep(1200);
const code = await A.$eval('.room-code .code', (el) => el.textContent);
console.log('Salle', code);

const B = await page('B');
await B.goto(`${BASE}/#${code}`);
await sleep(1200);
await B.type('.home-card input.input', 'Bob');
await B.click('.home-card .btn.primary');
await sleep(1200);
await shot(A, '02-lobby');

const designTime = Number(process.env.DESIGN || 90);
// Le casse n'a pas de chrono : en dev (CT_DEBUG), une durée imposée le termine pour arriver aux résultats.
const heistTime = Number(process.env.HEIST || 45);
await A.evaluate((d, hh) => window.__ct.net.send({ t: 'settings', settings: { designTime: d, heistTime: hh } }), designTime, heistTime);
await sleep(300);
await A.click('.start-zone .btn.primary');
await sleep(1500);
await shot(A, '03-design-empty');

// Construction côté A (Renards) : quelques murs, une porte, un garde avec sa ronde, une caméra, un laser.
await tool(A, 'Digit1');
await drag(A, [[3, 9], [12, 9]]);
await drag(A, [[12, 9], [12, 15]]);
await drag(A, [[18, 3], [18, 12]]);
await tool(A, 'Digit3');
await click(A, 7, 9);
await tool(A, 'KeyG');
await click(A, 8, 12);
await sleep(300);
await click(A, 8, 6);
await click(A, 22, 6);
await click(A, 22, 14);
await A.keyboard.press('Enter');
await tool(A, 'KeyC');
await click(A, 18, 7);
await tool(A, 'KeyL');
await click(A, 24, 10);
await tool(A, 'KeyM');
await click(A, 5, 4);
await click(A, 26, 15);
await tool(A, 'Digit2');
await drag(A, [[13, 2], [17, 2]]);
await sleep(600);
await A.mouse.move(900, 500);
await shot(A, '04-design-built');
await shot(B, '05-design-B');

// Aperçu de nuit
await A.keyboard.press('Space');
await sleep(500);
await shot(A, '06-design-preview');
await A.keyboard.press('Space');

// Test du plan
await A.click('.validate-box .btn');
await sleep(1500);
await shot(A, '07-test-briefing');
await sleep(2500);
await A.keyboard.down('KeyW');
await sleep(900);
await A.keyboard.up('KeyW');
await sleep(300);
await shot(A, '08-test-play');
await shot(B, '09-B-watching-test');
await A.click('.test-banner .btn');
await sleep(800);

// Fin de conception : tout le monde prêt
await A.evaluate(() => window.__ct.net.send({ t: 'ready', ready: true }));
await B.evaluate(() => window.__ct.net.send({ t: 'ready', ready: true }));
await sleep(4200);
await shot(A, '10-heist-briefing');
await sleep(3200);
await shot(A, '11-heist-start');
// Alice avance vers le bâtiment
await A.keyboard.down('KeyW');
await sleep(1600);
await A.keyboard.up('KeyW');
await B.keyboard.down('KeyW');
await sleep(1200);
await B.keyboard.up('KeyW');
await sleep(300);
await shot(A, '12-heist-inside');
await shot(B, '13-heist-B');
// Attendre la fin du casse
await sleep(heistTime * 1000 - 3000);
await sleep(6000);
await shot(A, '14-results');
await sleep(2500);
await shot(A, '15-results-later');
await A.evaluate(() => window.__ct.net.send({ t: 'finish' }));
await sleep(1500);
await shot(A, '16-final');

console.log('\nErreurs :', errors.length ? errors : 'aucune');
await browser.close();
