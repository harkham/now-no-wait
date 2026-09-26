// Tests de non-régression pour les bugs trouvés en revue de code.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import WebSocket from 'ws';
import { buildPatrol, patrolPose } from '../shared/patrol';
import { createBaseLevel } from '../shared/level';
import { applyEdit } from '../shared/edit';
import { scoreHeist } from '../shared/scoring';
import type { GuardObj } from '../shared/types';
import type { HeistResult, S2C } from '../shared/protocol';
import { Room, type SPlayer } from '../server/room';

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

let now = 1_800_000_000_000;
const realNow = Date.now;
function advance(room: Room, ms: number) {
  for (let t = 0; t < ms; t += 50) {
    now += 50;
    room.tick();
  }
}

test('patrouille : jamais d’angle NaN quand le garde est posé sur son étape', () => {
  const level = createBaseLevel();
  const g: GuardObj = { id: 'g', kind: 'guard', x: 10, y: 10, route: [[10, 10]], loop: false, speed: 1, wait: 1, dir: 3 };
  level.objects.push(g);
  const p = buildPatrol(level, g);
  for (let t = 0; t < 20; t += 0.1) assert.ok(Number.isFinite(patrolPose(p, t, g).a));
  const g2: GuardObj = { ...g, id: 'g2', route: [[10, 10], [14, 10]] };
  const p2 = buildPatrol(level, g2);
  for (let t = 0; t < 30; t += 0.1) assert.ok(Number.isFinite(patrolPose(p2, t, g2).a));
});

test('annulation : un garde recréé retrouve sa ronde', () => {
  const level = createBaseLevel();
  const r = applyEdit(level, { t: 'place', kind: 'guard', x: 6, y: 8, props: { route: [[12, 8], [12, 12]], speed: 2 } }, 100);
  const g = r.patch!.up![0] as GuardObj;
  assert.deepEqual(g.route, [
    [12, 8],
    [12, 12],
  ]);
  assert.equal(g.speed, 2);
});

test('barème : ramener le diamant rapporte toujours plus que s’arrêter au coffre', () => {
  const base: HeistResult = {
    success: false,
    time: 240,
    diamond: false,
    valuables: 0,
    vaultOpened: true,
    diamondTouched: true,
    arrests: 0,
    stats: {},
    replay: { dt: 0.25, ids: [], frames: [], events: [] },
  };
  for (const validated of [true, false]) {
    const stop = scoreHeist(base, 240, validated).total;
    const late = scoreHeist({ ...base, success: true, diamond: true, time: 239 }, 240, validated).total;
    assert.ok(late > stop, `validé=${validated} : ${late} > ${stop}`);
  }
});

test('salle : un client ne peut pas charger un plan arbitraire ; état conservé au retour dans un test ; plaques', () => {
  Date.now = () => now;
  try {
    const room = new Room('REGR');
    const wa = new FakeWS(),
      wb = new FakeWS();
    const a = room.join('sa', 'Alice', 0, wa as never) as SPlayer;
    const b = room.join('sb', 'Bob', 0, wb as never) as SPlayer;
    room.handle(b, { t: 'team', team: 0 });
    room.handle(a, { t: 'start' });
    const before = JSON.stringify(room.teams[0].level);
    const evil = createBaseLevel();
    evil.objects = evil.objects.filter((o) => o.kind !== 'valuable');
    room.handle(a, { t: 'edit', op: { t: 'load', level: evil }, opId: 1 });
    assert.equal(JSON.stringify(room.teams[0].level), before, 'chargement refusé');
    // Plaque sur le chemin
    room.handle(a, { t: 'edit', op: { t: 'place', kind: 'plate', x: 15, y: 15, props: { channel: 2 } }, opId: 2 });
    // Test à deux (solo : taille de l'équipe)
    room.handle(a, { t: 'test', action: 'start' });
    room.handle(b, { t: 'test', action: 'join' });
    const test = room.tests[0]!;
    advance(room, 2600);
    room.handle(a, { t: 'caught', by: 'x' });
    room.handle(a, { t: 'emp' });
    assert.equal(test.players.get(a.id)!.st, 1);
    // Sortir puis revenir ne lève pas l'arrestation et ne rend pas le brouilleur
    room.handle(a, { t: 'test', action: 'leave' });
    room.handle(a, { t: 'test', action: 'join' });
    const pa = test.players.get(a.id)!;
    assert.equal(pa.st, 1, 'toujours arrêtée');
    // Bob se déconnecte sur la plaque : elle se relâche
    for (let i = 0; i < 8; i++) room.handle(b, { t: 'pos', x: 15.5, y: 18.5 - i * 0.4, a: 0, m: 1, s: 0 });
    room.handle(b, { t: 'pos', x: 15.5, y: 15.5, a: 0, m: 1, s: 0 });
    advance(room, 100);
    assert.equal(test.dyn.ch[2], true, 'plaque enfoncée');
    room.disconnect(b, wb as never);
    advance(room, 100);
    // Bob hors ligne quitte le test (règle existante) ; la plaque n'est plus tenue
    assert.equal(test.dyn.ch[2], false, 'plaque relâchée');
  } finally {
    Date.now = realNow;
  }
});

