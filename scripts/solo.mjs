// Casse en solo contre un plan prédéfini : parcours jusqu'au coffre, perçage, diamant, retour au van.
// Usage : CT_DEBUG=1 PORT=3100 npm start   puis   node scripts/solo.mjs
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || 'shots';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = Number(process.env.W || 1600), H = Number(process.env.H || 900);
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [`--window-size=${W},${H}`], defaultViewport: { width: W, height: H } });
const p = await (await browser.createBrowserContext()).newPage();
p.on('console', (m) => m.type() === 'error' && (errors.push(m.text()), console.log('console error:', m.text())));
p.on('pageerror', (e) => (errors.push(e.message), console.log('PAGEERROR', e.message)));
const shot = async (name) => (await p.screenshot({ path: `${OUT}/${name}.png` }), console.log('📸', name));

// Une partie se joue à 2 au moins : seul le mode développeur lance un casse en solo.
await p.goto(BASE);
await p.evaluate(() => localStorage.setItem('ct.dev', 'true'));
await p.reload();
await sleep(900);
await p.type('.home-card input.input', 'Lupin');
await p.click('.home-card .btn.primary');
await sleep(900);
await p.evaluate(() => window.__ct.net.send({ t: 'settings', settings: { designTime: 3, heistTime: 90 } }));
await sleep(200);
await p.click('.start-zone .btn.primary');
await sleep(3000 + 3500);
await p.evaluate(() => (window.__heist.me.immuneUntil = 9999));
await shot('s1-start');

// Déplacement pas à pas (le serveur accepte ≤ 4 cases par message).
async function walkTo(x, y, speed = 0.18) {
  for (let i = 0; i < 400; i++) {
    const done = await p.evaluate(
      (x, y, speed) => {
        const me = window.__heist.me;
        const dx = x - me.x, dy = y - me.y;
        const d = Math.hypot(dx, dy);
        if (d < 0.05) return true;
        const k = Math.min(1, speed / d);
        me.x += dx * k;
        me.y += dy * k;
        me.a = Math.atan2(dy, dx);
        me.moving = true;
        me.walk += 0.6;
        return false;
      },
      x,
      y,
      speed,
    );
    if (done) break;
    await sleep(30);
  }
  await p.evaluate(() => (window.__heist.me.moving = false));
}

const info = await p.evaluate(() => {
  const w = window.__heist.world;
  return { vault: { x: w.vault.x, y: w.vault.y }, entry: w.entry, name: window.__ct.store.room.teams[1].levelName };
});
console.log('Cible :', info.name, 'coffre', info.vault);
const e = info.entry;
await walkTo(e.ox + 0.5, e.oy + 0.5);
await walkTo(e.ix + 0.5, e.iy + 0.5);
await walkTo(e.ix + 0.5, e.iy - 3.5);
await sleep(400);
await shot('s2-inside');
const vx = info.vault.x + 1, vy = info.vault.y + 2.6;
await walkTo(vx, vy - 0.4);
await sleep(300);
await shot('s3-at-vault');
await p.keyboard.down('KeyE');
await sleep(2500);
await shot('s4-drilling');
await sleep(5500);
await p.keyboard.up('KeyE');
await sleep(600);
await shot('s5-vault-open');
await p.keyboard.press('KeyE');
await sleep(800);
await shot('s6-diamond');
await p.keyboard.press('KeyF');
await sleep(400);
await shot('s7-emp');
await walkTo(e.ix + 0.5, e.iy - 3.5, 0.15);
await walkTo(e.ix + 0.5, e.iy + 0.5, 0.15);
await walkTo(e.ox + 0.5, e.oy + 0.5, 0.15);
await sleep(700);
await shot('s8-escape');
await sleep(4500);
await shot('s9-results');
await sleep(3500);
await shot('s10-results-replay');
console.log('\nErreurs :', errors.length ? errors : 'aucune');
await browser.close();
