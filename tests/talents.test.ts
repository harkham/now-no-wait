// Talents : le registre (shared/talents.ts) et l'effet en jeu de chacun.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { BARATIN_COST, BARATIN_TIME, CAM_DESTROY, GUARD_FEEL, LASER_CUTS, TERMINAL_ACTIVE } from '../shared/constants';
import { presetLevel } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { ALL_LAYERS, POSTS, POWER_TIME, RUNNER, type Post } from '../shared/roles';
import { hasTalent, MAX_TALENT, TALENT_XP, TALENTS, talentsOf } from '../shared/talents';
import { guardSeeRate } from '../shared/world';
import { HeistInstance } from '../server/heist';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-talents-'));

let now = 1_700_000_000_000;
const realNow = Date.now;

function heist(lvl: number, post: 'runner' | 'tech' = 'runner') {
  const events: HeistEvent[] = [];
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level: presetLevel('labo'),
    levelName: 'Labo',
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post, lvl }],
    version: 0,
    send: (_ids: string[], m: S2C) => {
      if (m.t === 'hev') events.push(m.ev);
    },
    onEnd: () => {},
  });
  const run = h.players.get('run')!;
  const at = (target: string) => {
    const pt = h.targetPoint(target)!;
    run.x = pt.x;
    run.y = pt.y;
  };
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) {
      now += 50;
      h.tick();
    }
  };
  return { h, run, at, advance, events };
}

function withClock(fn: () => void) {
  Date.now = () => now;
  try {
    fn();
  } finally {
    Date.now = realNow;
  }
}

test('Pas feutré : un garde de dos ne vous sent plus d’aussi loin', () => {
  const block = new Uint8Array(32 * 20);
  const pose = { x: 10.5, y: 10.5, a: 0, moving: false }; // regarde vers la droite
  const d = (GUARD_FEEL + TALENTS.soft.v.feel) / 2;
  assert.ok(guardSeeRate(pose, 10.5 - d, 10.5, block) > 0, 'sans le talent : senti dans le dos');
  assert.equal(guardSeeRate(pose, 10.5 - d, 10.5, block, TALENTS.soft.v.feel), 0, 'avec le talent : pas senti');
  assert.ok(guardSeeRate(pose, 10.5 - TALENTS.soft.v.feel / 2, 10.5, block, TALENTS.soft.v.feel) > 0, 'de tout près, si');
});

test('Crochetage : une porte à badge s’ouvre sans badge au niveau 3', () =>
  withClock(() => {
    const low = heist(2);
    const door = low.h.world.lockdoors[0].id;
    low.advance(0.1);
    low.at(door);
    low.h.onAct('run', door);
    assert.equal(low.run.act, null, 'niveau 2 : refusé');
    assert.ok(low.events.some((e) => e.k === 'deny'));

    const { h, run, at, advance, events } = heist(3);
    advance(0.1);
    at(door);
    h.onAct('run', door);
    assert.equal(run.act?.target, door, 'crochetage en cours');
    advance(TALENTS.lockpick.v.time / 2);
    assert.ok(!h.dyn.unlocked[door], 'pas encore ouverte');
    advance(TALENTS.lockpick.v.time / 2 + 0.2);
    assert.equal(h.dyn.unlocked[door], true, 'porte ouverte');
    assert.ok(events.some((e) => e.k === 'unlock' && e.door === door));
  }));

test('Sprint et Fantôme : une fois par manche, au bon niveau', () =>
  withClock(() => {
    const low = heist(1);
    low.advance(0.1);
    low.h.onSkill('run', 'sprint');
    assert.deepEqual(low.run.sk, [0, 0], 'niveau 1 : pas de Sprint');

    const { h, run, advance, events } = heist(2);
    advance(0.1);
    h.onSkill('run', 'ghost');
    assert.equal(run.sk[1], 0, 'niveau 2 : pas de Fantôme');
    h.onSkill('run', 'sprint');
    const until = run.sk[0];
    assert.ok(Math.abs(until - h.t - TALENTS.sprint.v.time) < 0.01);
    assert.deepEqual(h.snapshot().p[0].sk, [until, 0], 'transmis aux clients');
    advance(TALENTS.sprint.v.time + 1);
    h.onSkill('run', 'sprint');
    assert.equal(run.sk[0], until, 'une seule fois par manche');
    assert.equal(events.filter((e) => e.k === 'skill').length, 1);

    const top = heist(3);
    top.advance(0.1);
    top.h.onSkill('run', 'ghost');
    assert.ok(Math.abs(top.run.sk[1] - top.h.t - TALENTS.ghost.v.time) < 0.01);
  }));

