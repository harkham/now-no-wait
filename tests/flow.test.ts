// Test d'intégration du serveur : salle, conception, test de plan, mécanismes, casse et score.
// Horloge simulée : on remplace Date.now pour avancer le temps sans attendre.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RESPAWN_TIME, TILE } from '../shared/constants';
import type { C2S, S2C } from '../shared/protocol';
import { Room, type SPlayer } from '../server/room';

let now = 1_700_000_000_000;
Date.now = () => now;

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
  last<T extends S2C['t']>(t: T): Extract<S2C, { t: T }> | undefined {
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i] as Extract<S2C, { t: T }>;
    return undefined;
  }
  all<T extends S2C['t']>(t: T): Extract<S2C, { t: T }>[] {
    return this.msgs.filter((m) => m.t === t) as Extract<S2C, { t: T }>[];
  }
}

function advance(room: Room, ms: number) {
  for (let t = 0; t < ms; t += 50) {
    now += 50;
    room.tick();
  }
}

function join(room: Room, name: string) {
  const ws = new FakeWS();
  const p = room.join('s-' + name, name, 0, ws as never) as SPlayer;
  assert.equal(typeof p, 'object');
  return { ws, p, send: (m: C2S) => room.handle(p, m) };
}

/** Déplace un joueur par petits pas (≤ 0.5 case / 50 ms), sans tenir compte des murs. */
function walk(room: Room, pl: ReturnType<typeof join>, x: number, y: number) {
  const inst = [...room.heists, ...room.tests].find((h) => h?.players.has(pl.p.id))!;
  const me = inst.players.get(pl.p.id)!;
  let cx = me.x,
    cy = me.y;
  for (let i = 0; i < 500; i++) {
    const dx = x - cx,
      dy = y - cy;
    const d = Math.hypot(dx, dy);
    if (d < 0.01) break;
    const k = Math.min(1, 0.45 / d);
    cx += dx * k;
    cy += dy * k;
    pl.send({ t: 'pos', x: cx, y: cy, a: 0, m: 1, s: 0 });
    advance(room, 50);
  }
}

test('tout un test de plan : terminal, grille, levier, laser, coffre, diamant, van', () => {
  const room = new Room('TEST');
  const a = join(room, 'Alice');
  a.send({ t: 'start' });
  assert.equal(room.phase, 'design');
  assert.ok(room.solo);
  const edit = (op: object) => a.send({ t: 'edit', op: op as never, opId: 1 });
  // Enceinte autour du coffre (15..16, 4..5) avec une grille en (15,6)
  const ring: [number, number][] = [];
  for (let x = 14; x <= 17; x++) ring.push([x, 3]);
  for (let y = 4; y <= 6; y++) ring.push([14, y], [17, y]);
  ring.push([16, 6]);
  edit({ t: 'tiles', cells: ring, tile: TILE.WALL });
  edit({ t: 'place', kind: 'gate', x: 15, y: 6, props: { channel: 0 } });
  edit({ t: 'place', kind: 'terminal', x: 10, y: 10, props: { channel: 0 } });
  edit({ t: 'place', kind: 'lever', x: 14, y: 5, props: { channel: 1 } });
  edit({ t: 'place', kind: 'laser', x: 15, y: 9, props: { channel: 1, mode: 0 } });
  const lvl = room.teams[0].level;
  assert.equal(lvl.objects.filter((o) => o.kind === 'gate').length, 1, 'grille posée');
  assert.equal(lvl.objects.filter((o) => o.kind === 'lever').length, 1, 'levier posé');
  const versionBefore = room.teams[0].version;

  a.send({ t: 'test', action: 'start' });
  const test = room.tests[0]!;
  assert.ok(test, 'test lancé');
  advance(room, 2600);
  // Terminal → circuit ▲ → la grille s'ouvre
  walk(room, a, 10.5, 11.6);
  const termId = lvl.objects.find((o) => o.kind === 'terminal')!.id;
  a.send({ t: 'act', target: termId });
  advance(room, 2700);
  assert.equal(test.dyn.ch[0], true, 'circuit ▲ actif après piratage');
  const gate = test.world.gates[0];
  assert.ok(test.world.gateOpen(gate, test.dyn), 'grille ouverte');
  // Levier → circuit ● → le laser se coupe
  const lever = test.world.levers[0];
  walk(room, a, lever.ix, lever.iy);
  const laser = test.world.lasers[0];
  assert.equal(test.world.laserState(laser, test.t, test.dyn).on, true, 'laser allumé au départ');
  a.send({ t: 'act', target: lever.o.id });
  assert.equal(test.dyn.ch[1], true, 'circuit ● actif');
  assert.equal(test.world.laserState(laser, test.t, test.dyn).on, false, 'laser coupé par le levier');
  // Perçage du coffre
  walk(room, a, 15.5, 6.5);
  a.send({ t: 'act', target: 'vault' });
  advance(room, 7300);
  assert.ok(test.dyn.vaultOpen, 'coffre ouvert');
  a.send({ t: 'act', target: 'diamond' });
  assert.equal(test.players.get(a.p.id)!.carry, 'diamond', 'diamant en main');
  // Retour au van
  const [sx, sy] = test.world.entry.spawns[0];
  walk(room, a, 15.5, 15.5);
  walk(room, a, sx, sy);
  advance(room, 100);
  assert.equal(test.done, 1, 'casse réussi');
  assert.equal(room.tests[0], null, 'test terminé');
  assert.equal(room.teams[0].validated, versionBefore, 'plan validé');
  const hend = a.ws.last('hend')!;
  assert.equal(hend.validated, true);
  // Une modification invalide la validation
  edit({ t: 'place', kind: 'plate', x: 5, y: 12, props: { channel: 2 } });
  assert.notEqual(room.teams[0].validated, room.teams[0].version);
});

