// Entraînement : un rôle après l'autre, seul ; chaque rôle d'opérateur se joue jusqu'au bout sur son petit plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ALARM_CUT, BARATIN_TIME, BX0, BY0, CONSOLE_COOLDOWN, CUT_TIME, NEUTRALIZE_TIME, TERMINAL_HACK } from '../shared/constants';
import { levelFeatures, presetLevel, PRESET_SPECS, TUTO_LEVELS } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { ALL_LAYERS, LAYER, postLayers, RUNNER } from '../shared/roles';
import { TALENT_XP } from '../shared/talents';
import { TUTO_STAGES } from '../shared/tutorial';
import { guardSeeRate } from '../shared/world';
import { HeistInstance } from '../server/heist';
import { pickService } from './lockpick';
import { SCENE_RESPAWN } from '../server/scene';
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

test('entraînement : les quatre rôles dans l’ordre, puis tous à la fois ; chacun sur un plan existant, avec ses fiches', () => {
  assert.deepEqual(
    TUTO_STAGES.map((st) => st.post),
    ['tech', 'guard', 'hacker', 'runner', 'tech'],
  );
  assert.deepEqual(
    TUTO_STAGES.map((st) => !!st.swap),
    [false, false, false, false, true],
    'on change de poste seulement au dernier rôle',
  );
  for (const st of TUTO_STAGES) {
    assert.ok(PRESET_SPECS[st.level], st.level);
    assert.ok(st.missions.length > 0);
  }
  assert.deepEqual([...TUTO_LEVELS].sort(), TUTO_STAGES.map((st) => st.level).sort(), 'les plans de l’entraînement (TUTO_LEVELS) sont ceux des rôles');
  // Les consignes tiennent dans leur encart pendant le casse.
  for (const [k, spec] of Object.entries(PRESET_SPECS)) for (const hint of spec.hints ?? []) assert.ok(hint[4].length <= 240, `${k} : consigne de ${hint[4].length} caractères (240 au plus) : ${hint[4].slice(0, 40)}…`);
});

test('entraînement de l’Assassin en scène : Lulu passe le garde retourné, la clé, la sentinelle assommée puis neutralisée, le corps caché', () =>
  withClock(() => {
    const { h, advance, at, facing, outside, events } = stage(GUARD);
    const npc = h.players.get('npc:lulu')!;
    const [keyGuard, sentinel, door] = h.world.guards.map((g) => g.o.id);
    const ch = () => h.snapshot().sc?.ch;
    const until = (cond: () => boolean, max = 60) => {
      for (let i = 0; i < max * 10 && !cond(); i++) advance(0.1);
      assert.ok(cond(), 'condition jamais remplie');
    };
    // Le guet : Lulu attend dehors tant que le garde de l'entrée regarde la porte.
    until(() => ch() === 0);
    advance(10);
    assert.ok(npc.y > BY0 + 15, 'Lulu attend dehors');
    h.onPower('me', door);
    // La clé : baratin du garde de gauche ; Lulu ramasse la clé.
    until(() => ch() === 1);
    h.onSwitch('me');
    assert.ok(h.players.get('me')!.dg > 0, 'déguisé');
    facing(keyGuard, 1);
    h.onAct('me', keyGuard);
    advance(BARATIN_TIME + 0.3);
    // La clé tombe devant le garde : Lulu attend qu'on le retourne depuis le van.
    assert.ok(h.items.some((i) => i.k === 'vaultkey'), 'la clé est par terre');
    advance(10);
    assert.ok(h.todo.has('key'), 'Lulu ne la ramasse pas sous son nez');
    outside();
    h.onSwitch('me');
    until(() => (h.snapshot().cd.me ?? 0) <= h.t);
    h.onPower('me', keyGuard);
    until(() => !h.todo.has('key'));
    assert.ok(h.powers[keyGuard] > h.t, 'Lulu l’a prise pendant qu’il avait le dos tourné');
    assert.ok(!h.items.some((i) => i.k === 'vaultkey'), 'Lulu a pris la clé');
    h.onSwitch('me');
    // La sentinelle : assommée puis neutralisée.
    until(() => ch() === 2);
    facing(sentinel, -0.9);
    h.onAct('me', sentinel);
    assert.ok(h.dyn.ko[sentinel], 'assommée');
    advance(0.5);
    h.onAct('me', 'kill:' + sentinel);
    advance(NEUTRALIZE_TIME + 0.2);
    assert.equal(h.neutralized, 1);
    // Le corps : dans le recoin.
    until(() => ch() === 3);
    at('body:' + sentinel);
    h.onAct('me', 'body:' + sentinel);
    const p = h.players.get('me')!;
    [p.x, p.y] = [BX0 + 25.5, BY0 + 13.5];
    h.onDrop('me');
    assert.equal(h.bodyFound, false, 'personne ne voit le corps');
    // Le retour : au van ; Lulu ouvre le coffre et prend le diamant.
    until(() => ch() === 4);
    outside();
    h.onSwitch('me');
    assert.ok(h.operators.has('me'));
    until(() => h.snapshot().sc!.goal.includes('garde de l’entrée'));
    assert.equal(npc.carry, 'diamond');
    // La sortie : le garde de l'entrée, encore, une fois le pouvoir rechargé.
    until(() => (h.snapshot().cd.me ?? 0) <= h.t);
    h.onPower('me', door);
    until(() => h.done !== 0);
    assert.equal(h.done, 1);
    assert.equal(h.bodyFound, false);
    assert.ok(events.some((e) => e.k === 'say'));
  }));

