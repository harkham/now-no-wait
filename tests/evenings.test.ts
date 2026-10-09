// Soirées : fixées par le plan (Atelier ou PresetSpec) ; sans soirée, le bâtiment est joué tel qu'il a été conçu.
// En mode dev, l'hôte peut forcer la soirée au salon.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { HEIST_PACE } from '../shared/constants';
import { eveningLevel, EVENING_IDS, EVENING_PICKS, EVENINGS, isEvening, isEveningPick, levelEvening } from '../shared/evenings';
import { CAMPAIGN, presetLevel } from '../shared/presets';
import type { S2C } from '../shared/protocol';
import { savePlan } from '../server/plans';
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

test('soirées : le registre, et les choix de l’Atelier (aucune, puis chacune) ; la pluie n’en est plus une', () => {
  assert.deepEqual(EVENING_PICKS, ['normal', ...EVENING_IDS]);
  for (const id of EVENING_IDS) assert.ok(EVENINGS[id].desc.length > 10 && EVENINGS[id].icon, id);
  assert.ok(!isEvening('rain') && !isEveningPick('rain'), 'la pluie vient des averses de la saison');
  assert.ok(isEveningPick('normal') && !isEvening('normal'));
  assert.equal(levelEvening(presetLevel('banque')), 'normal');
  assert.equal(levelEvening({ evening: 'zeal' }), 'zeal');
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

test('salle : la soirée du plan part avec le casse, et s’affiche dans la liste des bâtiments', () => {
  const realNow = Date.now;
  let now = 1_700_000_000_000;
  Date.now = () => now;
  try {
    // Un plan de l'Atelier en panne de courant
    const dark = savePlan('Dans le noir', 'Alice', { ...presetLevel('poste'), evening: 'blackout' });
    const room = new Room('SOIR');
    const wa = new FakeWS();
    const wb = new FakeWS();
    const a = room.join('s-soir-a', 'Alice', 0, wa as never) as SPlayer;
    room.join('s-soir-b', 'Bob', 0, wb as never);
    const entry = (wa.msgs.filter((m) => m.t === 'room').at(-1) as Extract<S2C, { t: 'room' }>).room.catalog.find((c) => c.key === `plan:${dark.id}`);
    assert.equal(entry?.evening, 'blackout', 'la liste des bâtiments annonce la soirée');
    assert.ok((wa.msgs.filter((m) => m.t === 'room').at(-1) as Extract<S2C, { t: 'room' }>).room.catalog.every((c) => c.key === `plan:${dark.id}` || c.key === 'preset:horlogerie' || c.evening === undefined), 'les autres n’en ont pas (sauf la relève de l’Horlogerie)');
    room.handle(a, { t: 'pick', key: `plan:${dark.id}` });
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
    // Un plan sans soirée : rien
    const plain = new Room('PLAIN');
    const wc = new FakeWS();
    const c = plain.join('s-soir-c', 'Chloé', 0, wc as never) as SPlayer;
    plain.join('s-soir-d', 'Dan', 0, new FakeWS() as never);
    c.progress.cleared = CAMPAIGN.length;
    plain.handle(c, { t: 'pick', key: 'preset:poste' });
    plain.handle(c, { t: 'start' });
    const ic = wc.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(ic.t === 'heist');
    assert.equal(ic.info.evening, undefined);
    assert.equal(plain.heist!.dyn.rush.length, 0);
    for (const cam of plain.heist!.world.cams) assert.notEqual(plain.heist!.powers[cam.o.id], EVENINGS.blackout.v.time);
  } finally {
    Date.now = realNow;
  }
});

test('mode dev : l’hôte force la soirée au salon (une soirée, ou normale malgré le plan) ; hors dev, rien', () => {
  const realNow = Date.now;
  Date.now = () => 1_700_000_000_000;
  try {
    const dark = savePlan('Toujours dans le noir', 'Eve', { ...presetLevel('poste'), evening: 'blackout' });
    // Hors mode dev : le forçage est ignoré, le plan commande
    const room = new Room('RELV');
    const ws = new FakeWS();
    const s1 = room.join('s-relv-a', 'Eve', 0, ws as never) as SPlayer;
    room.join('s-relv-b', 'Fred', 0, new FakeWS() as never);
    room.handle(s1, { t: 'pick', key: `plan:${dark.id}` });
    room.handle(s1, { t: 'override', evening: 'shift' });
    assert.equal(room.override.evening, undefined, 'hors mode dev : rien');
    // Mode dev : « Relève de la garde » à la place de la panne, une fenêtre entre les bornes prévues
    s1.dev = true;
    room.handle(s1, { t: 'override', evening: 'rain' as never });
    assert.equal(room.override.evening, undefined, 'soirée inconnue : rien');
    room.handle(s1, { t: 'override', evening: 'shift' });
    assert.equal(room.override.evening, 'shift');
    room.handle(s1, { t: 'start' });
    const hs = room.heist!;
    const is = ws.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(is.t === 'heist' && is.info.evening === 'shift');
    const v = EVENINGS.shift.v;
    const [r0, r1] = hs.dyn.rush[0];
    assert.ok(r0 >= HEIST_PACE * v.from - 1 && r0 <= HEIST_PACE * v.to + 1 && r1 - r0 === v.time);
    for (const cam of hs.world.cams) assert.notEqual(hs.powers[cam.o.id], EVENINGS.blackout.v.time, 'pas de panne');
    assert.equal(dark.level.evening, 'blackout', 'le plan lui-même ne change pas');
    // Soirée normale forcée sur un plan qui en a une
    const quiet = new Room('CALM');
    const wq = new FakeWS();
    const q = quiet.join('s-calm-a', 'Gus', 0, wq as never) as SPlayer;
    quiet.join('s-calm-b', 'Hal', 0, new FakeWS() as never);
    q.dev = true;
    quiet.handle(q, { t: 'pick', key: `plan:${dark.id}` });
    quiet.handle(q, { t: 'override', evening: 'normal' });
    quiet.handle(q, { t: 'start' });
    const iq = wq.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(iq.t === 'heist');
    assert.equal(iq.info.evening, undefined);
    // Retour à celle du plan
    const back = new Room('BACK');
    const wk = new FakeWS();
    const k = back.join('s-back-a', 'Ida', 0, wk as never) as SPlayer;
    back.join('s-back-b', 'Jo', 0, new FakeWS() as never);
    k.dev = true;
    back.handle(k, { t: 'pick', key: `plan:${dark.id}` });
    back.handle(k, { t: 'override', evening: 'zeal' });
    back.handle(k, { t: 'override', evening: null });
    assert.equal(back.override.evening, undefined);
    back.handle(k, { t: 'start' });
    const ik = wk.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(ik.t === 'heist' && ik.info.evening === 'blackout');
  } finally {
    Date.now = realNow;
  }
});

test('Atelier : la soirée se règle dans l’éditeur, part avec le plan, et se joue au test', () => {
  const realNow = Date.now;
  Date.now = () => 1_700_000_000_000;
  try {
    const room = new Room('ATEV', 'atelier');
    const ws = new FakeWS();
    const a = room.join('s-atev', 'Alice', 0, ws as never) as SPlayer;
    room.handle(a, { t: 'edit', op: { t: 'evening', evening: 'blackout' }, opId: 1 });
    assert.equal(room.plan.level.evening, 'blackout');
    room.handle(a, { t: 'edit', op: { t: 'evening', evening: 'rain' as never }, opId: 2 });
    assert.equal(room.plan.level.evening, 'blackout', 'soirée inconnue refusée');
    room.handle(a, { t: 'test', action: 'start' });
    const t = room.test!;
    assert.ok(t);
    const info = ws.msgs.filter((m) => m.t === 'heist').at(-1)!;
    assert.ok(info.t === 'heist' && info.info.evening === 'blackout', 'le test joue la soirée du plan');
    assert.equal(info.t === 'heist' && info.info.level.evening, 'blackout');
    room.handle(a, { t: 'test', action: 'leave' });
    room.handle(a, { t: 'edit', op: { t: 'evening', evening: 'normal' }, opId: 3 });
    assert.ok(!('evening' in room.plan.level), 'plus de soirée');
  } finally {
    Date.now = realNow;
  }
});
