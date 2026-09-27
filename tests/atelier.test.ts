// Atelier : sauvegarde d'un plan réussi sur le serveur, puis choix de ce plan dans une partie.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { S2C } from '../shared/protocol';
import { resetPlansCache } from '../server/plans';
import { Room, type SPlayer } from '../server/room';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-plans-'));
process.env.CT_DATA = dir;
resetPlansCache();

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

test('Atelier : sauvegarde refusée sans test réussi, acceptée ensuite, jouable en partie', () => {
  const at = new Room('ATEL', 'atelier');
  const wa = new FakeWS();
  const a = at.join('sa', 'Alice', 0, wa as never) as SPlayer;
  at.handle(a, { t: 'preset', key: 'musee' });
  at.handle(a, { t: 'save', name: 'Mon musée' });
  assert.equal(fs.existsSync(path.join(dir, 'plans.json')), false, 'pas de sauvegarde sans test réussi');
  // Test réussi (simulé) de la version courante
  at.plan.validated = at.plan.version;
  at.handle(a, { t: 'save', name: '  Mon musée  ' });
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'plans.json'), 'utf8'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'Mon musée');
  assert.equal(saved[0].author, 'Alice');
  // Même nom : remplacement
  at.handle(a, { t: 'save', name: 'mon MUSÉE' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'plans.json'), 'utf8')).length, 1, 'remplacé, pas dupliqué');

  // Une partie voit le plan dans son catalogue et peut le jouer
  const game = new Room('GAME');
  const wb = new FakeWS();
  const b = game.join('sb', 'Bob', 0, wb as never) as SPlayer;
  game.join('sc', 'Chloé', 0, new FakeWS() as never);
  const entry = game.state().catalog.find((c) => c.key.startsWith('plan:'));
  assert.ok(entry, 'plan au catalogue');
  game.handle(b, { t: 'pick', key: entry!.key });
  game.handle(b, { t: 'start' });
  assert.equal(game.heist!.levelName, 'mon MUSÉE');
  // Clé inconnue : ignorée
  game.handle(b, { t: 'pick', key: 'plan:nexistepas' });
  assert.equal(game.levelKey, entry!.key);
});

test('Atelier : seul l’auteur (ou le mode développeur) supprime un plan', () => {
  const plans = () => JSON.parse(fs.readFileSync(path.join(dir, 'plans.json'), 'utf8')) as { name: string }[];
  const save = (session: string, name: string, dev = false) => {
    const at = new Room('A' + session, 'atelier');
    const p = at.join(session, session, 0, new FakeWS() as never, dev) as SPlayer;
    at.handle(p, { t: 'preset', key: 'musee' });
    at.plan.validated = at.plan.version;
    at.handle(p, { t: 'save', name });
    return { at, p };
  };
  const carol = save('carol', 'Plan de Carol');
  const key = carol.at.state().catalog.find((c) => c.name === 'Plan de Carol')!.key;
  assert.equal(carol.at.state().catalog.find((c) => c.key === key)!.mine, true, 'son plan : supprimable');
  // Un autre joueur : ni bouton, ni suppression.
  const dave = save('dave', 'Plan de Dave');
  assert.ok(!dave.at.state().catalog.find((c) => c.key === key)!.mine);
  dave.at.handle(dave.p, { t: 'delplan', key });
  assert.ok(plans().some((p) => p.name === 'Plan de Carol'), 'refusé');
  // L'auteur le supprime.
  carol.at.handle(carol.p, { t: 'delplan', key });
  assert.ok(!plans().some((p) => p.name === 'Plan de Carol'));
  assert.ok(!carol.at.state().catalog.some((c) => c.key === key), 'retiré du catalogue');
  // Le mode développeur supprime n'importe quel plan.
  const dev = new Room('ADEV', 'atelier');
  const d = dev.join('eve', 'Eve', 0, new FakeWS() as never, true) as SPlayer;
  const daveKey = dev.state().catalog.find((c) => c.name === 'Plan de Dave')!.key;
  assert.equal(dev.state().catalog.find((c) => c.key === daveKey)!.mine, true);
  dev.handle(d, { t: 'delplan', key: daveKey });
  assert.ok(!plans().some((p) => p.name === 'Plan de Dave'));
});
