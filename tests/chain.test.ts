// Casse en chaîne : étapes tenues chacune par un poste, fuite et contrats d'opérateurs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALARM_CUT, ESCAPE_TIME, JAM_TIME, SCORE } from '../shared/constants';
import { chainStages, crewContracts, PATROL_FIRST, PATROL_WARN, PIN_RISE, PIN_ZONE } from '../shared/crew';
import { levelFeatures, presetLevel } from '../shared/presets';
import type { HeistEvent, HeistPlayerInfo, S2C } from '../shared/protocol';
import { LAYER, postLayers, RUNNER, type Post } from '../shared/roles';
import { ARREST_FEE, EXPERT_BONUS, scoreHeist } from '../shared/scoring';
import { HeistInstance } from '../server/heist';
import { pickService } from './lockpick';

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

/** Musée, casse en chaîne : le Coureur entre, les autres postes demandés sont au van. */
function heist(posts: Post[] = ['guard', 'hacker', 'tech'], swap = false, expert = false) {
  const events: HeistEvent[] = [];
  const level = presetLevel('musee');
  const info = (post: Post, i: number): HeistPlayerInfo => ({ id: NAMES[post], name: NAMES[post], look: i, color: 0, post });
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level,
    levelName: 'Musée',
    startAt: now,
    duration: 240,
    players: [info('runner', 0)],
    operators: posts.map((p, i) => info(p, i + 1)),
    layers: { ...postLayers(posts.map((post) => ({ id: NAMES[post], post }))), run: RUNNER },
    features: levelFeatures('preset:musee', level),
    version: 0,
    swap,
    expert,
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
  const at = (id: string, target: string) => {
    const p = h.players.get(id)!;
    const pt = h.targetPoint(target, p)!;
    p.x = pt.x;
    p.y = pt.y;
  };
  const enter = (id: string) => {
    h.onSwitch(id);
    return h.players.get(id)!;
  };
  /** Branche un joueur (entré) à la console. */
  const plug = (id: string) => {
    const con = h.world.consoles[0].id;
    at(id, con);
    h.onAct(id, con);
    assert.equal(h.players.get(id)!.plug, con);
  };
  /** Assomme un garde (figé pour le test) avec le joueur donné, entré dans le bâtiment s'il le faut. */
  const knockOut = (id: string, gid: string) => {
    if (!h.players.has(id)) enter(id);
    const g = h.world.guards.find((x) => x.o.id === gid)!;
    (h.dyn.stops[gid] ??= []).push([h.t, h.t + 30, 0, 0]);
    advance(0.1);
    const p = h.players.get(id)!;
    const pose = h.world.guardPose(g, h.t, h.dyn);
    p.x = pose.x - Math.cos(pose.a) * 0.9;
    p.y = pose.y - Math.sin(pose.a) * 0.9;
    h.onAct(id, gid);
    advance(1.2);
    assert.ok(h.dyn.ko[gid], 'garde assommé');
  };
  advance(0.1);
  return { h, advance, at, enter, plug, knockOut, events };
}

test('étapes et contrats : seulement ceux des postes présents dans l’équipe', () => {
  const lv = { guards: 3, consoles: 1, lasers: 4 };
  assert.deepEqual(chainStages(['guard', 'hacker', 'tech'], lv), ['service', 'alarm', 'key']);
  assert.deepEqual(chainStages(['guard', 'hacker'], lv), ['alarm', 'key'], 'sans Technicien, la porte de service est ouverte');
  assert.deepEqual(chainStages(['hacker'], { ...lv, consoles: 0 }), [], 'sans console, pas d’alarme à couper');
  assert.deepEqual(crewContracts(['guard', 'hacker', 'tech'], lv), { guard: 2, tech: 1 });
  assert.deepEqual(crewContracts(['tech'], { ...lv, lasers: 1 }), { tech: 1 });
});

