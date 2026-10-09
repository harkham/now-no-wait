// Progression : butin des casses, XP et niveaux des postes, exigences des bâtiments, dégaines, mode développeur, enregistrement sur le serveur.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { CAMPAIGN, INITIATION, PRESET_SPECS, REQUIREMENTS, TESTBED } from '../shared/presets';
import { afterHeist, campaignLocked, emptyProgress, LOOK_COUNT, looksUnlocked } from '../shared/progress';
import type { S2C } from '../shared/protocol';
import { crewXp, devLevelUp, emptyTalents, levelOf, levels, MAX_TALENT, missing, missionXp, reqText, TALENT_XP, XP } from '../shared/talents';
import { TUTO_STAGES } from '../shared/tutorial';
import { deleteProgress, getProgress, resetProgressCache, setProgress } from '../server/progress';
import { Room, type SPlayer } from '../server/room';
import { STAKES } from '../shared/scoring';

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
  assert.deepEqual([...CAMPAIGN, ...TUTO_STAGES.map((st) => st.level), INITIATION, TESTBED].sort(), Object.keys(PRESET_SPECS).sort());
});

test('XP : chaque palier fait monter le poste d’un niveau, jusqu’au niveau 5', () => {
  assert.equal(TALENT_XP.length, MAX_TALENT);
  assert.deepEqual([0, TALENT_XP[0] - 1, TALENT_XP[0], TALENT_XP[1], TALENT_XP[4], 1e6].map(levelOf), [0, 0, 1, 2, 5, 5]);
  let p = emptyProgress();
  p = afterHeist(p, 2_000_000, true, { hacker: 120 });
  assert.deepEqual([p.money, p.wins, p.xp.hacker], [2_000_000, 1, 120]);
  p = afterHeist(p, 100_000, false, { hacker: 30, tech: 10 });
  assert.deepEqual([p.money, p.wins], [2_100_000, 1], 'un casse raté rapporte quand même son butin');
  assert.deepEqual(levels(p.xp), { runner: 0, guard: 0, hacker: 1, tech: 0 });
  assert.equal(looksUnlocked(emptyProgress(), false), LOOK_COUNT, 'toutes les dégaines dès le départ');
});

test('XP d’une mission : réussite selon le rang du bâtiment, partage au temps passé à chaque poste, contrats, Expert', () => {
  assert.equal(missionXp(true, 1, false), XP.win);
  assert.equal(missionXp(true, 0, false), XP.win, 'hors campagne : comme le premier bâtiment');
  assert.equal(missionXp(true, 13, false), XP.win + 12 * XP.rank);
  assert.equal(missionXp(false, 13, false), XP.fail);
  assert.equal(missionXp(true, 1, true), XP.win * (1 + XP.expert));
  const xp = crewXp(
    [
      { id: 'a', post: 'runner', posts: { runner: 300 } },
      { id: 'b', post: 'guard', posts: { guard: 200, tech: 100 } },
      { id: 'c', post: 'tech', posts: { tech: 50, hacker: 250 } },
      { id: 'd', post: 'hacker' },
    ],
    { success: true, rank: 1, expert: false, contracts: ['tech', 'guard'] },
  );
  assert.deepEqual(xp.a, { runner: XP.win });
  assert.deepEqual(xp.b, { guard: Math.round((XP.win * 2) / 3) + XP.contract, tech: Math.round(XP.win / 3) + XP.contract }, 'chaque contrat va à celui qui a tenu le poste le plus longtemps');
  assert.deepEqual(xp.c, { tech: Math.round(XP.win / 6), hacker: Math.round((XP.win * 5) / 6) });
  assert.deepEqual(xp.d, { hacker: XP.win }, 'sans temps compté : tout au poste du salon');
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
  a.progress.cleared = CAMPAIGN.length; // la campagne finie, les exigences de spécialistes restent
  room.handle(a, { t: 'pick', key: 'preset:forteresse' });
  assert.equal(room.levelKey, 'preset:forteresse', 'l’hôte peut viser un bâtiment verrouillé');
  assert.equal(room.state().catalog.find((c) => c.key === 'preset:forteresse')?.locked, true);
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby', 'lancement refusé');
  assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes('Hacker niv. 5')));
  // Les niveaux arrivent : Alice passe Hacker 5, mais il manque encore le Guetteur.
  a.progress.xp.hacker = TALENT_XP[4];
  room.handle(a, { t: 'post', post: 'hacker' });
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby');
  b.progress.xp.guard = TALENT_XP[4];
  room.handle(b, { t: 'post', post: 'guard' });
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby', 'pas de quoi miser');
  assert.ok(!wa.msgs.some((m) => m.t === 'toast' && m.msg.includes('Il faut un Coureur')), 'à deux, pas besoin de désigner un Coureur : l’hôte partira Coureur');
  const c = room.join('s-lock-c', 'Chloé', 0, new FakeWS() as never) as SPlayer;
  assert.equal(c.post, 'runner');
  // Gros coup : chacun doit avoir la mise
  room.handle(a, { t: 'start' });
  assert.equal(room.phase, 'lobby', 'pas de quoi miser');
  assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes('Mise de') && m.msg.includes('Chloé')));
  for (const p of [a, b, c]) p.progress.money = STAKES.forteresse;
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
  assert.equal(dev.phase, 'lobby', 'pas de partie seul, même en mode développeur');
  dev.join('s-lock-d2', 'Dev 2', 0, new FakeWS() as never, true, 's-lock-d');
  dev.handle(d, { t: 'start' });
  assert.equal(dev.phase, 'heist', 'deux onglets font deux joueurs');
});

