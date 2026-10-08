// Casse en solo (mode développeur), de bout en bout : accueil, salon, arrivée du van, entrée dans le bâtiment (caméra
// rapprochée), plan déplié, compte à rebours, vol d'un objet de valeur, sortie, fin du chrono, résultats.
// Échoue si la page lève une erreur ou si une étape manque. Captures dans OUT.
// Usage : CT_DEBUG=1 PORT=3100 npm start   puis   node scripts/solo.mjs
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || 'shots';
const LEVEL = process.env.LEVEL || 'boutique';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = Number(process.env.W || 1600),
  H = Number(process.env.H || 900);
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [`--window-size=${W},${H}`], defaultViewport: { width: W, height: H } });
const p = await (await browser.createBrowserContext()).newPage();
p.on('console', (m) => m.type() === 'error' && (errors.push(m.text()), console.log('console error:', m.text())));
p.on('pageerror', (e) => (errors.push(e.message), console.log('PAGEERROR', e.message)));
const shot = async (name) => (await p.screenshot({ path: `${OUT}/${name}.png` }), console.log('📸', name));
const fail = async (why) => {
  console.log('✖', why);
  await shot('echec');
  await browser.close();
  process.exit(1);
};
const clickText = (sel, text) =>
  p.evaluate(
    (sel, text) => {
      const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text));
      b?.click();
      return !!b;
    },
    sel,
    text,
  );

// Une partie se joue à 2 au moins : seul le mode développeur lance un casse en solo.
await p.goto(BASE);
await p.evaluate(() => {
  localStorage.setItem('ct.dev', 'true');
  localStorage.setItem('ct.name', JSON.stringify('Lupin'));
  // Touches fixées (sinon elles suivent la disposition du clavier de la machine)
  localStorage.setItem('ct.keys', JSON.stringify({ plan: 'KeyM', count: 'KeyT', interact: 'KeyE' }));
});
await p.reload();
await sleep(1000);
await shot('s0-accueil');
if (!(await clickText('.home-card button', 'Créer'))) await fail('pas de bouton « Créer une partie »');
await sleep(1000);
await p.evaluate((k) => window.__ct.net.send({ t: 'pick', key: 'preset:' + k }), LEVEL);
await p.evaluate(() => window.__ct.net.send({ t: 'settings', settings: { heistTime: 40 } }));
await sleep(300);
await shot('s1-salon');
await p.click('.start-zone .btn.primary');
await sleep(1800);
await shot('s2-arrivee');
await sleep(5600);
if (!(await p.evaluate(() => !!window.__heist?.me))) await fail('pas de casse');
await p.evaluate(() => (window.__heist.me.immuneUntil = 9999));

// Déplacement pas à pas (le serveur accepte ≤ 4 cases par message), sans tenir compte des murs.
async function walkTo(x, y, speed = 0.18) {
  for (let i = 0; i < 400; i++) {
    const done = await p.evaluate(
      (x, y, speed) => {
        const me = window.__heist.me;
        const dx = x - me.x,
          dy = y - me.y;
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
  const it = window.__heist.snap.items.find((i) => i.k === 'valuable');
  return { entry: w.entry, item: it && { x: it.x, y: it.y }, name: window.__ct.store.room.levelName };
});
console.log('Cible :', info.name);
const e = info.entry;
await walkTo(e.ix + 0.5, e.iy + 0.5);
await walkTo(e.ix + 0.5, e.iy - 1.5);
await sleep(900);
await shot('s3-interieur');
if (!(await p.evaluate(() => window.__heist.camK > 0.9))) await fail('la caméra ne s’est pas rapprochée');
// Plan déplié, compte à rebours
await p.keyboard.down('KeyM');
await sleep(500);
await shot('s4-plan');
await p.keyboard.up('KeyM');
await p.keyboard.press('KeyT');
await sleep(700);
await shot('s5-compte');
// Un objet de valeur, ramené dehors
if (!info.item) await fail('pas d’objet de valeur');
await walkTo(info.item.x, info.item.y + 0.6);
await sleep(300);
await p.keyboard.press('KeyE');
await sleep(500);
if (!(await p.evaluate(() => !!window.__heist.me.carry))) await fail('objet non ramassé');
await shot('s6-objet');
await walkTo(e.ix + 0.5, e.iy + 0.5);
await walkTo(e.ox + 0.5, e.oy + 0.5);
await sleep(800);
if (!(await p.evaluate(() => (window.__heist.snap.loot?.v ?? 0) >= 1))) await fail('objet non mis à l’abri');
await shot('s7-dehors');
// Fin du chrono : résultats
for (let i = 0; i < 60 && !(await p.evaluate(() => !!document.querySelector('.screen.results'))); i++) await sleep(1000);
if (!(await p.evaluate(() => !!document.querySelector('.screen.results')))) await fail('pas d’écran de résultats');
await sleep(2500);
await shot('s8-resultats');
console.log('\nErreurs :', errors.length ? errors : 'aucune');
await browser.close();
process.exit(errors.length ? 1 : 0);
