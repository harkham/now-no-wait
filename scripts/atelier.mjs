// Atelier de bout en bout, en solo : accueil, Atelier, construction d'un plan (garde et sa ronde, caméra, mobilier),
// plan non testé, test du plan (coffre percé, diamant ramené dehors), plan réussi, sauvegarde, plan au catalogue, suppression.
// Échoue si la page lève une erreur ou si une étape manque. Captures dans OUT. Le plan sauvegardé est supprimé à la fin.
// Usage : CT_DEBUG=1 PORT=3100 npm start   puis   node scripts/atelier.mjs   (ou tout d'un coup : npm run smoke)
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { findChrome } from './chrome.mjs';

const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || 'shots';
const CHROME = findChrome();
const W = Number(process.env.W || 1600),
  H = Number(process.env.H || 900);
const PLAN = 'Plan du smoke';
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
const until = async (fn, ms = 10000, arg) => {
  for (let t = 0; t < ms; t += 200) {
    if (await p.evaluate(fn, arg)) return true;
    await sleep(200);
  }
  return false;
};

// Éditeur : clic au centre d'une case de la grille, outil par sa touche.
const cell = (x, y) =>
  p.evaluate(
    (x, y) => {
      const st = window.__editor.stage;
      const r = st.canvas.getBoundingClientRect();
      return { x: r.left + st.ox + (x + 0.5) * st.scale, y: r.top + st.oy + (y + 0.5) * st.scale };
    },
    x,
    y,
  );
async function click(x, y) {
  const a = await cell(x, y);
  await p.mouse.click(a.x, a.y);
  await sleep(150);
}
async function tool(key) {
  await p.keyboard.press(key);
  await sleep(80);
}

// Casse de test : déplacement pas à pas (le serveur accepte ≤ 4 cases par message), sans tenir compte des murs.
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

await p.goto(BASE);
await p.evaluate(() => {
  localStorage.setItem('ct.name', JSON.stringify('Lupin'));
  // Touches fixées (sinon elles suivent la disposition du clavier de la machine)
  localStorage.setItem('ct.keys', JSON.stringify({ plan: 'KeyM', count: 'KeyT', interact: 'KeyE' }));
});
await p.reload();
await sleep(1000);
await shot('a0-accueil');
if (!(await clickText('.mode-tile', 'Atelier de plans'))) await fail('pas de tuile « Atelier de plans »');
if (!(await until(() => !!window.__editor && window.__ct.store.room?.phase === 'design'))) await fail('Atelier pas ouvert');
// Le bandeau d'ouverture s'efface tout seul.
await sleep(3500);

// Construction : un garde et sa ronde, une caméra au mur, un meuble.
await tool('KeyG');
await click(6, 12);
await sleep(300);
await click(6, 8);
await click(10, 8);
await p.keyboard.press('Enter');
await tool('KeyC');
await click(29, 10);
await tool('KeyM');
await click(22, 14);
await tool('KeyV');
await p.mouse.move(W / 2, H / 2);
await sleep(600);
const built = await p.evaluate(() => {
  const objs = window.__editor.level.objects;
  const g = objs.find((o) => o.kind === 'guard');
  return { guard: !!g, route: g?.route.length ?? 0, camera: objs.some((o) => o.kind === 'camera'), decor: objs.some((o) => o.kind === 'decor') };
});
console.log('Plan :', built);
if (!built.guard || built.route < 2 || !built.camera || !built.decor) await fail('plan mal construit');
await shot('a1-plan');
if (!(await p.evaluate(() => !!document.querySelector('.validate-box .chip.bad')))) await fail('le plan devrait être « non testé »');

// Test du plan : percer le coffre, prendre le diamant, le ramener dehors.
if (!(await clickText('.validate-box .btn', 'Tester le plan'))) await fail('pas de bouton « Tester le plan »');
if (!(await until(() => !!window.__heist?.me && window.__heist.t >= 0))) await fail('pas de casse de test');
await p.evaluate(() => (window.__heist.me.immuneUntil = 9999));
await shot('a2-test');
const info = await p.evaluate(() => {
  const d = window.__heist.snap.items.find((i) => i.k === 'diamond');
  return { entry: window.__heist.world.entry, vault: d && { x: d.x, y: d.y } };
});
if (!info.vault) await fail('pas de coffre');
const e = info.entry;
await walkTo(e.ox + 0.5, e.oy + 0.5);
await walkTo(e.ix + 0.5, e.iy + 0.5);
await walkTo(info.vault.x, info.vault.y + 1.5);
// Le temps que le serveur nous sache devant le coffre (sinon il refuse de percer)
await sleep(600);
await p.keyboard.down('KeyE');
const opened = await until(() => !!window.__heist.snap.vo, 12000);
await p.keyboard.up('KeyE');
if (!opened) await fail('coffre pas percé');
await shot('a3-coffre');
await sleep(300);
await p.keyboard.press('KeyE');
if (!(await until(() => window.__heist.me.carry === 'diamond', 3000))) await fail('diamant pas ramassé');
await walkTo(e.ix + 0.5, e.iy + 0.5);
await walkTo(e.ox + 0.5, e.oy + 0.5);
if (!(await until(() => window.__ct.store.room.plan.validated === window.__ct.store.room.plan.version, 6000))) await fail('plan pas validé');
await shot('a4-reussi');

// Retour à l'éditeur, plan réussi : sauvegarde.
if (!(await until(() => !!document.querySelector('.validate-box .chip.good'), 8000))) await fail('pas de « Plan réussi »');
await shot('a5-valide');
if (!(await p.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.dataset.tip === 'Ajouter ce plan à la liste des niveaux' && !b.disabled)))) await fail('sauvegarde pas permise');
await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.dataset.tip === 'Ajouter ce plan à la liste des niveaux').click());
await sleep(300);
await p.keyboard.down('Control');
await p.keyboard.press('KeyA');
await p.keyboard.up('Control');
await p.type('.modal-back input.input', PLAN);
await p.keyboard.press('Enter');
if (!(await until((n) => window.__ct.store.room.catalog.some((c) => c.key.startsWith('plan:') && c.name === n), 5000, PLAN))) await fail('plan pas au catalogue');
await shot('a6-sauvegarde');

// Ménage : le plan du smoke est retiré du serveur.
const key = await p.evaluate((n) => window.__ct.store.room.catalog.find((c) => c.name === n).key, PLAN);
await p.evaluate((key) => window.__ct.net.send({ t: 'delplan', key }), key);
if (!(await until((key) => !window.__ct.store.room.catalog.some((c) => c.key === key), 5000, key))) await fail('plan pas supprimé');
console.log('\nErreurs :', errors.length ? errors : 'aucune');
await browser.close();
process.exit(errors.length ? 1 : 0);