test('fin de manche : chacun empoche le butin et l’XP de son poste, et c’est enregistré', () => {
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
    assert.deepEqual([a.post, b.post], ['runner', 'guard']);
    assert.deepEqual(room.history[0].xp?.[b.id], [{ post: 'guard', xp: XP.win, before: 0 }]);
    assert.equal(a.progress.xp.runner, XP.win);
    // Relu depuis le disque
    resetProgressCache();
    assert.deepEqual(getProgress('s-win-b'), { ...emptyProgress(), cleared: 1, money: loot, wins: 1, xp: { ...emptyTalents(), guard: XP.win }, feats: { 'preset:boutique': ['pacifist'] } }, 'le premier bâtiment réussi ouvre le deuxième ; personne à terre : le défi « Sans violence » est acquis');
  } finally {
    Date.now = realNow;
  }
});

test('campagne : les bâtiments s’ouvrent un à un, selon l’hôte ; le mode développeur ouvre tout', () => {
  const [first, second, third] = CAMPAIGN.map((k) => `preset:${k}`);
  const p0 = emptyProgress();
  assert.deepEqual([first, second, 'plan:x', `preset:${INITIATION}`, `preset:${TESTBED}`].map((k) => campaignLocked(k, p0, false)), [false, true, false, false, false], 'seul le premier bâtiment est ouvert ; hors campagne, tout');
  assert.equal(campaignLocked(second, p0, true), false, 'mode développeur');
  const p1 = afterHeist(p0, 1000, true, {}, first);
  assert.deepEqual([p1.cleared, campaignLocked(second, p1, false), campaignLocked(third, p1, false)], [1, false, true], 'réussir un bâtiment ouvre le suivant');
  assert.equal(afterHeist(p0, 1000, false, {}, first).cleared, 0, 'pas un casse raté');
  assert.equal(afterHeist(p1, 1000, true, {}, 'plan:x').cleared, 1, 'ni un plan de l’Atelier');
  assert.equal(afterHeist(p0, 1000, true, {}, third).cleared, 3, 'un bâtiment réussi en mode dev ouvre tout jusqu’à lui');

  Date.now = () => now;
  try {
    const room = new Room('OPEN');
    const wa = new FakeWS();
    const a = room.join('s-open-a', 'Alice', 0, wa as never) as SPlayer;
    const b = room.join('s-open-b', 'Bob', 0, new FakeWS() as never) as SPlayer;
    b.progress.cleared = CAMPAIGN.length;
    const closed = () => room.state().catalog.filter((c) => c.closed).map((c) => c.key);
    assert.deepEqual(closed(), CAMPAIGN.slice(1).map((k) => `preset:${k}`), 'tout sauf le premier bâtiment est fermé : la progression de Bob ne compte pas, il n’est pas l’hôte');
    room.handle(a, { t: 'pick', key: second });
    assert.equal(room.levelKey, first, 'un bâtiment fermé ne se choisit pas');
    room.handle(a, { t: 'pick', key: `preset:${TESTBED}` });
    assert.equal(room.levelKey, `preset:${TESTBED}`, 'hors campagne, tout se choisit');
    room.handle(a, { t: 'pick', key: first });
    room.handle(a, { t: 'start' });
    advance(room, 10100);
    room.heist!.items.find((i) => i.k === 'diamond')!.sec = true;
    room.heist!.finish(true);
    advance(room, 7000);
    assert.equal(room.phase, 'results');
    assert.equal(a.progress.cleared, 1);
    assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes(PRESET_SPECS[CAMPAIGN[1]].name)), 'le bâtiment suivant est annoncé');
    assert.deepEqual(closed(), CAMPAIGN.slice(2).map((k) => `preset:${k}`), 'le deuxième est ouvert');
    room.handle(a, { t: 'pick', key: second });
    assert.equal(room.levelKey, second);
    // L'hôte s'en va : Bob, qui a tout fini, devient l'hôte ; puis Alice revient hôte avec le troisième bâtiment choisi
    room.disconnect(a, wa as never);
    assert.equal(room.hostId, b.id);
    room.handle(b, { t: 'pick', key: third });
    assert.equal(room.levelKey, third);
    room.disconnect(b, b.ws as never);
    room.join('s-open-a', 'Alice', 0, wa as never);
    assert.equal(room.hostId, a.id);
    assert.equal(room.levelKey, first, 'le troisième bâtiment est fermé pour Alice : retour au premier');
    // Mode développeur : rien n'est fermé
    const dev = new Room('ODEV');
    const d = dev.join('s-open-d', 'Dev', 0, new FakeWS() as never, true) as SPlayer;
    assert.equal(dev.state().catalog.some((c) => c.closed), false);
    dev.handle(d, { t: 'pick', key: third });
    assert.equal(dev.levelKey, third);
  } finally {
    Date.now = realNow;
  }
});

