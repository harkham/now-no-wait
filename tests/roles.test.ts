// Rôles « Oreillette » : un Coureur aveugle, des opérateurs au van avec leurs pouvoirs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMP_CHARGES } from '../shared/constants';
import { ALL_LAYERS, empCharges, LAYER, postLayers, POWER_COOLDOWN, POWER_TIME, roleInfo, RUNNER, type Post } from '../shared/roles';
import { HeistInstance } from '../server/heist';
import { presetLevel } from '../shared/presets';

const union = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a | b, 0);

test('un seul opérateur voit tout ; seul, le cambrioleur voit tout et garde son brouilleur', () => {
  assert.deepEqual(postLayers([{ id: 'a', post: 'hacker' }]), { a: ALL_LAYERS });
  assert.equal(roleInfo(ALL_LAYERS, false), null);
  assert.equal(roleInfo(ALL_LAYERS, true)?.name, 'Opérateur');
  const solo = roleInfo(ALL_LAYERS, true, 'hacker');
  assert.deepEqual([solo?.name, solo?.sees], ['Hacker', 'toute la sécurité'], 'il garde le nom de son poste');
  assert.equal(roleInfo(RUNNER, false)?.name, 'Coureur');
  assert.equal(empCharges(ALL_LAYERS, EMP_CHARGES), EMP_CHARGES);
  assert.equal(empCharges(RUNNER, EMP_CHARGES), 0, 'le Coureur guidé n’a pas de brouilleur');
});

test('postes : chacun sa menace, celles qu’aucun poste ne couvre sont vues par tous', () => {
  const r = postLayers([
    { id: 'g', post: 'guard' },
    { id: 'h', post: 'hacker' },
  ]);
  assert.deepEqual(r, { g: LAYER.GUARDS | LAYER.LASERS, h: LAYER.CAMERAS | LAYER.LASERS });
  assert.equal(roleInfo(r.g, true, 'guard')?.sees, 'les gardes et les lasers');
  const full = postLayers([
    { id: 'g', post: 'guard' },
    { id: 'h', post: 'hacker' },
    { id: 't', post: 'tech' },
    { id: 'g2', post: 'guard' },
  ]);
  assert.deepEqual(full, { g: LAYER.GUARDS, h: LAYER.CAMERAS, t: LAYER.LASERS, g2: LAYER.GUARDS });
  assert.equal(union(full), ALL_LAYERS);
});

function heist(nOps: number) {
  const level = presetLevel('banque');
  const mk = (id: string) => ({ id, name: id, look: 0, team: 0 });
  const ops = Array.from({ length: nOps }, (_, i) => mk('op' + i));
  const posts: Post[] = ['guard', 'hacker', 'tech'];
  const layers = postLayers(ops.map((o, i) => ({ id: o.id, post: posts[i % 3] })));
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
  // Le Coureur voit les gardes devant lui, mais pas les caméras.
  const cam = h.level.objects.find((o) => o.kind === 'camera')!;
  h.onCaught('run', cam.id);
  assert.equal(h.players.get('run')!.stats.blind, 1);
});
