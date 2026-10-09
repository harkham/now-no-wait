// Talents : le registre (shared/talents.ts) et l'effet en jeu de chacun.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { GUARD_FEEL, RESTRICTED_RANGE, TILE } from '../shared/constants';
import { idx } from '../shared/level';
import { presetLevel } from '../shared/presets';
import type { HeistEvent, S2C } from '../shared/protocol';
import { ALL_LAYERS, POSTS, POWER_TIME, RUNNER, type Post } from '../shared/roles';
import { canCarry, defaultGadget, gadgetsOf, hasTalent, MAX_TALENT, TALENT_XP, TALENTS, talentsOf, type TalentId } from '../shared/talents';
import { guardSeeRate } from '../shared/world';
import { HeistInstance } from '../server/heist';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-talents-'));

let now = 1_700_000_000_000;
const realNow = Date.now;

function heist(lvl: number, post: 'runner' | 'tech' = 'runner', gadget: TalentId | undefined = defaultGadget(post, lvl)) {
  const events: HeistEvent[] = [];
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level: presetLevel('labo'),
    levelName: 'Labo',
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post, lvl, gadget }],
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

test('Sprint, Fantôme et Passe-muraille : une fois par manche, au bon niveau (seul, tous les gadgets de son niveau)', () =>
  withClock(() => {
    const low = heist(1);
    low.advance(0.1);
    low.h.onSkill('run', 'sprint');
    assert.deepEqual(low.run.sk, [0, 0, 0], 'niveau 1 : pas de Sprint');

    const { h, run, advance, events } = heist(2);
    advance(0.1);
    h.onSkill('run', 'ghost');
    assert.equal(run.sk[1], 0, 'niveau 2 : pas de Fantôme');
    h.onSkill('run', 'sprint');
    const until = run.sk[0];
    assert.ok(Math.abs(until - h.t - TALENTS.sprint.v.time) < 0.01);
    assert.deepEqual(h.snapshot().p[0].sk, [until, 0, 0], 'transmis aux clients');
    advance(TALENTS.sprint.v.time + 1);
    h.onSkill('run', 'sprint');
    assert.equal(run.sk[0], until, 'une seule fois par manche');
    assert.equal(events.filter((e) => e.k === 'skill').length, 1);

    const top = heist(TALENTS.ghost.level);
    top.advance(0.1);
    top.h.onSkill('run', 'ghost');
    assert.ok(Math.abs(top.run.sk[1] - top.h.t - TALENTS.ghost.v.time) < 0.01);
    top.h.onSkill('run', 'crawl');
    assert.ok(Math.abs(top.run.sk[2] - top.h.t - TALENTS.crawl.v.time) < 0.01, 'Passe-muraille');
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
    assert.equal(hp.info.gadget, 'ghost', 'faute de choix, le plus haut gadget débloqué');
    room.handle(a, { t: 'skill', skill: 'ghost' });
    assert.ok(hp.sk[1] > 0, 'Fantôme déclenché');
    room.handle(a, { t: 'skill', skill: 'sprint' });
    assert.equal(hp.sk[0], 0, 'le Sprint n’a pas été emporté : un seul gadget par casse');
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
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 5, gadget: 'sprint' }],
      operators: [{ id: 'te', name: 'Te', look: 1, color: 0, post: 'tech', lvl: 5, gadget: 'short' }],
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
      players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 5, gadget: 'ghost' }],
      operators: [{ id: 'te', name: 'Te', look: 1, color: 0, post: 'tech', lvl: 3, gadget: 'lockpick' }],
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
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 2, gadget: 'sprint' }), true);
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 1, gadget: 'sprint' }), false, 'niveau trop bas');
  assert.equal(hasTalent('sprint', { post: 'tech', lvl: 5, gadget: 'sprint' }), false, 'en équipe, pas à un autre poste');
  assert.equal(hasTalent('sprint', { post: 'tech', lvl: 5 }, false), true, 'seul, on a ceux de son niveau');
  assert.equal(hasTalent('sprint', undefined), false);
  // Gadgets : en équipe, seulement celui qu'on a emporté ; seul, tous ceux de son niveau.
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 5, gadget: 'ghost' }), false, 'gadget non emporté');
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 5, gadget: 'sprint' }), true);
  assert.equal(hasTalent('soft', { post: 'runner', lvl: 5, gadget: 'ghost' }), true, 'un savoir-faire sert toujours');
  assert.equal(hasTalent('sprint', { post: 'runner', lvl: 5, gadget: 'ghost' }, false), true, 'seul : tous');
  for (const post of POSTS) assert.ok(gadgetsOf(post).length >= 2, `${post} : au moins deux gadgets`);
  assert.equal(defaultGadget('runner', 1), undefined);
  assert.equal(defaultGadget('runner', 3), 'glass');
  assert.equal(canCarry('drill', 'tech', 2), true);
  assert.equal(canCarry('drill', 'tech', 1), false, 'niveau trop bas');
  assert.equal(canCarry('drill', 'runner', 5), false, 'pas son poste');
  assert.equal(canCarry('soft', 'runner', 5), false, 'pas un gadget');
});

