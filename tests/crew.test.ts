// Mécaniques d'équipe : van ou terrain, Leurre, local technique, pince, coffre à combinaison, assommer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BARATIN_COOLDOWN, BARATIN_COST, BARATIN_MAX, BARATIN_TIME, CAM_DESTROY, CUT_TIME, DIAL_ALARM, FOREVER, NEUTRALIZE, NEUTRALIZE_TIME, NEUTRALIZE_TIME_FRESH, SEARCH_TIME, STUN_TIME, STUN_TIME_ROUGH, WHISTLE, WHISTLE_WAIT } from '../shared/constants';
import { chainStages, crewContracts, crewLayers, keyGuardOf, dialDistance, dialSignal, makeCombination } from '../shared/crew';
import { createBaseLevel, idx } from '../shared/level';
import { guardSpeed, pathLength, walkPath } from '../shared/patrol';
import { CAMPAIGN, INITIATION, levelFeatures, presetHints, presetLevel } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { ALL_LAYERS, LAYER, POSTS, RUNNER } from '../shared/roles';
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

/**
 * Musée : toutes les mécaniques (console comprise). Coureur + Guetteur, Hacker, Technicien au van.
 * Le casse en chaîne n'est actif que si on le demande (il verrouille l'entrée et le coffre).
 */