class FakeWS {
  readyState = 1;
  send() {}
  close() {}
}

test('salle : le Coureur entre avec son niveau, et le talent passe par la salle', () =>
  withClock(() => {
    const room = new Room('TLNT');
    const a = room.join('s-tal-a', 'Alice', 0, new FakeWS() as never) as SPlayer;
    a.progress.xp.runner = TALENT_XP[4];
    room.join('s-tal-b', 'Bob', 0, new FakeWS() as never);
    room.handle(a, { t: 'start' });
    now += 13_100;
    room.handle(a, { t: 'switch' }); // à deux, le Coureur part du van
    const hp = room.heist!.players.get(a.id)!;
    assert.equal(hp.info.lvl, 5);
    room.handle(a, { t: 'skill', skill: 'ghost' });
    assert.ok(hp.sk[1] > 0, 'Fantôme déclenché');
  }));

test('en équipe, les talents du Coureur restent au Coureur', () =>
  withClock(() => {
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level: presetLevel('labo'),
      levelName: 'Labo',
      startAt: now,
      duration: 240,
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 5 }],
      operators: [{ id: 'te', name: 'Te', look: 1, color: 0, post: 'tech', lvl: 5 }],
      features: { dial: false, field: true, console: false, chain: false },
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 100;
    h.onSwitch('te');
    h.onSkill('te', 'sprint');
    assert.equal(h.players.get('te')!.sk[0], 0, 'un Technicien niveau 5 n’a pas le Sprint');
    h.onSkill('run', 'sprint');
    assert.ok(h.players.get('run')!.sk[0] > 0, 'le Coureur, si');
  }));

test('en équipe, le Crochetage est réservé au Technicien', () =>
  withClock(() => {
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level: presetLevel('labo'),
      levelName: 'Labo',
      startAt: now,
      duration: 240,
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 5 }],
      operators: [{ id: 'te', name: 'Te', look: 1, color: 0, post: 'tech', lvl: 3 }],
      features: { dial: false, field: true, console: false, chain: false },
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 100;
    h.tick();
    const door = h.world.lockdoors[0].id;
    const run = h.players.get('run')!;
    const pt = h.targetPoint(door)!;
    run.x = pt.x;
    run.y = pt.y;
    h.onAct('run', door);
    assert.equal(run.act, null, 'un Coureur niveau 5 ne crochète pas');
    h.onSwitch('te');
    const te = h.players.get('te')!;
    te.x = pt.x;
    te.y = pt.y;
    h.onAct('te', door);
    assert.equal(te.act?.target, door, 'le Technicien niveau 3, si');
  }));

test('registre des talents : un talent par niveau et par poste, réservé à son poste', () => {
  const names = new Set<string>();
  for (const post of POSTS) {
    const levels = talentsOf(post).map(([, t]) => t.level);
    assert.equal(new Set(levels).size, levels.length, `${post} : deux talents au même niveau`);
    assert.ok(levels.every((l) => l >= 1 && l <= MAX_TALENT), `${post} : niveau hors de l’arbre`);
    for (const [, t] of talentsOf(post)) {
      assert.ok(!names.has(t.name), `nom en double : ${t.name}`);
      names.add(t.name);
      assert.ok(t.desc.length > 10, `${t.name} : effet décrit`);
    }
  }
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 2 }), true);
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 1 }), false, 'niveau trop bas');
  assert.equal(hasTalent('sprint', { post: 'tech', lvl: 5 }), false, 'en équipe, pas à un autre poste');
  assert.equal(hasTalent('sprint', { post: 'tech', lvl: 5 }, false), true, 'seul, on a ceux de son niveau');
  assert.equal(hasTalent('sprint', undefined), false);
});

