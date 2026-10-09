// Règles avancées (shared/rules.ts) sur le banc d'essai, l'Hôtel des ventes Valmont : gardes particuliers, binôme,
// paliers d'alerte, verrière, façons d'ouvrir le coffre, défis.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BARATIN_TIME, ESCAPE_TIME } from '../shared/constants';
import { levelFeatures, presetLevel, TESTBED } from '../shared/presets';
import type { HeistEvent, HeistPlayerInfo, S2C } from '../shared/protocol';
import { LAYER, postLayers, RUNNER, type Post } from '../shared/roles';
import {
  ALERT_POLICE,
  BLAST_RADIUS,
  CHARGE_DELAY,
  CHARGE_PLANT,
  DRILL_NOISE,
  DRILL_TIME,
  FEAT_BONUS,
  FEATS,
  nextRadio,
  ROPE_TIME,
  WARY_TIME,
} from '../shared/rules';
import { scoreHeist } from '../shared/scoring';
import type { GuardRole } from '../shared/types';
import { HeistInstance } from '../server/heist';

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

const NAMES: Record<Post, string> = { runner: 'run', guard: 'gu', hacker: 'ha', tech: 'te' };

/** Le banc d'essai : le Coureur sur le trottoir, les opérateurs au van (sans Technicien : la porte de service est ouverte). */
function heist(posts: Post[] = ['guard', 'hacker']) {
  const events: HeistEvent[] = [];
  const level = presetLevel(TESTBED);
  const info = (post: Post, i: number): HeistPlayerInfo => ({ id: NAMES[post], name: NAMES[post], look: i, color: 0, post });
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: 'Valmont',
    startAt: now,
    duration: 240,
    players: [info('runner', 0)],
    operators: posts.map((p, i) => info(p, i + 1)),
    layers: { ...postLayers(posts.map((post) => ({ id: NAMES[post], post }))), run: RUNNER },
    features: levelFeatures(`preset:${TESTBED}`, level),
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
  const p = (id: string) => h.players.get(id)!;
  const put = (id: string, x: number, y: number) => {
    p(id).x = x;
    p(id).y = y;
  };
  const at = (id: string, target: string) => {
    const pt = h.targetPoint(target, p(id))!;
    put(id, pt.x, pt.y);
  };
  const guard = (role: GuardRole) => h.world.guards.find((g) => g.o.role === role)!;
  /** Fige un garde là où il est (pour le test) et renvoie sa pose. */
  const freeze = (gid: string) => {
    (h.dyn.stops[gid] ??= []).push([h.t, h.t + 60, 0, 0]);
    advance(0.1);
    const g = h.world.guards.find((x) => x.o.id === gid)!;
    return h.world.guardPose(g, h.t, h.dyn);
  };
  /** Place un joueur dans le dos du garde, à `d` cases. */
  const behind = (id: string, pose: { x: number; y: number; a: number }, d = 0.9, side = 0) => {
    put(id, pose.x - Math.cos(pose.a) * d - Math.sin(pose.a) * side, pose.y - Math.sin(pose.a) * d + Math.cos(pose.a) * side);
  };
  advance(0.2);
  p('run').immuneUntil = 0;
  return { h, advance, p, put, at, guard, freeze, behind, events };
}