test('porte de service : fermée au départ ; seul le Technicien la crochète', () =>
  withClock(() => {
    const { h, advance, at, enter, events } = heist();
    const e = h.world.entry;
    assert.equal(h.dyn.sealed, true);
    assert.ok(h.world.solidAt(e.x, e.y, h.dyn), 'on ne passe pas');
    at('run', '@service');
    h.onAct('run', '@service');
    assert.equal(h.players.get('run')!.act, null, 'le Coureur ne peut pas');
    assert.ok(events.some((ev) => ev.k === 'deny' && ev.id === 'run'));
    enter('te');
    at('te', '@service');
    pickService(h, 'te', advance);
    assert.equal(h.dyn.sealed, false);
    assert.ok(!h.world.solidAt(e.x, e.y, h.dyn));
    assert.ok(events.some((ev) => ev.k === 'stage' && ev.stage === 'service' && ev.id === 'te'));
    assert.equal(h.snapshot().sealed, false);
  }));

test('serrure : relâcher dans la zone cale la goupille ; trop tôt elle retombe ; trop tard elle saute avec celle d’avant', () =>
  withClock(() => {
    const { h, advance, at, enter, events } = heist();
    enter('te');
    at('te', '@service');
    /** Soulever la goupille jusqu'à la hauteur `y` (0 à 1), puis relâcher. */
    const lift = (y: number) => {
      h.onAct('te', '@service');
      while (h.players.get('te')!.act && h.lock.h < y) advance(0.05);
      h.onAct('te', null);
    };
    lift(h.lock.z + PIN_ZONE / 2);
    h.patrol.next = Infinity; // pas de ronde dans ce test
    assert.equal(h.lock.n, 1, 'calée');
    assert.equal(h.snapshot().lock!.n, 1);
    lift(h.lock.z / 2);
    assert.equal(h.lock.n, 1, 'trop tôt : la goupille retombe, rien de perdu');
    lift(h.lock.z + PIN_ZONE / 2);
    assert.equal(h.lock.n, 2);
    lift(h.lock.z + PIN_ZONE + 0.02);
    assert.equal(h.lock.n, 1, 'trop tard : celle d’avant retombe aussi');
    // Maintenue jusqu'en haut : elle saute toute seule, sans attendre qu'on relâche.
    h.onAct('te', '@service');
    advance(PIN_RISE + 0.2);
    assert.equal(h.players.get('te')!.act, null);
    assert.equal(h.lock.n, 0);
    assert.deepEqual(
      events.filter((e) => e.k === 'pin').map((e) => (e.k === 'pin' ? e.r : '')),
      ['set', 'low', 'set', 'high', 'high'],
    );
    assert.equal(h.dyn.sealed, true);
  }));

test('serrure : une nouvelle zone à chaque essai raté (on ne la trouve pas seul à tâtons)', () =>
  withClock(() => {
    const { h, advance, at, enter } = heist();
    enter('te');
    at('te', '@service');
    const zones = new Set<number>();
    for (let i = 0; i < 6; i++) {
      zones.add(h.lock.z);
      h.onAct('te', '@service');
      advance(0.1);
      h.onAct('te', null);
    }
    assert.ok(zones.size > 1);
    assert.equal(h.lock.n, 0);
  }));

test('ronde : annoncée aux coéquipiers, puis le Technicien vu à la serrure perd toutes ses goupilles', () =>
  withClock(() => {
    const { h, advance, at, enter, events } = heist();
    enter('te');
    at('te', '@service');
    advance(PATROL_FIRST + 5);
    assert.ok(!events.some((e) => e.k === 'patrol'), 'pas de ronde avant le premier crochetage');
    for (let i = 0; i < 2; i++) {
      h.onAct('te', '@service');
      while (h.lock.h < h.lock.z + PIN_ZONE / 2) advance(0.05);
      h.onAct('te', null);
    }
    assert.equal(h.lock.n, 2);
    while (h.snapshot().lock!.pat !== 1) advance(0.1);
    advance(PATROL_WARN - 0.5);
    h.onAct('te', '@service');
    while (h.snapshot().lock!.pat !== 2) advance(0.05);
    advance(0.1);
    assert.ok(events.some((e) => e.k === 'spotted' && e.id === 'te'));
    assert.equal(h.lock.n, 0, 'tout est à refaire');
    assert.equal(h.players.get('te')!.act, null);
    // Lâcher la serrure pendant le passage : rien ne se passe.
    while (h.snapshot().lock!.pat) advance(0.1);
    assert.ok(events.some((e) => e.k === 'patrol' && e.ph === 0));
    pickService(h, 'te', advance);
    assert.equal(h.dyn.sealed, false);
    assert.equal(h.snapshot().lock, undefined, 'porte ouverte : plus de serrure ni de ronde');
  }));

