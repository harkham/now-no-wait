// Entraînement : un rôle après l'autre, seul ; chaque rôle d'opérateur se joue jusqu'au bout sur son petit plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ALARM_CUT, BARATIN_TIME, CHECKIN_DELAY, CHECKIN_TIME, CONSOLE_COOLDOWN, CUT_TIME, FILES_TIME, SERVICE_PICK, TAKEDOWN_TIME, TERMINAL_HACK, WEDGE_TIME } from '../shared/constants';
import { radioAnswer } from '../shared/crew';
import { levelFeatures, presetLevel, PRESET_SPECS } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { postLayers, POWER_COOLDOWN } from '../shared/roles';
import { TUTO_STAGES } from '../shared/tutorial';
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

/** Rôle d'opérateur `n` de l'entraînement : le joueur seul, au van. */
function stage(n: number) {
  const st = TUTO_STAGES[n];
  const events: HeistEvent[] = [];
  const level = presetLevel(st.level);
  const me = { id: 'me', name: 'me', look: 0, team: 0, post: st.post };
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: st.level,
    team: 0,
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
    ['guard', 'hacker', 'tech', 'runner'],
  );
  for (const st of TUTO_STAGES) {
    assert.ok(PRESET_SPECS[st.level], st.level);
    assert.ok(st.missions.length > 0);
  }
});

test('entraînement du Guetteur : retourner, entrer, baratiner, assommer, cacher le corps, remonter, répondre au pointage', () =>
  withClock(() => {
    const { h, advance, at, facing, outside, events } = stage(0);
    const [left, mid] = h.world.guards.map((g) => g.o.id);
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
    // Celui du milieu tourne le dos : on l'assomme.
    facing(mid, -0.9);
    h.onAct('me', mid);
    advance(TAKEDOWN_TIME + 0.3);
    assert.ok(h.dyn.ko[mid], 'assommé');
    at('body:' + mid);
    h.onAct('me', 'body:' + mid);
    h.onDrop('me');
    assert.equal(h.bodyFound, false, 'personne ne voit le corps');
    // Resté dans le bâtiment : la centrale attend son retour au van, sans alerte.
    advance(CHECKIN_DELAY + 2);
    assert.equal(h.checkin, null);
    assert.equal(h.dyn.alarms.length, 0);
    outside();
    h.onSwitch('me');
    assert.ok(h.operators.has('me'), 'remonté dans le van');
    advance(0.2);
    assert.ok(h.checkin, 'la centrale appelle');
    // Pas de chrono : la centrale attend, le temps de lire le carnet de codes.
    advance(CHECKIN_TIME * 3);
    assert.ok(h.checkin, 'la centrale attend la réponse');
    assert.equal(h.dyn.alarms.length, 0);
    // Mauvaise réponse : elle rappelle un peu plus tard.
    h.onRadio('me', 'n’importe quoi', true);
    advance(5.5);
    assert.ok(h.checkin, 'rappel de la centrale');
    h.onRadio('me', radioAnswer(h.radioBook!, mid), true);
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[0].missions.map(() => true));
    advance(0.1);
    assert.equal(h.done, 1, 'rôle réussi');
  }));

test('entraînement du Hacker : entrer, se brancher, couper l’alarme, couper et détruire une caméra, copier les fichiers, pirater', () =>
  withClock(() => {
    const { h, advance, at } = stage(1);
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
    h.onConsole('me', 'files');
    advance(FILES_TIME + 0.3);
    assert.equal(h.done, 0);
    const term = h.world.terminals[0].id;
    at(term);
    h.onAct('me', term);
    advance(TERMINAL_HACK / 2 + 0.3);
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[1].missions.map(() => true));
    assert.equal(h.done, 1);
  }));

test('entraînement du Technicien : laser et grille depuis le van, porte de service, pince, levier, grille calée', () =>
  withClock(() => {
    const { h, advance, at } = stage(2);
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
    assert.deepEqual(h.snapshot().tm, TUTO_STAGES[2].missions.map(() => true));
    assert.equal(h.done, 1);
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
    room.handle(p, { t: 'start' });
    const tick = (s: number) => {
      for (let i = 0; i < s * 20; i++) {
        now += 50;
        room.tick();
      }
    };
    let h = room.heist!;
    assert.equal(p.post, 'guard');
    assert.ok(h.operators.has(p.id) && h.players.size === 0, 'seul au van');
    assert.equal(h.info('operator').tuto, 0);
    tick(12);
    h.tutoDone.fill(true);
    tick(8);
    h = room.heist!;
    assert.equal(room.phase, 'heist');
    assert.equal(h.tuto, 1, 'au tour du Hacker');
    assert.equal(p.post, 'hacker');
    assert.ok(ws.msgs.some((m) => m.t === 'heist' && m.info.id === h.id && m.info.role === 'operator'));
    h.finish(false);
    tick(8);
    assert.notEqual(room.heist, h);
    assert.equal(room.heist!.tuto, 1, 'raté : on recommence le Hacker');
    // Dernier rôle : le Coureur entre seul, et sa réussite mène aux résultats.
    room.tutoStage = TUTO_STAGES.length - 1;
    room.heist!.finish(false);
    tick(8);
    h = room.heist!;
    assert.equal(p.post, 'runner');
    assert.ok(h.players.has(p.id) && h.operators.size === 0);
    assert.equal(h.crew, false, 'seul, le Coureur voit tout');
    h.finish(true);
    tick(8);
    assert.equal(room.phase, 'results');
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
