import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveCircle } from '../shared/collision';
import { BX0, BY0, GRID_H, GRID_W, TILE, VALUABLE_TYPES } from '../shared/constants';
import { applyEdit, applyPatch } from '../shared/edit';
import { levelEvening } from '../shared/evenings';
import { losClear, visibilityPolygon } from '../shared/geometry';
import { cloneLevel, createBaseLevel, criticalIssue, DIRS4, idx, levelIssues, valuableName } from '../shared/level';
import { FEATS, levelFeats } from '../shared/rules';
import { patrolPose } from '../shared/patrol';
import { CAMPAIGN, CAMPAIGN_SEASONS, PRESET_SPECS, presetLevel, SEASON_SPAN } from '../shared/presets';
import { scoreHeist } from '../shared/scoring';
import { emptyDyn } from '../shared/types';
import { levelWeather } from '../shared/weather';
import { levelSeason, rainingAt, SEASONS, showerWindows } from '../shared/season';
import { World } from '../shared/world';

test('niveau de base valide', () => {
  const l = createBaseLevel();
  assert.equal(criticalIssue(l), null);
  const w = new World(l);
  assert.ok(w.entry);
  assert.equal(w.valuables.length, 3);
});

test('modèles valides et patrouilles calculables', () => {
  for (const key of Object.keys(PRESET_SPECS)) {
    const l = presetLevel(key);
    assert.equal(criticalIssue(l), null, key);
    const w = new World(l);
    for (const g of w.guards) assert.ok(g.patrol.ok, `${key}: patrouille ${g.o.id}`);
    const issues = levelIssues(l).filter((i) => i.severity === 'error');
    assert.equal(issues.length, 0, `${key}: ${JSON.stringify(issues)}`);
    // Bâtiment fermé : hors de l'entrée (et des portes à badge du mur d'enceinte), aucun sol ne donne directement sur l'extérieur.
    for (let y = 0; y < GRID_H; y++)
      for (let x = 0; x < GRID_W; x++) {
        const t = l.tiles[idx(x, y)];
        if ((t !== TILE.FLOOR && t !== TILE.DOOR) || (x === w.entry.x && y === w.entry.y) || w.lockdoors.some((d) => d.x === x && d.y === y)) continue;
        for (const [dx, dy] of DIRS4) assert.notEqual(l.tiles[idx(x + dx, y + dy)], TILE.OUT, `${key}: ouverture en ${x - BX0},${y - BY0}`);
      }
    // Pose cohérente dans le temps
    for (const g of w.guards) {
      const p = patrolPose(g.patrol, 3.3, g.o);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.a));
    }
  }
});

test('édition : murs refusés s’ils enferment le coffre', () => {
  const l = createBaseLevel();
  const v = l.objects.find((o) => o.kind === 'vault')!;
  const cells: [number, number][] = [];
  for (let x = v.x - 1; x <= v.x + 2; x++) {
    cells.push([x, v.y - 1], [x, v.y + 2]);
  }
  for (let y = v.y; y <= v.y + 1; y++) cells.push([v.x - 1, y], [v.x + 2, y]);
  const copy = cloneLevel(l);
  const r = applyEdit(l, { t: 'tiles', cells, tile: TILE.WALL }, 100);
  assert.ok(r.error, 'une erreur doit signaler le blocage');
  assert.equal(criticalIssue(l), null);
  // Le patch appliqué sur une copie donne le même niveau
  applyPatch(copy, r.patch!);
  assert.deepEqual(copy.tiles, l.tiles);
});

test('édition : budget et pose', () => {
  const l = createBaseLevel();
  const r1 = applyEdit(l, { t: 'place', kind: 'guard', x: BX0 + 5, y: BY0 + 6 }, 15);
  assert.ok(r1.patch);
  const r2 = applyEdit(l, { t: 'place', kind: 'guard', x: BX0 + 7, y: BY0 + 6 }, 15);
  assert.equal(r2.error, 'Budget insuffisant');
  const r3 = applyEdit(l, { t: 'place', kind: 'lever', x: BX0 + 7, y: BY0 + 6 }, 100);
  assert.ok(r3.error);
  const r4 = applyEdit(l, { t: 'place', kind: 'lever', x: BX0, y: BY0 + 6 }, 100);
  assert.ok(r4.patch, 'levier sur le mur d’enceinte');
});