test('entraînement du Hacker en scène : console, alarme, caméra coupée puis détruite, terminal, Lulu sort par la grille', () =>
  withClock(() => {
    const { h, advance, at, events } = stage(HACKER);
    const npc = h.players.get('npc:lulu')!;
    const cam = h.world.cams[0].o.id;
    const ch = () => h.snapshot().sc?.ch;
    const until = (cond: () => boolean, max = 60) => {
      for (let i = 0; i < max * 10 && !cond(); i++) advance(0.1);
      assert.ok(cond(), 'condition jamais remplie');
    };
    // Le local technique : pas de caméra depuis le van.
    until(() => ch() === 0);
    h.onPower('me', cam);
    assert.equal(h.powers[cam], undefined, 'réseau vidéo isolé : pas depuis le van');
    h.onSwitch('me');
    const con = h.world.consoles[0].id;
    at(con);
    h.onAct('me', con);
    // L'alarme du coffre.
    until(() => ch() === 1);
    h.onConsole('me', 'alarm');
    advance(ALARM_CUT + 0.3);
    // La caméra : coupée, Lulu file dans l'angle mort.
    until(() => ch() === 2);
    until(() => !npc.m);
    h.onPower('me', cam);
    assert.ok(h.powers[cam], 'caméra coupée depuis la console');
    // Pour de bon.
    until(() => ch() === 3);
    advance(CONSOLE_COOLDOWN + 0.1);
    h.onDestroy('me', cam);
    // Le terminal : la grille s'ouvre, Lulu va au coffre.
    until(() => ch() === 4);
    const term = h.world.terminals[0].id;
    at(term);
    h.onPos('me', h.players.get('me')!.x, h.players.get('me')!.y, 0, 0, 0);
    h.onAct('me', term);
    advance(TERMINAL_HACK / 2 + 0.3);
    until(() => ch() === 5);
    assert.equal(npc.carry, 'diamond');
    // La sortie : la grille s'est refermée, on repirate le terminal.
    until(() => (h.terms[term] ?? 0) <= h.t && !npc.m);
    h.onAct('me', term);
    advance(TERMINAL_HACK / 2 + 0.3);
    until(() => h.done !== 0);
    assert.equal(h.done, 1);
    assert.ok(events.some((e) => e.k === 'say'));
  }));

