// Progression : bâtiments débloqués un à un, dégaines gagnées, mode développeur, enregistrement sur le serveur.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { CAMPAIGN, PRESET_SPECS } from '../shared/presets';
import { afterWin, emptyProgress, levelLocked, LOOK_COUNT, looksUnlocked, START_LOOKS } from '../shared/progress';
import type { S2C } from '../shared/protocol';
import { getProgress, resetProgressCache } from '../server/progress';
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

test('campagne : l’entraînement puis dix bâtiments, tous les plans tout prêts', () => {
  assert.equal(CAMPAIGN.length, 11);
  assert.equal(CAMPAIGN[0], 'entrainement');
  assert.deepEqual([...CAMPAIGN].sort(), Object.keys(PRESET_SPECS).sort());
});

test('règles : un bâtiment après l’autre, une dégaine par casse réussi', () => {
  let p = emptyProgress();
  assert.equal(levelLocked('preset:' + CAMPAIGN[0], p, false), false);
  assert.equal(levelLocked('preset:' + CAMPAIGN[1], p, false), true);
  assert.equal(levelLocked('plan:abc', p, false), false, 'les plans de l’Atelier restent libres');
  assert.equal(looksUnlocked(p, false), START_LOOKS);
  p = afterWin(p, 'preset:' + CAMPAIGN[0]);
  assert.equal(levelLocked('preset:' + CAMPAIGN[1], p, false), false);
  assert.equal(levelLocked('preset:' + CAMPAIGN[2], p, false), true);
  assert.equal(looksUnlocked(p, false), START_LOOKS + 1);
  // Rejouer un bâtiment déjà réussi ne débloque pas le suivant du suivant.
  p = afterWin(p, 'preset:' + CAMPAIGN[0]);
  assert.equal(p.cleared, 1);
  assert.equal(p.wins, 2);
  // Mode développeur : tout est ouvert.
  assert.equal(levelLocked('preset:' + CAMPAIGN[9], emptyProgress(), true), false);
  assert.equal(looksUnlocked(emptyProgress(), true), LOOK_COUNT);
});

test('salle : l’hôte ne choisit qu’un bâtiment débloqué, sauf en mode développeur', () => {
  const room = new Room('LOCK');
  const a = room.join('s-lock-a', 'Alice', 0, new FakeWS() as never) as SPlayer;
  room.handle(a, { t: 'pick', key: 'preset:forteresse' });
  assert.equal(room.levelKey, 'preset:' + CAMPAIGN[0], 'bâtiment verrouillé refusé');
  assert.equal(room.state().catalog.find((c) => c.key === 'preset:forteresse')?.locked, true);
  // Dégaine verrouillée refusée
  room.handle(a, { t: 'look', look: 7 });
  assert.equal(a.look, 0);
  const dev = new Room('DEVM');
  const d = dev.join('s-lock-d', 'Dev', 7, new FakeWS() as never, true) as SPlayer;
  assert.equal(d.look, 7, 'toutes les dégaines en mode développeur');
  dev.handle(d, { t: 'pick', key: 'preset:forteresse' });
  assert.equal(dev.levelKey, 'preset:forteresse');
  assert.equal(dev.state().catalog.some((c) => c.locked), false);
});

test('casse réussi : toute l’équipe progresse et c’est enregistré', () => {
  Date.now = () => now;
  try {
    const room = new Room('WINS');
    const wa = new FakeWS();
    const a = room.join('s-win-a', 'Alice', 0, wa as never) as SPlayer;
    const b = room.join('s-win-b', 'Bob', 0, new FakeWS() as never) as SPlayer;
    room.handle(a, { t: 'start' });
    advance(room, 10100);
    room.heist!.finish(true);
    advance(room, 5000);
    assert.equal(room.phase, 'results');
    for (const p of [a, b]) assert.deepEqual(p.progress, { cleared: 1, wins: 1 }, p.name);
    assert.ok(wa.msgs.some((m) => m.t === 'toast' && m.msg.includes(PRESET_SPECS[CAMPAIGN[1]].name)), 'bâtiment suivant annoncé');
    assert.equal(room.state().players.find((p) => p.id === a.id)?.looks, START_LOOKS + 1);
    // Relu depuis le disque
    resetProgressCache();
    assert.deepEqual(getProgress('s-win-b'), { cleared: 1, wins: 1 });
    // L'hôte peut maintenant choisir le deuxième bâtiment
    room.handle(a, { t: 'pick', key: 'preset:' + CAMPAIGN[1] });
    assert.equal(room.levelKey, 'preset:' + CAMPAIGN[1]);
  } finally {
    Date.now = realNow;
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
    room.heist!.finish(true);
    advance(room, 5000);
    resetProgressCache();
    assert.deepEqual(getProgress('profil-tabs'), { cleared: 1, wins: 1 }, 'enregistrée sous le profil');
    assert.deepEqual(getProgress('s-tab-1'), emptyProgress(), 'rien sous la session de l’onglet');
    // Un nouvel onglet du même navigateur retrouve la progression.
    const c = new Room('TAB2').join('s-tab-3', 'Chloé', 0, new FakeWS() as never, false, 'profil-tabs') as SPlayer;
    assert.deepEqual(c.progress, { cleared: 1, wins: 1 });
  } finally {
    Date.now = realNow;
  }
});