test('porte de service sans Technicien : la chaîne s’adapte, l’entrée est ouverte', () =>
  withClock(() => {
    const { h } = heist(['guard', 'hacker']);
    assert.equal(h.dyn.sealed, false);
    assert.deepEqual([...h.todo], ['alarm', 'key']);
  }));

test('coffre verrouillé : alarme coupée à la console (Hacker) et clé volée au garde (Guetteur)', () =>
  withClock(() => {
    const { h, advance, at, enter, plug, events } = heist();
    at('run', 'vault');
    h.onAct('run', 'vault');
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'run' && e.msg.includes('Alarme')));
    h.onDial('run', 42);
    assert.equal(h.dialV, 0, 'le cadran ne tourne pas');
    // Alarme : le Hacker se branche et la coupe.
    enter('ha');
    plug('ha');
    h.onConsole('ha', 'alarm');
    advance(ALARM_CUT - 0.5);
    assert.ok(h.todo.has('alarm'), 'pas encore');
    advance(1);
    assert.ok(!h.todo.has('alarm'));
    assert.ok(events.some((e) => e.k === 'stage' && e.stage === 'alarm' && e.id === 'ha'));
    // Clé : le Guetteur déguisé baratine son porteur jusqu'au bout.
    const g = h.world.guards.find((x) => x.o.id === h.keyGuard)!;
    const gu = enter('gu');
    advance(0.5);
    const pose = h.world.guardPose(g, h.t, h.dyn);
    gu.x = pose.x + Math.cos(pose.a) * 0.9;
    gu.y = pose.y + Math.sin(pose.a) * 0.9;
    h.onAct('gu', g.o.id);
    assert.equal(gu.act?.target, g.o.id);
    advance(7);
    assert.ok(h.pockets.has(g.o.id), 'poches faites');
    // La clé est posée au sol : n'importe qui la prend, et la pose (G, les mains vides) pour un coéquipier.
    const key = h.items.find((i) => i.k === 'vaultkey')!;
    assert.ok(key, 'clé au sol');
    gu.x = key.x;
    gu.y = key.y;
    h.onAct('gu', key.id);
    assert.ok(!h.todo.has('key'), 'le Guetteur prend la clé');
    assert.equal(h.keyHolder, 'gu');
    h.onDrop('gu');
    const dropped = h.items.find((i) => i.k === 'vaultkey')!;
    assert.ok(dropped && !h.keyHolder, 'clé reposée au sol');
    const run = h.players.get('run')!;
    run.x = dropped.x;
    run.y = dropped.y;
    h.onAct('run', dropped.id);
    assert.equal(h.keyHolder, 'run');
    run.x = h.targetPoint('vault')!.x;
    run.y = h.targetPoint('vault')!.y;
    assert.equal(h.vaultBlock(), '');
    h.onDial('run', 42);
    assert.equal(h.dialV, 42, 'le cadran tourne enfin');
  }));

test('console : seul le Hacker s’y branche et coupe l’alarme ; se débrancher interrompt', () =>
  withClock(() => {
    const { h, advance, at, enter, plug } = heist();
    const te = enter('te');
    at('te', h.world.consoles[0].id);
    h.onAct('te', h.world.consoles[0].id);
    assert.equal(te.plug, '', 'le Technicien ne peut pas se brancher');
    const ha = enter('ha');
    plug('ha');
    h.onConsole('ha', 'alarm');
    advance(ALARM_CUT - 1);
    assert.ok(h.todo.has('alarm'));
    assert.ok(ha.job);
    h.onPos('ha', ha.x + 2, ha.y, 0, 1, 0);
    assert.equal(ha.job, null, 'débranché : travail perdu');
    plug('ha');
    h.onConsole('ha', 'alarm');
    advance(ALARM_CUT + 0.3);
    assert.ok(!h.todo.has('alarm'));
  }));