test('entraînement du Technicien en scène : Lulu attend la porte, les lasers, la grille, puis le cadran guidé depuis le van', () =>
  withClock(() => {
    const { h, advance, at, outside, events } = stage(TECH);
    const npc = h.players.get('npc:lulu')!;
    const hall = h.world.lasers.find((l) => l.y1 > BY0 + 8)!.o.id;
    const front = h.world.lasers.find((l) => l.y1 < BY0 + 8)!.o.id;
    const ch = () => h.snapshot().sc?.ch;
    /** Avancer jusqu'à la condition (au plus `max` secondes). */
    const until = (cond: () => boolean, max = 60) => {
      for (let i = 0; i < max * 10 && !cond(); i++) advance(0.1);
      assert.ok(cond(), 'condition jamais remplie');
    };
    assert.ok(npc, 'Lulu est de la partie');
    // La porte : Lulu attend devant.
    until(() => ch() === 0);
    advance(10);
    assert.equal(h.dyn.sealed, true);
    assert.ok(npc.y > BY0 + 15, 'Lulu attend dehors');
    h.onSwitch('me');
    at('@service');
    pickService(h, 'me', advance);
    // Le laser du hall : Lulu s'arrête devant ; coupé à la pince, elle passe.
    until(() => ch() === 1);
    until(() => !npc.m);
    assert.ok(npc.y > BY0 + 12, 'Lulu attend avant le laser');
    at(hall);
    h.onAct('me', hall);
    advance(CUT_TIME + 0.3);
    // La grille : pas de levier, retour au van et clic.
    assert.equal(h.world.levers.length, 0, 'la grille ne s’ouvre que depuis le van');
    until(() => ch() === 2);
    until(() => !npc.m);
    outside();
    h.onSwitch('me');
    assert.ok(h.operators.has('me'));
    h.onPower('me', h.world.gates[0].id);
    // Le laser du coffre : plus de pince, clic depuis le van une fois le pouvoir rechargé.
    until(() => ch() === 3);
    until(() => !npc.m && (h.snapshot().cd.me ?? 0) <= h.t);
    h.onPower('me', front);
    // Le cadran : stop, un cran à la fois, valide ; un mauvais nombre ne déclenche rien.
    until(() => h.snapshot().sc?.dial === 'sweep');
    // (sur un mauvais nombre : le hasard peut placer le cadran pile sur le bon)
    if (h.dialV === h.combo![0]) h.onCall('me', 'stop'), h.onCall('me', 'right');
    h.onCall('me', 'ok');
    assert.equal(h.cracked, 0);
    assert.ok(!events.some((e) => e.k === 'crack' && !e.ok), 'pas d’alarme en scène');
    while (h.cracked < 3) {
      until(() => h.snapshot().sc?.dial === 'sweep');
      h.onCall('me', 'stop');
      const target = h.combo![h.cracked];
      while (h.dialV !== target) h.onCall('me', h.dialV > target ? 'left' : 'right');
      h.onCall('me', 'ok');
    }
    assert.ok(h.dyn.vaultOpen);
    assert.equal(h.escapeUntil, 0, 'pas de police en scène');
    // La sortie : Lulu porte le diamant et attend qu'on recoupe le laser du coffre.
    until(() => ch() === 5);
    assert.equal(npc.carry, 'diamond');
    until(() => Math.abs(npc.x - (BX0 + 7.5)) < 0.01 && !npc.m && (h.snapshot().cd.me ?? 0) <= h.t);
    h.onPower('me', front);
    // Puis la grille, refermée derrière elle : un clic de plus, une fois le pouvoir rechargé.
    until(() => Math.abs(npc.y - (BY0 + 6.4)) < 0.01 && !npc.m && (h.snapshot().cd.me ?? 0) <= h.t);
    h.onPower('me', h.world.gates[0].id);
    until(() => h.done !== 0);
    assert.equal(h.done, 1);
    assert.ok(events.some((e) => e.k === 'say'));
  }));

