// Marché noir : le registre du matériel (shared/gear.ts), les peintures du van, les mises, et l'effet en jeu de
// chaque objet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { RESPAWN_TIME, WHISTLE_RANGE } from '../shared/constants';
import { buyPaint, buyVehicle, DEFAULT_PAINT, DEFAULT_VEHICLE, ownedPaints, ownedVehicles, PAINTS_VAN, VEHICLES } from '../shared/cosmetics';
import { LOCK_PINS } from '../shared/crew';
import { BAG_MAX, buyGear, GEAR, GEAR_IDS, packFor, unpack, type GearId } from '../shared/gear';
import { idx } from '../shared/level';
import { pathLength, walkPath } from '../shared/patrol';
import { levelFeatures, presetLevel } from '../shared/presets';
import { afterHeist, emptyProgress } from '../shared/progress';
import type { HeistEvent, HeistPlayerInfo, S2C } from '../shared/protocol';
import { ALL_LAYERS, LAYER, RUNNER, type Post } from '../shared/roles';
import { ARREST_FEE, scoreHeist, STAKE_BONUS } from '../shared/scoring';
import { HeistInstance } from '../server/heist';
import { resetProgressCache } from '../server/progress';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-gear-'));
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

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

/** Un casse avec le matériel donné au Coureur ; des opérateurs au van si on en donne (casse en équipe). */
function heist(gear: GearId[], o: { level?: string; ops?: { id: string; post: Post; gear?: GearId[] }[]; chain?: boolean } = {}) {
  const events: HeistEvent[] = [];
  const key = o.level ?? 'labo';
  const level = presetLevel(key);
  const ops: HeistPlayerInfo[] = (o.ops ?? []).map((p, i) => ({ id: p.id, name: p.id, look: i + 1, color: 0, post: p.post, gear: p.gear }));
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: key,
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, color: 0, post: 'runner', gear }],
    operators: ops.length ? ops : undefined,
    layers: ops.length ? { run: RUNNER, ...Object.fromEntries(ops.map((p) => [p.id, o.chain ? (p.post === 'tech' ? LAYER.LASERS : LAYER.GUARDS) : ALL_LAYERS])) } : undefined,
    features: o.chain ? levelFeatures(`preset:${key}`, level) : ops.length ? { dial: false, field: true, console: false, chain: false } : undefined,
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
  advance(0.5);
  const run = h.players.get('run')!;
  run.immuneUntil = 0;
  return { h, run, advance, events };
}

/** Place le Coureur sur une case libre, loin du garde (il ne le touche pas). */
function away(h: HeistInstance, gid: string) {
  const g = h.world.guards.find((x) => x.o.id === gid)!;
  const q = h.world.guardPose(g, h.t, h.dyn);
  const run = h.players.get('run')!;
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 60; x++)
      if (h.world.walk[idx(x, y)] && Math.hypot(x + 0.5 - q.x, y + 0.5 - q.y) > 4) {
        run.x = x + 0.5;
        run.y = y + 0.5;
        return;
      }
  throw new Error('pas de case loin du garde');
}

/** Place le Coureur à quelques cases (à pied) d'un garde, à portée de bruit. */
function near(h: HeistInstance, gid: string) {
  const g = h.world.guards.find((x) => x.o.id === gid)!;
  const q = h.world.guardPose(g, h.t, h.dyn);
  const run = h.players.get('run')!;
  for (let r = 3; r <= 5; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = Math.floor(q.x) + dx,
          y = Math.floor(q.y) + dy;
        if (!h.world.walk[idx(x, y)]) continue;
        const p = walkPath(h.world.walk, q.x, q.y, x + 0.5, y + 0.5);
        if (!p || pathLength(p) < 3 || pathLength(p) > WHISTLE_RANGE - 1) continue;
        run.x = x + 0.5;
        run.y = y + 0.5;
        return;
      }
  throw new Error('pas de case libre près du garde');
}