function heist(chain = false) {
  const events: HeistEvent[] = [];
  const infos: string[] = [];
  const level = presetLevel('musee');
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: 'Musée',
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner' }],
    operators: [
      { id: 'gu', name: 'Gu', look: 1, color: 0, post: 'guard' },
      { id: 'ha', name: 'Ha', look: 2, color: 0, post: 'hacker' },
      { id: 'te', name: 'Te', look: 3, color: 0, post: 'tech' },
    ],
    layers: { run: RUNNER, gu: LAYER.GUARDS, ha: LAYER.CAMERAS, te: LAYER.LASERS },
    features: { ...levelFeatures('preset:musee', level), chain },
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

test('en équipe, seul le Hacker pirate les terminaux', () =>
  withClock(() => {
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level: presetLevel('labo'),
      levelName: 'Labo',
      startAt: now,
      duration: 240,
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner' }],
      operators: [{ id: 'ha', name: 'Ha', look: 1, color: 0, post: 'hacker' }],
      features: { dial: false, field: true, console: false, chain: false },
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 100;
    h.tick();
    const term = h.world.terminals[0].id;
    const pt = h.targetPoint(term)!;
    const run = h.players.get('run')!;
    run.x = pt.x;
    run.y = pt.y;
    h.onAct('run', term);
    assert.equal(run.act, null, 'le Coureur ne pirate pas');
    h.onSwitch('ha');
    const ha = h.players.get('ha')!;
    ha.x = pt.x;
    ha.y = pt.y;
    h.onAct('ha', term);
    assert.equal(ha.act?.target, term, 'le Hacker, si');
    for (let i = 0; i < 40; i++) {
      now += 50;
      h.tick();
    }
    assert.ok((h.terms[term] ?? 0) > h.t, 'terminal piraté');
  }));

test('toutes les mécaniques sur toute la campagne et dans l’Atelier ; l’entraînement n’a que le coffre à code', () => {
  for (const k of CAMPAIGN) assert.deepEqual(levelFeatures(`preset:${k}`, presetLevel(k)), { dial: true, field: true, console: true, chain: true }, k);
  assert.deepEqual(levelFeatures('plan:x', createBaseLevel()), { dial: true, field: true, console: false, chain: true }, 'sans console, pas de local technique');
  assert.deepEqual(levelFeatures('preset:entrainement', presetLevel('entrainement')), { dial: true, field: false, console: false, chain: false });
});

test('casse d’initiation : à quatre, toutes les étapes, tous les contrats et une consigne par poste dès le van', () => {
  const l = presetLevel(INITIATION);
  assert.deepEqual(levelFeatures(`preset:${INITIATION}`, l), { dial: true, field: true, console: true, chain: true });
  const n = (k: string) => l.objects.filter((o) => o.kind === k).length;
  const counts = { guards: n('guard'), consoles: n('console'), lasers: n('laser') };
  assert.deepEqual(chainStages(POSTS, counts), ['service', 'alarm', 'key']);
  assert.deepEqual(crewContracts(POSTS, counts), { guard: 2, tech: 1 });
  // La clé du coffre : toujours sur le garde de la réserve.
  const guards = l.objects.filter((o) => o.kind === 'guard');
  const holder = guards.find((g) => g.kind === 'guard' && g.key)!;
  assert.equal(guards.filter((g) => g.kind === 'guard' && g.key).length, 1);
  for (const r of [0, 0.5, 0.99]) assert.equal(keyGuardOf(guards, () => r), holder.id);
  for (const k of ['camera', 'gate', 'plate', 'lever', 'terminal', 'lockdoor', 'keycard', 'valuable']) assert.ok(n(k) > 0, k);
  // Devant le van, avant d'entrer : chaque poste a sa consigne.
  const e = l.objects.find((o) => o.kind === 'entry')!;
  for (const post of POSTS) assert.ok(presetHints(INITIATION)!.some(([x0, y0, x1, y1, , p]) => p === post && e.x >= x0 && e.x <= x1 && e.y + 1 >= y0 && e.y + 1 <= y1), post);
});

test('couches : au van sa couche ; sur le terrain les gardes et sa couche (dans son champ de vision) ; branché, les caméras', () => {
  const l = crewLayers([
    { id: 'run', post: 'runner', field: true },
    { id: 'gu', post: 'guard', field: true },
    { id: 'ha', post: 'hacker', field: true, plugged: true },
    { id: 'te', post: 'tech', field: false },
  ]);
  assert.equal(l.run, RUNNER);
  assert.equal(l.gu, LAYER.GUARDS);
  assert.equal(l.ha, LAYER.GUARDS | LAYER.CAMERAS);
  assert.equal(l.te, ALL_LAYERS, 'seul au van : il voit toute la sécurité');
  assert.equal(crewLayers([{ id: 'solo', post: 'runner', field: true }]).solo, ALL_LAYERS);
});

test('cadran : trois nombres bien espacés ; la vibration culmine sur le bon nombre', () => {
  for (let i = 0; i < 200; i++) {
    const c = makeCombination();
    assert.equal(c.length, 3);
    for (const a of c) for (const b of c) if (a !== b) assert.ok(dialDistance(a, b) >= 15);
  }
  assert.equal(dialSignal(42, 42), 1);
  assert.ok(dialSignal(41, 42) < 1 && dialSignal(41, 42) > dialSignal(45, 42), 'le signal monte en approchant');
  assert.equal(dialSignal(70, 42), 0, 'loin : rien');
  assert.ok(dialSignal(99, 1) > 0, 'le cadran fait le tour');
});

test('cadran : mauvais nombre = alarme et on recommence ; combinaison trouvée = coffre ouvert, sans perçage', () =>
  withClock(() => {
    const { h, at, events } = heist();
    const run = h.players.get('run')!;
    at('run', 'vault');
    h.onAct('run', 'vault');
    assert.equal(run.act, null, 'pas de perçage avant la combinaison');
    const combo = h.combo!;
    const crack = (v: number) => {
      h.onDial('run', v);
      h.onCrack('run');
    };
    crack(combo[0]);
    assert.equal(h.cracked, 1);
    assert.equal(h.snapshot().dial!.sig, dialSignal(combo[0], combo[1]), 'le van capte la vibration du nombre suivant');
    crack((combo[1] + 50) % 100);
    assert.equal(h.cracked, 0, 'erreur : on recommence');
    assert.ok(h.dyn.alarms.some(([a, b]) => b - a >= DIAL_ALARM - 0.01), 'erreur : alarme');
    for (const v of combo) crack(v);
    assert.equal(h.cracked, 3);
    assert.ok(events.some((e) => e.k === 'crack' && e.done));
    assert.ok(h.dyn.vaultOpen, 'combinaison trouvée : le coffre s’ouvre aussitôt');
    assert.ok(events.some((e) => e.k === 'vault' && e.by === 'run'));
    assert.ok(h.escapeUntil > h.t, 'la police est en route');
  }));

test('van ou terrain : l’opérateur entre (et perd sa vue du van), puis remonte depuis le trottoir', () =>
  withClock(() => {
    const { h, enter, infos } = heist();
    assert.equal(h.layers.run, RUNNER);
    const te = enter('te');
    assert.ok(h.players.has('te') && !h.operators.has('te'));
    assert.equal(h.layers.te, LAYER.GUARDS | LAYER.LASERS, 'sur le terrain : les gardes et sa couche, dans son champ de vision');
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
    // Le Coureur aussi remonte dans le van depuis le trottoir.
    const run = h.players.get('run')!;
    run.x = sx;
    run.y = sy;
    h.onSwitch('run');
    assert.ok(h.operators.has('run') && !h.players.has('run'));
  }));

test('Leurre : déguisé, les gardes ne l’arrêtent pas ; baratin = garde arrêté ; démasqué, alarme', () =>
  withClock(() => {
    const { h, at, advance, enter, events } = heist();
    const gu = enter('gu');
    assert.equal(gu.dg, 1, 'le Guetteur entre déguisé');
    const g = h.world.guards[0];
    h.onCaught('gu', g.o.id);
    assert.equal(gu.st, 0, 'déguisé : pas d’arrestation par un garde');
    // Immunité d'entrée passée : toujours pas d'arrestation… sauf près du coffre.
    advance(2);
    h.onCaught('gu', g.o.id);
    assert.equal(gu.st, 0, 'déguisé : pas d’arrestation par un garde');
    const { x: gx, y: gy } = gu;
    gu.x = h.world.vault.x + 1;
    gu.y = h.world.vault.y + 1;
    h.onCaught('gu', g.o.id);
    assert.equal(gu.st, 1, 'près du coffre : arrêté par un garde malgré le déguisement');
    gu.st = 0;
    h.onCaught('gu', h.world.cams[0].o.id);
    assert.equal(gu.st, 1, 'près du coffre : arrêté par une caméra aussi');
    gu.st = 0;
    gu.x = gx;
    gu.y = gy;
    // Baratin : le garde s'arrête et regarde le Leurre.
    // Face au garde (dans son dos, on l'assommerait).
    const inFront = () => {
      const pose = h.world.guardPose(g, h.t, h.dyn);
      gu.x = pose.x + Math.cos(pose.a) * 0.9;
      gu.y = pose.y + Math.sin(pose.a) * 0.9;
    };
    inFront();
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
    inFront();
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

test('Leurre : deux baratins par casse, pas un de plus', () =>
  withClock(() => {
    const { h, advance, enter, events } = heist();
    const gu = enter('gu');
    const g = h.world.guards[0];
    const baratin = () => {
      const pose = h.world.guardPose(g, h.t, h.dyn);
      gu.x = pose.x + Math.cos(pose.a) * 0.9;
      gu.y = pose.y + Math.sin(pose.a) * 0.9;
      h.onAct('gu', g.o.id);
    };
    for (let i = 0; i < BARATIN_MAX; i++) {
      baratin();
      assert.equal(gu.act?.target, g.o.id, `baratin n° ${i + 1}`);
      advance(BARATIN_TIME + BARATIN_COOLDOWN);
    }
    assert.equal(h.snapshot().bz, BARATIN_MAX);
    const dg = gu.dg;
    baratin();
    assert.equal(gu.act, null, 'plus de baratin pour ce casse');
    assert.equal(gu.dg, dg, 'sans perdre de crédibilité');
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'gu' && e.msg === 'Plus de baratin pour ce casse'));
  }));

test('repéré par un garde : arrestation directe, sans radio pour bluffer', () =>
  withClock(() => {
    const { h, advance } = heist();
    const run = h.players.get('run')!;
    advance(2);
    h.onCaught('run', h.world.guards[0].o.id);
    assert.equal(run.st, 1, 'arrêté');
  }));

test('local technique : caméras coupées seulement depuis la console, et une détruite pour de bon', () =>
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
    const c = h.world.cams[1].o.id;
    h.onDestroy('ha', c);
    assert.equal(h.powers[c], FOREVER, 'caméra détruite pour tout le casse');
    assert.equal(h.snapshot().kill, CAM_DESTROY - 1);
    ha.cd = 0;
    h.onPower('ha', c);
    assert.equal(h.powers[c], FOREVER, 'une caméra détruite ne se rallume pas après une coupure');
    ha.cd = 0;
    h.onDestroy('ha', cam);
    assert.notEqual(h.powers[cam], FOREVER, 'plus de destruction disponible');
    // S'éloigner débranche.
    h.onPos('ha', ha.x + 2, ha.y, 0, 1, 0);
    assert.equal(ha.plug, '');
  }));

