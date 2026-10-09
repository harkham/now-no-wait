// Test d'intégration du serveur : salle, conception, test de plan, mécanismes, casse et score.
// Horloge simulée : on remplace Date.now pour avancer le temps sans attendre.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { COUNT_COOLDOWN, COUNT_TIME, TILE } from '../shared/constants';
import { levelWeather } from '../shared/weather';
import { CAMPAIGN, presetLevel } from '../shared/presets';
import type { C2S, S2C } from '../shared/protocol';
import { LAYER, RUNNER } from '../shared/roles';
import { TALENT_XP } from '../shared/talents';
import { Room, type SPlayer } from '../server/room';
import { getStats, resetStatsCache } from '../server/stats';

// Progression des joueurs écrite dans un dossier jetable.
process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-data-'));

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
  const inst = [room.heist, room.test].find((h) => h?.players.has(pl.p.id))!;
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
  const room = new Room('TEST', 'atelier');
  const a = join(room, 'Alice');
  assert.equal(room.phase, 'design', 'l’Atelier s’ouvre directement sur l’éditeur');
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
  const lvl = room.plan.level;
  assert.equal(lvl.objects.filter((o) => o.kind === 'gate').length, 1, 'grille posée');
  assert.equal(lvl.objects.filter((o) => o.kind === 'lever').length, 1, 'levier posé');
  const versionBefore = room.plan.version;

  a.send({ t: 'test', action: 'start' });
  const test = room.test!;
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
  assert.equal(room.test, null, 'test terminé');
  assert.equal(room.plan.validated, versionBefore, 'plan validé');
  const hend = a.ws.last('hend')!;
  assert.equal(hend.validated, true);
  // Une modification invalide la validation
  edit({ t: 'place', kind: 'plate', x: 5, y: 12, props: { channel: 2 } });
  assert.notEqual(room.plan.validated, room.plan.version);
});

test('tableau : on dessine au van pendant le casse, pas dans le bâtiment', () => {
  const room = new Room('BORD');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  a.send({ t: 'start' });
  const h = room.heist!;
  assert.deepEqual(a.ws.last('heist')?.info.board, []);
  // Compte à rebours : pas encore de tableau
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'arrow', pts: [1, 1, 2, 2] } } });
  assert.equal(h.board.length, 0);
  advance(room, 13100);
  assert.ok(h.t >= 0, 'le casse a commencé sans attendre');
  // Tracés : un trait, une flèche, un texte ; les formes invalides sont refusées
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'line', pts: [5, 5, 6, 6, 7, 5] } } });
  b.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'arrow', pts: [10, 10, 12, 12] } } });
  b.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'text', pts: [99, -3], text: '  Garde ici <b>  ' } } });
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'line', pts: [5, 5] } } });
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'text', pts: [5, 5], text: '   ' } } });
  assert.equal(h.board.length, 3);
  const [line, arrow, text] = h.board;
  assert.equal(line.by, a.p.id, 'l’auteur est fixé par le serveur');
  assert.deepEqual(text.pts, [32, 0], 'dans la grille');
  assert.equal(text.text, 'Garde ici <b>');
  assert.equal(a.ws.all('draw').length, 3, 'chacun reçoit les tracés');
  // Gomme : seulement ses propres tracés
  a.send({ t: 'draw', op: { k: 'del', id: arrow.id } });
  assert.equal(h.board.length, 3, 'on n’efface pas le tracé d’un autre');
  b.send({ t: 'draw', op: { k: 'del', id: arrow.id } });
  assert.deepEqual(h.board.map((s) => s.id), [line.id, text.id]);
  // Pas dans le bâtiment
  a.send({ t: 'switch' });
  assert.equal(h.players.has(a.p.id), true);
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'arrow', pts: [5, 5, 6, 6] } } });
  a.send({ t: 'draw', op: { k: 'clear' } });
  assert.equal(h.board.length, 2, 'pas depuis le bâtiment');
  b.send({ t: 'draw', op: { k: 'clear' } });
  assert.equal(h.board.length, 0);
});

