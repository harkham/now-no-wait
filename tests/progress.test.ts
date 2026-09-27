// Progression : argent des casses, talents, exigences des bâtiments, dégaines, mode développeur, enregistrement sur le serveur.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { CAMPAIGN, INITIATION, PRESET_SPECS, REQUIREMENTS } from '../shared/presets';
import { afterHeist, emptyProgress, LOOK_COUNT, looksUnlocked } from '../shared/progress';
import type { S2C } from '../shared/protocol';
import { buyTalent, emptyTalents, MAX_TALENT, missing, reqText, TALENT_COST } from '../shared/talents';
import { TUTO_STAGES } from '../shared/tutorial';
import { deleteProgress, getProgress, resetProgressCache, setProgress } from '../server/progress';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-progress-'));
resetProgressCache();

let now = 1_700_000_000_000;
const realNow = Date.now;

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

function advance(room: Room, ms: number) {
  for (let t = 0; t < ms; t += 50) {
    now += 50;
    room.tick();
  }
}

test('campagne : treize bâtiments, tous les plans tout prêts sauf l’entraînement', () => {
  assert.equal(CAMPAIGN.length, 13);
  assert.deepEqual([...CAMPAIGN, ...TUTO_STAGES.map((st) => st.level), INITIATION].sort(), Object.keys(PRESET_SPECS).sort());
});

test('talents : achat au prix du niveau suivant, jusqu’au niveau 5', () => {
  let p = emptyProgress();
  assert.equal(buyTalent(p, 'hacker'), 'Pas assez d’argent');
  p = afterHeist(p, 2_000_000, true);
  assert.deepEqual([p.money, p.wins], [2_000_000, 1]);
  p = afterHeist(p, 100_000, false);
  assert.deepEqual([p.money, p.wins], [2_100_000, 1], 'un casse raté rapporte quand même son butin');
  const q = buyTalent(p, 'hacker');
  assert.ok(typeof q === 'object');
  assert.equal(q.talents.hacker, 1);
  assert.equal(q.money, 2_100_000 - TALENT_COST[0]);
  assert.equal(p.talents.hacker, 0, 'la progression d’origine n’est pas modifiée');
  let r = { ...emptyProgress(), money: 1e9 };
  for (let i = 0; i < MAX_TALENT; i++) r = buyTalent(r, 'guard') as typeof r;
  assert.equal(r.talents.guard, MAX_TALENT);
  assert.equal(buyTalent(r, 'guard'), 'Niveau maximum atteint');
  assert.equal(looksUnlocked(emptyProgress(), false), LOOK_COUNT, 'toutes les dégaines dès le départ');
});

test('exigences : le bon poste, au bon niveau', () => {
  const t = (o: Partial<ReturnType<typeof emptyTalents>>) => ({ ...emptyTalents(), ...o });
  const req = REQUIREMENTS.casino;
  assert.deepEqual(req, { hacker: 3, guard: 2 });
  assert.deepEqual(missing(undefined, []), []);
  assert.deepEqual(
    missing(req, [
      { post: 'runner', talents: t({ hacker: 5 }) },
      { post: 'guard', talents: t({ guard: 2 }) },
    ]),
    [['hacker', 3]],
    'le niveau de Hacker ne compte qu’au poste de Hacker',
  );
  assert.deepEqual(
    missing(req, [
      { post: 'hacker', talents: t({ hacker: 3 }) },
      { post: 'guard', talents: t({ guard: 2 }) },
    ]),
    [],
  );
  assert.equal(reqText([['runner', 3], ['guard', 4]]), 'Coureur niv. 3, Guetteur niv. 4');
});

test('salle : postes au choix, un seul Coureur, exigences du bâtiment, sauf en mode développeur', () => {
  const room = new Room('LOCK');
  const wa = new FakeWS();
  const a = room.join('s-lock-a', 'Alice', 0, wa as never) as SPlayer;
  const b = room.join('s-lock-b', 'Bob', 0, new FakeWS() as never) as SPlayer;
  assert.deepEqual([a.post, b.post], ['runner', 'guard'], 'premier poste libre');
  room.handle(b, { t: 'post', post: 'runner' });
  assert.deepEqual([a.post, b.post], ['guard', 'runner'], 'prendre la place du Coureur échange les postes');
  room.handle(a, { t: 'pick', key: 'preset:forteresse' });
  assert.equal(room.levelKey, 'preset:forteresse', 'l’hôte peut viser un bâtiment verrouillé');
  assert.equal(room.state().catalog.find((c) => c.key === 'preset:forteresse')?.locked, true);
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby', 'lancement refusé');
  assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes('Hacker niv. 5')));
  // Les niveaux arrivent : Alice passe Hacker 5, mais il manque encore le Guetteur.
  a.progress.talents.hacker = 5;
  room.handle(a, { t: 'post', post: 'hacker' });
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby');
  b.progress.talents.guard = 5;
  room.handle(b, { t: 'post', post: 'guard' });
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby', 'plus de Coureur');
  assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes('Il faut un Coureur')));
  const c = room.join('s-lock-c', 'Chloé', 0, new FakeWS() as never) as SPlayer;
  assert.equal(c.post, 'runner');
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'heist');
  // Toutes les dégaines disponibles sans casse réussi
  const solo = new Room('LOOK');
  const s = solo.join('s-lock-s', 'Solo', 0, new FakeWS() as never) as SPlayer;
  solo.handle(s, { t: 'look', look: 7 });
  assert.equal(s.look, 7);
  const dev = new Room('DEVM');
  const d = dev.join('s-lock-d', 'Dev', 7, new FakeWS() as never, true) as SPlayer;
  assert.equal(d.look, 7, 'toutes les dégaines en mode développeur');
  assert.equal(dev.state().catalog.some((c) => c.locked), false);
  dev.handle(d, { t: 'pick', key: 'preset:forteresse' });
  dev.handle(d, { t: 'start' });
  assert.equal(dev.phase, 'heist');
});