test('entraînement du Coureur en scène : Lulu au van coupe la caméra et le laser invisibles, sifflet, cadran guidé', () =>
  withClock(() => {
    const n = TUTO_STAGES.findIndex((st) => st.post === 'runner');
    const level = presetLevel(TUTO_STAGES[n].level);
    const events: HeistEvent[] = [];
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
    const until = (cond: () => boolean, max = 60) => {
      for (let i = 0; i < max * 10 && !cond(); i++) advance(0.1);
      assert.ok(cond(), 'condition jamais remplie');
    };
    const p = h.players.get('me')!;
    const act = (target: string) => {
      const pt = h.targetPoint(target, p)!;
      p.x = pt.x;
      p.y = pt.y;
      h.onAct('me', target);
    };
    const cell = (x: number, y: number): [number, number] => [BX0 + x + 0.5, BY0 + y + 0.5];
    const out = () => {
      [p.x, p.y] = h.world.entry.spawns[0];
      h.onPos('me', p.x, p.y, 0, 0, 0);
    };
    const ch = () => h.snapshot().sc?.ch;
    advance(0.1);
    assert.ok(h.operators.has('npc:lulu'), 'Lulu est au van');
    assert.equal(h.layers.me, RUNNER, 'ni caméras ni lasers pour le Coureur');
    assert.equal(h.layers['npc:lulu'], ALL_LAYERS, 'Lulu voit toute la sécurité');
    const cam = h.world.cams[0].o.id;
    const laser = h.world.lasers[0].o.id;
    // Le tableau : à la porte de la salle, Lulu coupe la caméra.
    until(() => ch() === 0);
    [p.x, p.y] = cell(4, 12);
    until(() => (h.powers[cam] ?? 0) > h.t);
    act(h.items.find((i) => i.k === 'valuable')!.id);
    out();
    assert.ok(h.items.find((i) => i.k === 'valuable')!.sec, 'tableau au van');
    // La sentinelle : sifflée depuis le couloir du bas, hors de sa vue.
    until(() => ch() === 2);
    const g = h.world.guards[0];
    const post = h.world.guardPose(g, h.t, h.dyn);
    const seen = (x: number, y: number) => guardSeeRate(h.world.guardPose(g, h.t, h.dyn), x, y, h.world.block) > 0;
    [p.x, p.y] = cell(15, 9);
    assert.equal(seen(p.x, p.y), false, 'la sentinelle ne voit pas le couloir du bas');
    h.onWhistle('me');
    assert.ok(h.dyn.lures[g.o.id]?.length, 'la sentinelle vient voir');
    advance(4);
    for (let x = 10; x <= 21; x++) assert.equal(seen(...cell(x, 7)), false, `couloir du haut caché (${x})`);
    const away = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(away.x - post.x, away.y - post.y) > 3, 'poste libre');
    // Le couloir du haut : Lulu coupe le laser devant le Coureur.
    until(() => ch() === 3);
    [p.x, p.y] = cell(13, 7);
    until(() => (h.powers[laser] ?? 0) > h.t);
    assert.ok(events.some((e) => e.k === 'say' && e.text.startsWith('Stop')), 'Lulu a dit stop');
    [p.x, p.y] = cell(21, 4);
    // Le cadran : un mauvais nombre, pas d'alarme ; Lulu guide.
    until(() => ch() === 4);
    act('vault');
    h.onDial('me', (h.combo![0] + 50) % 100);
    h.onCrack('me');
    assert.equal(h.cracked, 0);
    assert.equal(h.dyn.alarms.length, 0, 'pas d’alarme en scène');
    for (const v of h.combo!) {
      h.onDial('me', v);
      advance(0.1);
      h.onCrack('me');
    }
    assert.ok(h.dyn.vaultOpen, 'coffre ouvert');
    assert.ok(events.some((e) => e.k === 'say' && e.text.includes('Valide')), 'Lulu a dit « valide »');
    act('diamond');
    // La fuite : la sentinelle est revenue ; on sort par la grille de gauche, au levier, loin d'elle.
    advance(15);
    const back = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(back.x - post.x, back.y - post.y) < 0.5, 'la sentinelle est revenue à son poste');
    act(h.world.levers[0].o.id);
    advance(0.1);
    const gate = h.world.gates[0];
    assert.ok(h.world.gateOpen(gate, h.dyn), 'grille de gauche ouverte');
    for (const [x, y] of [cell(10, 5), cell(10, 7), cell(10, 9)]) assert.equal(seen(x, y), false, 'la sentinelle ne voit pas la sortie');
    out();
    advance(0.2);
    assert.equal(h.done, 1, 'diamant au van : rôle réussi');
  }));