test('tableau désactivé au salon : pas de tracés', () => {
  const room = new Room('NOBD');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  assert.equal(room.settings.board, 1, 'activé par défaut');
  b.send({ t: 'settings', settings: { board: 0 } });
  assert.equal(room.settings.board, 1, 'seul l’hôte le règle');
  a.send({ t: 'settings', settings: { board: 0 } });
  a.send({ t: 'start' });
  const h = room.heist!;
  assert.equal(a.ws.last('heist')?.info.board, undefined);
  advance(room, 13100);
  assert.ok(h.t >= 0);
  a.send({ t: 'draw', op: { k: 'add', s: { id: '', by: '', k: 'arrow', pts: [3, 3, 4, 4] } } });
  assert.equal(h.board.length, 0);
});

test('signaux et compte à rebours : un ordre typé pour toute l’équipe, un « maintenant ! » partagé', () => {
  const room = new Room('SIGN');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  a.send({ t: 'mark', x: 3, y: 4, k: 'stop' });
  assert.deepEqual(b.ws.last('mark'), { t: 'mark', id: a.p.id, x: 3, y: 4, k: 'stop' });
  a.send({ t: 'mark', x: 1, y: 1, k: 'nimporte' as never });
  assert.equal(b.ws.last('mark')?.k, undefined, 'un ordre inconnu devient un simple point');
  a.send({ t: 'count' });
  assert.equal(b.ws.all('count').length, 0, 'pas au salon');
  a.send({ t: 'start' });
  a.send({ t: 'count' });
  const c = b.ws.last('count')!;
  assert.equal(c.id, a.p.id);
  assert.equal(c.at, now + COUNT_TIME * 1000, 'maintenant dans COUNT_TIME s, à l’heure du serveur');
  b.send({ t: 'count' });
  assert.equal(b.ws.all('count').length, 1, 'pas deux à la fois');
  now += COUNT_COOLDOWN * 1000;
  b.send({ t: 'count' });
  assert.equal(b.ws.all('count').length, 2);
});

test('nom de l’équipe : choisi par l’hôte, nettoyé, partagé avec tous', () => {
  const room = new Room('NOMS');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  b.send({ t: 'crew', name: 'Les Intrus' });
  assert.equal(room.crewName, '', 'seul l’hôte nomme l’équipe');
  a.send({ t: 'crew', name: '   Les   Renards   de la nuit et du brouillard  ' });
  assert.equal(room.crewName, 'Les Renards de la nuit e', 'espaces resserrés, longueur limitée');
  assert.equal(b.ws.last('room')?.room.crew, room.crewName);
});

test('statistiques : chaque casse est compté par bâtiment, avec ses arrestations', () => {
  resetStatsCache();
  const room = new Room('STAT');
  const a = join(room, 'Alice');
  join(room, 'Bob');
  a.send({ t: 'start' });
  advance(room, 10100);
  const h = room.heist!;
  h.emit({ k: 'arrest', id: 'x', by: h.world.guards[0]?.o.id ?? 'x', x: 5.5, y: 6.5 });
  h.finish(false);
  advance(room, 7000);
  const s = getStats(room.levelKey);
  assert.equal(s.plays, 1);
  assert.equal(s.wins, 0);
  assert.equal(s.fails.time, 1, 'raté au chrono');
  assert.deepEqual(s.arrests.at(-1)?.slice(0, 3), [5.5, 6.5, h.world.guards.length ? 'guard' : 'other']);
});

