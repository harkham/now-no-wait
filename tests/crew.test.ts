// Mécaniques d'équipe : van ou terrain, Leurre, local technique, pince, coffre à combinaison, radio.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BARATIN_COST, BARATIN_TIME, CUT_TIME, FOREVER, KEYPAD_ALARM, RADIO_BLUFFS, RADIO_TIME } from '../shared/constants';
import { crewLayers, KEYPAD_COLUMNS, makeKeypad, makeRadio, radioAnswer } from '../shared/crew';
import { levelFeatures, presetLevel } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { ALL_LAYERS, LAYER, RUNNER } from '../shared/roles';
import { HeistInstance } from '../server/heist';

let now = 1_700_000_000_000;
const realNow = Date.now;

function withClock(fn: () => void) {
  Date.now = () => now;
  try {
    fn();
  } finally {
    Date.now = realNow;
  }
}

/** Musée : toutes les mécaniques (console comprise). Coureur + Guetteur, Hacker, Technicien au van. */
function heist() {
  const events: HeistEvent[] = [];
  const infos: string[] = [];
  const level = presetLevel('musee');
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: 'Musée',
    team: 0,
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, team: 0, post: 'runner' }],
    operators: [
      { id: 'gu', name: 'Gu', look: 1, team: 0, post: 'guard' },
      { id: 'ha', name: 'Ha', look: 2, team: 0, post: 'hacker' },
      { id: 'te', name: 'Te', look: 3, team: 0, post: 'tech' },
    ],
    layers: { run: RUNNER, gu: LAYER.GUARDS, ha: LAYER.CAMERAS, te: LAYER.LASERS },
    features: levelFeatures('preset:musee', level),
    version: 0,
    send: (ids: string[], m: S2C) => {
      if (m.t === 'hev') events.push(m.ev);
      if (m.t === 'heist') infos.push(ids[0]);
    },
    onEnd: () => {},
  });
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) {
      now += 50;
      h.tick();
    }
  };
  /** Place un joueur à portée d'une cible. */
  const at = (id: string, target: string) => {
    const p = h.players.get(id)!;
    const pt = h.targetPoint(target, p)!;
    p.x = pt.x;
    p.y = pt.y;
  };
  /** Entre dans le bâtiment depuis le van. */
  const enter = (id: string) => {
    h.onSwitch(id);
    return h.players.get(id)!;
  };
  advance(0.1);
  return { h, advance, at, enter, events, infos };
}

test('mécaniques introduites une à une dans la campagne, toutes dans les plans de l’Atelier', () => {
  const f = (k: string) => levelFeatures(`preset:${k}`, presetLevel(k));
  assert.deepEqual(f('boutique'), { keypad: false, radio: false, field: false, console: false });
  assert.deepEqual(f('bijouterie'), { keypad: true, radio: false, field: false, console: false });
  assert.deepEqual(f('horlogerie'), { keypad: true, radio: true, field: false, console: false });
  assert.deepEqual(f('galerie'), { keypad: true, radio: true, field: true, console: false });
  assert.deepEqual(f('musee'), { keypad: true, radio: true, field: true, console: true });
  assert.deepEqual(levelFeatures('plan:x', presetLevel('boutique')), { keypad: true, radio: true, field: true, console: false });
  assert.deepEqual(levelFeatures('preset:entrainement', presetLevel('entrainement')).field, false);
});

test('couches : au van sa couche, sur le terrain sa couche (dans son champ de vision), branché les caméras', () => {
  const l = crewLayers([
    { id: 'run', post: 'runner', field: true },
    { id: 'gu', post: 'guard', field: true },
    { id: 'ha', post: 'hacker', field: true, plugged: true },
    { id: 'te', post: 'tech', field: false },
  ]);
  assert.equal(l.run, RUNNER);
  assert.equal(l.gu, LAYER.GUARDS);
  assert.equal(l.ha, LAYER.CAMERAS);
  assert.equal(l.te, ALL_LAYERS, 'seul au van : il voit toute la sécurité');
  assert.equal(crewLayers([{ id: 'solo', post: 'runner', field: true }]).solo, ALL_LAYERS);
});