test('clé du coffre : assommer son porteur la fait tomber par terre', () =>
  withClock(() => {
    const { h, advance, knockOut, events } = heist();
    knockOut('gu', h.keyGuard);
    assert.ok(h.todo.has('key'), 'la clé est au sol, pas encore ramassée');
    const key = h.items.find((i) => i.k === 'vaultkey')!;
    assert.ok(key, 'la clé tombe par terre');
    const run = h.players.get('run')!;
    run.x = key.x;
    run.y = key.y;
    h.onAct('run', key.id);
    assert.ok(!h.todo.has('key'), 'ramassée');
    assert.equal(run.carry, null, 'sans occuper les mains');
  }));

test('fuite : le Hacker branché brouille une fois l’appel à la police', () =>
  withClock(() => {
    const { h, advance, at, enter, plug, events } = heist(['hacker']);
    const ha = enter('ha');
    plug('ha');
    h.onConsole('ha', 'jam');
    assert.ok(!events.some((e) => e.k === 'jam'), 'pas avant la fuite');
    h.todo.clear();
    h.combo = null;
    at('run', 'vault');
    h.onAct('run', 'vault');
    advance(8);
    assert.ok(h.escapeUntil > 0, 'coffre percé, fuite lancée');
    const until = h.escapeUntil;
    h.onConsole('ha', 'jam');
    assert.equal(h.escapeUntil, until + JAM_TIME);
    h.onConsole('ha', 'jam');
    assert.equal(h.escapeUntil, until + JAM_TIME, 'une seule fois');
    assert.equal(ha.stats.powers, 1);
    assert.ok(h.escapeUntil - h.t > ESCAPE_TIME - 8, 'du temps en plus');
  }));

test('contrats : poches du Guetteur, lasers du Technicien ; payés au butin', () =>
  withClock(() => {
    const { h, advance, at, enter, knockOut, events } = heist();
    const te = enter('te');
    // Laser : un coupé à la pince (une seule par casse).
    const la = h.world.lasers[0].o.id;
    at('te', la);
    h.onAct('te', la);
    advance(3);
    assert.ok(events.some((e) => e.k === 'contract' && e.post === 'tech'));
    // Assommer n'est pas faire les poches.
    knockOut('gu', h.world.guards[1].o.id);
    assert.equal(h.pockets.size, 0);
    assert.deepEqual(h.snapshot().ct, { guard: [0, 2], tech: [1, 1] });
    const res = h.result();
    assert.deepEqual(res.contracts, ['tech']);
    const { lines } = scoreHeist(res, true);
    assert.equal(lines.filter((l) => l.label.startsWith('Contrat')).reduce((a, l) => a + l.amount, 0), SCORE.contract);
  }));

test('départ du van : les complices restés dans le bâtiment coûtent des frais', () =>
  withClock(() => {
    const { h, enter } = heist();
    const gu = enter('gu');
    const v = h.world.vault;
    gu.x = v.x - 1;
    gu.y = v.y + 1;
    h.finish(true);
    assert.equal(h.result().left, 1);
    const { lines } = scoreHeist(h.result(), true);
    assert.ok(lines.some((l) => l.label === 'Complices abandonnés' && l.amount === -ARREST_FEE));
  }));

test('clé du coffre : un garde tiré au hasard ; les autres n’ont rien sur eux', () =>
  withClock(() => {
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(heist().h.keyGuard);
    assert.ok(seen.size > 1, 'pas toujours le même porteur');
    const { h, knockOut, events } = heist();
    const other = h.world.guards.find((g) => g.o.id !== h.keyGuard)!.o.id;
    knockOut('gu', other);
    assert.ok(!h.items.some((i) => i.k === 'vaultkey'), 'pas de clé sur lui');
    assert.ok(events.some((e) => e.k === 'takedown' && !e.key));
  }));