test('lampe torche : de nuit toujours, de jour jamais ; annoncée dans la fiche du casse', () => {
  const room = new Room('TRCH');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  a.p.progress.cleared = CAMPAIGN.length; // l'hôte a fini la campagne : tout est ouvert
  a.send({ t: 'pick', key: 'preset:horlogerie' });
  a.send({ t: 'start' });
  assert.equal(a.ws.last('heist')?.info.torch, true);
  assert.equal(b.ws.last('heist')?.info.torch, true);
  const day = new Room('NOTR');
  const c = join(day, 'Chloé');
  join(day, 'Dan');
  c.send({ t: 'start' });
  assert.equal(c.ws.last('heist')?.info.torch, undefined, 'la Boutique se cambriole de jour');
});

test('à moins de quatre, personne n’a besoin de choisir son poste : sans Coureur, l’hôte part Coureur', () => {
  const room = new Room('AUTO');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  b.send({ t: 'post', post: 'runner' }); // Bob prend le Coureur, Alice récupère son poste
  a.send({ t: 'post', post: 'hacker' });
  b.send({ t: 'post', post: 'tech' });
  assert.ok(![...room.players.values()].some((p) => p.post === 'runner'), 'plus de Coureur');
  a.send({ t: 'start' });
  assert.equal(room.phase, 'heist', 'le casse part quand même');
  assert.equal(a.p.post, 'runner', 'l’hôte est parti Coureur');
});

test('météo : fixée par le plan ; de jour, pas de lampe torche même activée, et la météo annoncée dans la fiche du casse', () => {
  assert.equal(levelWeather(presetLevel('boutique')), 'day', 'le premier bâtiment se cambriole de jour');
  assert.equal(levelWeather(presetLevel('horlogerie')), 'night');
  const room = new Room('WTHR');
  const a = join(room, 'Alice');
  join(room, 'Bob');
  a.send({ t: 'start' });
  const info = a.ws.last('heist')?.info;
  assert.equal(info?.weather, 'day');
  assert.equal(info?.torch, undefined, 'sans objet de jour');
  const night = new Room('NGHT');
  const c = join(night, 'Chloé');
  join(night, 'Dan');
  c.p.progress.cleared = CAMPAIGN.length;
  c.send({ t: 'pick', key: 'preset:horlogerie' });
  c.send({ t: 'start' });
  assert.equal(c.ws.last('heist')?.info.weather, undefined, 'la nuit ne s’annonce pas');
  assert.equal(c.ws.last('heist')?.info.torch, true);
});

test('mode développeur : l’hôte force la météo et la saison du prochain casse ; sinon, celles du plan', () => {
  const room = new Room('OVRD');
  const a = join(room, 'Alice');
  join(room, 'Bob');
  a.send({ t: 'pick', key: 'preset:horlogerie' });
  a.send({ t: 'override', weather: 'day', season: 'winter' });
  assert.equal(room.override.weather, undefined, 'hors mode dev : rien');
  a.p.dev = true;
  a.send({ t: 'override', weather: 'day', season: 'winter' });
  assert.equal(room.override.weather, 'day');
  assert.equal(room.override.season, 'winter');
  a.send({ t: 'start' });
  const info = a.ws.last('heist')?.info;
  assert.equal(info?.weather, 'day', 'météo forcée');
  assert.equal(info?.level.season, 'winter', 'saison forcée');
  assert.equal(info?.torch, undefined, 'de jour, pas de lampe torche');
  assert.equal(presetLevel('horlogerie').weather, undefined, 'le plan lui-même ne change pas');
});

