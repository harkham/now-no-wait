// Talents du Coureur : Pas feutré, Sprint, Fantôme ; Crochetage du Technicien.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { GUARD_FEEL } from '../shared/constants';
import { presetLevel } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { GHOST_TIME, LOCKPICK_TIME, SOFT_FEEL, SPRINT_TIME, TALENT_XP } from '../shared/talents';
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
  const d = (GUARD_FEEL + SOFT_FEEL) / 2;
  assert.ok(guardSeeRate(pose, 10.5 - d, 10.5, block) > 0, 'sans le talent : senti dans le dos');
  assert.equal(guardSeeRate(pose, 10.5 - d, 10.5, block, SOFT_FEEL), 0, 'avec le talent : pas senti');
  assert.ok(guardSeeRate(pose, 10.5 - SOFT_FEEL / 2, 10.5, block, SOFT_FEEL) > 0, 'de tout près, si');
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
    advance(LOCKPICK_TIME / 2);
    assert.ok(!h.dyn.unlocked[door], 'pas encore ouverte');
    advance(LOCKPICK_TIME / 2 + 0.2);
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
    assert.ok(Math.abs(until - h.t - SPRINT_TIME) < 0.01);
    assert.deepEqual(h.snapshot().p[0].sk, [until, 0], 'transmis aux clients');
    advance(SPRINT_TIME + 1);
    h.onSkill('run', 'sprint');
    assert.equal(run.sk[0], until, 'une seule fois par manche');
    assert.equal(events.filter((e) => e.k === 'skill').length, 1);

    const top = heist(3);
    top.advance(0.1);
    top.h.onSkill('run', 'ghost');
    assert.ok(Math.abs(top.run.sk[1] - top.h.t - GHOST_TIME) < 0.01);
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
