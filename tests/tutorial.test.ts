// Entraînement : un rôle après l'autre, seul ; chaque rôle d'opérateur se joue jusqu'au bout sur son petit plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ALARM_CUT, BARATIN_TIME, BX0, BY0, CONSOLE_COOLDOWN, CUT_TIME, SERVICE_PICK, TERMINAL_HACK, WEDGE_TIME } from '../shared/constants';
import { levelFeatures, presetLevel, PRESET_SPECS } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { postLayers, POWER_COOLDOWN, RUNNER } from '../shared/roles';
import { spotCenter, TUTO_STAGES } from '../shared/tutorial';
import { guardSeeRate } from '../shared/world';
import { HeistInstance } from '../server/heist';
import { resetProgressCache } from '../server/progress';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-tuto-'));
resetProgressCache();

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

/** Rang de chaque rôle dans l'entraînement. */
const [TECH, GUARD, HACKER] = (['tech', 'guard', 'hacker'] as const).map((post) => TUTO_STAGES.findIndex((st) => st.post === post));

/** Rôle d'opérateur `n` de l'entraînement : le joueur seul, au van. */
function stage(n: number) {
  const st = TUTO_STAGES[n];
  const events: HeistEvent[] = [];
  const level = presetLevel(st.level);
  const me = { id: 'me', name: 'me', look: 0, color: 0, post: st.post };
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: st.level,
    startAt: now,
    duration: 900,
    players: [],
    operators: [me],
    layers: postLayers([{ id: 'me', post: st.post }]),
    features: levelFeatures(`preset:${st.level}`, level),
    tuto: n,
    version: 0,
    send: (_ids: string[], m: S2C) => {
      if (m.t === 'hev') events.push(m.ev);
    },
    onEnd: () => {},
  });
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) {
      now += 50;
      h.tick();
    }
  };
  const at = (target: string) => {
    const p = h.players.get('me')!;
    const pt = h.targetPoint(target, p)!;
    p.x = pt.x;
    p.y = pt.y;
  };
  /** Place le joueur à `d` cases d'un garde : devant lui (d > 0) ou dans son dos (d < 0). */
  const facing = (gid: string, d: number) => {
    const g = h.world.guards.find((x) => x.o.id === gid)!;
    const pose = h.world.guardPose(g, h.t, h.dyn);
    const p = h.players.get('me')!;
    p.x = pose.x + Math.cos(pose.a) * d;
    p.y = pose.y + Math.sin(pose.a) * d;
  };
  const outside = () => {
    const p = h.players.get('me')!;
    [p.x, p.y] = h.world.entry.spawns[0];
  };
  advance(0.1);
  return { h, advance, at, facing, outside, events };
}

test('entraînement : quatre rôles, dans l’ordre, chacun sur un plan existant avec ses missions', () => {
  assert.deepEqual(
    TUTO_STAGES.map((st) => st.post),
    ['tech', 'guard', 'hacker', 'runner'],
  );
  for (const st of TUTO_STAGES) {
    assert.ok(PRESET_SPECS[st.level], st.level);
    assert.ok(st.missions.length > 0);
  }
});