test('reconnexion après la fin de son casse : le serveur renvoie la fin', () => {
  Date.now = () => now;
  try {
    const room = new Room('HEND');
    const wa = new FakeWS(),
      wb = new FakeWS();
    const a = room.join('sa', 'Alice', 0, wa as never) as SPlayer;
    const b = room.join('sb', 'Bob', 0, wb as never) as SPlayer;
    room.handle(b, { t: 'team', team: 1 });
    room.handle(a, { t: 'team', team: 0 });
    room.handle(a, { t: 'settings', settings: { heistTime: 150 } });
    room.handle(a, { t: 'start' });
    room.handle(a, { t: 'ready', ready: true });
    room.handle(b, { t: 'ready', ready: true });
    advance(room, 3100 + 7100);
    const hA = room.heists.find((h) => h.team === 0)!;
    hA.finish(true);
    room.disconnect(a, wa as never);
    const w2 = new FakeWS();
    room.join('sa', 'Alice', 0, w2 as never);
    assert.ok(w2.msgs.some((m) => m.t === 'hend' && m.h === hA.id), 'fin du casse renvoyée');
    assert.ok(w2.msgs.some((m) => m.t === 'heist' && m.info.role === 'spectator'), 'vue spectateur renvoyée');
  } finally {
    Date.now = realNow;
  }
});

test('serveur réel : requêtes malformées sans plantage', async () => {
  const port = 3300 + Math.floor(Math.random() * 500);
  const srv = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(port) }, stdio: 'pipe' });
  try {
    await new Promise<void>((res, rej) => {
      const to = setTimeout(() => rej(new Error('démarrage trop long')), 15000);
      srv.stdout.on('data', (d) => String(d).includes('serveur prêt') && (clearTimeout(to), res()));
    });
    const get = (path: string) =>
      new Promise<number>((res) => {
        const req = http.request({ host: '127.0.0.1', port, path, method: 'GET' }, (r) => {
          r.resume();
          res(r.statusCode ?? 0);
        });
        req.on('error', () => res(-1));
        req.end();
      });
    await get('//');
    await get('/%E0%A4%A');
    // hello piégé, trame géante, second hello
    await new Promise<void>((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'hello', name: { toString: 1 }, session: { a: 1 }, room: 5, look: 'x', create: true }));
        ws.send(JSON.stringify({ t: 'hello', session: 's2', name: 'Bis', create: true }));
        ws.send('x'.repeat(300 * 1024));
        setTimeout(res, 300);
      });
      ws.on('error', () => res());
      ws.on('close', () => res());
    });
    await new Promise((r) => setTimeout(r, 200));
    const status = await get('/health');
    assert.equal(status, 200, 'le serveur répond toujours');
  } finally {
    srv.kill();
  }
});