test('banc d’essai : hors campagne, tous les gardes particuliers, une verrière et deux outils', () => {
  const l = presetLevel(TESTBED);
  const roles = l.objects.flatMap((o) => (o.kind === 'guard' && o.role ? [o.role] : []));
  assert.deepEqual(new Set(roles), new Set(['chief', 'dog', 'staff', 'monitor']));
  assert.equal(l.objects.filter((o) => o.kind === 'guard' && o.pair === 1).length, 2, 'un binôme');
  assert.ok(l.objects.some((o) => o.kind === 'guard' && o.reserve), 'un renfort');
  const sky = l.objects.find((o) => o.kind === 'skylight');
  assert.ok(sky && sky.kind === 'skylight' && l.tiles[sky.ly * 32 + sky.lx] === 0, 'l’échelle est dehors');
  assert.deepEqual(l.objects.filter((o) => o.kind === 'tool').map((o) => (o.kind === 'tool' ? o.type : -1)).sort(), [0, 1]);
  assert.ok(l.rules?.tiers && l.rules.vaultWays && l.rules.feats?.length);
  // Les autres bâtiments n'ont aucune règle avancée (les premiers de la campagne ont seulement des défis).
  for (const k of ['bijouterie', 'musee', 'banque']) assert.ok(!presetLevel(k).rules?.tiers && !presetLevel(k).rules?.vaultWays && !presetLevel(k).rules?.stages, k);
});

test('entrée du personnel : fermée tant qu’on n’a pas le badge de l’employé ; ses poches le font tomber', () =>
  withClock(() => {
    const { h, advance, p, at, guard, behind, events } = heist();
    const green = h.world.lockdoors.find((d) => d.color === 1)!;
    assert.ok(!h.dyn.unlocked[green.id], 'le badge vert est sur l’employé : la porte reste fermée');
    const staff = guard('staff');
    // Pas figé : le baratin, lui, l'arrête sur place.
    const pose = h.world.guardPose(staff, h.t, h.dyn);
    h.onSwitch('gu');
    assert.ok(p('gu').dg > 0, 'déguisé');
    // Face à lui : le baratin, jusqu'au bout.
    behind('gu', pose, -1);
    h.onAct('gu', staff.o.id);
    advance(BARATIN_TIME + 0.3);
    const ev = events.find((e) => e.k === 'pocket');
    assert.ok(ev && ev.k === 'pocket' && ev.card === 1, 'le badge vert dans ses poches');
    const card = h.items.find((i) => i.k === 'card')!;
    at('run', card.id);
    h.onAct('run', card.id);
    assert.ok(h.keys.has(1));
    at('run', green.id);
    h.onAct('run', green.id);
    assert.ok(h.dyn.unlocked[green.id], 'ouverte');
  }));

test('verrière : on monte par l’échelle, on descend par la corde (les mains vides)', () =>
  withClock(() => {
    const { h, advance, p, at, events } = heist();
    const sky = h.world.skylights[0];
    const rope = '@rope:' + sky.id;
    at('run', rope);
    assert.ok(h.world.isOutside(p('run').x, p('run').y));
    h.onAct('run', rope);
    advance(ROPE_TIME + 0.2);
    assert.deepEqual([p('run').x, p('run').y], [sky.x + 0.5, sky.y + 0.5], 'sous la verrière');
    assert.ok(h.roofEntry);
    assert.ok(events.some((e) => e.k === 'rope' && e.down));
    // Les mains pleines, on ne remonte pas.
    p('run').carry = 'diamond';
    h.onAct('run', rope);
    assert.equal(p('run').act, null);
    assert.ok(events.some((e) => e.k === 'deny'));
  }));