test('fin de manche : chacun empoche le butin et c’est enregistré', () => {
  Date.now = () => now;
  try {
    const room = new Room('WINS');
    const a = room.join('s-win-a', 'Alice', 0, new FakeWS() as never) as SPlayer;
    const b = room.join('s-win-b', 'Bob', 0, new FakeWS() as never) as SPlayer;
    room.handle(a, { t: 'start' });
    advance(room, 10100);
    room.heist!.items.find((i) => i.k === 'diamond')!.sec = true;
    room.heist!.finish(true);
    advance(room, 7000);
    assert.equal(room.phase, 'results');
    const loot = room.history[0].total;
    assert.ok(loot >= 1_000_000, 'le diamant au moins');
    for (const p of [a, b]) assert.deepEqual([p.progress.money, p.progress.wins], [loot, 1], p.name);
    // Relu depuis le disque
    resetProgressCache();
    assert.deepEqual(getProgress('s-win-b'), { money: loot, wins: 1, talents: emptyTalents() });
  } finally {
    Date.now = realNow;
  }
});

test('ancienne progression (bâtiments débloqués) : on garde les casses réussis', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-old-'));
  const before = process.env.CT_DATA;
  process.env.CT_DATA = dir;
  try {
    fs.writeFileSync(path.join(dir, 'progress.json'), JSON.stringify({ vieux: { cleared: 3, wins: 5 }, casse: { wins: 'x' } }));
    resetProgressCache();
    assert.deepEqual(getProgress('vieux'), { money: 0, wins: 5, talents: emptyTalents() });
    assert.deepEqual(getProgress('casse'), emptyProgress());
  } finally {
    process.env.CT_DATA = before;
    resetProgressCache();
  }
});

test('deux onglets du même navigateur : deux joueurs, une seule progression', () => {
  Date.now = () => now;
  try {
    const room = new Room('TABS');
    const a = room.join('s-tab-1', 'Alice', 0, new FakeWS() as never, false, 'profil-tabs') as SPlayer;
    const b = room.join('s-tab-2', 'Bob', 0, new FakeWS() as never, false, 'profil-tabs') as SPlayer;
    assert.notEqual(a.id, b.id, 'le second onglet ne reprend pas la place du premier');
    assert.equal(room.players.size, 2);
    room.handle(a, { t: 'start' });
    advance(room, 10100);
    room.heist!.items.find((i) => i.k === 'diamond')!.sec = true;
    room.heist!.finish(true);
    advance(room, 7000);
    resetProgressCache();
    assert.equal(getProgress('profil-tabs').wins, 1, 'enregistrée sous le profil');
    assert.deepEqual(getProgress('s-tab-1'), emptyProgress(), 'rien sous la session de l’onglet');
    // Un nouvel onglet du même navigateur retrouve la progression.
    const c = new Room('TAB2').join('s-tab-3', 'Chloé', 0, new FakeWS() as never, false, 'profil-tabs') as SPlayer;
    assert.deepEqual(c.progress, getProgress('profil-tabs'));
    assert.ok(c.progress.money > 0);
  } finally {
    Date.now = realNow;
  }
});

test('mode développeur : talents gratuits, sans toucher à l’argent gagné', () => {
  const p = { ...emptyProgress(), money: 1000 };
  assert.equal(buyTalent(p, 'tech'), 'Pas assez d’argent');
  const q = buyTalent(p, 'tech', true);
  assert.ok(typeof q !== 'string');
  assert.equal(q.money, 1000);
  assert.equal(q.talents.tech, 1);
});

test('réinitialisation : la progression du profil est effacée, celle des autres reste', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-reset-'));
  const before = process.env.CT_DATA;
  process.env.CT_DATA = dir;
  try {
    resetProgressCache();
    setProgress('moi', { money: 5, wins: 2, talents: { ...emptyTalents(), guard: 3 } });
    setProgress('autre', { money: 7, wins: 1, talents: emptyTalents() });
    deleteProgress('moi');
    resetProgressCache();
    assert.deepEqual(getProgress('moi'), emptyProgress());
    assert.equal(getProgress('autre').money, 7);
  } finally {
    process.env.CT_DATA = before;
    resetProgressCache();
  }
});
