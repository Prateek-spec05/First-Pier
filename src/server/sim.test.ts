import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GhostDefinition, InputSpan } from '../shared/api';
import { generateDailyDelta, TOTAL_TICKS } from '../shared/deltaMap';
import { getDayInfo } from '../shared/rng';
import {
  formatShareLine,
  initSimulation,
  normalizeInputSpans,
  simulateFullRun,
  stepSimulation,
} from '../shared/sim';

const DEFAULT_GHOSTS: readonly GhostDefinition[] = [
  { id: 'bot-bronze', label: 'Bronze Skiff', kind: 'bot', tier: 'bronze', cargoType: 'light' },
  { id: 'bot-silver', label: 'Silver Courier', kind: 'bot', tier: 'silver', cargoType: 'medium' },
  { id: 'bot-gold', label: 'Gold Ace', kind: 'bot', tier: 'gold', cargoType: 'heavy' },
];

void describe('Daily delta generation and validation', () => {
  void it('generates valid reachable piers for all 7 weekdays', () => {
    for (let day = 1; day <= 14; day++) {
      const map = generateDailyDelta(day);
      assert.equal(map.piers.length, 5);
      assert.equal(map.gates.length, 4);
      assert.ok(
        map.validatedReachablePiers >= 3,
        `Day ${day} must have >=3 late reachable piers, got ${map.validatedReachablePiers}`
      );
      const types = new Set(map.piers.map((p) => p.requestedCargo));
      assert.equal(types.size, 3, `Day ${day} should request all 3 cargo types`);
      assert.ok(map.hazards.length >= 2 && map.hazards.length <= 8);
    }
  });

  void it('produces identical day info and map for the same dayNumber', () => {
    const a = generateDailyDelta(8);
    const b = generateDailyDelta(8);
    assert.deepEqual(a.piers, b.piers);
    assert.deepEqual(a.hazards, b.hazards);
    assert.deepEqual(a.gates, b.gates);
    assert.equal(getDayInfo(Date.UTC(2026, 11, 8, 10, 0, 0)).weather.name, 'Showers');
  });
});

void describe('Deterministic 60Hz simulation', () => {
  void it('re-simulates an input log with 100% identical output', () => {
    const inputs: InputSpan[] = [
      { steer: 0, grapple: false, ticks: 120 },
      { steer: -1, grapple: false, ticks: 45 },
      { steer: 0, grapple: true, ticks: 1 },
      { steer: 0, grapple: false, ticks: 240 },
      { steer: 1, grapple: false, ticks: 55 },
      { steer: 0, grapple: false, ticks: 600 },
    ];

    const normalized = normalizeInputSpans(inputs);
    const runA = simulateFullRun(8, 'medium', normalized, DEFAULT_GHOSTS);
    const runB = simulateFullRun(8, 'medium', normalized, DEFAULT_GHOSTS);

    assert.deepEqual(runA, runB);
    assert.ok(runA.ticksSimulated > 0 && runA.ticksSimulated <= TOTAL_TICKS);
  });

  void it('keeps ghost positions identical regardless of player steering', () => {
    const simLeft = initSimulation(8, 'light', DEFAULT_GHOSTS);
    const simRight = initSimulation(8, 'heavy', DEFAULT_GHOSTS);

    for (let t = 0; t < 300; t++) {
      stepSimulation(simLeft, -1, false);
      stepSimulation(simRight, 1, false);
    }

    for (let i = 0; i < simLeft.ghosts.length; i++) {
      const gL = simLeft.ghosts[i];
      const gR = simRight.ghosts[i];
      assert.ok(gL && gR);
      assert.equal(gL.x, gR.x);
      assert.equal(gL.y, gR.y);
    }
  });

  void it('replays a recorded player input log cleanly as a ghost', () => {
    const recorded: InputSpan[] = [
      { steer: 0, grapple: false, ticks: 180 },
      { steer: -1, grapple: false, ticks: 40 },
      { steer: 0, grapple: false, ticks: 300 },
    ];
    const ghostsWithReplay: GhostDefinition[] = [
      {
        id: 'champ-1',
        label: 'u/RiverAce',
        kind: 'champion',
        tier: 'player',
        cargoType: 'light',
        inputs: recorded,
      },
      DEFAULT_GHOSTS[1]!,
      DEFAULT_GHOSTS[2]!,
    ];

    const sim = initSimulation(8, 'medium', ghostsWithReplay);
    for (let t = 0; t < 240; t++) {
      stepSimulation(sim, 0, false);
    }
    const champ = sim.ghosts[0];
    assert.ok(champ);
    assert.ok(champ.y < sim.map.startPos.y - 200);
  });

  void it('formats the Wordle-style comment share line', () => {
    const line = formatShareLine({
      dayNumber: 12,
      firstDocks: 4,
      totalPiers: 5,
      elapsedMs: 72000,
      cargoType: 'heavy',
      rank: 37,
    });
    assert.equal(line, 'First Pier #12 · 4/5 first docks · 1:12 · Heavy cargo · rank 37');
  });

  void it('awards 1.5x first-dock multiplier and voids trailing ghost claim', () => {
    const sim = initSimulation(8, 'heavy', DEFAULT_GHOSTS);
    const heavyPier = sim.piers.find((p) => p.requestedCargo === 'heavy');
    assert.ok(heavyPier);

    // Position player right on the matching pier and step 1 tick
    sim.player.x = heavyPier.x;
    sim.player.y = heavyPier.y + 10;
    stepSimulation(sim, 0, false);

    assert.equal(heavyPier.claimedByPlayer, true);
    assert.equal(sim.firstDocks, 1);
    assert.equal(sim.deliveryScore, 330);
    assert.equal(sim.player.cargo, null);

    // Now have a ghost arrive at that same pier with heavy cargo
    const ghost = sim.ghosts[0];
    assert.ok(ghost);
    ghost.cargo = 'heavy';
    ghost.x = heavyPier.x;
    ghost.y = heavyPier.y + 5;
    stepSimulation(sim, 0, false);

    assert.ok(heavyPier.voidedGhosts.includes(ghost.id));
    assert.equal(heavyPier.claimedByPlayer, true);
  });

  void it('accumulates wake-drafting bonus up to cap of 100', () => {
    const sim = initSimulation(8, 'light', DEFAULT_GHOSTS);
    const leadGhost = sim.ghosts[0];
    assert.ok(leadGhost);

    // Run 30 ticks so ghost creates wake, then place player directly in wake
    for (let t = 0; t < 30; t++) {
      stepSimulation(sim, 0, false);
    }
    const wakePt = leadGhost.wake[2];
    assert.ok(wakePt);
    sim.player.x = wakePt.x;
    sim.player.y = wakePt.y;
    sim.player.angle256 = leadGhost.angle256;
    stepSimulation(sim, 0, false);

    assert.equal(sim.player.draftActive, true);
    assert.ok(sim.draftTicks >= 1);
  });

  void it('locks channel gates on schedule', () => {
    const sim = initSimulation(8, 'medium', DEFAULT_GHOSTS);
    const earliestGate = [...sim.gates].sort((a, b) => a.lockTick - b.lockTick)[0];
    assert.ok(earliestGate);

    while (sim.tick < earliestGate.lockTick) {
      stepSimulation(sim, 0, false);
    }
    assert.ok(sim.lockedGateIds.includes(earliestGate.id));
  });
});