test('coffre à combinaison : quatre symboles d’une seule colonne, dans l’ordre de la notice', () => {
  for (let i = 0; i < 200; i++) {
    const k = makeKeypad();
    assert.equal(new Set(k.shown).size, 4);
    assert.deepEqual([...k.solution].sort(), [...k.shown].sort());
    const cols = KEYPAD_COLUMNS.filter((c) => k.shown.every((s) => c.includes(s)));
    assert.equal(cols.length, 1, 'une seule colonne possible');
    assert.deepEqual(k.solution, cols[0].filter((s) => k.shown.includes(s)));
  }
});

test('coffre à combinaison : erreur = alarme et on recommence ; code bon = on peut percer', () =>
  withClock(() => {
    const { h, at, events } = heist();
    const run = h.players.get('run')!;
    at('run', 'vault');
    h.onAct('run', 'vault');
    assert.equal(run.act, null, 'pas de perçage avant le code');
    const sol = h.keypad!.solution;
    h.onCode('run', sol[0]);
    h.onCode('run', sol[2]);
    assert.equal(h.kp, 0, 'erreur : on recommence');
    assert.ok(h.dyn.alarms.some(([a, b]) => b - a >= KEYPAD_ALARM - 0.01), 'erreur : alarme');
    for (const s of sol) h.onCode('run', s);
    assert.equal(h.kp, 4);
    assert.ok(events.some((e) => e.k === 'code' && e.done));
    h.onAct('run', 'vault');
    assert.equal(h.players.get('run')!.act?.target, 'vault', 'code bon : perçage');
  }));

test('van ou terrain : l’opérateur entre (et perd sa vue du van), puis remonte depuis le trottoir', () =>
  withClock(() => {
    const { h, enter, infos } = heist();
    assert.equal(h.layers.run, RUNNER);
    const te = enter('te');
    assert.ok(h.players.has('te') && !h.operators.has('te'));
    assert.equal(h.layers.te, LAYER.LASERS, 'sur le terrain : sa couche, dans son champ de vision');
    assert.equal(h.layers.gu & LAYER.LASERS, LAYER.LASERS, 'plus de Technicien au van : les autres voient les lasers');
    assert.ok(infos.includes('run') && infos.includes('gu'), 'tout le monde reçoit la nouvelle composition');
    // Dans le bâtiment : impossible de remonter.
    const [sx, sy] = h.world.entry.spawns[0];
    te.x = h.world.entry.ix + 0.5;
    te.y = h.world.entry.iy + 0.5;
    h.onSwitch('te');
    assert.ok(h.players.has('te'), 'il faut revenir sur le trottoir');
    te.x = sx;
    te.y = sy;
    h.onSwitch('te');
    assert.ok(h.operators.has('te') && !h.players.has('te'));
    assert.equal(h.layers.te, LAYER.LASERS);
    // Le Coureur ne remonte jamais dans le van.
    const run = h.players.get('run')!;
    run.x = sx;
    run.y = sy;
    h.onSwitch('run');
    assert.ok(h.players.has('run'));
  }));

test('Leurre : déguisé, les gardes ne l’arrêtent pas ; baratin = garde arrêté ; démasqué, alarme', () =>
  withClock(() => {
    const { h, at, advance, enter, events } = heist();
    const gu = enter('gu');
    assert.equal(gu.dg, 1, 'le Guetteur entre déguisé');
    const g = h.world.guards[0];
    h.onCaught('gu', g.o.id);
    assert.equal(gu.st, 0, 'déguisé : pas d’arrestation par un garde');
    // Baratin : le garde s'arrête et regarde le Leurre.
    advance(1.5);
    at('gu', g.o.id);
    const before = h.world.guardPose(g, h.t, h.dyn);
    h.onAct('gu', g.o.id);
    assert.equal(gu.act?.target, g.o.id);
    assert.ok(Math.abs(gu.dg - (1 - BARATIN_COST)) < 1e-9, 'chaque baratin coûte de la crédibilité');
    advance(2);
    const during = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(during.x - before.x, during.y - before.y) < 0.05, 'le garde ne bouge plus');
    assert.ok(Math.abs(Math.atan2(gu.y - during.y, gu.x - during.x) - during.a) < 0.05, 'il regarde le Leurre');
    advance(BARATIN_TIME);
    assert.equal(gu.act, null, 'baratin limité dans le temps');
    // Même garde : il se méfie.
    h.onAct('gu', g.o.id);
    assert.equal(gu.act, null);
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'gu'));
    // Crédibilité à zéro : démasqué.
    h.onPos('gu', gu.x, gu.y, 0, 0, 0, 0);
    assert.equal(gu.dg, -1);
    assert.ok(events.some((e) => e.k === 'unmask'));
    h.onCaught('gu', g.o.id);
    assert.ok(gu.st !== 0, 'démasqué : il peut être pris');
  }));