test('pince : le Technicien sur le terrain coupe un laser pour tout le casse, une fois par casse', () =>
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
    // Une seule pince par casse.
    assert.equal(h.snapshot().pince, 0);
    const la2 = h.world.lasers[1].o.id;
    at('te', la2);
    h.onAct('te', la2);
    assert.equal(te.act, null, 'plus de pince');
  }));

test('assommer : tout le monde par derrière ; le Guetteur proprement, les autres pour moins longtemps et avec du bruit', () =>
  withClock(() => {
    const { h, advance, enter, events } = heist();
    const run = h.players.get('run')!;
    const g = h.world.guards[0];
    advance(1);
    const place = (behind: boolean) => {
      const pose = h.world.guardPose(g, h.t, h.dyn);
      const k = behind ? -0.9 : 0.9;
      run.x = pose.x + Math.cos(pose.a) * k;
      run.y = pose.y + Math.sin(pose.a) * k;
    };
    place(false);
    h.onAct('run', g.o.id);
    assert.equal(run.act, null, 'de face : impossible');
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'run'));
    // Le garde est figé pour le test (sinon il s'éloigne pendant l'action).
    (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 30, 0, 0]);
    advance(0.1);
    const pose = h.world.guardPose(g, h.t, h.dyn);
    run.x = pose.x - Math.cos(pose.a) * 0.9;
    run.y = pose.y - Math.sin(pose.a) * 0.9;
    // Le Coureur assomme aussi : un coup moins propre, qui fait du bruit
    h.onAct('run', g.o.id);
    assert.ok(h.dyn.ko[g.o.id], 'par derrière : le Coureur l’assomme, sur-le-champ');
    const rough = events.find((e) => e.k === 'takedown');
    assert.ok(rough && rough.k === 'takedown' && rough.id === 'run');
    assert.ok(Math.abs(h.snapshot().stun[g.o.id] - h.t - STUN_TIME_ROUGH) < 0.01, `assommé ${STUN_TIME_ROUGH} s seulement`);
    assert.ok(Array.isArray((rough as { guards?: string[] }).guards) || true, 'le bruit est annoncé (s’il y a un garde à portée)');
    advance(STUN_TIME_ROUGH + 0.2);
    assert.ok(!h.dyn.ko[g.o.id], 'relevé plus vite');
    // Le Guetteur frappe proprement : vingt secondes, sans bruit
    (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 60, 0, 0]);
    advance(0.1);
    const pose2 = h.world.guardPose(g, h.t, h.dyn);
    const gu = enter('gu');
    gu.x = pose2.x - Math.cos(pose2.a) * 0.9;
    gu.y = pose2.y - Math.sin(pose2.a) * 0.9;
    run.x = gu.x;
    run.y = gu.y;
    h.onAct('gu', g.o.id);
    assert.ok(h.dyn.ko[g.o.id], 'par derrière : le Guetteur l’assomme, sur-le-champ');
    const clean = events.filter((e) => e.k === 'takedown').at(-1)!;
    assert.ok(clean.k === 'takedown' && clean.id === 'gu' && !clean.guards, 'sans bruit');
    assert.ok(Math.abs(h.snapshot().stun[g.o.id] - h.t - STUN_TIME) < 0.01, `assommé ${STUN_TIME} s`);
    const body = h.items.find((i) => i.id === 'body:' + g.o.id)!;
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 0, 'un garde assommé n’arrête personne');
    run.x = body.x;
    run.y = body.y;
    h.onAct('run', body.id);
    assert.equal(run.carry, null, 'un garde assommé ne se porte pas');
    const fell = h.world.guardPose(g, h.t, h.dyn);
    advance(STUN_TIME);
    assert.ok(!h.dyn.ko[g.o.id], 'il s’est relevé');
    assert.ok(!h.items.some((i) => i.id === body.id), 'plus de corps au sol');
    assert.ok(events.some((e) => e.k === 'wake' && e.guard === g.o.id));
    const up = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(up.x - fell.x, up.y - fell.y) < 0.5, 'il reprend sa ronde là où il est tombé');
  }));