test('changement de poste (moins de 4) : tous les postes ont leur étape, on prend un personnage libre', () =>
  withClock(() => {
    const { h, at, advance, events } = heist(['guard'], true);
    assert.deepEqual([...h.todo], ['service', 'alarm', 'key'], 'étapes de tous les postes, même non tenus');
    assert.ok(h.info('operator').swap);
    // Au van : le Guetteur devient Hacker et voit les caméras.
    h.onPost('gu', 'hacker', 0);
    assert.equal(h.operators.get('gu')!.info.post, 'hacker');
    assert.ok(h.layers.gu & LAYER.CAMERAS);
    assert.ok(events.some((e) => e.k === 'post' && e.id === 'gu' && e.post === 'hacker'));
    // Poste tenu par un autre, ou Coureur depuis le van : refusé.
    h.onPost('run', 'hacker', 0);
    assert.equal(h.players.get('run')!.info.post, 'runner');
    h.onPost('gu', 'runner', 0);
    assert.equal(h.operators.get('gu')!.info.post, 'hacker');
    // Sur le terrain : le joueur devient Technicien au van, sans y remonter ; le Coureur reste sur place.
    const body = h.players.get('run')!;
    const [x, y] = [body.x, body.y];
    h.onPost('run', 'tech', 0);
    assert.equal(h.operators.get('run')!.info.post, 'tech');
    assert.equal(h.players.get('park:runner'), body, 'le Coureur, laissé sur place');
    assert.deepEqual([body.x, body.y], [x, y]);
    // Le Technicien sort et crochète la porte de service.
    h.onSwitch('run');
    assert.equal(h.players.get('run')!.info.post, 'tech');
    at('run', '@service');
    pickService(h, 'run', advance);
    assert.equal(h.dyn.sealed, false);
    // Le Coureur laissé : n'importe qui le reprend, là où il est (ici, l'opérateur au van).
    h.onPost('gu', 'runner', 0);
    assert.equal(h.players.get('gu'), body);
    assert.equal(body.info.post, 'runner');
    assert.ok(!h.players.has('park:runner') && !h.operators.has('gu'));
    // Du terrain au terrain : le Technicien reprend le Coureur ; le Technicien reste à la porte de service.
    h.onPost('gu', 'hacker', 0);
    h.onPost('run', 'runner', 0);
    assert.equal(h.players.get('run'), body);
    assert.equal(h.players.get('park:tech')!.info.post, 'tech');
  }));

test('changement de poste : le Guetteur laissé sur place garde son déguisement ; à 4, impossible', () =>
  withClock(() => {
    const { h, enter } = heist(['guard'], true);
    const gu = enter('gu');
    assert.ok(gu.dg > 0, 'déguisé');
    h.onPost('gu', 'hacker', 0);
    assert.equal(h.operators.get('gu')!.info.post, 'hacker', 'dans le bâtiment : Hacker au van');
    assert.equal(h.players.get('park:guard'), gu);
    assert.ok(gu.dg > 0, 'le Guetteur laissé reste déguisé');
    assert.equal(enter('gu').dg, -1, 'Hacker : pas de déguisement');
    h.onPost('gu', 'guard', 0);
    assert.equal(h.players.get('gu'), gu, 'le Guetteur repris');
    assert.ok(gu.dg > 0, 'toujours déguisé');
    const four = heist().h;
    four.onPost('gu', 'hacker', 0);
    assert.equal(four.operators.get('gu')!.info.post, 'guard');
  }));

test('changement de poste : on ne voit que la couche de son poste (pas celles des postes non tenus)', () =>
  withClock(() => {
    const { h } = heist(['guard'], true);
    assert.equal(h.layers.gu, LAYER.GUARDS, 'Guetteur seul au van : seulement les gardes');
    h.onPost('gu', 'hacker', 0);
    assert.equal(h.layers.gu, LAYER.CAMERAS);
    h.onPost('gu', 'tech', 0);
    assert.equal(h.layers.gu, LAYER.LASERS);
  }));