test('registre du matériel : prix, sac limité, un exemplaire de chaque emporté, ce qui a servi quitte le sac', () => {
  assert.ok(GEAR_IDS.length >= 8);
  for (const id of GEAR_IDS) assert.ok(GEAR[id].price > 0 && GEAR[id].name && GEAR[id].desc, id);
  const rich = { ...emptyProgress(), money: 1_000_000 };
  const p1 = buyGear(rich, 'smoke');
  assert.ok(typeof p1 !== 'string');
  assert.equal(p1.money, 1_000_000 - GEAR.smoke.price);
  assert.deepEqual(p1.bag, { smoke: 1 });
  assert.equal(buyGear(emptyProgress(), 'smoke'), 'Pas assez d’argent');
  const free = buyGear(emptyProgress(), 'bribe', true);
  assert.ok(typeof free !== 'string' && free.money === 0 && free.bag.bribe === 1, 'gratuit en mode développeur');
  let full: typeof rich = { ...rich, bag: { smoke: BAG_MAX } };
  assert.match(String(buyGear(full, 'smoke')), /Déjà/);
  full = { ...full, bag: { smoke: 2, lawyer: 1 } };
  assert.deepEqual(packFor(full.bag), ['smoke', 'lawyer']);
  assert.deepEqual(unpack(full.bag, ['smoke', 'lawyer']), { smoke: 1 });
});

test('peintures du van : celle de départ offerte, les autres s’achètent une fois', () => {
  const p = { ...emptyProgress(), money: PAINTS_VAN.sapin.price };
  assert.deepEqual(ownedPaints(p), [DEFAULT_PAINT]);
  const out = buyPaint(p, 'sapin');
  assert.ok(typeof out !== 'string');
  assert.equal(out.money, 0);
  assert.ok(ownedPaints(out).includes('sapin'));
  assert.equal(buyPaint(out, 'sapin'), 'Vous l’avez déjà');
  assert.equal(buyPaint(out, 'or'), 'Pas assez d’argent');
});

test('véhicules : le fourgon offert, les autres s’achètent une fois', () => {
  const p = { ...emptyProgress(), money: VEHICLES.pizza.price };
  assert.deepEqual(ownedVehicles(p), [DEFAULT_VEHICLE]);
  const out = buyVehicle(p, 'pizza');
  assert.ok(typeof out !== 'string');
  assert.equal(out.money, 0);
  assert.deepEqual(ownedVehicles(out), [DEFAULT_VEHICLE, 'pizza']);
  assert.equal(buyVehicle(out, 'pizza'), 'Vous l’avez déjà');
  assert.equal(buyVehicle(out, 'limousine'), 'Pas assez d’argent');
  assert.ok(typeof buyVehicle(out, 'limousine', true) !== 'string', 'gratuit en mode développeur');
});

test('mise : déduite quoi qu’il arrive ; réussi, le butin est majoré ; l’argent ne descend pas sous zéro', () => {
  const win = { success: true, diamond: true, time: 120, valuables: 0, arrests: 0, left: 0 } as never;
  const base = scoreHeist(win, true).total;
  const big = scoreHeist(win, true, 300_000);
  assert.equal(big.total, Math.round(base * (1 + STAKE_BONUS)) - 300_000);
  assert.ok(big.lines.some((l) => l.label === 'Gros coup') && big.lines.some((l) => l.label === 'Mise' && l.amount === -300_000));
  const lost = scoreHeist({ success: false, diamond: false, time: 0, valuables: 0, arrests: 1, left: 0 } as never, true, 300_000);
  assert.equal(lost.total, -300_000);
  assert.equal(afterHeist({ ...emptyProgress(), money: 100_000 }, lost.total, false).money, 0);
});

test('Fumigène : ni les gardes ni les caméras ne voient qui est dedans ; un garde qu’on bouscule, si', () =>
  withClock(() => {
    const { h, run, advance, events } = heist(['smoke']);
    const g = h.world.guards[0];
    away(h, g.o.id);
    h.onGear('run', 'smoke');
    assert.equal(h.dyn.smokes.length, 1);
    assert.ok(events.some((e) => e.k === 'gear' && e.g === 'smoke'));
    assert.deepEqual(h.gearUsed('run'), ['smoke']);
    assert.deepEqual(h.snapshot().kit?.run ?? [], [], 'plus de fumigène');
    h.onGear('run', 'smoke');
    assert.equal(h.dyn.smokes.length, 1, 'un seul par casse');
    h.onCaught('run', g.o.id);
    const cam = h.level.objects.find((o) => o.kind === 'camera');
    if (cam) h.onCaught('run', cam.id);
    assert.equal(run.st, 0, 'dans la fumée, pas vu');
    const q = h.world.guardPose(g, h.t, h.dyn);
    [run.x, run.y] = [q.x, q.y];
    h.dyn.smokes[0].x = q.x;
    h.dyn.smokes[0].y = q.y;
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 1, 'bousculé : attrapé quand même');
    advance(0.1);
  }));