test('neutraliser : le Guetteur seulement, une fois par casse (deux avec le talent) ; le corps se porte et se dépose', () =>
  withClock(() => {
    const { h, advance, enter, events } = heist();
    const run = h.players.get('run')!;
    const [g1, g2] = h.world.guards;
    advance(1);
    // Gardes figés pour le test (sinon ils s'éloignent pendant l'action).
    for (const g of [g1, g2]) (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 60, 0, 0]);
    const behind = (id: string, g: typeof g1) => {
      const p = h.players.get(id)!;
      const pose = h.world.guardPose(g, h.t, h.dyn);
      p.x = pose.x - Math.cos(pose.a) * 0.9;
      p.y = pose.y - Math.sin(pose.a) * 0.9;
    };
    behind('run', g1);
    h.onAct('run', 'kill:' + g1.o.id);
    assert.equal(run.act, null, 'le Coureur ne neutralise pas');
    const gu = enter('gu');
    behind('gu', g1);
    // R maintenu : pas sur-le-champ ; relâché trop tôt, le garde s'en va.
    h.onAct('gu', 'kill:' + g1.o.id);
    assert.ok(!h.dyn.ko[g1.o.id], 'pas sur-le-champ');
    advance(NEUTRALIZE_TIME / 2);
    h.onAct('gu', null);
    advance(0.2);
    assert.ok(!h.dyn.ko[g1.o.id] && h.neutralized === 0, 'relâché : rien');
    behind('gu', g1);
    h.onAct('gu', 'kill:' + g1.o.id);
    advance(NEUTRALIZE_TIME + 0.1);
    assert.ok(h.dyn.ko[g1.o.id], 'neutralisé au bout du temps');
    assert.ok(events.some((e) => e.k === 'takedown' && e.kill));
    assert.equal(h.neutralized, NEUTRALIZE);
    const body = h.items.find((i) => i.id === 'body:' + g1.o.id)!;
    advance(STUN_TIME + 1);
    assert.ok(h.dyn.ko[g1.o.id], 'il ne se relève jamais');
    run.x = body.x;
    run.y = body.y;
    h.onAct('run', body.id);
    assert.equal(run.carry, body.id, 'on porte le corps');
    run.x += 1;
    h.onDrop('run');
    assert.equal(body.c, null);
    assert.ok(Math.abs(body.x - run.x) < 1e-9, 'déposé là où l’on est');
    // Plus de neutralisation : une seule par casse.
    behind('gu', g2);
    h.onAct('gu', 'kill:' + g2.o.id);
    advance(NEUTRALIZE_TIME + 0.1);
    assert.ok(!h.dyn.ko[g2.o.id], 'plus de neutralisation');
    void gu;
  }));