test('un Coureur, des opérateurs : arrestation, retour au van, exigences du bâtiment suivant', () => {
  const room = new Room('ARRT');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  const c = join(room, 'Chloé');
  const all = [a, b, c];
  // Pas de conception : le casse démarre directement
  a.send({ t: 'start' });
  assert.equal(room.phase, 'heist');
  const hA = room.heist!;
  assert.equal(hA.players.size, 0, 'tout le monde part du van, le Coureur compris');
  assert.equal(hA.operators.size, 3, 'trois opérateurs au van');
  assert.equal(hA.levelName, 'Boutique Souvenirs', 'premier bâtiment de la campagne');
  const runner = a;
  assert.equal(runner.p.post, 'runner', 'le Coureur est le joueur à ce poste');
  const op = all.find((x) => x !== runner)!;
  assert.equal(op.ws.last('heist')?.info.role, 'operator');
  assert.equal(runner.ws.last('heist')?.info.role, 'operator');
  advance(room, 13100);
  // Le Coureur sort du van quand il veut
  runner.send({ t: 'switch' });
  assert.equal(hA.players.has(runner.p.id), true, 'le Coureur est entré');
  assert.equal(runner.ws.last('heist')?.info.role, 'robber');
  advance(room, 2000); // fin de l'immunité à la sortie du van
  // Le Coureur se fait prendre : seul dans le bâtiment, il repart vite du van
  walk(room, runner, 15.5, 15.5);
  runner.send({ t: 'caught', by: 'camera' });
  assert.equal(hA.players.get(runner.p.id)!.st, 1, 'Coureur arrêté');
  assert.equal(hA.dyn.alarms.length, 1, 'alarme déclenchée');
  assert.ok(op.ws.all('hev').some((m) => m.ev.k === 'arrest'), 'les opérateurs voient l’arrestation');
  advance(room, 2700);
  const pa = hA.players.get(runner.p.id)!;
  assert.equal(pa.st, 0, 'retour au van');
  assert.ok(hA.world.isOutside(pa.x, pa.y), 'dehors, près du van');
  // Un opérateur ne peut pas bouger dans le bâtiment
  op.send({ t: 'pos', x: 15.5, y: 16, a: 0, m: 1, s: 0 });
  assert.equal(hA.players.has(op.p.id), false);
  // Fin du casse : un seul calcul des résultats
  hA.finish(false);
  advance(room, 8000);
  assert.equal(room.phase, 'results');
  assert.equal(room.history.length, 1, 'résultats calculés une seule fois');
  const r = room.history[0];
  // Rien volé, une arrestation : le butin ne descend pas sous zéro
  assert.equal(r.total, 0);
  assert.equal(room.score, 0);
  assert.equal(r.heist.arrests, 1);
  assert.equal(a.ws.all('round').length, 1, 'un seul message de fin de manche');
  // L'hôte choisit le Musée (débloqué) : il faut un Hacker niveau 1 (Chloé, au poste de Hacker)
  a.p.progress.cleared = CAMPAIGN.indexOf('musee');
  a.send({ t: 'pick', key: 'preset:musee' });
  b.send({ t: 'pick', key: 'preset:labo' });
  assert.equal(room.levelKey, 'preset:musee', 'seul l’hôte choisit');
  assert.equal(c.p.post, 'hacker');
  a.send({ t: 'next' });
  assert.equal(room.phase, 'results', 'exigence non remplie : on reste aux résultats');
  assert.ok(a.ws.last('toast')?.msg.includes('Hacker niv. 1'));
  c.p.progress.xp.hacker = TALENT_XP[0];
  a.send({ t: 'next' });
  assert.equal(room.phase, 'heist');
  assert.equal(room.round, 2);
  assert.equal(room.heist!.operators.has(runner.p.id), true, 'le Coureur repart du van');
  advance(room, 13100);
  runner.send({ t: 'switch' });
  assert.equal(room.heist!.players.has(runner.p.id), true, 'même Coureur toute la partie');
  assert.deepEqual(room.heist!.layers[b.p.id], LAYER.GUARDS, 'à moins de 4, chacun ne voit que sa couche : pour les lasers, on prend le poste de Technicien');
  assert.equal(room.heist!.levelName, 'Musée des Beaux-Arts');
  assert.equal(room.heist!.layers[[...room.heist!.players.keys()][0]], RUNNER, 'hors entraînement, le Coureur ne voit que les gardes (devant lui)');
  assert.equal(room.heist!.hints, undefined);
});