test('ancienne progression : on garde les casses réussis, et le niveau des talents achetés', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-old-'));
  const before = process.env.CT_DATA;
  process.env.CT_DATA = dir;
  try {
    fs.writeFileSync(
      path.join(dir, 'progress.json'),
      JSON.stringify({ vieux: { cleared: 3, wins: 5 }, casse: { wins: 'x' }, achats: { money: 10, wins: 2, talents: { runner: 2, guard: 5, hacker: 0 } } }),
    );
    resetProgressCache();
    assert.deepEqual(getProgress('vieux'), { ...emptyProgress(), cleared: 3, wins: 5 });
    assert.deepEqual(getProgress('achats').xp, { runner: TALENT_XP[1], guard: TALENT_XP[4], hacker: 0, tech: 0 });
    assert.deepEqual(levels(getProgress('achats').xp), { runner: 2, guard: 5, hacker: 0, tech: 0 });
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
    assert.deepEqual(getProgress('profil-tabs').xp, { ...emptyTalents(), runner: XP.win, guard: XP.win }, 'l’XP des deux onglets');
    assert.deepEqual(getProgress('s-tab-1'), emptyProgress(), 'rien sous la session de l’onglet');
    // Un nouvel onglet du même navigateur retrouve la progression.
    const c = new Room('TAB2').join('s-tab-3', 'Chloé', 0, new FakeWS() as never, false, 'profil-tabs') as SPlayer;
    assert.deepEqual(c.progress, getProgress('profil-tabs'));
    assert.ok(c.progress.money > 0);
  } finally {
    Date.now = realNow;
  }
});

test('mode développeur : le niveau suivant offert, sans toucher au butin', () => {
  const p = { ...emptyProgress(), money: 1000, xp: { ...emptyTalents(), tech: 150 } };
  const q = devLevelUp(p, 'tech');
  assert.ok(typeof q !== 'string');
  assert.equal(q.money, 1000);
  assert.deepEqual([q.xp.tech, levelOf(q.xp.tech)], [TALENT_XP[1], 2]);
  assert.equal(p.xp.tech, 150, 'la progression d’origine n’est pas modifiée');
  assert.equal(devLevelUp({ ...p, xp: { ...p.xp, tech: TALENT_XP[4] } }, 'tech'), 'Niveau maximum atteint');
});

test('réinitialisation : la progression du profil est effacée, celle des autres reste', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-reset-'));
  const before = process.env.CT_DATA;
  process.env.CT_DATA = dir;
  try {
    resetProgressCache();
    setProgress('moi', { ...emptyProgress(), money: 5, wins: 2, xp: { ...emptyTalents(), guard: 300 } });
    setProgress('autre', { ...emptyProgress(), money: 7, wins: 1 });
    deleteProgress('moi');
    resetProgressCache();
    assert.deepEqual(getProgress('moi'), emptyProgress());
    assert.equal(getProgress('autre').money, 7);
  } finally {
    process.env.CT_DATA = before;
    resetProgressCache();
  }
});