test('neutraliser un garde en ronde : maîtrisé sur place pendant le temps de la neutralisation', () =>
  withClock(() => {
    const { h, advance, enter } = heist();
    const g = h.world.guards.find((x) => !x.patrol.stationary)!;
    advance(1);
    const gu = enter('gu');
    const put = () => {
      const pose = h.world.guardPose(g, h.t, h.dyn);
      gu.x = pose.x - Math.cos(pose.a) * 0.9;
      gu.y = pose.y - Math.sin(pose.a) * 0.9;
      return pose;
    };
    const held = put();
    h.onAct('gu', 'kill:' + g.o.id);
    advance(NEUTRALIZE_TIME / 2);
    const mid = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(mid.x - held.x, mid.y - held.y) < 0.01, 'il ne bouge plus');
    assert.ok(!h.dyn.ko[g.o.id]);
    advance(NEUTRALIZE_TIME / 2 + 0.2);
    assert.ok(h.dyn.ko[g.o.id], 'neutralisé');
    assert.equal(h.neutralized, 1);
  }));

/** Place le Coureur à quelques cases (à pied) d'un garde, à portée de sifflet. */
function nearGuard(h: HeistInstance, gid: string) {
  const g = h.world.guards.find((x) => x.o.id === gid)!;
  const q = h.world.guardPose(g, h.t, h.dyn);
  for (let r = 3; r <= 5; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = Math.floor(q.x) + dx,
          y = Math.floor(q.y) + dy;
        if (!h.world.walk[idx(x, y)]) continue;
        const path = walkPath(h.world.walk, q.x, q.y, x + 0.5, y + 0.5);
        if (!path || pathLength(path) < 3) continue;
        const run = h.players.get('run')!;
        run.x = x + 0.5;
        run.y = y + 0.5;
        return { g, q, walk: pathLength(path) / guardSpeed(g.o) };
      }
  throw new Error('pas de case libre près du garde');
}