test('le Coureur remonte au van depuis le trottoir ; il y surveille les gardes', () =>
  withClock(() => {
    const { h } = heist();
    const run = h.players.get('run')!;
    assert.ok(h.world.isOutside(run.x, run.y), 'au départ, sur le trottoir');
    h.onSwitch('run');
    assert.ok(h.operators.has('run'), 'au van');
    assert.equal(h.layers.run, LAYER.GUARDS, 'les gardes, comme au terrain, avec le pouvoir de les retourner');
    h.onSwitch('run');
    assert.ok(h.players.has('run'), 'ressorti');
  }));

test('objets de valeur : tout le monde les vole ; laissé sur place, le Coureur garde l’objet en main', () =>
  withClock(() => {
    const { h, at, enter } = heist(['guard'], true);
    const v = h.items.find((i) => i.k === 'valuable')!;
    enter('gu');
    at('gu', v.id);
    h.onAct('gu', v.id);
    assert.equal(v.c, 'gu', 'le Guetteur le prend');
    h.onDrop('gu');
    assert.equal(v.c, null, 'et le lâche');
    at('run', v.id);
    h.onAct('run', v.id);
    assert.equal(v.c, 'run', 'le Coureur le prend');
    h.onSwitch('run');
    assert.ok(h.players.has('run'), 'pas de van les mains pleines');
    h.onPost('run', 'tech', 0);
    assert.equal(v.c, 'park:runner', 'le Coureur laissé garde l’objet');
    h.onPost('run', 'runner', 0);
    assert.equal(v.c, 'run', 'repris, avec l’objet');
  }));

test('changement de poste : un corps laissé sur place se fait arrêter (le serveur le surveille)', () =>
  withClock(() => {
    const { h, advance, events } = heist(['guard'], true);
    h.onPost('run', 'guard', 0);
    assert.ok(events.some((e) => e.k === 'deny' && e.id === 'run'), 'Guetteur tenu par un autre joueur');
    h.onPost('run', 'tech', 0);
    const body = h.players.get('park:runner')!;
    advance(1);
    assert.equal(body.st, 0, 'sur le trottoir, personne ne le voit');
    const g = h.world.guards.find((x) => !x.o.role && !x.o.reserve)!;
    const q = h.world.guardPose(g, h.t, h.dyn);
    body.x = q.x;
    body.y = q.y;
    advance(0.1);
    assert.equal(body.st, 1, 'un garde le touche : arrêté');
    assert.ok(events.some((e) => e.k === 'arrest' && e.id === 'park:runner'));
  }));

test('mode Expert : une arrestation fait rater le casse (en Normal, on repart du van)', () =>
  withClock(() => {
    const normal = heist();
    normal.h.onCaught('run', 'camera');
    assert.equal(normal.h.players.get('run')!.st, 1, 'arrêté');
    assert.equal(normal.h.done, 0, 'Normal : le casse continue');
    const { h } = heist(undefined, false, true);
    assert.equal(h.info('robber').expert, true);
    h.onCaught('run', 'camera');
    assert.equal(h.done, 2, 'Expert : casse raté');
    const r = h.result();
    assert.equal(r.cause, 'arrest');
    assert.equal(r.expert, true);
  }));

test('mode Expert : un Leurre démasqué fait rater le casse', () =>
  withClock(() => {
    const { h, enter } = heist(undefined, false, true);
    const gu = enter('gu');
    assert.ok(gu.dg > 0, 'déguisé');
    h.onPos('gu', gu.x, gu.y, 0, 0, 0, 0);
    assert.equal(h.done, 2);
    assert.equal(h.result().cause, 'unmask');
  }));

test('mode Expert : butin majoré, rien quand il n’y a rien', () =>
  withClock(() => {
    const { h } = heist(undefined, false, true);
    const r = h.result();
    assert.equal(scoreHeist(r, true).total, 0, 'rien volé : pas de bonus');
    r.diamond = true;
    r.time = 240;
    const normal = scoreHeist({ ...r, expert: false }, true).total;
    const { lines, total } = scoreHeist(r, true);
    assert.equal(total, Math.round(normal * (1 + EXPERT_BONUS)));
    assert.ok(lines.some((l) => l.label === 'Mode Expert'));
  }));
