// Rôles « Oreillette » : un Coureur aveugle, des opérateurs au van avec leurs pouvoirs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMP_CHARGES } from '../shared/constants';
import { ALL_LAYERS, assignRoles, empCharges, LAYER, POWER_COOLDOWN, POWER_TIME, roleInfo, RUNNER } from '../shared/roles';
import { HeistInstance } from '../server/heist';
import { presetLevel } from '../shared/presets';

const union = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a | b, 0);

test('un seul opérateur voit tout ; seul, le cambrioleur voit tout et garde son brouilleur', () => {
  assert.deepEqual(assignRoles(['a']), { a: ALL_LAYERS });
  assert.equal(roleInfo(ALL_LAYERS, false), null);
  assert.equal(roleInfo(ALL_LAYERS, true)?.name, 'Opérateur');
  assert.equal(roleInfo(RUNNER, false)?.name, 'Coureur');
  assert.equal(empCharges(ALL_LAYERS, EMP_CHARGES), EMP_CHARGES);
  assert.equal(empCharges(RUNNER, EMP_CHARGES), 0, 'le Coureur guidé n’a pas de brouilleur');
});

test('deux opérateurs : gardes d’un côté, électronique de l’autre, et on échange', () => {
  const r1 = assignRoles(['a', 'b'], 0);
  const r2 = assignRoles(['a', 'b'], 1);
  assert.deepEqual(Object.values(r1).sort(), [LAYER.GUARDS, LAYER.CAMERAS | LAYER.LASERS]);
  assert.equal(r2.a, r1.b);
  assert.equal(r2.b, r1.a);
});

test('trois opérateurs ou plus : une menace chacun, toutes couvertes', () => {
  for (const n of [3, 4, 5]) {
    const ids = Array.from({ length: n }, (_, i) => 'p' + i);
    const r = assignRoles(ids, n);
    assert.equal(union(r), ALL_LAYERS, `${n} opérateurs : toutes les menaces sont vues par quelqu’un`);
  }
});

function heist(nOps: number) {
  const level = presetLevel('banque');
  const mk = (id: string) => ({ id, name: id, look: 0, team: 0 });
  const ops = Array.from({ length: nOps }, (_, i) => mk('op' + i));
  const layers = assignRoles(ops.map((o) => o.id));
  if (nOps) layers.run = RUNNER;
  return new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: 'Banque',
    team: 0,
    startAt: Date.now() - 1000,
    duration: 120,
    players: [mk('run')],
    operators: ops,
    layers,
    version: 0,
    send: () => {},
    onEnd: () => {},
  });
}

test('le Coureur est seul dans le bâtiment, les opérateurs reçoivent les infos', () => {
  const h = heist(3);
  const info = h.info('operator');
  assert.deepEqual(
    info.players.map((p) => p.id),
    ['run'],
  );
  assert.equal(info.operators.length, 3);
  assert.equal(info.layers.run, RUNNER);
  assert.equal(h.players.get('run')!.emp, 0);
  assert.ok(h.audience().includes('op0'), 'les opérateurs suivent le casse');
});

test('pouvoirs : seulement sur sa couche, effet temporaire, puis recharge', () => {
  const h = heist(3);
  const hacker = Object.keys(h.layers).find((id) => h.layers[id] === LAYER.CAMERAS)!;
  const lookout = Object.keys(h.layers).find((id) => h.layers[id] === LAYER.GUARDS)!;
  const cam = h.world.cams[0];
  const guard = h.world.guards[0];
  // Le Guetteur ne peut pas couper une caméra
  h.onPower(lookout, cam.o.id);
  assert.equal(h.world.camState(cam, h.t, h.dyn).on, true);
  // Le Hacker, si
  h.onPower(hacker, cam.o.id);
  assert.equal(h.world.camState(cam, h.t, h.dyn).on, false, 'caméra coupée');
  assert.equal(h.snapshot().pw[cam.o.id] - h.t < POWER_TIME.camera + 0.01, true);
  // Recharge : un second pouvoir est refusé
  const until = h.powers[cam.o.id];
  h.onPower(hacker, cam.o.id);
  assert.equal(h.powers[cam.o.id], until, 'pouvoir en recharge');
  assert.ok(h.snapshot().cd[hacker] >= h.t + POWER_COOLDOWN - 0.1);
  // Diversion : le garde regarde derrière lui
  const before = h.world.guardPose(guard, h.t, h.dyn).a;
  h.onPower(lookout, guard.o.id);
  const after = h.world.guardPose(guard, h.t, h.dyn).a;
  assert.ok(Math.abs(Math.abs(after - before) - Math.PI) < 0.2, 'garde retourné');
  assert.equal(h.result().stats[hacker].powers, 1);
  // Le Coureur n'a pas de pouvoir
  h.onPower('run', guard.o.id);
  assert.equal(h.result().stats.run.powers, 0);
});

test('arrestation du Coureur par une menace invisible : comptée pour la distinction', () => {
  const h = heist(2);
  const guard = h.level.objects.find((o) => o.kind === 'guard')!;
  h.onCaught('run', guard.id);
  assert.equal(h.players.get('run')!.stats.blind, 1);
});
