// Partie en équipe, de bout en bout, avec N navigateurs (2 à 4) : salon (nom d'équipe, soirée surprise), casse
// (van, Coureur dehors, ordres typés, compte à rebours), résultats, bilan et carte de la soirée. Échoue si une page
// lève une erreur ou si une étape manque. Captures dans OUT.
// Usage : CT_DEBUG=1 PORT=3100 npm start   puis   N=4 node scripts/team.mjs   (ou tout d'un coup : npm run smoke)
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { findChrome } from './chrome.mjs';

const BASE = process.env.BASE || 'http://localhost:3100';
const OUT = process.env.OUT || 'shots';
const N = Math.max(2, Math.min(4, Number(process.env.N || 2)));
const LEVEL = process.env.LEVEL || 'boutique';
const CHROME = findChrome();
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1400, height: 880 } });
const NAMES = ['Alice', 'Bob', 'Chloé', 'Dan'];
const pages = [];
const fail = async (why) => {
  console.log('✖', why);
  for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}/team-echec-${i}.png` });
  await browser.close();
  process.exit(1);
};
const clickText = (p, sel, text) =>
  p.evaluate(
    (sel, text) => {
      const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text));
      b?.click();
      return !!b;
    },
    sel,
    text,
  );

for (let i = 0; i < N; i++) {
  const p = await (await browser.createBrowserContext()).newPage();
  p.on('pageerror', (e) => (errors.push(`${NAMES[i]} : ${e.message}`), console.log('PAGEERROR', NAMES[i], e.message)));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${NAMES[i]} : ${m.text()}`));
  await p.goto(BASE);
  await p.evaluate((n) => {
    localStorage.setItem('ct.dev', 'true');
    localStorage.setItem('ct.name', JSON.stringify(n));
    localStorage.setItem('ct.profile', JSON.stringify('team-' + n));
  }, NAMES[i]);
  await p.reload();
  await sleep(900);
  pages.push(p);
}
const [host, ...guests] = pages;
if (!(await clickText(host, '.home-card button', 'Créer'))) await fail('pas de bouton « Créer une partie »');
await sleep(1000);
const code = await host.evaluate(() => window.__ct.store.room.code);
for (const g of guests) {
  await g.type('.home-card input.code', code);
  await clickText(g, '.home-card button', 'Rejoindre');
  await sleep(900);
}
await host.evaluate((k) => {
  const net = window.__ct.net;
  net.send({ t: 'pick', key: 'preset:' + k });
  // Le casse n'a pas de chrono : en dev (CT_DEBUG), une durée imposée le termine pour arriver aux résultats.
  net.send({ t: 'settings', settings: { heistTime: 30, evening: 1 } });
  net.send({ t: 'crew', name: 'Les Testeurs' });
}, LEVEL);
await sleep(600);
const players = await host.evaluate(() => window.__ct.store.room.players.map((p) => `${p.name}:${p.post}`));
console.log('Équipe :', players.join(', '));
if (players.length !== N) await fail(`${players.length} joueurs au salon au lieu de ${N}`);
await host.screenshot({ path: `${OUT}/team-salon.png` });
await host.click('.start-zone .btn.primary');
await sleep(7600);
const evening = await host.evaluate(() => window.__heist?.info.evening);
console.log('Soirée :', evening);
// Le Coureur sort du van ; un opérateur pose un ordre, un autre lance le compte à rebours
const roles = await Promise.all(pages.map((p) => p.evaluate(() => window.__ct.store.player?.post)));
const runner = pages[roles.indexOf('runner')];
const op = pages[roles.findIndex((r) => r !== 'runner')];
if (!runner || !op) await fail('pas de Coureur ou pas d’opérateur');
await runner.evaluate(() => window.__ct.net.send({ t: 'switch' }));
await op.evaluate(() => window.__ct.net.send({ t: 'mark', x: 15.5, y: 12.5, k: 'stop' }));
await op.keyboard.press('KeyT');
await sleep(1200);
// Le fil s'efface au bout de quelques secondes : on le lit avant les captures (lentes à 4 navigateurs).
const got = await runner.evaluate(() => [...document.querySelectorAll('.feed-item, .hud-feed > *')].map((e) => e.textContent).join(' | '));
if (!/Stop/.test(got)) await fail('l’ordre « Stop » n’est pas arrivé au Coureur');
for (const [i, p] of pages.entries()) await p.screenshot({ path: `${OUT}/team-casse-${i}.png` });
// Performance : durée moyenne d'une image, mesurée par le jeu (voir adaptQuality dans heistview.ts)
await sleep(3500);
for (const [i, p] of pages.entries()) {
  const perf = await p.evaluate(() => window.__ct.perf);
  if (perf) console.log(`Image moyenne (${NAMES[i]}) : ${perf.frameMs} ms${perf.frameMs > 20 ? '  ⚠ lent' : ''}`);
}
// Fin du chrono, résultats, puis bilan
for (let i = 0; i < 60 && !(await host.evaluate(() => !!document.querySelector('.screen.results'))); i++) await sleep(1000);
if (!(await host.evaluate(() => !!document.querySelector('.screen.results')))) await fail('pas d’écran de résultats');
await sleep(1500);
await host.screenshot({ path: `${OUT}/team-resultats.png` });
await host.evaluate(() => window.__ct.net.send({ t: 'finish' }));
await sleep(1500);
if (!(await clickText(host, 'button', 'Partager la soirée'))) await fail('pas de bouton « Partager la soirée »');
for (let i = 0; i < 20 && !(await host.evaluate(() => !!document.querySelector('.share-preview'))); i++) await sleep(300);
if (!(await host.evaluate(() => !!document.querySelector('.share-preview')))) await fail('pas de carte de la soirée');
await sleep(500);
await host.screenshot({ path: `${OUT}/team-carte.png` });
console.log('\nErreurs :', errors.length ? errors : 'aucune');
await browser.close();
process.exit(errors.length ? 1 : 0);