test('chef de la sécurité : pas de baratin, il voit à travers le déguisement ; à deux dans son dos, sa clé ouvre le coffre sans bruit', () =>
  withClock(() => {
    const { h, advance, p, at, guard, freeze, behind, events } = heist();
    const chief = guard('chief');
    const pose = freeze(chief.o.id);
    h.onSwitch('gu');
    p('gu').immuneUntil = 0;
    // De face, déguisé : pas de baratin.
    behind('gu', pose, -1);
    h.onAct('gu', chief.o.id);
    assert.ok(!h.dyn.stops[chief.o.id].some((s) => s[1] - s[0] > 5.5 && s[1] - s[0] < 7), 'pas de baratin');
    // Seul dans son dos : trop costaud.
    behind('gu', pose);
    h.onAct('gu', chief.o.id);
    assert.ok(!h.dyn.ko[chief.o.id]);
    assert.ok(events.some((e) => e.k === 'deny' && /coéquipier/.test(e.msg)));
    // Avec le Coureur dans son dos aussi : maîtrisé, la clé tombe.
    behind('run', pose, 0.9, 0.5);
    h.onAct('gu', chief.o.id);
    assert.ok(h.dyn.ko[chief.o.id]);
    const key = h.items.find((i) => i.k === 'vaultkey')!;
    at('run', key.id);
    h.onAct('run', key.id);
    assert.equal(h.keyHolder, 'run');
    at('run', '@vkey');
    h.onAct('run', '@vkey');
    assert.ok(h.dyn.vaultOpen);
    assert.equal(h.vaultHow, 'key');
    assert.equal(h.escapeUntil, 0, 'sans bruit : pas de police');
    assert.ok(events.some((e) => e.k === 'vault' && e.silent));
    // Le chef, lui, arrête le Leurre déguisé (et son déguisement ne le protège pas).
    const g2 = heist();
    const c2 = g2.guard('chief');
    const p2 = g2.freeze(c2.o.id);
    g2.h.onSwitch('gu');
    g2.p('gu').immuneUntil = 0;
    g2.behind('gu', p2, -1.5);
    g2.h.onCaught('gu', c2.o.id);
    assert.equal(g2.p('gu').st, 1, 'arrêté malgré le déguisement');
    // Défis : la clé du chef, et pas « Sans violence ».
    h.finish(true);
    const r = h.result();
    assert.ok(r.feats?.includes('key'));
    assert.ok(!r.feats?.includes('pacifist'));
    const line = scoreHeist(r, true).lines.find((l) => l.label.includes(FEATS.key.name));
    assert.equal(line?.amount, FEAT_BONUS);
  }));

test('chien : on ne l’assomme pas ; il flaire la piste et la remonte (méfiance)', () =>
  withClock(() => {
    const { h, advance, p, put, guard, freeze, behind, events } = heist();
    const dog = guard('dog');
    const pose = freeze(dog.o.id);
    h.onSwitch('gu');
    behind('gu', pose);
    h.onAct('gu', dog.o.id);
    assert.ok(!h.dyn.ko[dog.o.id]);
    assert.ok(events.some((e) => e.k === 'deny' && /chien/.test(e.msg)));
    // Le Coureur passe tout près : la piste est fraîche, le chien la remonte jusqu'à lui.
    h.dyn.stops[dog.o.id].at(-1)![1] = h.t;
    put('gu', 3.5, 9.5);
    const q = h.world.guardPose(dog, h.t, h.dyn);
    put('run', q.x + 0.6, q.y);
    advance(0.6);
    put('run', q.x + 2.5, q.y);
    advance(0.5);
    assert.ok(events.some((e) => e.k === 'bark'), 'il aboie');
    assert.ok(h.dyn.lures[dog.o.id]?.length, 'il suit la piste');
    assert.equal(h.alertLvl, 1, 'méfiance');
    // Le chien vous sent même déguisé ou dans la fumée : il arrête.
    h.dyn.smokes.push({ x: p('run').x, y: p('run').y, r: 3, t0: h.t, t1: h.t + 10 });
    p('run').immuneUntil = 0;
    h.onCaught('run', dog.o.id);
    assert.equal(p('run').st, 1);
  }));

test('employé de nuit : il n’arrête personne mais donne l’alerte ; la police arrive et le renfort se lève', () =>
  withClock(() => {
    const { h, advance, p, guard, events } = heist();
    const staff = guard('staff');
    const reserve = h.world.guards.find((g) => g.o.reserve)!;
    assert.ok((h.dyn.sleep[reserve.o.id] ?? 0) > 1e8, 'le renfort dort');
    const before = h.world.guardPose(reserve, h.t, h.dyn);
    h.onCaught('run', staff.o.id);
    assert.equal(p('run').st, 0, 'l’employé n’arrête pas');
    h.onSpot('run', staff.o.id);
    assert.equal(h.alertLvl, 2);
    assert.ok(Math.abs(h.escapeUntil - (h.t + ALERT_POLICE)) < 0.2, 'la police est appelée');
    assert.ok(events.some((e) => e.k === 'reinforce' && e.guards.includes(reserve.o.id)));
    advance(3);
    const after = h.world.guardPose(reserve, h.t, h.dyn);
    assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 1, 'le renfort part');
    advance(ALERT_POLICE);
    assert.ok(h.police && h.done === 2, 'la police est arrivée');
  }));