test('les cinq premiers bâtiments : un butin à eux, un ou deux défis connus, et la relève à l’Horlogerie', () => {
  for (const k of CAMPAIGN.slice(0, 5)) {
    const l = presetLevel(k);
    assert.equal(l.loot?.length, 3, `${k} : trois noms`);
    for (let t = 0; t < 3; t++) assert.ok(valuableName(l, t) === l.loot![t] && l.loot![t].length >= 4 && l.loot![t].length <= 40, `${k} : ${l.loot![t]}`);
    const feats = levelFeats(l);
    assert.ok(feats.length >= 1 && feats.length <= 2, `${k} : ${feats.length} défis`);
    for (const f of feats) assert.ok(f in FEATS, `${k} : ${f}`);
    assert.ok(!l.rules?.tiers && !l.rules?.vaultWays && !l.rules?.stages, `${k} : seulement des défis`);
  }
  assert.equal(presetLevel('horlogerie').evening, 'shift');
  assert.equal(valuableName(createBaseLevel(), 1), VALUABLE_TYPES[1], 'sans butin nommé : le nom de toujours');
  assert.equal(valuableName({ loot: ['A', '', 'C'] }, 1), VALUABLE_TYPES[1], 'nom vide : le nom de toujours');
  // Le butin suit le plan chargé dans l'Atelier
  const l = createBaseLevel();
  applyEdit(l, { t: 'load', level: presetLevel('boutique') }, 100);
  assert.deepEqual(l.loot, presetLevel('boutique').loot);
});

test('édition : la météo du plan, annulable et transmise par le patch', () => {
  const l = createBaseLevel();
  assert.equal(levelWeather(l), 'night');
  const copy = cloneLevel(l);
  const r = applyEdit(l, { t: 'weather', weather: 'day' }, 100);
  assert.equal(r.patch?.weather, 'day');
  assert.equal(l.weather, 'day');
  applyPatch(copy, r.patch!);
  assert.equal(copy.weather, 'day');
  assert.equal(applyEdit(l, { t: 'weather', weather: 'day' }, 100).patch, null, 'déjà de jour : rien à faire');
  assert.ok(applyEdit(l, { t: 'weather', weather: 'fog' as never }, 100).error, 'météo inconnue refusée');
  assert.equal(applyEdit(l, { t: 'weather', weather: 'night' }, 100).patch?.weather, 'night');
  // La saison, de même
  assert.equal(levelSeason(l), 'summer');
  assert.equal(applyEdit(l, { t: 'season', season: 'winter' }, 100).patch?.season, 'winter');
  assert.ok(applyEdit(l, { t: 'season', season: 'monsoon' as never }, 100).error, 'saison inconnue refusée');
  assert.equal(applyEdit(l, { t: 'season', season: 'winter' }, 100).patch, null, 'déjà l’hiver');
  for (const k of Object.keys(PRESET_SPECS)) assert.ok(presetLevel(k).season === undefined || ['summer', 'autumn', 'winter', 'spring'].includes(presetLevel(k).season!), k);
  // La campagne traverse l'année : cinq bâtiments par saison, du printemps à l'hiver
  CAMPAIGN.forEach((k, i) => assert.equal(presetLevel(k).season, CAMPAIGN_SEASONS[Math.min(3, Math.floor(i / SEASON_SPAN))], k));
  assert.equal(presetLevel('initiation').season, undefined, 'hors campagne : l’été');
  // Les averses : des fenêtres régulières, placées au hasard, jamais en été
  assert.deepEqual(showerWindows('summer', 1200, 7), []);
  const w = showerWindows('autumn', 1200, 7);
  assert.ok(w.length >= 2, 'au moins deux averses en vingt minutes');
  for (const [a, b] of w) assert.ok(b - a <= SEASONS.autumn.rain.for && b - a > 0 && a >= 0 && b <= 1200, `${a}-${b}`);
  for (let i = 1; i < w.length; i++) if (w[i - 1][0] > 0) assert.equal(w[i][0] - w[i - 1][0], SEASONS.autumn.rain.every, 'toutes les dix minutes');
  assert.deepEqual(showerWindows('autumn', 1200, 7), w, 'déterministe pour un même tirage');
  assert.notDeepEqual(showerWindows('autumn', 1200, 8), w, 'placées autrement à un autre tirage');
  assert.equal(rainingAt(w[0][0] + 1, w), true);
  assert.equal(rainingAt(w[0][1] + 1, w), false);
  // La soirée du plan, de même (sans soirée, la propriété disparaît : le plan reste identique à lui-même)
  assert.equal(levelEvening(l), 'normal');
  assert.equal(applyEdit(l, { t: 'evening', evening: 'normal' }, 100).patch, null, 'déjà sans soirée : rien à faire');
  const re = applyEdit(l, { t: 'evening', evening: 'blackout' }, 100);
  assert.equal(re.patch?.evening, 'blackout');
  assert.equal(l.evening, 'blackout');
  applyPatch(copy, re.patch!);
  assert.equal(copy.evening, 'blackout');
  assert.ok(applyEdit(l, { t: 'evening', evening: 'rain' as never }, 100).error, 'soirée inconnue refusée (la pluie n’en est plus une)');
  const rn = applyEdit(l, { t: 'evening', evening: 'normal' }, 100);
  assert.equal(rn.patch?.evening, null);
  assert.ok(!('evening' in l), 'plus de propriété');
  applyPatch(copy, rn.patch!);
  assert.ok(!('evening' in copy));
  // Chargement d'un plan : sa météo vient avec
  const day = presetLevel('boutique');
  const full = applyEdit(l, { t: 'load', level: day }, 100).patch!;
  applyPatch(copy, full);
  assert.equal(copy.weather, 'day');
});

