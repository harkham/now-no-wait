// Robustesse : des milliers d'opérations d'édition aléatoires ou malformées ne doivent jamais
// faire planter le serveur ni rendre le plan invalide (coffre inaccessible, objets hors limites…).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GRID_H, GRID_W } from '../shared/constants';
import { applyEdit, applyPatch, type EditOp } from '../shared/edit';
import { rng } from '../shared/geometry';
import { cloneLevel, createBaseLevel, criticalIssue, footprint, inBuilding, levelCost } from '../shared/level';
import { buildPatrol } from '../shared/patrol';
import { presetLevel } from '../shared/presets';
import { World } from '../shared/world';

const KINDS = ['guard', 'camera', 'laser', 'gate', 'plate', 'lever', 'terminal', 'lockdoor', 'keycard', 'decor', 'vault', 'entry', 'valuable', 'nope'];

function randomOp(r: () => number, ids: string[]): EditOp {
  const x = Math.floor(r() * (GRID_W + 4)) - 2;
  const y = Math.floor(r() * (GRID_H + 4)) - 2;
  const cells = () => Array.from({ length: Math.floor(r() * 12) }, () => [Math.floor(r() * GRID_W), Math.floor(r() * GRID_H)] as [number, number]);
  const id = r() < 0.9 && ids.length ? ids[Math.floor(r() * ids.length)] : 'zz' + Math.floor(r() * 99);
  switch (Math.floor(r() * 9)) {
    case 0:
      return { t: 'tiles', cells: cells(), tile: Math.floor(r() * 6) };
    case 1:
      return { t: 'paint', cells: cells(), paint: Math.floor(r() * 7) - 1 };
    case 2:
      return { t: 'place', kind: KINDS[Math.floor(r() * KINDS.length)] as never, x, y, props: { dir: Math.floor(r() * 10), channel: Math.floor(r() * 5) - 1, vertical: r() < 0.5, color: 7, type: NaN } };
    case 3:
      return { t: 'move', id, x, y };
    case 4:
      return { t: 'set', id, props: { dir: 3, sweep: 9, channel: 1, invert: 'oui', speed: 2, loop: false, wait: 3 } };
    case 5:
      return { t: 'route', id, route: [...cells(), [NaN, 3] as never, 'x' as never] };
    case 6:
      return { t: 'remove', id };
    case 7:
      return { t: 'erase', cells: cells() };
    default:
      return { t: 'tiles', cells: [[x, y], [NaN, NaN] as never, null as never], tile: 2 };
  }
}

test('fuzz : opérations d’édition aléatoires', () => {
  for (const start of [createBaseLevel(), presetLevel('banque'), presetLevel('labo')]) {
    const r = rng(1234);
    const level = cloneLevel(start);
    const mirror = cloneLevel(start);
    for (let i = 0; i < 3000; i++) {
      const op = randomOp(
        r,
        level.objects.map((o) => o.id),
      );
      const res = applyEdit(level, op, 100);
      if (res.patch) applyPatch(mirror, res.patch);
      assert.equal(criticalIssue(level), null, `plan invalide après ${JSON.stringify(op)}`);
      assert.ok(levelCost(level) <= 100 || i === 0, 'budget respecté');
    }
    // Le miroir reconstruit à partir des patchs est identique au plan du serveur
    assert.deepEqual(mirror.tiles, level.tiles);
    assert.deepEqual(
      mirror.objects.map((o) => o.id).sort(),
      level.objects.map((o) => o.id).sort(),
    );
    // Tous les objets restent dans le bâtiment, et le monde se construit sans erreur
    for (const o of level.objects) for (const [x, y] of footprint(o)) assert.ok(inBuilding(x, y), `${o.kind} hors limites`);
    const w = new World(level);
    for (const g of w.guards) buildPatrol(level, g.o);
    assert.equal(level.objects.filter((o) => o.kind === 'vault').length, 1);
    assert.equal(level.objects.filter((o) => o.kind === 'entry').length, 1);
    assert.equal(level.objects.filter((o) => o.kind === 'valuable').length, 3);
  }
});