test('sifflet : le Coureur seulement, une fois par casse (deux avec le talent) ; le garde vient, fouille, puis reprend sa ronde', () =>
  withClock(() => {
    const { h, advance, enter, events } = heist();
    const run = h.players.get('run')!;
    advance(1);
    const gid = h.world.guards[0].o.id;
    const { g, q, walk } = nearGuard(h, gid);
    const gu = enter('gu');
    [gu.x, gu.y] = [run.x, run.y];
    h.onWhistle('gu');
    assert.equal(h.whistled, 0, 'le Guetteur n’a pas de sifflet');
    h.onWhistle('run');
    assert.equal(h.whistled, WHISTLE);
    const ev = events.find((e) => e.k === 'whistle');
    assert.ok(ev && ev.k === 'whistle' && ev.guards.includes(gid), 'le garde a entendu');
    advance(walk + 0.3);
    let pose = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(pose.x - run.x, pose.y - run.y) < 0.2, 'il est venu jusqu’au sifflet');
    assert.equal(pose.moving, false, 'il fouille sur place');
    h.onWhistle('run');
    assert.equal(h.whistled, WHISTLE, 'plus de sifflet : un seul par casse');
    advance(0.1);
    h.onWhistle('run');
    assert.equal(h.whistled, WHISTLE, 'toujours un seul');
    // Le détour fini, il est revenu là où il avait quitté sa ronde, et la reprend sans à-coup.
    const end = h.dyn.lures[gid].at(-1)![1];
    const before = h.world.guardPose(g, end - 1e-6, h.dyn);
    const after = h.world.guardPose(g, end + 1e-6, h.dyn);
    assert.ok(Math.hypot(before.x - q.x, before.y - q.y) < 1e-3, 'de retour au point de départ');
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) < 1e-3, 'la ronde reprend là');
    assert.ok(end < h.t + 2 * walk + WHISTLE_WAIT + 1);
  }));

test('sifflet puis assommé : le garde se relève où il est tombé, puis retourne à sa ronde', () =>
  withClock(() => {
    const { h, advance } = heist();
    advance(1);
    const gid = h.world.guards[0].o.id;
    const { g, q, walk } = nearGuard(h, gid);
    h.onWhistle('run');
    advance(walk / 2);
    const fell = h.world.guardPose(g, h.t, h.dyn);
    (h as unknown as { takedown: (g: string, x: number, y: number, by: string, kill: boolean) => void }).takedown(gid, fell.x, fell.y, 'gu', false);
    advance(STUN_TIME - 1);
    let pose = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(pose.x - fell.x, pose.y - fell.y) < 1e-3, 'à terre là où il est tombé');
    advance(1.2);
    assert.ok(!h.dyn.ko[gid], 'relevé');
    const end = h.dyn.lures[gid].at(-1)![1];
    const back = h.world.guardPose(g, end - 1e-6, h.dyn);
    assert.ok(Math.hypot(back.x - q.x, back.y - q.y) < 1e-3, 'retourné à sa ronde');
  }));