test('opérateur vidéo : les caméras qu’il regarde donnent l’alerte sans arrêter ; assommé, elles ne servent plus', () =>
  withClock(() => {
    const { h, advance, p, guard, freeze, behind } = heist();
    const cam = h.world.cams[0].o.id;
    h.onCaught('run', cam);
    assert.equal(p('run').st, 0, 'une caméra n’arrête pas');
    const mon = guard('monitor');
    const pose = freeze(mon.o.id);
    h.onSwitch('gu');
    behind('gu', pose);
    h.onAct('gu', mon.o.id);
    assert.ok(h.dyn.ko[mon.o.id]);
    advance(0.2);
    assert.ok(h.world.cams.every((c) => h.dyn.ovr[c.o.id]), 'plus personne ne regarde les écrans');
    h.onSpot('run', cam);
    assert.equal(h.alertLvl, 0, 'pas d’alerte');
    // Une autre partie : l'opérateur à son poste, une caméra repère le Coureur : l'alerte.
    const g2 = heist();
    g2.h.onSpot('run', g2.h.world.cams[0].o.id);
    assert.equal(g2.h.alertLvl, 2);
  }));

test('binôme : si l’un ne répond plus à la radio, l’autre donne l’alerte et va voir', () =>
  withClock(() => {
    const { h, advance, events } = heist();
    const [a, b] = h.world.guards.filter((g) => g.o.pair === 1);
    h.dyn.sleep[a.o.id] = 1e9;
    advance(nextRadio(h.t) - h.t + 0.2);
    const ev = events.find((e) => e.k === 'radio');
    assert.ok(ev && ev.k === 'radio' && ev.guard === b.o.id && ev.partner === a.o.id);
    assert.equal(h.alertLvl, 2);
    assert.ok(h.dyn.lures[b.o.id]?.length, 'il va voir');
    // Les deux debout : pas d'alerte au prochain appel.
    const g2 = heist();
    g2.advance(nextRadio(g2.h.t) - g2.h.t + 0.2);
    assert.ok(!g2.events.some((e) => e.k === 'radio'));
    assert.equal(g2.h.alertLvl, 0);
  }));

test('paliers : une arrestation, la méfiance ; une deuxième pendant la méfiance, l’alerte ; sinon, retour au calme', () =>
  withClock(() => {
    const { h, advance, p, guard } = heist();
    const chief = guard('chief').o.id;
    h.onCaught('run', chief);
    assert.equal(h.alertLvl, 1);
    assert.equal(h.done, 0, 'pas de casse raté');
    advance(WARY_TIME + 0.5);
    assert.equal(h.alertLvl, 0, 'retour au calme');
    advance(12);
    p('run').immuneUntil = 0;
    h.onCaught('run', chief);
    assert.equal(h.alertLvl, 1);
    h.onSwitch('gu');
    p('gu').immuneUntil = 0;
    h.onCaught('gu', chief);
    assert.equal(h.alertLvl, 2, 'deuxième faute : l’alerte');
    assert.equal(h.maxAlert, 2);
  }));

