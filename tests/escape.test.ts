// Fuite : une fois le coffre percé, l'alarme sonne et la police arrive ESCAPE_TIME secondes plus tard.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALARM_DURATION, ESCAPE_TIME, VAULT_TIME } from '../shared/constants';
import { presetLevel } from '../shared/presets';
import { scoreHeist } from '../shared/scoring';
import { HeistInstance } from '../server/heist';

let now = 1_700_000_000_000;
const realNow = Date.now;

function openVault() {
  const h = new HeistInstance({
    id: 'h',
    mode: 'real',
    level: presetLevel('bijouterie'),
    levelName: 'Bijouterie',
    team: 0,
    startAt: now,
    duration: 240,
    players: [{ id: 'run', name: 'Run', look: 0, team: 0 }],
    version: 0,
    send: () => {},
    onEnd: () => {},
  });
  const run = h.players.get('run')!;
  const advance = (s: number) => {
    for (let i = 0; i < s * 20; i++) {
      now += 50;
      h.tick();
    }
  };
  advance(0.1);
  const pt = h.targetPoint('vault')!;
  run.x = pt.x;
  run.y = pt.y;
  h.onAct('run', 'vault');
  advance(VAULT_TIME + 0.2);
  assert.ok(h.dyn.vaultOpen, 'coffre ouvert');
  return { h, run, advance };
}

function withClock(fn: () => void) {
  Date.now = () => now;
  try {
    fn();
  } finally {
    Date.now = realNow;
  }
}

test('coffre percé : alarme jusqu’à la police, puis casse raté', () =>
  withClock(() => {
    const { h, advance } = openVault();
    const esc = h.snapshot().esc;
    assert.ok(Math.abs(esc - h.t - ESCAPE_TIME) < 0.2, 'police annoncée dans 30 s');
    const [a, b] = h.dyn.alarms[h.dyn.alarms.length - 1];
    assert.ok(a <= h.t && Math.abs(b - esc) < 0.01, 'gardes en alerte pendant toute la fuite');
    // Une arrestation pendant la fuite ne raccourcit pas l'alarme.
    h.onCaught('run', 'camera');
    assert.ok(Math.abs(h.dyn.alarms[h.dyn.alarms.length - 1][1] - esc) < 0.01);
    assert.ok(ALARM_DURATION < ESCAPE_TIME);
    advance(ESCAPE_TIME - 1);
    assert.equal(h.done, 0, 'encore en cours');
    advance(1.2);
    assert.equal(h.done, 2, 'la police met fin au casse');
    const r = h.result();
    assert.equal(r.police, true);
    assert.equal(r.success, false);
    assert.ok(scoreHeist(r, 240, true).lines.some((l) => l.label === 'Coffre percé'), 'le bonus partiel reste');
  }));

test('diamant au van avant la police : casse réussi', () =>
  withClock(() => {
    const { h, run, advance } = openVault();
    h.onAct('run', 'diamond');
    assert.equal(run.carry, 'diamond');
    const [sx, sy] = h.world.entry.spawns[0];
    run.x = sx;
    run.y = sy;
    h.onPos('run', sx, sy + 0.01, 0, 1, 0);
    assert.equal(h.done, 1);
    assert.equal(h.result().police, false);
    advance(ESCAPE_TIME);
    assert.equal(h.done, 1, 'la police arrive trop tard');
  }));