test('dernier rôle en scène : seul au van, Hacker pour la caméra, Technicien pour le laser et le cadran', () =>
  withClock(() => {
    const DUO = TUTO_STAGES.length - 1;
    const st = TUTO_STAGES[DUO];
    const level = presetLevel(st.level);
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level,
      levelName: st.level,
      startAt: now,
      duration: 900,
      players: [],
      operators: [{ id: 'me', name: 'me', look: 0, color: 0, post: 'tech' }],
      layers: postLayers([{ id: 'me', post: 'tech' }]),
      features: levelFeatures(`preset:${st.level}`, level),
      tuto: DUO,
      swap: true,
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
    const until = (cond: () => boolean, max = 60) => {
      for (let i = 0; i < max * 10 && !cond(); i++) advance(0.1);
      assert.ok(cond(), 'condition jamais remplie');
    };
    const ch = () => h.snapshot().sc?.ch;
    const cam = h.world.cams[0].o.id;
    const laser = h.world.lasers[0].o.id;
    const ready = () => (h.operators.get('me')!.cd ?? 0) <= h.t;
    advance(0.1);
    assert.equal(h.layers.me, LAYER.LASERS, 'en Technicien : les lasers seulement');
    // La caméra : il faut passer Hacker.
    until(() => ch() === 0);
    h.onPower('me', cam);
    assert.equal(h.powers[cam], undefined, 'en Technicien, pas de pouvoir sur la caméra');
    h.onPost('me', 'hacker', 0);
    assert.equal(h.layers.me, LAYER.CAMERAS);
    h.onPower('me', cam);
    assert.ok(h.powers[cam], 'caméra coupée en Hacker');
    // Le laser : repasser Technicien, après la recharge commune.
    until(() => ch() === 1);
    h.onPost('me', 'tech', 0);
    until(ready);
    h.onPower('me', laser);
    // Le cadran : Technicien au van, on guide Lulu.
    until(() => h.snapshot().sc?.dial === 'sweep');
    while (h.cracked < 3) {
      until(() => h.snapshot().sc?.dial === 'sweep');
      h.onCall('me', 'stop');
      const target = h.combo![h.cracked];
      while (h.dialV !== target) h.onCall('me', h.dialV > target ? 'left' : 'right');
      h.onCall('me', 'ok');
    }
    assert.ok(h.dyn.vaultOpen);
    // La sortie : le laser (Technicien), puis la caméra (Hacker).
    until(() => ch() === 3);
    until(() => ready() && h.snapshot().sc!.goal.includes('laser'));
    h.onPower('me', laser);
    until(() => h.snapshot().sc!.goal.includes('caméra'));
    h.onPost('me', 'hacker', 0);
    until(ready);
    h.onPower('me', cam);
    until(() => h.done !== 0);
    assert.equal(h.done, 1);
  }));

test('entraînement en scène : un corps vu ne fait pas rater, il retourne où il est tombé ; arrêté, on repart vite du point de reprise', () =>
  withClock(() => {
    const { h, advance, facing } = stage(GUARD);
    const [, sentinel, door] = h.world.guards.map((g) => g.o.id);
    h.onSwitch('me');
    facing(sentinel, -0.9);
    h.onAct('me', sentinel);
    const body = h.items.find((i) => i.id === 'body:' + sentinel)!;
    const home = [body.x, body.y];
    // Le corps, porté sous les yeux du garde de l'entrée.
    const p = h.players.get('me')!;
    [p.x, p.y] = [body.x, body.y];
    h.onAct('me', body.id);
    facing(door, 2);
    advance(1);
    assert.equal(h.done, 0, 'pas d’échec à l’entraînement');
    assert.equal(h.bodyFound, false);
    assert.equal(p.carry, null, 'le corps est lâché');
    assert.deepEqual([body.x, body.y], home, 'il est retourné là où le garde est tombé');
    // Arrêté : on repart vite, du point de reprise du chapitre.
    const cp = h.scene!.checkpoint;
    p.dg = -1;
    advance(1);
    h.onCaught('me', door);
    assert.equal(p.st, 1);
    advance(SCENE_RESPAWN + 0.2);
    assert.equal(p.st, 0, 'reparti');
    if (cp) assert.deepEqual([p.x, p.y], cp, 'au point de reprise');
  }));