test('Fumigène dissipé : on est vu de nouveau', () =>
  withClock(() => {
    const { h, run, advance } = heist(['smoke']);
    const g = h.world.guards[0];
    h.onGear('run', 'smoke');
    advance(GEAR.smoke.v.time + 0.2);
    away(h, g.o.id);
    h.dyn.smokes[0].x = run.x;
    h.dyn.smokes[0].y = run.y;
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 1);
  }));

test('Leurre sonore : il sonne plus tard, et les gardes à portée viennent voir', () =>
  withClock(() => {
    const { h, advance, events } = heist(['decoy']);
    const gid = h.world.guards[0].o.id;
    near(h, gid);
    h.onGear('run', 'decoy');
    assert.equal(h.snapshot().dco?.length, 1, 'posé');
    advance(GEAR.decoy.v.delay - 0.5);
    assert.ok(!events.some((e) => e.k === 'decoy'), 'pas encore');
    advance(0.8);
    const ev = events.find((e) => e.k === 'decoy');
    assert.ok(ev && ev.k === 'decoy' && ev.guards.includes(gid), 'le garde a entendu');
    assert.ok(h.dyn.lures[gid]?.length, 'il vient');
    assert.equal(h.snapshot().dco, undefined);
  }));

test('Faux badge : une porte à badge s’ouvre sans le badge, une fois', () =>
  withClock(() => {
    const { h, run } = heist(['badge']);
    const [d1, d2] = h.world.lockdoors;
    const at = (id: string) => {
      const pt = h.targetPoint(id)!;
      [run.x, run.y] = [pt.x, pt.y];
    };
    at(d1.id);
    h.onAct('run', d1.id);
    assert.equal(h.dyn.unlocked[d1.id], true);
    assert.deepEqual(h.gearUsed('run'), ['badge']);
    if (d2 && d2.color !== d1.color) {
      at(d2.id);
      h.onAct('run', d2.id);
      assert.ok(!h.dyn.unlocked[d2.id], 'plus de faux badge');
    }
  }));

test('Brouilleur portable : en équipe, le Coureur n’a pas de brouilleur… sauf celui du marché noir', () =>
  withClock(() => {
    const none = heist([], { ops: [{ id: 'gu', post: 'guard' }] });
    assert.equal(none.run.emp, 0);
    none.h.onEmp('run');
    assert.equal(none.h.dyn.emps.length, 0);
    const { h } = heist(['emp'], { ops: [{ id: 'gu', post: 'guard' }] });
    h.onEmp('run');
    h.onEmp('run');
    assert.equal(h.dyn.emps.length, 1, 'un seul');
    assert.deepEqual(h.gearUsed('run'), ['emp']);
  }));

test('Bon avocat : la première arrestation sans frais, et l’on repart deux fois plus vite', () =>
  withClock(() => {
    // Un complice reste libre dans le bâtiment (seul et arrêté, on repart tout de suite du van).
    const { h, run, advance } = heist(['lawyer'], { ops: [{ id: 'gu', post: 'guard' }] });
    h.onSwitch('gu');
    const g = h.world.guards[0];
    h.onCaught('run', g.o.id);
    assert.equal(run.st, 1);
    assert.ok(Math.abs(run.rt - h.t - RESPAWN_TIME * GEAR.lawyer.v.respawn) < 0.01);
    advance(RESPAWN_TIME * GEAR.lawyer.v.respawn + 1);
    assert.equal(run.st, 0, 'reparti');
    run.immuneUntil = 0;
    h.onCaught('run', g.o.id);
    assert.ok(Math.abs(run.rt - h.t - RESPAWN_TIME) < 0.01, 'la deuxième, au tarif normal');
    const r = h.result();
    assert.equal(r.lawyered, 1);
    const fee = scoreHeist(r, true).lines.find((l) => l.label === 'Frais d’avocat');
    assert.equal(fee?.amount, -(r.arrests - 1) * ARREST_FEE);
  }));