/** Casse en équipe : un Coureur et des opérateurs au van, qui voient tout (pour viser leurs pouvoirs). */
function crew(ops: { id: string; post: Post; lvl: number }[], level = 'initiation') {
  const events: HeistEvent[] = [];
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level: presetLevel(level),
    levelName: level,
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 0 }],
    operators: ops.map((o, i) => ({ ...o, name: o.id, look: i, color: i + 1 })),
    layers: { run: RUNNER, ...Object.fromEntries(ops.map((o) => [o.id, ALL_LAYERS])) },
    features: { dial: false, field: true, console: false, chain: false },
    version: 0,
    send: (_ids: string[], m: S2C) => {
      if (m.t === 'hev') events.push(m.ev);
    },
    onEnd: () => {},
  });
  now += 100;
  h.tick();
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) {
      now += 50;
      h.tick();
    }
  };
  return { h, advance, events };
}

test('Diversion longue, Boucle vidéo, Dérivation : les pouvoirs du van durent plus longtemps', () =>
  withClock(() => {
    for (const [post, kind, id, bonus] of [
      ['guard', 'guard', 'divert', TALENTS.divert.v.bonus],
      ['hacker', 'camera', 'loop', TALENTS.loop.v.bonus],
      ['tech', 'laser', 'bypass', TALENTS.bypass.v.bonus],
    ] as const) {
      for (const lvl of [0, TALENTS[id].level]) {
        const { h } = crew([{ id: 'op', post, lvl }]);
        const target = h.level.objects.find((o) => o.kind === kind)!.id;
        h.onPower('op', target);
        const d = (h.powers[target] ?? 0) - h.t;
        assert.ok(Math.abs(d - POWER_TIME[kind] - (lvl ? bonus : 0)) < 0.01, `${id}, niveau ${lvl} : ${d} s`);
      }
    }
  }));

test('Sabotage et Pince de rechange : une destruction et une coupure de plus par casse', () =>
  withClock(() => {
    assert.equal(crew([{ id: 'hk', post: 'hacker', lvl: 1 }]).h.killsLeft(), CAM_DESTROY);
    assert.equal(crew([{ id: 'hk', post: 'hacker', lvl: 2 }]).h.killsLeft(), CAM_DESTROY + TALENTS.sabotage.v.extra);
    assert.equal(crew([{ id: 'te', post: 'tech', lvl: 1 }]).h.cutsLeft(), LASER_CUTS);
    assert.equal(crew([{ id: 'te', post: 'tech', lvl: 2 }]).h.cutsLeft(), LASER_CUTS + TALENTS.spare.v.extra);
    assert.equal(crew([{ id: 'hk', post: 'guard', lvl: 5 }]).h.killsLeft(), CAM_DESTROY, 'pas à un autre poste');
  }));

test('Transfert rapide, Accès distant et Panne de secteur : à la console', () =>
  withClock(() => {
    const plugged = (lvl: number) => {
      const c = crew([{ id: 'hk', post: 'hacker', lvl }]);
      c.h.onSwitch('hk');
      const p = c.h.players.get('hk')!;
      p.plug = c.h.world.consoles[0].id;
      return { ...c, p };
    };
    // Transfert rapide : l'alarme du coffre se coupe plus vite
    const slow = plugged(2);
    slow.p.job = { k: 'alarm', p: 0 };
    slow.advance(1);
    const fast = plugged(3);
    fast.p.job = { k: 'alarm', p: 0 };
    fast.advance(1);
    assert.ok(Math.abs(fast.p.job!.p / slow.p.job!.p - TALENTS.transfer.v.speed) < 0.05);
    // Accès distant : un terminal piraté depuis la console
    const term = slow.h.world.terminals[0].id;
    slow.h.onPower('hk', term);
    assert.ok(!((slow.h.terms[term] ?? 0) > slow.h.t), 'niveau 2 : non');
    const far = plugged(4);
    far.h.onPower('hk', term);
    assert.ok(Math.abs(far.h.terms[term] - far.h.t - TERMINAL_ACTIVE) < 0.01, 'niveau 4 : piraté');
    // Panne de secteur : toutes les caméras, une fois par casse
    const top = plugged(5);
    top.h.onConsole('hk', 'blackout');
    for (const c of top.h.world.cams) assert.ok(Math.abs(top.h.powers[c.o.id] - top.h.t - TALENTS.blackout.v.time) < 0.01);
    assert.equal(top.events.filter((e) => e.k === 'blackout').length, 1);
    top.advance(10);
    top.h.onConsole('hk', 'blackout');
    assert.equal(top.events.filter((e) => e.k === 'blackout').length, 1, 'une seule fois');
    far.h.onConsole('hk', 'blackout');
    assert.ok(!far.events.some((e) => e.k === 'blackout'), 'niveau 4 : non');
  }));