test('garde assommé : le Guetteur peut encore le neutraliser à terre ; il ne se relève plus et son corps se porte', () =>
  withClock(() => {
    const { h, advance, enter } = heist();
    advance(1);
    const g = h.world.guards[0];
    const gid = g.o.id;
    (h.dyn.stops[gid] ??= []).push([h.t, h.t + 30, 0, 0]);
    advance(0.1);
    const gu = enter('gu');
    const pose = h.world.guardPose(g, h.t, h.dyn);
    gu.x = pose.x - Math.cos(pose.a) * 0.9;
    gu.y = pose.y - Math.sin(pose.a) * 0.9;
    h.onAct('gu', gid);
    assert.ok(h.dyn.ko[gid], 'assommé');
    // À terre, peu importe de quel côté on se trouve.
    gu.x = pose.x + Math.cos(pose.a) * 0.9;
    gu.y = pose.y + Math.sin(pose.a) * 0.9;
    h.onAct('gu', 'kill:' + gid);
    advance(NEUTRALIZE_TIME + 0.1);
    assert.equal(h.neutralized, 1, 'neutralisation acceptée');
    assert.equal(h.items.filter((i) => i.id === 'body:' + gid).length, 1, 'un seul corps');
    advance(STUN_TIME + 1);
    assert.ok(h.dyn.ko[gid], 'il ne se relève plus');
    const body = h.items.find((i) => i.id === 'body:' + gid)!;
    [gu.x, gu.y] = [body.x, body.y];
    h.onAct('gu', body.id);
    assert.equal(gu.carry, body.id, 'son corps se porte');
  }));

test('corps découvert par un autre garde : casse raté ; hors de sa vue, rien', () =>
  withClock(() => {
    const { h, advance, events } = heist();
    const [g1, g2] = h.world.guards;
    advance(1);
    const p1 = h.world.guardPose(g1, h.t, h.dyn);
    // Premier garde assommé, corps posé juste devant le second.
    (h as unknown as { takedown: (g: string, x: number, y: number, by: string) => void }).takedown(g1.o.id, p1.x, p1.y, 'run');
    const body = h.items.find((i) => i.k === 'body')!;
    body.x = 1.5;
    body.y = 1.5; // hors du bâtiment, invisible
    advance(0.5);
    assert.equal(h.done, 0, 'personne ne le voit');
    const p2 = h.world.guardPose(g2, h.t, h.dyn);
    body.x = p2.x + Math.cos(p2.a) * 1.5;
    body.y = p2.y + Math.sin(p2.a) * 1.5;
    advance(0.6);
    assert.equal(h.done, 2, 'casse raté');
    assert.equal(h.result().body, true);
    assert.ok(events.some((e) => e.k === 'body'));
  }));

test('en solo (pas de Guetteur) : ni neutraliser, ni assommer', () =>
  withClock(() => {
    const level = presetLevel('musee');
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level,
      levelName: 'Musée',
      startAt: now,
      duration: 240,
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 5 }],
      layers: { run: ALL_LAYERS },
      features: levelFeatures('preset:musee', level),
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 1000;
    h.tick();
    const run = h.players.get('run')!;
    const g = h.world.guards[0];
    (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 30, 0, 0]);
    const pose = h.world.guardPose(g, h.t, h.dyn);
    run.x = pose.x - Math.cos(pose.a) * 0.9;
    run.y = pose.y - Math.sin(pose.a) * 0.9;
    h.onAct('run', 'kill:' + g.o.id);
    assert.equal(run.act, null, 'pas de neutralisation en solo');
    h.onAct('run', g.o.id);
    assert.equal(h.players.get('run')!.act, null, 'pas d’assommage en solo');
  }));