/** Casse en équipe : un Coureur et des opérateurs au van, qui voient tout (pour viser leurs pouvoirs). */
function crew(ops: { id: string; post: Post; lvl: number; gadget?: TalentId }[], level = 'initiation') {
  const events: HeistEvent[] = [];
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level: presetLevel(level),
    levelName: level,
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 0 }],
    operators: ops.map((o, i) => ({ ...o, gadget: o.gadget ?? defaultGadget(o.post, o.lvl), name: o.id, look: i, color: i + 1 })),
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

test('Transfert rapide et Panne de secteur : à la console', () =>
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
    const far = plugged(4);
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

test('Faux appel radio : le garde le plus proche du point cliqué va le fouiller, une fois par casse', () =>
  withClock(() => {
    const { h, advance, events } = crew([{ id: 'gu', post: 'guard', lvl: TALENTS.dispatch.level }]);
    const g = h.world.guards[0];
    const q = h.world.guardPose(g, h.t, h.dyn);
    // Une case praticable à deux pas du garde
    const target = { x: q.x + 2, y: q.y };
    h.onDispatch('gu', target.x, target.y);
    const ev = events.find((e) => e.k === 'dispatch');
    assert.ok(ev && ev.k === 'dispatch' && ev.guard, 'un garde est envoyé');
    assert.ok(h.dyn.lures[ev!.k === 'dispatch' ? ev.guard! : ''], 'détour en cours');
    advance(TALENTS.dispatch.v.wait + 1);
    h.onDispatch('gu', q.x, q.y);
    assert.equal(events.filter((e) => e.k === 'dispatch').length, 1, 'une seule fois');
    const low = crew([{ id: 'gu', post: 'guard', lvl: TALENTS.dispatch.level - 1 }]);
    low.h.onDispatch('gu', target.x, target.y);
    assert.ok(!low.events.some((e) => e.k === 'dispatch'), 'niveau trop bas : non');
  }));

test('Prise pirate : une caméra coupée depuis le van malgré la console, une fois par casse', () =>
  withClock(() => {
    const mk = (lvl: number) => {
      const events: HeistEvent[] = [];
      const h = new HeistInstance({
        id: 'h',
        mode: 'real',
        level: presetLevel('initiation'),
        levelName: 'Initiation',
        startAt: now,
        duration: 240,
        players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', lvl: 0 }],
        operators: [{ id: 'hk', name: 'Hk', look: 1, color: 1, post: 'hacker', lvl, gadget: defaultGadget('hacker', lvl) }],
        layers: { run: RUNNER, hk: ALL_LAYERS },
        features: { dial: false, field: true, console: true, chain: false },
        version: 0,
        send: (_ids: string[], m: S2C) => {
          if (m.t === 'hev') events.push(m.ev);
        },
        onEnd: () => {},
      });
      now += 100;
      h.tick();
      return { h, events };
    };
    const { h, events } = mk(TALENTS.tap.level);
    const cam = h.world.cams[0].o.id;
    h.onPower('hk', cam);
    assert.ok(!(h.powers[cam] > h.t), 'réseau isolé : le pouvoir du van ne marche pas');
    h.onTap('hk', cam);
    assert.ok(Math.abs(h.powers[cam] - h.t - POWER_TIME.camera - TALENTS.loop.v.bonus) < 0.01, 'prise pirate : coupée (Boucle vidéo comprise)');
    assert.equal(events.filter((e) => e.k === 'tap').length, 1);
    h.onTap('hk', h.world.cams[1].o.id);
    assert.equal(events.filter((e) => e.k === 'tap').length, 1, 'une seule fois');
    const low = mk(TALENTS.tap.level - 1);
    low.h.onTap('hk', cam);
    assert.ok(!low.events.some((e) => e.k === 'tap'), 'niveau trop bas : non');
  }));

test('Boîte de dérivation : le circuit du dispositif visé est inversé un moment, une fois par casse', () =>
  withClock(() => {
    const { h, advance, events } = crew([{ id: 'te', post: 'tech', lvl: TALENTS.junction.level }]);
    const gate = h.world.gates.find((o) => o.channel === 0)!;
    assert.equal(h.world.gateOpen(gate, h.dyn), false, 'grille fermée au départ');
    h.onJunction('te', gate.id);
    assert.equal(h.dyn.ch[0], true, 'circuit inversé');
    assert.equal(h.world.gateOpen(gate, h.dyn), true, 'la grille s’ouvre');
    assert.equal(events.filter((e) => e.k === 'junction').length, 1);
    assert.deepEqual(h.snapshot().jct?.[0], 0, 'transmis aux clients');
    advance(TALENTS.junction.v.time + 0.5);
    assert.equal(h.dyn.ch[0], false, 'fini : le circuit retombe');
    h.onJunction('te', gate.id);
    assert.equal(events.filter((e) => e.k === 'junction').length, 1, 'une seule fois');
    const off = crew([{ id: 'te', post: 'tech', lvl: TALENTS.junction.level }]);
    const laser = off.h.level.objects.find((o) => o.kind === 'laser' && o.channel === -1)!;
    off.h.onJunction('te', laser.id);
    assert.ok(!off.events.some((e) => e.k === 'junction'), 'hors circuit : rien');
    assert.ok(off.events.some((e) => e.k === 'deny'));
  }));

test('Badge cloné : à la console, une porte à badge déverrouillée, une fois par casse', () =>
  withClock(() => {
    const { h, events } = crew([{ id: 'hk', post: 'hacker', lvl: TALENTS.clone.level }], 'labo');
    h.onSwitch('hk');
    const p = h.players.get('hk')!;
    const door = h.world.lockdoors[0].id;
    h.onClone('hk', door);
    assert.ok(!h.dyn.unlocked[door], 'pas branché : rien');
    p.plug = h.world.consoles[0].id;
    h.onClone('hk', door);
    assert.equal(h.dyn.unlocked[door], true, 'porte déverrouillée');
    assert.equal(events.filter((e) => e.k === 'clone').length, 1);
    assert.ok(events.some((e) => e.k === 'unlock' && e.door === door));
    assert.ok(h.snapshot().once?.includes('clone'));
  }));

test('Perceuse de poche : un trou dans un mur intérieur, bruyant, qui devient un passage pour tous', () =>
  withClock(() => {
    const { h, advance, events } = crew([{ id: 'te', post: 'tech', lvl: TALENTS.drill.level }], 'labo');
    h.onSwitch('te');
    const te = h.players.get('te')!;
    // Un mur intérieur bordé de sol des deux côtés (le mur entre le couloir et l'accueil, plan du Labo)
    const wall = (() => {
      for (let y = 3; y < 17; y++)
        for (let x = 3; x < 29; x++) {
          if (h.level.tiles[idx(x, y)] !== TILE.WALL) continue;
          if (h.world.walk[idx(x, y - 1)] && h.world.walk[idx(x, y + 1)]) return [x, y] as [number, number];
        }
      throw new Error('pas de mur');
    })();
    const target = `@hole:${wall[0]},${wall[1]}`;
    te.x = wall[0] + 0.5;
    te.y = wall[1] + 1.5;
    assert.equal(h.world.solidAt(wall[0], wall[1], h.dyn), true, 'un mur, avant');
    h.onAct('te', target);
    assert.equal(te.act?.target, target, 'perçage en cours');
    advance(TALENTS.drill.v.time / 2);
    assert.ok(events.some((e) => e.k === 'noise'), 'ça fait du bruit');
    advance(TALENTS.drill.v.time / 2 + 0.3);
    assert.ok(events.some((e) => e.k === 'hole' && !e.glass), 'trou percé');
    assert.equal(h.world.solidAt(wall[0], wall[1], h.dyn), false, 'on passe');
    assert.deepEqual(h.snapshot().holes, [wall]);
    // Le mur d'enceinte, jamais ; et une seule fois par casse
    h.onAct('te', '@hole:2,8');
    assert.equal(te.act, null, 'le mur d’enceinte ne se perce pas');
    const other = `@hole:${wall[0] + 1},${wall[1]}`;
    te.x = wall[0] + 1.5;
    h.onAct('te', other);
    assert.equal(te.act, null, 'une seule fois par casse');
    const run = h.players.get('run')!;
    run.x = wall[0] + 0.5;
    run.y = wall[1] + 1.5;
    h.onAct('run', `@hole:${wall[0] + 1},${wall[1]}`);
    assert.equal(run.act, null, 'le Coureur n’a pas de perceuse');
  }));

test('Coupe-verre : une vitre découpée sans bruit, et le Passe-muraille sous les lasers', () =>
  withClock(() => {
    const { h, advance, events } = crew([{ id: 'gu', post: 'guard', lvl: 1 }], 'musee');
    const run = h.players.get('run')!;
    run.info = { ...run.info, lvl: TALENTS.glass.level, gadget: 'glass' };
    // Une vitre bordée de sol des deux côtés (la rotonde du Musée)
    const pane = (() => {
      for (let y = 3; y < 17; y++)
        for (let x = 3; x < 29; x++) {
          if (h.level.tiles[idx(x, y)] !== TILE.GLASS) continue;
          if (h.world.walk[idx(x - 1, y)] && h.world.walk[idx(x + 1, y)]) return [x, y] as [number, number];
        }
      throw new Error('pas de vitre');
    })();
    run.x = pane[0] - 0.5;
    run.y = pane[1] + 0.5;
    h.onAct('run', `@hole:${pane[0]},${pane[1]}`);
    assert.ok(run.act, 'découpe en cours');
    advance(TALENTS.glass.v.time + 0.3);
    assert.ok(events.some((e) => e.k === 'hole' && e.glass), 'vitre découpée');
    assert.ok(!events.some((e) => e.k === 'noise'), 'sans bruit');
    assert.equal(h.world.solidAt(pane[0], pane[1], h.dyn), false, 'on passe');
    // Passe-muraille : un laser ne vous arrête pas tant que vous rampez
    run.info = { ...run.info, lvl: TALENTS.crawl.level, gadget: 'crawl' };
    run.immuneUntil = 0;
    const laser = h.world.lasers[0].o.id;
    h.onSkill('run', 'crawl');
    assert.ok(run.sk[2] > h.t, 'à plat ventre');
    h.onCaught('run', laser);
    assert.equal(run.st, 0, 'le laser passe au-dessus');
    advance(TALENTS.crawl.v.time + 0.2);
    h.onCaught('run', laser);
    assert.equal(run.st, 1, 'debout, il vous arrête');
  }));

test('Uniforme volé : pris sur un garde à terre, le Guetteur passe même près du coffre ; perdu à l’arrestation', () =>
  withClock(() => {
    const mk = (gadget: TalentId) => {
      const c = crew([{ id: 'gu', post: 'guard', lvl: TALENTS.uniform.level, gadget }], 'musee');
      c.h.onSwitch('gu');
      const p = c.h.players.get('gu')!;
      // Un garde assommé par derrière
      const g = c.h.world.guards[0];
      const pose = c.h.world.guardPose(g, c.h.t, c.h.dyn);
      p.x = pose.x - Math.cos(pose.a) * 0.9;
      p.y = pose.y - Math.sin(pose.a) * 0.9;
      c.h.onAct('gu', g.o.id);
      assert.ok(c.h.dyn.ko[g.o.id], 'garde à terre');
      return { ...c, p, g };
    };
    const { h, p, g, advance, events } = mk('uniform');
    h.onAct('gu', '@uniform:' + g.o.id);
    assert.equal(p.act?.target, '@uniform:' + g.o.id, 'on prend l’uniforme');
    advance(TALENTS.uniform.v.time + 0.2);
    assert.equal(p.uni, true);
    assert.ok(events.some((e) => e.k === 'uniform'));
    assert.equal(h.snapshot().p.find((q) => q.id === 'gu')?.un, true, 'transmis aux clients');
    // Près du coffre, un autre garde le voit : rien
    const v = h.world.vault;
    p.x = v.x + 1;
    p.y = v.y + 2;
    p.immuneUntil = 0;
    const other = h.world.guards[1].o.id;
    h.onCaught('gu', other);
    assert.equal(p.st, 0, 'en uniforme près du coffre : pas d’arrestation');
    // Sans uniforme (gadget non emporté), même endroit : arrêté
    const bare = mk('dispatch');
    bare.h.onAct('gu', '@uniform:' + bare.g.o.id);
    assert.equal(bare.p.act, null, 'gadget non emporté : refusé');
    bare.p.x = v.x + 1;
    bare.p.y = v.y + 2;
    bare.p.immuneUntil = 0;
    bare.h.onCaught('gu', bare.h.world.guards[1].o.id);
    assert.equal(bare.p.st, 1, 'déguisé sans uniforme près du coffre : arrêté');
    assert.ok(Math.hypot(v.x + 1 - bare.p.x, v.y + 1 - bare.p.y) < RESTRICTED_RANGE, 'bien dans la zone du coffre');
    // Un laser arrête quand même, et l'uniforme est perdu
    h.onCaught('gu', h.world.lasers[0].o.id);
    assert.equal(p.st, 1, 'un laser, si');
    assert.equal(p.uni, false, 'uniforme perdu');
  }));