test('Pot-de-vin : un garde regarde ailleurs pendant les premières secondes', () =>
  withClock(() => {
    const { h, run, advance } = heist(['bribe']);
    const ids = Object.keys(h.dyn.bribed);
    assert.equal(ids.length, 1);
    assert.equal(h.dyn.bribed[ids[0]], GEAR.bribe.v.time);
    assert.deepEqual(h.gearUsed('run'), ['bribe'], 'utilisé dès le départ');
    away(h, ids[0]);
    h.onCaught('run', ids[0]);
    assert.equal(run.st, 0);
    advance(GEAR.bribe.v.time);
    away(h, ids[0]);
    h.onCaught('run', ids[0]);
    assert.equal(run.st, 1, 'le temps passé, il regarde de nouveau');
  }));

test('Passe-partout : une goupille de moins à la porte de service ; sans porte de service, il reste dans le sac', () =>
  withClock(() => {
    const ops = [
      { id: 'gu', post: 'guard' as const },
      { id: 'te', post: 'tech' as const, gear: ['passkey', 'intel'] as GearId[] },
    ];
    const { h } = heist([], { level: 'musee', ops, chain: true });
    assert.equal(h.lockPins, LOCK_PINS - GEAR.passkey.v.pins);
    assert.equal(h.snapshot().lock?.need, LOCK_PINS - GEAR.passkey.v.pins);
    assert.deepEqual(h.gearUsed('te'), ['passkey', 'intel']);
    const solo = heist(['passkey']);
    assert.equal(solo.h.lockPins, LOCK_PINS);
    assert.deepEqual(solo.h.gearUsed('run'), [], 'pas de porte de service : pas utilisé');
  }));

test('matériel d’équipe : un seul exemplaire sert, même si deux joueurs l’ont pris', () =>
  withClock(() => {
    const { h } = heist(['intel'], { ops: [{ id: 'gu', post: 'guard', gear: ['intel'] }] });
    assert.equal(h.gearUsed('run').length + h.gearUsed('gu').length, 1);
  }));

test('salle : chacun emporte son matériel, ce qui a servi quitte le sac ; l’hôte peint le van et choisit le véhicule', () =>
  withClock(() => {
    const room = new Room('GEAR');
    const wa = new FakeWS();
    const a = room.join('s-gear-a', 'Alice', 0, wa as never) as SPlayer;
    room.join('s-gear-b', 'Bob', 0, new FakeWS() as never);
    a.progress = { ...a.progress, bag: { smoke: 2, lawyer: 1 }, paints: ['sapin'], vehicles: ['glace'] };
    room.handle(a, { t: 'van', id: 'or' });
    assert.equal(room.state().van, DEFAULT_PAINT, 'peinture qu’on n’a pas');
    room.handle(a, { t: 'van', id: 'sapin' });
    assert.equal(room.state().van, 'sapin');
    room.handle(a, { t: 'vehicle', id: 'limousine' });
    assert.equal(room.state().vehicle, DEFAULT_VEHICLE, 'véhicule qu’on n’a pas');
    room.handle(a, { t: 'vehicle', id: 'glace' });
    assert.equal(room.state().vehicle, 'glace');
    room.handle(a, { t: 'start' });
    for (let i = 0; i < 220; i++) {
      now += 50;
      room.tick();
    }
    const h = room.heist!;
    assert.equal(h.info('robber').van, PAINTS_VAN.sapin.color);
    assert.equal(h.info('robber').vehicle, 'glace');
    const me = h.players.get(a.id) ?? h.operators.get(a.id);
    assert.deepEqual(me?.info.gear, ['smoke', 'lawyer']);
    if (h.players.has(a.id)) h.onGear(a.id, 'smoke');
    else (h as unknown as { gearSpent: Map<string, GearId[]> }).gearSpent.set(a.id, ['smoke']);
    h.finish(false);
    for (let i = 0; i < 160; i++) {
      now += 50;
      room.tick();
    }
    assert.equal(room.phase, 'results');
    assert.deepEqual(a.progress.bag, { smoke: 1, lawyer: 1 });
  }));
