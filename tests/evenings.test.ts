// Soirées : choisies au salon ; en soirée normale, le bâtiment est joué tel qu'il a été conçu.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { HEIST_PACE, SETTING_CHOICES } from '../shared/constants';
import { eveningLevel, EVENING_IDS, EVENING_SETTING, EVENINGS, pickEvening } from '../shared/evenings';
import { CAMPAIGN, INITIATION, presetLevel } from '../shared/presets';
import type { S2C } from '../shared/protocol';
import { Room, type SPlayer } from '../server/room';

process.env.CT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-evenings-'));

class FakeWS {
  readyState = 1;
  msgs: S2C[] = [];
  send(d: string) {
    this.msgs.push(JSON.parse(d));
  }
  close() {}
}

test('soirées : le réglage du salon couvre chacune, plus « normale » et « surprise »', () => {
  assert.deepEqual(SETTING_CHOICES.evening, EVENING_SETTING);
  assert.equal(pickEvening(0), undefined);
  assert.ok(EVENING_IDS.includes(pickEvening(1)!));
  EVENING_IDS.forEach((id, i) => assert.equal(pickEvening(i + 2), id));
  for (const id of EVENING_IDS) assert.ok(EVENINGS[id].desc.length > 10 && EVENINGS[id].icon, id);
});

test('le bâtiment n’est jamais modifié, sauf un garde plus rapide en soirée « Garde zélé »', () => {
  const base = presetLevel('banque');
  for (const ev of [undefined, ...EVENING_IDS.filter((id) => id !== 'zeal')]) assert.deepEqual(eveningLevel(base, 42, ev), base, `soirée ${ev ?? 'normale'}`);
  const z = eveningLevel(base, 7, 'zeal');
  assert.deepEqual(z.tiles, base.tiles);
  const changed = z.objects.filter((o, i) => JSON.stringify(o) !== JSON.stringify(base.objects[i]));
  assert.equal(changed.length, 1, 'un seul objet change : le garde zélé');
  const g = changed[0];
  const before = base.objects.find((o) => o.id === g.id)!;
  assert.ok(g.kind === 'guard' && before.kind === 'guard' && g.zeal && g.speed > before.speed, 'il va plus vite');
  assert.deepEqual(g.kind === 'guard' && g.route, before.kind === 'guard' && before.route, 'même ronde');
});

test('salle : la soirée et la variante partent avec le casse ; jamais à l’initiation', () => {
  const realNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  try {
    const room = new Room('SOIR');
    const wa = new FakeWS();
    const wb = new FakeWS();
    const a = room.join('s-soir-a', 'Alice', 0, wa as never) as SPlayer;
    room.join('s-soir-b', 'Bob', 0, wb as never);
    room.handle(a, { t: 'settings', settings: { evening: 3 } });
    a.progress.cleared = CAMPAIGN.length; // l'hôte a fini la campagne : tout est ouvert
    room.handle(a, { t: 'pick', key: 'preset:poste' });
    room.handle(a, { t: 'start' });
    const h = room.heist!;
    const ia = wa.msgs.filter((m) => m.t === 'heist').at(-1)!;
    const ib = wb.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(ia.t === 'heist' && ib.t === 'heist');
    assert.equal(ia.info.evening, 'blackout');
    assert.deepEqual(ia.info.level, ib.info.level);
    assert.deepEqual(ia.info.level.objects, presetLevel('poste').objects, 'le bâtiment tel qu’il a été conçu');
    // Panne de courant : caméras coupées au début, rallumées ensuite ; pas de relève (autre soirée)
    for (const c of h.world.cams) assert.equal(h.powers[c.o.id], EVENINGS.blackout.v.time);
    assert.equal(h.dyn.rush.length, 0);
    // Soirée « Relève de la garde » : une fenêtre, entre les bornes prévues
    const shift = new Room('RELV');
    const ws = new FakeWS();
    const s1 = shift.join('s-relv-a', 'Eve', 0, ws as never) as SPlayer;
    shift.join('s-relv-b', 'Fred', 0, new FakeWS() as never);
    shift.handle(s1, { t: 'settings', settings: { evening: 2 + EVENING_IDS.indexOf('shift') } });
    shift.handle(s1, { t: 'start' });
    const hs = shift.heist!;
    const v = EVENINGS.shift.v;
    const [r0, r1] = hs.dyn.rush[0];
    assert.ok(r0 >= HEIST_PACE * v.from - 1 && r0 <= HEIST_PACE * v.to + 1 && r1 - r0 === v.time);
    // Initiation : ni soirée, ni variante, ni relève
    const ini = new Room('INIT');
    const wc = new FakeWS();
    const c = ini.join('s-soir-c', 'Chloé', 0, wc as never) as SPlayer;
    ini.join('s-soir-d', 'Dan', 0, new FakeWS() as never);
    ini.handle(c, { t: 'settings', settings: { evening: 2 } });
    ini.handle(c, { t: 'pick', key: `preset:${INITIATION}` });
    ini.handle(c, { t: 'start' });
    const ic = wc.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(ic.t === 'heist');
    assert.equal(ic.info.evening, undefined);
    assert.deepEqual(ic.info.level.objects, presetLevel(INITIATION).objects);
    assert.equal(ini.heist!.dyn.rush.length, 0);
  } finally {
    Date.now = realNow;
  }
});