test('entraînement : lancé seul depuis l’accueil, d’abord au van en Technicien ; le Coureur finit, diamant seul, vue du vrai casse', () => {
  const room = new Room('TUTO', 'game', true);
  const a = join(room, 'Alice');
  a.send({ t: 'start' });
  let h = room.heist!;
  assert.equal(h.levelName, 'Entraînement · Technicien');
  assert.ok(h.operators.has(a.p.id) && [...h.players.keys()].every((id) => id.startsWith('npc:')), 'seul au van (avec ses complices joués par le serveur)');
  assert.equal(room.join('s-Bob', 'Bob', 0, new FakeWS() as never), 'L’entraînement se joue seul');
  assert.equal(room.players.size, 1);
  // Dernier rôle : le Coureur, sur son petit plan.
  const last = new Room('TUTO2', 'game', true);
  const b = join(last, 'Bob');
  last.tutoStage = 3;
  b.send({ t: 'start' });
  h = last.heist!;
  assert.equal(h.levelName, 'Entraînement · Coureur');
  assert.deepEqual([...h.operators.keys()], ['npc:lulu'], 'seule Lulu, complice jouée par le serveur, est au van');
  assert.equal(h.layers[b.p.id], RUNNER, 'le Coureur a sa vue du vrai casse');
  assert.deepEqual(h.items.map((i) => i.k), ['diamond', 'valuable'], 'le diamant et un objet de valeur');
});

test('fin de mission : on enchaîne sur un autre bâtiment tant que l’hôte ne termine pas', () => {
  const room = new Room('SUIT');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  a.send({ t: 'start' });
  for (let round = 1; round <= 3; round++) {
    assert.equal(room.phase, 'heist');
    assert.equal(room.round, round);
    advance(room, 13100);
    room.heist!.finish(false);
    advance(room, 8000);
    assert.equal(room.phase, 'results');
    if (round < 3) a.send({ t: 'next' });
  }
  b.send({ t: 'finish' });
  assert.equal(room.phase, 'results', 'seul l’hôte termine');
  a.send({ t: 'finish' });
  assert.equal(room.phase, 'final');
  assert.equal(room.history.length, 3);
});

test('reconnexion : même session, même joueur', () => {
  const room = new Room('RECO');
  const a = join(room, 'Alice');
  join(room, 'Bob');
  a.send({ t: 'start' });
  room.disconnect(a.p, a.ws as never);
  assert.equal(room.players.get(a.p.id)!.ws, null);
  const ws2 = new FakeWS();
  const again = room.join('s-Alice', 'Alice', 0, ws2 as never) as SPlayer;
  assert.equal(again.id, a.p.id, 'même identifiant');
  assert.ok(['robber', 'operator'].includes(ws2.last('heist')?.info.role ?? ''), 'le casse est renvoyé à la reconnexion');
  // Un inconnu ne peut pas rejoindre en cours de partie
  const late = room.join('s-Zoé', 'Zoé', 0, new FakeWS() as never);
  assert.equal(typeof late, 'string');
});