test('entraînement en scène : aucune mission imposée, tout est permis', () =>
  withClock(() => {
    const tech = stage(TECH);
    const gate = tech.h.world.gates[0].id;
    tech.h.onPower('me', gate);
    assert.ok(tech.h.powers[gate], 'grille ouverte dès le départ');
    assert.equal(tech.events.filter((e) => e.k === 'deny').length, 0);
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
    p.progress.xp.tech = TALENT_XP[2];
    room.handle(p, { t: 'start' });
    const tick = (s: number) => {
      for (let i = 0; i < s * 20; i++) {
        now += 50;
        room.tick();
      }
    };
    let h = room.heist!;
    assert.equal(p.post, 'tech', 'le Technicien d’abord : c’est lui qui ouvre la porte');
    assert.ok(h.operators.has(p.id) && [...h.players.keys()].every((id) => id.startsWith('npc:')), 'seul au van (avec ses complices joués par le serveur)');
    assert.equal(h.info('operator').tuto, 0);
    assert.equal(h.info('operator').board, undefined, 'pas de tableau à l’entraînement');
    assert.equal(h.info('operator').torch, undefined, 'ni de lampe torche');
    assert.equal(h.operators.get(p.id)!.info.lvl, 0, 'règles de base : pas de talents (Crochetage…)');
    tick(12);
    h.finish(true);
    tick(20);
    assert.equal(room.heist, h, 'rôle maîtrisé : on attend « J’ai compris »');
    room.handle(p, { t: 'next' });
    h = room.heist!;
    assert.equal(room.phase, 'heist');
    assert.equal(h.tuto, 1, 'au tour de l’Assassin');
    assert.equal(p.post, 'guard');
    assert.ok(ws.msgs.some((m) => m.t === 'heist' && m.info.id === h.id && m.info.role === 'operator'));
    h.finish(false);
    tick(8);
    assert.notEqual(room.heist, h);
    assert.equal(room.heist!.tuto, 1, 'raté : on recommence l’Assassin');
    // Le Coureur entre, Lulu est au van ; ensuite, le dernier rôle.
    room.tutoStage = TUTO_STAGES.findIndex((st) => st.post === 'runner');
    room.heist!.finish(false);
    tick(8);
    h = room.heist!;
    assert.equal(p.post, 'runner');
    assert.ok(h.players.has(p.id) && [...h.operators.keys()].every((id) => id.startsWith('npc:')), 'le Coureur entre, Lulu est au van');
    assert.equal(h.layers[p.id], RUNNER, 'le Coureur a sa vue du vrai casse : ni caméras ni lasers');
    h.finish(true);
    tick(8);
    room.handle(p, { t: 'next' });
    h = room.heist!;
    assert.equal(h.tuto, TUTO_STAGES.length - 1, 'le dernier rôle : tous les postes à la fois');
    assert.ok(h.swap && h.operators.has(p.id), 'seul au van, on change de poste');
    // Sa réussite mène aux résultats.
    h.finish(true);
    tick(8);
    assert.equal(room.heist, h, 'entraînement terminé : on attend « J’ai compris »');
    const money = p.progress.money;
    const wins = p.progress.wins;
    const xp = { ...p.progress.xp };
    room.handle(p, { t: 'next' });
    assert.equal(room.phase, 'results');
    assert.equal(p.progress.money, money, 'l’entraînement ne rapporte rien');
    assert.equal(p.progress.wins, wins);
    assert.deepEqual(p.progress.xp, xp, 'ni XP');
    assert.equal(room.history[0].xp, undefined);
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

test('entraînement, mode développeur : aller directement à un rôle (sinon, rien)', () =>
  withClock(() => {
    const solo = new Room('SOLO', 'game', true);
    const p = solo.join('s', 'Solo', 0, new FakeWS() as never) as SPlayer;
    solo.handle(p, { t: 'start' });
    const h = solo.heist!;
    solo.handle(p, { t: 'tstage', stage: HACKER });
    assert.equal(solo.heist, h, 'hors mode développeur : ignoré');
    const dev = new Room('DEVT', 'game', true);
    const d = dev.join('s2', 'Dev', 0, new FakeWS() as never, true) as SPlayer;
    dev.handle(d, { t: 'start' });
    dev.handle(d, { t: 'tstage', stage: HACKER });
    assert.equal(dev.heist!.tuto, HACKER, 'au rôle demandé');
    assert.equal(d.post, 'hacker');
    dev.handle(d, { t: 'tstage', stage: 99 });
    assert.equal(dev.heist!.tuto, HACKER, 'rôle inconnu : ignoré');
  }));