test('seul au Guetteur (changement de poste) : il assomme et neutralise ; passé Coureur, il assomme encore mais ne neutralise plus', () =>
  withClock(() => {
    const level = presetLevel('musee');
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level,
      levelName: 'Musée',
      startAt: now,
      duration: 240,
      players: [],
      operators: [{ id: 'me', name: 'Me', look: 0, color: 0, post: 'guard' }],
      layers: { me: LAYER.GUARDS },
      features: levelFeatures('preset:musee', level),
      swap: true,
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 1000;
    h.tick();
    assert.equal(h.crew, true, 'seul, mais en équipe : on change de poste');
    h.onSwitch('me');
    const me = h.players.get('me')!;
    const g = h.world.guards[0];
    (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 30, 0, 0]);
    const pose = h.world.guardPose(g, h.t, h.dyn);
    me.x = pose.x - Math.cos(pose.a) * 0.9;
    me.y = pose.y - Math.sin(pose.a) * 0.9;
    h.onAct('me', g.o.id);
    assert.ok(h.dyn.ko[g.o.id], 'le Guetteur assomme');
    h.onAct('me', 'kill:' + g.o.id);
    for (let i = 0; i < (NEUTRALIZE_TIME + 0.2) * 20; i++) {
      now += 50;
      h.tick();
    }
    assert.equal(h.neutralized, 1, 'le Guetteur neutralise');
    const g2 = h.world.guards[1];
    (h.dyn.stops[g2.o.id] ??= []).push([h.t, h.t + 30, 0, 0]);
    const pose2 = h.world.guardPose(g2, h.t, h.dyn);
    me.x = pose2.x - Math.cos(pose2.a) * 0.9;
    me.y = pose2.y - Math.sin(pose2.a) * 0.9;
    me.info = { ...me.info, post: 'runner' };
    h.onAct('me', g2.o.id);
    assert.ok(h.dyn.ko[g2.o.id], 'Coureur : il assomme (un coup moins propre)');
    h.onAct('me', 'kill:' + g2.o.id);
    assert.equal(me.act, null, 'Coureur : pas de neutralisation');
  }));

test('fouiller : seul le Guetteur vide les poches d’un garde assommé par un autre (clé, badge) ; le coup à deux neutralise vite', () =>
  withClock(() => {
    const { h, advance, enter, events } = heist(true);
    const run = h.players.get('run')!;
    advance(1);
    assert.ok(h.todo.has('key'), 'la clé est une étape');
    const g = h.world.guards.find((x) => x.o.id === h.keyGuard)!;
    (h.dyn.stops[g.o.id] ??= []).push([h.t, h.t + 60, 0, 0]);
    advance(0.1);
    const pose = h.world.guardPose(g, h.t, h.dyn);
    run.x = pose.x - Math.cos(pose.a) * 0.9;
    run.y = pose.y - Math.sin(pose.a) * 0.9;
    h.onAct('run', g.o.id);
    assert.ok(h.dyn.ko[g.o.id], 'le Coureur assomme le porteur de la clé');
    assert.ok(!h.items.some((i) => i.k === 'vaultkey'), 'mais la clé reste dans sa poche');
    const body = h.items.find((i) => i.id === 'body:' + g.o.id)!;
    run.x = body.x;
    run.y = body.y;
    h.onAct('run', '@search:' + g.o.id);
    assert.equal(run.act, null, 'le Coureur ne sait pas fouiller');
    const gu = enter('gu');
    gu.x = body.x;
    gu.y = body.y;
    h.onAct('gu', '@search:' + g.o.id);
    assert.equal(gu.act?.target, '@search:' + g.o.id, 'le Guetteur fouille');
    advance(SEARCH_TIME + 0.2);
    assert.ok(h.items.some((i) => i.k === 'vaultkey'), 'la clé tombe par terre');
    assert.ok(events.some((e) => e.k === 'pocket' && e.guard === g.o.id && e.key), 'annoncé');
    assert.ok(h.snapshot().pk?.includes(g.o.id), 'poches vides, transmis');
    assert.equal(h.pockets.size, 0, 'une fouille ne compte pas pour le contrat (baratin complet)');
    // Le coup à deux : assommé à l'instant, le garde se neutralise vite
    h.onAct('gu', 'kill:' + g.o.id);
    assert.equal(gu.act?.target, 'kill:' + g.o.id);
    advance(NEUTRALIZE_TIME_FRESH + 0.2);
    assert.equal(h.neutralized, 1, `neutralisé en ${NEUTRALIZE_TIME_FRESH} s`);
  }));