test('arrestation, libération par un coéquipier, retour au van', () => {
  const room = new Room('ARRT');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  const c = join(room, 'Chloé');
  // Alice et Chloé chez les Renards, Bob seul chez les Hiboux
  a.send({ t: 'team', team: 0 });
  c.send({ t: 'team', team: 0 });
  b.send({ t: 'team', team: 1 });
  a.send({ t: 'start' });
  assert.equal(room.phase, 'design');
  assert.equal(room.solo, false);
  // Fin anticipée de la conception
  a.send({ t: 'ready', ready: true });
  b.send({ t: 'ready', ready: true });
  c.send({ t: 'ready', ready: true });
  advance(room, 3100);
  assert.equal(room.phase, 'heist');
  assert.equal(room.heists.length, 2);
  advance(room, 7100);
  const hA = room.heists.find((h) => h.team === 0)!;
  // Alice se fait prendre
  walk(room, a, 15.5, 15.5);
  a.send({ t: 'caught', by: 'camera' });
  assert.equal(hA.players.get(a.p.id)!.st, 1, 'Alice arrêtée');
  assert.equal(hA.dyn.alarms.length, 1, 'alarme déclenchée');
  // Chloé la libère
  walk(room, c, 15.5, 16.2);
  c.send({ t: 'act', target: a.p.id });
  advance(room, 1700);
  assert.equal(hA.players.get(a.p.id)!.st, 0, 'Alice libérée');
  // Nouvelle arrestation, cette fois sans aide : retour au van
  advance(room, 2000);
  a.send({ t: 'caught', by: 'guard' });
  assert.equal(hA.players.get(a.p.id)!.st, 1);
  advance(room, RESPAWN_TIME * 1000 + 200);
  const pa = hA.players.get(a.p.id)!;
  assert.equal(pa.st, 0, 'retour au van');
  assert.ok(hA.world.isOutside(pa.x, pa.y), 'dehors, près du van');
  // Bob (Hiboux) reçoit les événements marquants du casse dans son bâtiment
  assert.ok(b.ws.all('hev').some((m) => m.ev.k === 'arrest'), 'Bob est prévenu des arrestations chez lui');
  // Fin du temps : un seul calcul des résultats
  advance(room, room.settings.heistTime * 1000 + 8000);
  assert.equal(room.phase, 'results');
  assert.equal(room.history.length, 1, 'résultats calculés une seule fois');
  const r = room.history[0];
  assert.ok(r.teams.every((t) => t.played), 'les deux équipes ont joué');
  // Plans non validés : compensation d'1 M€ chacun, moins les frais d'avocat
  assert.equal(r.teams[0].total, 1_000_000 - 2 * 50_000);
  assert.equal(r.teams[1].total, 1_000_000);
  assert.equal(room.scores[0], r.teams[0].total);
  const rounds = a.ws.all('round');
  assert.equal(rounds.length, 1, 'un seul message de fin de manche');
  // Manche suivante puis podium
  a.send({ t: 'next' });
  assert.equal(room.phase, 'design');
  assert.equal(room.round, 2);
});

test('reconnexion : même session, même joueur', () => {
  const room = new Room('RECO');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  b.send({ t: 'team', team: 1 });
  a.send({ t: 'start' });
  room.disconnect(a.p, a.ws as never);
  assert.equal(room.players.get(a.p.id)!.ws, null);
  const ws2 = new FakeWS();
  const again = room.join('s-Alice', 'Alice', 0, ws2 as never) as SPlayer;
  assert.equal(again.id, a.p.id, 'même identifiant');
  assert.ok(ws2.last('level'), 'le plan est renvoyé à la reconnexion');
  // Un inconnu ne peut pas rejoindre en cours de partie
  const late = room.join('s-Zoé', 'Zoé', 0, new FakeWS() as never);
  assert.equal(typeof late, 'string');
});

test('Laboratoire Zéro : badge → porte à badge → levier → grille du coffre', () => {
  const room = new Room('LABO');
  const a = join(room, 'Alice');
  a.send({ t: 'start' });
  a.send({ t: 'preset', key: 'labo' });
  a.send({ t: 'test', action: 'start' });
  const test = room.tests[0]!;
  advance(room, 2600);
  const w = test.world;
  const card = w.keycards[0];
  const door = w.lockdoors[0];
  const lever = w.levers[0];
  const gate = w.gates[0];
  assert.ok(card && door && lever && gate, 'mécanismes présents');
  assert.equal(w.solidAt(door.x, door.y, test.dyn), true, 'porte à badge fermée');
  assert.equal(w.solidAt(gate.x, gate.y, test.dyn), true, 'grille fermée');
  walk(room, a, card.x + 0.5, card.y + 1.4);
  a.send({ t: 'act', target: card.id });
  assert.ok(test.keys.has(card.color), 'badge ramassé');
  walk(room, a, door.x + 0.5, door.y - 0.9);
  a.send({ t: 'act', target: door.id });
  assert.equal(w.solidAt(door.x, door.y, test.dyn), false, 'porte déverrouillée');
  walk(room, a, lever.ix, lever.iy);
  a.send({ t: 'act', target: lever.o.id });
  assert.equal(w.solidAt(gate.x, gate.y, test.dyn), false, 'grille ouverte par le levier');
});
