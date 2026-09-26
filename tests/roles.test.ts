// Rôles « Oreillette » : répartition des couches de sécurité et effets côté serveur.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EMP_CHARGES } from '../shared/constants';
import { ALL_LAYERS, assignRoles, empCharges, HACKER_EMP, LAYER, roleInfo, workSpeed } from '../shared/roles';
import { HeistInstance } from '../server/heist';
import { presetLevel } from '../shared/presets';

const union = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a | b, 0);

test('seul : aucun rôle, on voit tout', () => {
  assert.deepEqual(assignRoles(['a']), { a: ALL_LAYERS });
  assert.equal(roleInfo(ALL_LAYERS), null);
  assert.equal(empCharges(ALL_LAYERS, EMP_CHARGES), EMP_CHARGES);
  assert.equal(workSpeed(ALL_LAYERS), 1);
});

test('à deux : gardes d’un côté, électronique de l’autre, et on échange à chaque manche', () => {
  const r1 = assignRoles(['a', 'b'], 0);
  const r2 = assignRoles(['a', 'b'], 1);
  assert.deepEqual(Object.values(r1).sort(), [LAYER.GUARDS, LAYER.CAMERAS | LAYER.LASERS]);
  assert.equal(r2.a, r1.b);
  assert.equal(r2.b, r1.a);
});

test('rotation : en trois manches, chacun a tenu les trois rôles', () => {
  const ids = ['a', 'b', 'c'];
  for (const id of ids) {
    const seen = new Set([0, 1, 2].map((shift) => assignRoles(ids, shift)[id]));
    assert.equal(seen.size, 3, id);
  }
});

test('à trois ou plus : une menace chacun, toutes couvertes', () => {
  for (const n of [3, 4, 5, 6]) {
    const ids = Array.from({ length: n }, (_, i) => 'p' + i);
    const r = assignRoles(ids, n);
    assert.equal(union(r), ALL_LAYERS, `${n} joueurs : toutes les menaces sont vues par quelqu’un`);
    for (const m of Object.values(r)) assert.ok([LAYER.GUARDS, LAYER.CAMERAS, LAYER.LASERS].includes(m as 1 | 2 | 4));
  }
});

test('avantages : IEM au Hacker seulement, Technicien plus rapide', () => {
  assert.equal(empCharges(LAYER.CAMERAS, EMP_CHARGES), HACKER_EMP);
  assert.equal(empCharges(LAYER.GUARDS, EMP_CHARGES), 0);
  assert.equal(empCharges(LAYER.LASERS, EMP_CHARGES), 0);
  assert.ok(workSpeed(LAYER.LASERS) > 1);
  assert.equal(workSpeed(LAYER.GUARDS), 1);
});

function heist(mode: 'real' | 'test', n: number) {
  const level = presetLevel('banque');
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, look: 0, team: 0 }));
  return new HeistInstance({
    id: 'h',
    mode,
    level,
    levelName: 'Banque',
    team: 0,
    startAt: Date.now() - 1000,
    duration: 120,
    players,
    layers: mode === 'real' ? assignRoles(players.map((p) => p.id)) : undefined,
    version: 0,
    send: () => {},
    onEnd: () => {},
  });
}

test('vrai casse à trois : rôles transmis aux clients et appliqués', () => {
  const h = heist('real', 3);
  const info = h.info('robber');
  assert.equal(union(info.layers), ALL_LAYERS);
  for (const [id, m] of Object.entries(info.layers)) assert.equal(h.players.get(id)!.emp, empCharges(m, EMP_CHARGES));
});

test('test de plan : pas de rôles', () => {
  const h = heist('test', 3);
  for (const m of Object.values(h.info('robber').layers)) assert.equal(m, ALL_LAYERS);
});

test('arrestation par une menace invisible : comptée pour la distinction', () => {
  const h = heist('real', 3);
  const guard = h.level.objects.find((o) => o.kind === 'guard')!;
  const blindId = Object.entries(h.layers).find(([, m]) => !(m & LAYER.GUARDS))![0];
  const seerId = Object.entries(h.layers).find(([, m]) => m & LAYER.GUARDS)![0];
  h.onCaught(blindId, guard.id);
  h.onCaught(seerId, guard.id);
  assert.equal(h.players.get(blindId)!.stats.blind, 1);
  assert.equal(h.players.get(seerId)!.stats.blind, 0);
});