test('Court-circuit : tout le circuit du dispositif visé, une fois par casse', () =>
  withClock(() => {
    const { h, events } = crew([{ id: 'te', post: 'tech', lvl: 5 }]);
    const wired = h.level.objects.filter((o) => o.kind === 'gate' && o.channel === 0);
    assert.ok(wired.length >= 1);
    h.onShort('te', wired[0].id);
    for (const o of h.level.objects)
      if ((o.kind === 'laser' || o.kind === 'gate' || o.kind === 'camera') && o.channel === 0) assert.ok(Math.abs(h.powers[o.id] - h.t - TALENTS.short.v.time) < 0.01, o.id);
    assert.equal(events.filter((e) => e.k === 'short').length, 1);
    const laser = h.level.objects.find((o) => o.kind === 'laser')!.id;
    h.onShort('te', laser);
    assert.equal(events.filter((e) => e.k === 'short').length, 1, 'une seule fois');
    const low = crew([{ id: 'te', post: 'tech', lvl: 4 }]);
    low.h.onShort('te', wired[0].id);
    assert.ok(!low.events.some((e) => e.k === 'short'), 'niveau 4 : non');
  }));

test('Somnifère : le garde dort sur place, ne voit plus rien, puis se réveille', () =>
  withClock(() => {
    const { h, advance, events } = crew([{ id: 'gu', post: 'guard', lvl: 5 }]);
    const g = h.world.guards[0];
    h.onSleep('gu', g.o.id);
    assert.equal(events.filter((e) => e.k === 'sleep').length, 1);
    const p0 = h.world.guardPose(g, h.t, h.dyn);
    advance(3);
    const p1 = h.world.guardPose(g, h.t, h.dyn);
    assert.ok(Math.hypot(p1.x - p0.x, p1.y - p0.y) < 0.01, 'il ne bouge plus');
    const run = h.players.get('run')!;
    run.immuneUntil = 0;
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 0, 'il ne voit plus rien : pas d’arrestation');
    assert.equal(h.snapshot().zz?.[g.o.id], h.dyn.sleep[g.o.id], 'transmis aux clients');
    h.onSleep('gu', h.world.guards[1].o.id);
    assert.equal(events.filter((e) => e.k === 'sleep').length, 1, 'une seule fois');
    advance(TALENTS.sleep.v.time);
    assert.ok((h.dyn.sleep[g.o.id] ?? 0) <= h.t, 'réveillé');
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 1, 'réveillé, il voit de nouveau');
  }));

test('Bagou : le baratin est plus court et coûte moins de crédibilité', () =>
  withClock(() => {
    for (const lvl of [1, TALENTS.gab.level]) {
      const { h } = crew([{ id: 'gu', post: 'guard', lvl }]);
      h.onSwitch('gu');
      const p = h.players.get('gu')!;
      const g = h.world.guards[0];
      const pose = h.world.guardPose(g, h.t, h.dyn);
      p.x = pose.x + Math.cos(pose.a) * 0.8;
      p.y = pose.y + Math.sin(pose.a) * 0.8;
      const dg = p.dg;
      h.onAct('gu', g.o.id);
      const stop = h.dyn.stops[g.o.id]?.at(-1);
      assert.ok(stop, `niveau ${lvl} : baratin lancé`);
      const gab = lvl >= TALENTS.gab.level;
      assert.ok(Math.abs(stop![1] - stop![0] - BARATIN_TIME * (gab ? TALENTS.gab.v.time : 1)) < 0.01);
      assert.ok(Math.abs(dg - p.dg - (gab ? TALENTS.gab.v.cost : BARATIN_COST)) < 0.001);
    }
  }));