test('entraînement du Guetteur : retourner, entrer, baratiner, assommer, neutraliser, cacher le corps, remonter', () =>
  withClock(() => {
    const { h, advance, at, facing, outside, events } = stage(GUARD);
    const [left, mid, right] = h.world.guards.map((g) => g.o.id);
    assert.equal(h.crew, true, 'seul au van, les règles du poste s’appliquent');
    h.onPower('me', left);
    h.onSwitch('me');
    assert.ok(h.players.has('me'), 'descendu du van');
    assert.ok(h.players.get('me')!.dg > 0, 'déguisé');
    // Le garde de gauche regarde la porte : on le baratine de face.
    facing(left, 1);
    h.onAct('me', left);
    advance(BARATIN_TIME + 0.3);
    assert.ok(events.some((e) => e.k === 'pocket' && e.guard === left));
    // Ceux du milieu et de droite tournent le dos : on assomme l'un, on neutralise l'autre.
    facing(mid, -0.9);
    h.onAct('me', mid);
    assert.ok(h.dyn.ko[mid], 'assommé');
    at('body:' + mid);
    h.onAct('me', 'body:' + mid);
    assert.equal(h.players.get('me')!.carry, null, 'un garde assommé ne se porte pas');
    facing(right, -0.9);
    h.onAct('me', 'kill:' + right);
    assert.ok(h.dyn.ko[right], 'neutralisé');
    at('body:' + right);
    h.onAct('me', 'body:' + right);
    // Lâché ailleurs que dans le recoin : la mission n'est pas faite.
    h.onDrop('me');
    const hide = TUTO_STAGES[GUARD].missions.findIndex((m) => m.spot);
    assert.equal(h.snapshot().tm![hide], false, 'le corps doit aller dans le recoin');
    h.onAct('me', 'body:' + right);
    const p = h.players.get('me')!;
    [p.x, p.y] = spotCenter(TUTO_STAGES[GUARD].missions[hide].spot!);
    h.onDrop('me');
    assert.equal(h.snapshot().tm![hide], true, 'corps caché dans le recoin');
    assert.equal(h.bodyFound, false, 'personne ne voit le corps');
    outside();
    h.onSwitch('me');
    assert.ok(h.operators.has('me'), 'remonté dans le van');
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[GUARD].missions.map(() => true));
    advance(0.1);
    assert.equal(h.done, 1, 'rôle réussi');
  }));

test('entraînement du Hacker : entrer, se brancher, couper l’alarme, couper et détruire une caméra, pirater', () =>
  withClock(() => {
    const { h, advance, at } = stage(HACKER);
    const cam = h.world.cams[0].o.id;
    h.onPower('me', cam);
    assert.equal(h.powers[cam], undefined, 'réseau vidéo isolé : pas depuis le van');
    h.onSwitch('me');
    const con = h.world.consoles[0].id;
    at(con);
    h.onAct('me', con);
    h.onConsole('me', 'alarm');
    advance(ALARM_CUT + 0.3);
    h.onPower('me', cam);
    assert.ok(h.powers[cam], 'caméra coupée depuis la console');
    advance(CONSOLE_COOLDOWN + 0.1);
    h.onDestroy('me', cam);
    assert.equal(h.done, 0);
    const term = h.world.terminals[0].id;
    at(term);
    h.onAct('me', term);
    advance(TERMINAL_HACK / 2 + 0.3);
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[HACKER].missions.map(() => true));
    assert.equal(h.done, 1);
  }));

test('entraînement du Technicien : laser et grille depuis le van, porte de service, pince, levier, grille calée', () =>
  withClock(() => {
    const { h, advance, at } = stage(TECH);
    const laser = h.world.lasers[0].o.id;
    const gate = h.world.gates[0].id;
    assert.equal(h.dyn.sealed, true, 'porte de service verrouillée');
    h.onPower('me', laser);
    advance(POWER_COOLDOWN + 0.1);
    h.onPower('me', gate);
    h.onSwitch('me');
    at('@service');
    h.onAct('me', '@service');
    advance(SERVICE_PICK + 0.3);
    assert.equal(h.dyn.sealed, false);
    at(laser);
    h.onAct('me', laser);
    advance(CUT_TIME + 0.3);
    const lever = h.world.levers[0].o.id;
    at(lever);
    h.onAct('me', lever);
    advance(0.1);
    at(gate);
    h.onAct('me', gate);
    advance(WEDGE_TIME + 0.3);
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[TECH].missions.map(() => true));
    assert.equal(h.done, 1);
  }));