test('radio : repéré par un garde, le Guetteur au van bluffe la centrale', () =>
  withClock(() => {
    const { h, advance, events } = heist();
    const run = h.players.get('run')!;
    const g = h.world.guards[0].o.id;
    advance(2);
    h.onCaught('run', g);
    assert.equal(run.st, 2, 'interpellé, pas encore arrêté');
    assert.ok(h.radioCall);
    const good = radioAnswer(h.radioBook!, g);
    assert.ok(h.snapshot().radio!.opts.includes(good));
    h.onRadio('te', good);
    assert.ok(h.radioCall, 'seul l’opérateur qui écoute les gardes répond');
    h.onRadio('gu', good);
    assert.equal(run.st, 0, 'bluff réussi : libre');
    assert.equal(h.bluffs, RADIO_BLUFFS - 1);
    assert.ok(events.some((e) => e.k === 'radioend' && e.ok));
    // Mauvaise réponse : arrêté.
    advance(4);
    h.onCaught('run', g);
    const bad = h.snapshot().radio!.opts.find((o) => o !== radioAnswer(h.radioBook!, g))!;
    h.onRadio('gu', bad);
    assert.equal(run.st, 1, 'mauvaise réponse : arrêté');
  }));

test('radio : sans réponse à temps, arrestation ; sans bluff restant, arrestation directe', () =>
  withClock(() => {
    const { h, advance } = heist();
    const run = h.players.get('run')!;
    const g = h.world.guards[0].o.id;
    advance(2);
    h.onCaught('run', g);
    advance(RADIO_TIME + 0.2);
    assert.equal(run.st, 1, 'personne n’a répondu');
    advance(12);
    h.bluffs = 0;
    run.immuneUntil = 0;
    h.onCaught('run', g);
    assert.equal(run.st, 1, 'plus de bluff : arrêté');
  }));

test('local technique : caméras coupées seulement depuis la console, et orientables', () =>
  withClock(() => {
    const { h, at, enter, events } = heist();
    const cam = h.world.cams[0].o.id;
    h.onPower('ha', cam);
    assert.ok(!h.powers[cam], 'au van : réseau vidéo isolé');
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'ha'));
    const ha = enter('ha');
    const con = h.world.consoles[0].id;
    at('ha', con);
    h.onAct('ha', con);
    assert.equal(ha.plug, con);
    assert.equal(h.layers.ha & LAYER.CAMERAS, LAYER.CAMERAS);
    h.onPower('ha', cam);
    assert.ok(h.powers[cam] > h.t, 'branché : caméra coupée');
    ha.cd = 0;
    const c = h.world.cams[1];
    h.onAim('ha', c.o.id, c.ox + 3, c.oy);
    assert.ok(Math.abs(h.world.camState(c, h.t, h.dyn).a) < 1e-6, 'caméra orientée vers le point choisi');
    // S'éloigner débranche.
    h.onPos('ha', ha.x + 2, ha.y, 0, 1, 0);
    assert.equal(ha.plug, '');
  }));

test('pince : le Technicien sur le terrain coupe un laser pour tout le casse', () =>
  withClock(() => {
    const { h, at, advance, enter } = heist();
    const la = h.world.lasers[0].o.id;
    const run = h.players.get('run')!;
    at('run', la);
    h.onAct('run', la);
    assert.equal(run.act, null, 'le Coureur n’a pas de pince');
    const te = enter('te');
    at('te', la);
    h.onAct('te', la);
    assert.equal(te.act?.target, la);
    advance(CUT_TIME + 0.2);
    assert.equal(h.powers[la], FOREVER);
    advance(30);
    assert.equal(h.world.laserState(h.world.lasers[0], h.t, h.dyn).on, false, 'toujours coupé');
  }));

test('radio : indicatifs distincts et carnet complet', () => {
  const r = makeRadio(['a', 'b', 'c']);
  const signs = Object.values(r.calls).map((c) => c.split(' ')[0]);
  assert.equal(new Set(signs).size, 3);
  for (const id of ['a', 'b', 'c']) assert.ok(radioAnswer(r, id));
});