test('Laboratoire Zéro : badge → porte à badge → levier → grille du coffre', () => {
  const room = new Room('LABO', 'atelier');
  const a = join(room, 'Alice');
  a.send({ t: 'preset', key: 'labo' });
  a.send({ t: 'test', action: 'start' });
  const test = room.test!;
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

test('départ volontaire : un joueur s’en va, l’hôte dissout la partie', () => {
  const room = new Room('QUIT');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  const c = join(room, 'Chloé');
  assert.equal(room.leave(c.p, c.ws as never), false, 'un joueur qui part ne dissout rien');
  assert.equal(room.players.size, 2);
  a.send({ t: 'start' });
  assert.ok(room.heist, 'casse en cours');
  assert.equal(room.leave(a.p, a.ws as never), true, 'l’hôte dissout la partie');
  assert.equal(room.closed, true);
  assert.equal(room.heist, null, 'le casse est arrêté');
  assert.equal(room.players.size, 0);
  const err = b.ws.last('error');
  assert.equal(err?.fatal, true, 'les autres sont renvoyés à l’accueil');
  assert.equal(a.ws.last('error'), undefined, 'l’hôte ne reçoit pas le message');
});

test('Atelier : un seul joueur, les autres sont refusés', () => {
  const room = new Room('ATQT', 'atelier');
  join(room, 'Alice');
  assert.equal(room.join('sb', 'Bob', 0, new FakeWS() as never), 'L’Atelier se joue seul');
  assert.equal(room.players.size, 1);
});

test('salle : de 2 à 4 joueurs, pas de casse en solo', () => {
  const room = new Room('DUO');
  const a = join(room, 'Alice');
  a.send({ t: 'start' });
  assert.equal(room.heist, null, 'seul : pas de casse');
  assert.match(a.ws.last('toast')?.msg ?? '', /au moins 2 joueurs/);
  for (const n of ['Bob', 'Chloé', 'Dan']) join(room, n);
  assert.equal(room.join('s-Eve', 'Eve', 0, new FakeWS() as never), 'La salle est pleine');
  a.send({ t: 'start' });
  assert.ok(room.heist, 'à 4 : le casse part');
});

test('difficulté : l’hôte choisit Expert ; l’initiation reste en Normal', () => {
  const room = new Room('XPRT');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  assert.equal(room.settings.expert, 0, 'Normal par défaut');
  b.send({ t: 'settings', settings: { expert: 1 } });
  assert.equal(room.settings.expert, 0, 'seul l’hôte règle la difficulté');
  a.send({ t: 'settings', settings: { expert: 1 } });
  assert.equal(room.settings.expert, 1);
  a.send({ t: 'start' });
  assert.equal(room.heist!.expert, true);
  const init = new Room('INIT');
  const c = join(init, 'Chloé');
  join(init, 'Dan');
  c.send({ t: 'settings', settings: { expert: 1 } });
  c.send({ t: 'pick', key: 'preset:initiation' });
  assert.equal(init.levelKey, 'preset:initiation');
  c.send({ t: 'start' });
  assert.equal(init.heist!.expert, false, 'initiation : toujours en Normal');
});

test('recommencer la mission : l’hôte relance le casse en cours, même manche', () => {
  const room = new Room('RSTR');
  const a = join(room, 'Alice');
  const b = join(room, 'Bob');
  a.send({ t: 'start' });
  advance(room, 13100);
  const first = room.heist!;
  b.send({ t: 'restart' });
  assert.equal(room.heist, first, 'seul l’hôte peut recommencer');
  a.send({ t: 'restart' });
  assert.notEqual(room.heist, first);
  assert.equal(room.phase, 'heist');
  assert.equal(room.round, 1);
  assert.equal(room.score, 0);
  assert.equal(b.ws.last('heist')?.info.id, room.heist!.id, 'chacun reçoit le nouveau casse');
});

test('couleurs : chacun la sienne, jamais deux fois la même', () => {
  const room = new Room('COLR');
  const a = join(room, 'A');
  const b = join(room, 'B');
  assert.notEqual(a.p.color, b.p.color);
  // Couleur préférée déjà prise : le serveur en donne une libre.
  const c = room.join('s-C', 'C', 0, new FakeWS() as never, false, 's-C', a.p.color) as SPlayer;
  assert.ok(![a.p.color, b.p.color].includes(c.color));
  // Changer pour une couleur prise : refusé ; pour une libre : accepté.
  const before = b.p.color;
  b.send({ t: 'color', color: a.p.color });
  assert.equal(b.p.color, before);
  b.send({ t: 'color', color: 7 });
  assert.equal(b.p.color, 7);
  assert.equal(b.ws.last('room')!.room.players.find((p) => p.id === b.p.id)!.color, 7);
});