test('entraînement du Coureur : badge, objet de valeur au van, porte à badge, sentinelle attirée au sifflet, cadran, diamant, levier, retour au van', () =>
  withClock(() => {
    const n = TUTO_STAGES.length - 1;
    const level = presetLevel(TUTO_STAGES[n].level);
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level,
      levelName: 'entrainement',
      startAt: now,
      duration: 900,
      players: [{ id: 'me', name: 'me', look: 0, color: 0, post: 'runner' }],
      layers: { me: RUNNER },
      features: levelFeatures(`preset:${TUTO_STAGES[n].level}`, level),
      tuto: n,
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    const advance = (s: number) => {
      for (let i = 0; i < s * 20; i++) {
        now += 50;
        h.tick();
      }
    };
    const p = h.players.get('me')!;
    const act = (target: string) => {
      const pt = h.targetPoint(target, p)!;
      p.x = pt.x;
      p.y = pt.y;
      h.onAct('me', target);
    };
    advance(0.1);
    assert.equal(h.layers.me, RUNNER, 'ni caméras ni lasers');
    assert.equal(h.world.cams.length + h.world.lasers.length, 0, 'aucun piège invisible');
    const out = () => {
      [p.x, p.y] = h.world.entry.spawns[0];
      h.onPos('me', p.x, p.y, 0, 0, 0);
    };
    act(h.world.keycards[0].id);
    act(h.items.find((i) => i.k === 'valuable')!.id);
    out();
    assert.ok(h.items.find((i) => i.k === 'valuable')!.sec, 'tableau au van');
    assert.equal(h.done, 0);
    act(h.world.lockdoors[0].id);
    assert.ok(h.dyn.unlocked[h.world.lockdoors[0].id], 'porte à badge ouverte');
    // La sentinelle garde la porte du coffre ; derrière la porte à badge, deux couloirs séparés par un mur.
    const g = h.world.guards[0];
    const post = h.world.guardPose(g, h.t, h.dyn);
    const seen = (x: number, y: number) => guardSeeRate(h.world.guardPose(g, h.t, h.dyn), x, y, h.world.block) > 0;
    const cell = (x: number, y: number): [number, number] => [BX0 + x + 0.5, BY0 + y + 0.5];
    // Juste derrière la porte à badge : trop loin, personne n'entend (le sifflet ne s'épuise pas à l'entraînement).
    [p.x, p.y] = cell(9, 10);
    h.onWhistle('me');
    assert.equal(h.tutoDone.filter(Boolean).length, 4, 'personne n’a entendu');
    // Au bout du couloir du bas, hors de sa vue : elle entend et descend voir.
    [p.x, p.y] = cell(16, 10);
    assert.equal(seen(p.x, p.y), false, 'la sentinelle ne voit pas le couloir du bas');
    h.onWhistle('me');
    assert.ok(h.dyn.lures[g.o.id]?.length, 'la sentinelle vient voir');
    // Pendant qu'elle descend et fouille, le couloir du haut reste caché par le mur, et son poste se libère.
    advance(4);
    for (let x = 10; x <= 21; x++) assert.equal(seen(...cell(x, 7)), false, `couloir du haut caché (${x})`);
    const away = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(away.x - post.x, away.y - post.y) > 3, 'poste libre');
    act('vault');
    for (const v of h.combo!) {
      h.onDial('me', v);
      h.onCrack('me');
    }
    assert.ok(h.dyn.vaultOpen, 'coffre ouvert');
    act('diamond');
    // La sentinelle est revenue : on sort par la grille de gauche, au levier.
    act(h.world.levers[0].o.id);
    assert.equal(h.done, 0);
    out();
    advance(0.2);
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[n].missions.map(() => true));
    assert.equal(h.done, 1, 'diamant au van : rôle réussi');
  }));

test('entraînement : seules les actions de la mission en cours sont permises', () =>
  withClock(() => {
    const { h, advance, events } = stage(TECH);
    const laser = h.world.lasers[0].o.id;
    const gate = h.world.gates[0].id;
    // Mission 1 : couper le laser depuis le van. Ni la grille, ni la sortie du van.
    h.onPower('me', gate);
    assert.equal(h.powers[gate], undefined, 'grille refusée');
    h.onSwitch('me');
    assert.ok(h.operators.has('me'), 'toujours au van');
    assert.equal(events.filter((e) => e.k === 'deny').length, 2, 'refus signalés au joueur');
    h.onPower('me', laser);
    assert.ok(h.powers[laser], 'laser coupé');
    advance(POWER_COOLDOWN + 0.1);
    // Mission 2 : la grille. Le laser n'est plus permis.
    h.onPower('me', laser);
    assert.equal(events.filter((e) => e.k === 'power').length, 1);
    h.onPower('me', gate);
    assert.ok(h.powers[gate], 'grille ouverte');
  }));

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