test('paliers : un corps découvert donne l’alerte, le casse continue', () =>
  withClock(() => {
    const { h, advance, guard, freeze, behind, events } = heist();
    const staff = guard('staff');
    const pose = freeze(staff.o.id);
    h.onSwitch('gu');
    behind('gu', pose);
    h.onAct('gu', staff.o.id);
    assert.ok(h.dyn.ko[staff.o.id]);
    // Le chef regarde le corps.
    const chief = guard('chief');
    const body = h.items.find((i) => i.k === 'body')!;
    const cp = h.world.guardPose(chief, h.t, h.dyn);
    (h.dyn.stops[chief.o.id] ??= []).push([h.t, h.t + 30, body.x, body.y]);
    body.x = cp.x + 2;
    body.y = cp.y;
    (h.dyn.stops[chief.o.id] as number[][]).at(-1)![2] = body.x;
    (h.dyn.stops[chief.o.id] as number[][]).at(-1)![3] = body.y;
    advance(0.8);
    assert.ok(events.some((e) => e.k === 'body'));
    assert.equal(h.alertLvl, 2);
    assert.equal(h.done, 0, 'le casse continue');
    assert.ok(!h.bodyFound);
  }));

test('perceuse : le coffre cède peu à peu, chaque bruit attire les gardes ; l’alarme sonne', () =>
  withClock(() => {
    const { h, advance, p, at, events } = heist();
    const drill = h.items.find((i) => i.k === 'drill')!;
    at('run', drill.id);
    h.onAct('run', drill.id);
    assert.equal(p('run').carry, drill.id);
    at('run', '@drill');
    h.onAct('run', '@drill');
    advance(DRILL_TIME + 0.5);
    assert.ok(h.dyn.vaultOpen);
    assert.equal(h.vaultHow, 'drill');
    assert.ok(events.filter((e) => e.k === 'noise').length >= Math.floor(DRILL_TIME / DRILL_NOISE) - 1, 'du bruit');
    assert.ok(h.escapeUntil > 0, 'l’alarme du coffre');
    assert.ok(h.alertLvl >= 1, 'méfiance');
  }));

test('charge explosive : posée, elle saute ; le coffre s’ouvre, l’alerte, et qui est trop près est arrêté', () =>
  withClock(() => {
    const { h, advance, p, at, events } = heist();
    const charge = h.items.find((i) => i.k === 'charge')!;
    at('run', charge.id);
    h.onAct('run', charge.id);
    at('run', '@charge');
    h.onAct('run', '@charge');
    advance(CHARGE_PLANT + 0.2);
    assert.ok(h.bomb, 'posée');
    assert.equal(p('run').carry, null);
    assert.ok(Math.hypot(p('run').x - h.bomb!.x, p('run').y - h.bomb!.y) < BLAST_RADIUS, 'resté trop près');
    advance(CHARGE_DELAY);
    assert.ok(h.dyn.vaultOpen);
    assert.equal(h.vaultHow, 'boom');
    assert.equal(h.alertLvl, 2);
    assert.equal(p('run').st, 1, 'soufflé par l’explosion');
    assert.ok(events.some((e) => e.k === 'boom' && e.hit.includes('run')));
    assert.ok(h.escapeUntil > 0 && h.escapeUntil <= h.t + ESCAPE_TIME);
  }));

test('les autres bâtiments ne changent pas : un corps vu fait rater, une caméra arrête', () =>
  withClock(() => {
    const level = presetLevel('musee');
    const h = new HeistInstance({
      id: 'h',
      mode: 'real',
      level,
      levelName: 'Musée',
      startAt: now,
      duration: 240,
      players: [{ id: 'run', name: 'run', look: 0, color: 0, post: 'runner' }],
      operators: [{ id: 'ha', name: 'ha', look: 1, color: 0, post: 'hacker' }],
      layers: { run: RUNNER, ha: LAYER.CAMERAS },
      features: levelFeatures('preset:musee', level),
      version: 0,
      send: () => {},
      onEnd: () => {},
    });
    now += 200;
    h.tick();
    h.players.get('run')!.immuneUntil = 0;
    h.onCaught('run', h.world.cams[0].o.id);
    assert.equal(h.players.get('run')!.st, 1);
    assert.equal(h.alertLvl, 0, 'pas de paliers');
    assert.equal(h.result().feats, undefined);
  }));