test('visibilité et ligne de vue', () => {
  const l = createBaseLevel();
  const w = new World(l);
  const poly = visibilityPolygon(BX0 + 5.5, BY0 + 5.5, w.segs, 40);
  assert.ok(poly.length > 8);
  for (let i = 0; i < poly.length; i += 2) {
    assert.ok(poly[i] >= BX0 + 1 - 1e-6 && poly[i] <= GRID_W - BX0 - 1 + 1e-6, 'reste dans le bâtiment');
  }
  assert.ok(losClear(w.block, BX0 + 2.5, BY0 + 2.5, BX0 + 10.5, BY0 + 8.5));
  assert.ok(!losClear(w.block, BX0 + 2.5, BY0 + 2.5, 0.5, 0.5), 'le mur d’enceinte bloque');
});

test('collision : on ne traverse pas les murs', () => {
  const l = createBaseLevel();
  const w = new World(l);
  const dyn = emptyDyn();
  let x = BX0 + 1.5,
    y = BY0 + 1.5;
  for (let i = 0; i < 100; i++) [x, y] = moveCircle(x, y, -0.1, -0.1, 0.3, (cx, cy) => w.solidAt(cx, cy, dyn));
  assert.ok(x >= BX0 + 1 + 0.29 && y >= BY0 + 1 + 0.29, `${x},${y}`);
  assert.equal(l.tiles[idx(0, 0)], TILE.OUT);
  assert.ok(GRID_H > 0);
});

test('laser clignotant : au moins 1 s pour passer entre l’extinction et le scintillement', () => {
  const l = presetLevel('bijouterie');
  const w = new World(l);
  const dyn = emptyDyn();
  for (const mode of [1, 2]) {
    const laser = { ...w.lasers[0], o: { ...w.lasers[0].o, mode, phase: 0, channel: -1 as const } };
    let best = 0,
      run = 0;
    for (let t = 0; t < 20; t += 0.01) {
      const s = w.laserState(laser, t, dyn);
      run = !s.on && !s.arming ? run + 0.01 : 0;
      best = Math.max(best, run);
    }
    assert.ok(best >= 0.99, `mode ${mode} : ${best.toFixed(2)} s`);
  }
});

test('score', () => {
  const s = scoreHeist(
    {
      success: true,
      time: 100,
      diamond: true,
      valuables: 2,
      vaultOpened: true,
      diamondTouched: true,
      arrests: 1,
      stats: {},
      replay: { dt: 0.25, ids: [], frames: [], events: [] },
    },
    true,
  );
  assert.equal(s.total, 1_000_000 + 300_000 - 50_000);
});