test('salle d’entraînement : rôle réussi, on passe au suivant ; raté, on le recommence', () =>
  withClock(() => {
    const room = new Room('TUTO', 'game', true);
    const ws = new FakeWS();
    const p = room.join('s', 'Solo', 0, ws as never) as SPlayer;
    p.progress.talents.tech = 3;
    room.handle(p, { t: 'start' });
    const tick = (s: number) => {
      for (let i = 0; i < s * 20; i++) {
        now += 50;
        room.tick();
      }
    };
    let h = room.heist!;
    assert.equal(p.post, 'tech', 'le Technicien d’abord : c’est lui qui ouvre la porte');
    assert.ok(h.operators.has(p.id) && h.players.size === 0, 'seul au van');
    assert.equal(h.info('operator').tuto, 0);
    assert.equal(h.info('operator').board, undefined, 'pas de tableau à l’entraînement');
    assert.equal(h.operators.get(p.id)!.info.lvl, 0, 'règles de base : pas de talents (Crochetage…)');
    tick(12);
    h.tutoDone.fill(true);
    tick(20);
    assert.equal(room.heist, h, 'rôle maîtrisé : on attend « J’ai compris »');
    room.handle(p, { t: 'next' });
    h = room.heist!;
    assert.equal(room.phase, 'heist');
    assert.equal(h.tuto, 1, 'au tour du Guetteur');
    assert.equal(p.post, 'guard');
    assert.ok(ws.msgs.some((m) => m.t === 'heist' && m.info.id === h.id && m.info.role === 'operator'));
    h.finish(false);
    tick(8);
    assert.notEqual(room.heist, h);
    assert.equal(room.heist!.tuto, 1, 'raté : on recommence le Guetteur');
    // Dernier rôle : le Coureur entre seul, et sa réussite mène aux résultats.
    room.tutoStage = TUTO_STAGES.length - 1;
    room.heist!.finish(false);
    tick(8);
    h = room.heist!;
    assert.equal(p.post, 'runner');
    assert.ok(h.players.has(p.id) && h.operators.size === 0);
    assert.equal(h.layers[p.id], RUNNER, 'seul, le Coureur a sa vue du vrai casse : ni caméras ni lasers');
    h.finish(true);
    tick(8);
    assert.equal(room.heist, h, 'entraînement terminé : on attend « J’ai compris »');
    const money = p.progress.money;
    const wins = p.progress.wins;
    room.handle(p, { t: 'next' });
    assert.equal(room.phase, 'results');
    assert.equal(p.progress.money, money, 'l’entraînement ne rapporte rien');
    assert.equal(p.progress.wins, wins);
    assert.equal(room.score, 0);
  }));

test('entraînement : en pause le temps de lire une fiche, le casse est figé puis reprend où il en était', () =>
  withClock(() => {
    const { h, advance, events } = stage(GUARD);
    const guard = h.world.guards[0];
    advance(3);
    const t0 = h.t;
    const pose0 = h.world.guardPose(guard, h.t, h.dyn);
    h.setPause(true);
    assert.ok(h.info('operator').pz, 'la fiche du casse dit qu’il est en pause');
    advance(30);
    assert.equal(h.t, t0, 'temps figé');
    assert.deepEqual(h.world.guardPose(guard, h.t, h.dyn), pose0, 'les gardes ne bougent plus');
    h.onPower('me', guard.o.id);
    assert.equal(events.filter((e) => e.k === 'power').length, 0, 'aucune action pendant la pause');
    h.setPause(false);
    assert.equal(h.info('operator').pz, undefined);
    assert.ok(Math.abs(h.t - t0) < 0.01, 'le casse reprend là où il en était');
    h.onPower('me', guard.o.id);
    assert.equal(events.filter((e) => e.k === 'power').length, 1);
  }));

test('entraînement : pas de chrono, le temps du casse peut s’écouler sans rien rater', () =>
  withClock(() => {
    const room = new Room('CHRO', 'game', true);
    const ws = new FakeWS();
    const p = room.join('s', 'Solo', 0, ws as never) as SPlayer;
    room.handle(p, { t: 'start' });
    const h = room.heist!;
    for (let i = 0; i < (h.duration + 30) * 20; i++) {
      now += 50;
      room.tick();
    }
    assert.equal(room.heist, h, 'toujours le même rôle');
    assert.equal(h.done, 0, 'casse toujours en cours');
  }));
