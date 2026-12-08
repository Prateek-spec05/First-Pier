import type {
  CargoType,
  GhostDefinition,
  InputSpan,
  SteerDir,
} from './api';
import {
  generateDailyDelta,
  TICK_RATE,
  TOTAL_TICKS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './deltaMap';
import type {
  BuoyDef,
  ChannelGate,
  DailyDeltaMap,
  HazardDef,
  PierDef,
} from './deltaMap';
import {
  angleToVec,
  clamp,
  closestPointOnSegment,
  distSq,
  LUT_SIZE,
  roundFixed,
  wrapAngle256,
} from './math';

export const BOAT_RADIUS = 16;
export const CARGO_BASE_VALUE: Record<CargoType, number> = {
  light: 100,
  medium: 150,
  heavy: 220,
};
export const FIRST_DOCK_MULT = 1.5;
export const DRAFT_BONUS_CAP = 100;

type CargoPhysics = {
  speed: number;
  turnRate: number;
};

const EMPTY_PHYSICS: CargoPhysics = { speed: 278, turnRate: 2.55 };

const CARGO_PHYSICS: Record<CargoType, CargoPhysics> = {
  light: { speed: 262, turnRate: 2.35 },
  medium: { speed: 230, turnRate: 1.88 },
  heavy: { speed: 198, turnRate: 1.48 },
};

export type WakePoint = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tick: number;
};

export type BoatState = {
  id: string;
  label: string;
  isPlayer: boolean;
  tier: 'player' | 'bronze' | 'silver' | 'gold';
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle256: number;
  cargo: CargoType | null;
  draftCharge: number;
  draftActive: boolean;
  slingshotTicks: number;
  slowTicks: number;
  grappleBuoyId: string | null;
  grappleTicks: number;
  grappleCooldownTicks: number;
  wake: WakePoint[];
  // Bot-only fields (independent of player)
  botWaypointIdx: number;
  botSpeedMult: number;
  botClaimedPierIds: string[];
  // Replay-only fields
  replayInputs?: readonly InputSpan[];
  replaySpanIdx: number;
  replaySpanTickOffset: number;
};

export type SimPierState = PierDef & {
  claimedBy: string | null;
  claimedLabel: string | null;
  claimedByPlayer: boolean;
  claimedTick: number | null;
  voidedGhosts: string[];
};

export type SimCrateState = {
  id: string;
  x: number;
  y: number;
  cargoType: CargoType;
  respawnTimer: number;
};

export type SimHazardState = HazardDef & {
  curX: number;
  curY: number;
};

export type SimEventKind =
  | 'pickup'
  | 'pier_claimed'
  | 'pier_stolen'
  | 'claim_voided'
  | 'draft_start'
  | 'grapple'
  | 'timber_hit'
  | 'gate_warn'
  | 'gate_locked';

export type SimEvent = {
  tick: number;
  kind: SimEventKind;
  text: string;
  x: number;
  y: number;
  points?: number;
};

export type SimState = {
  map: DailyDeltaMap;
  tick: number;
  finished: boolean;
  elapsedMs: number;
  player: BoatState;
  ghosts: BoatState[];
  piers: SimPierState[];
  crates: SimCrateState[];
  hazards: SimHazardState[];
  gates: readonly ChannelGate[];
  score: number;
  deliveryScore: number;
  firstDocks: number;
  draftTicks: number;
  draftBonus: number;
  events: SimEvent[];
  warnedGateIds: string[];
  lockedGateIds: string[];
};

const resolveCircleObstacle = (
  boat: BoatState,
  cx: number,
  cy: number,
  r: number
): void => {
  const minDist = r + BOAT_RADIUS;
  const dx = boat.x - cx;
  const dy = boat.y - cy;
  const dSq = dx * dx + dy * dy;
  if (dSq < minDist * minDist && dSq > 0.0001) {
    const d = Math.sqrt(dSq);
    const nx = dx / d;
    const ny = dy / d;
    const push = minDist - d;
    boat.x = roundFixed(boat.x + nx * push);
    boat.y = roundFixed(boat.y + ny * push);
  }
};

const resolveCapsuleObstacle = (
  boat: BoatState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number
): void => {
  const closest = closestPointOnSegment(boat.x, boat.y, x1, y1, x2, y2);
  resolveCircleObstacle(boat, closest.x, closest.y, r);
};

const steerTowardPoint = (boat: BoatState, tx: number, ty: number): SteerDir => {
  const dir = angleToVec(boat.angle256);
  const dx = tx - boat.x;
  const dy = ty - boat.y;
  const cross = dir.x * dy - dir.y * dx;
  const dot = dir.x * dx + dir.y * dy;
  if (dot < 0 && Math.abs(cross) < 4) return 1;
  if (cross > 6) return 1;
  if (cross < -6) return -1;
  return 0;
};

const readReplayInput = (
  boat: BoatState
): { steer: SteerDir; grapple: boolean } => {
  const spans = boat.replayInputs;
  if (!spans || spans.length === 0) return { steer: 0, grapple: false };
  while (boat.replaySpanIdx < spans.length) {
    const span = spans[boat.replaySpanIdx];
    if (!span) break;
    if (boat.replaySpanTickOffset < span.ticks) {
      const grapple = span.grapple && boat.replaySpanTickOffset === 0;
      boat.replaySpanTickOffset++;
      return { steer: span.steer, grapple };
    }
    boat.replaySpanIdx++;
    boat.replaySpanTickOffset = 0;
  }
  return { steer: 0, grapple: false };
};

const computeBotInput = (
  bot: BoatState,
  state: SimState
): { steer: SteerDir; grapple: boolean } => {
  const { map, piers, crates, gates } = state;
  const route = map.botRoutes.find((r) => r.tier === bot.tier);
  const waypoints = route ? route.waypoints : [];

  let targetX = bot.x;
  let targetY = bot.y - 120;

  if (bot.cargo !== null) {
    // Look for nearest pier matching bot's cargo not yet claimed by this bot
    let bestPier: SimPierState | null = null;
    let bestDistSq = 280 * 280;
    for (const pier of piers) {
      if (bot.botClaimedPierIds.includes(pier.id)) continue;
      if (pier.requestedCargo !== bot.cargo) continue;
      const dSq = distSq(bot.x, bot.y, pier.x, pier.y);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPier = pier;
      }
    }
    if (bestPier) {
      targetX = bestPier.x;
      targetY = bestPier.y;
    } else if (waypoints.length > 0) {
      const wp = waypoints[bot.botWaypointIdx % waypoints.length];
      if (wp) {
        if (distSq(bot.x, bot.y, wp.x, wp.y) < 85 * 85) {
          bot.botWaypointIdx = (bot.botWaypointIdx + 1) % waypoints.length;
        }
        const nextWp = waypoints[bot.botWaypointIdx % waypoints.length] ?? wp;
        targetX = nextWp.x;
        targetY = nextWp.y;
      }
    }
  } else {
    // Empty: look for a nearby crate matching an unvisited pier
    let bestCrate: SimCrateState | null = null;
    let bestDistSq = 320 * 320;
    for (const crate of crates) {
      if (crate.respawnTimer > 0) continue;
      const needed = piers.some(
        (p) =>
          !bot.botClaimedPierIds.includes(p.id) &&
          p.requestedCargo === crate.cargoType
      );
      if (!needed) continue;
      const dSq = distSq(bot.x, bot.y, crate.x, crate.y);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCrate = crate;
      }
    }
    if (bestCrate) {
      targetX = bestCrate.x;
      targetY = bestCrate.y;
    } else if (waypoints.length > 0) {
      const wp = waypoints[bot.botWaypointIdx % waypoints.length];
      if (wp) {
        if (distSq(bot.x, bot.y, wp.x, wp.y) < 85 * 85) {
          bot.botWaypointIdx = (bot.botWaypointIdx + 1) % waypoints.length;
        }
        const nextWp = waypoints[bot.botWaypointIdx % waypoints.length] ?? wp;
        targetX = nextWp.x;
        targetY = nextWp.y;
      }
    }
  }

  // Avoid locked gates slightly by nudging target laterally
  for (const gate of gates) {
    if (state.tick >= gate.warnTick) {
      const midX = (gate.x1 + gate.x2) * 0.5;
      const midY = (gate.y1 + gate.y2) * 0.5;
      if (distSq(bot.x, bot.y, midX, midY) < 160 * 160) {
        targetX = bot.x < 800 ? 1320 : 280;
      }
    }
  }

  return { steer: steerTowardPoint(bot, targetX, targetY), grapple: false };
};

const findBestGrappleBuoy = (
  boat: BoatState,
  buoys: readonly BuoyDef[]
): BuoyDef | null => {
  const dir = angleToVec(boat.angle256);
  let best: BuoyDef | null = null;
  let bestScore = Infinity;
  for (const buoy of buoys) {
    const dx = buoy.x - boat.x;
    const dy = buoy.y - boat.y;
    const dSq = dx * dx + dy * dy;
    if (dSq > 170 * 170 || dSq < 26 * 26) continue;
    const dot = dx * dir.x + dy * dir.y;
    if (dot < -30) continue;
    if (dSq < bestScore) {
      bestScore = dSq;
      best = buoy;
    }
  }
  return best;
};

const createBoat = (
  id: string,
  label: string,
  isPlayer: boolean,
  tier: BoatState['tier'],
  x: number,
  y: number,
  cargo: CargoType | null,
  botSpeedMult: number,
  replayInputs?: readonly InputSpan[]
): BoatState => {
  const base: BoatState = {
    id,
    label,
    isPlayer,
    tier,
    x,
    y,
    vx: 0,
    vy: 0,
    angle256: 192, // Straight North (0, -1)
    cargo,
    draftCharge: 0,
    draftActive: false,
    slingshotTicks: 0,
    slowTicks: 0,
    grappleBuoyId: null,
    grappleTicks: 0,
    grappleCooldownTicks: 0,
    wake: [],
    botWaypointIdx: 1,
    botSpeedMult,
    botClaimedPierIds: [],
    replaySpanIdx: 0,
    replaySpanTickOffset: 0,
  };
  if (replayInputs !== undefined) {
    base.replayInputs = replayInputs;
  }
  return base;
};

export const initSimulation = (
  dayNumber: number,
  playerCargo: CargoType,
  ghostDefs: readonly GhostDefinition[],
  nowMs: number = Date.now(),
  prebuiltMap?: DailyDeltaMap
): SimState => {
  const map = prebuiltMap ?? generateDailyDelta(dayNumber, nowMs);
  const startOffsets = [-95, -35, 35, 95];

  const player = createBoat(
    'player',
    'You',
    true,
    'player',
    map.startPos.x + (startOffsets[2] ?? 35),
    map.startPos.y,
    playerCargo,
    1
  );

  const ghosts: BoatState[] = ghostDefs.slice(0, 3).map((g, idx) => {
    const xSlot = idx === 2 ? startOffsets[3] ?? 95 : startOffsets[idx] ?? -60;
    const botRoute = map.botRoutes.find((b) => b.tier === g.tier);
    const speedMult =
      g.inputs && g.inputs.length > 0
        ? 1
        : botRoute
          ? botRoute.speedMult
          : g.tier === 'gold'
            ? 1.03
            : g.tier === 'silver'
              ? 0.91
              : 0.78;
    return createBoat(
      g.id,
      g.label,
      false,
      g.tier === 'player' ? 'gold' : g.tier,
      map.startPos.x + xSlot,
      map.startPos.y,
      g.cargoType,
      speedMult,
      g.inputs
    );
  });

  const piers: SimPierState[] = map.piers.map((p) => ({
    ...p,
    claimedBy: null,
    claimedLabel: null,
    claimedByPlayer: false,
    claimedTick: null,
    voidedGhosts: [],
  }));

  const crates: SimCrateState[] = map.crates.map((c) => ({
    id: c.id,
    x: c.x,
    y: c.y,
    cargoType: c.cargoType,
    respawnTimer: 0,
  }));

  const hazards: SimHazardState[] = map.hazards.map((h) => ({
    ...h,
    curX: h.x,
    curY: h.y,
  }));

  return {
    map,
    tick: 0,
    finished: false,
    elapsedMs: 0,
    player,
    ghosts,
    piers,
    crates,
    hazards,
    gates: map.gates,
    score: 0,
    deliveryScore: 0,
    firstDocks: 0,
    draftTicks: 0,
    draftBonus: 0,
    events: [],
    warnedGateIds: [],
    lockedGateIds: [],
  };
};

const stepSingleBoat = (
  boat: BoatState,
  steer: SteerDir,
  triggerGrapple: boolean,
  state: SimState
): void => {
  const { map, hazards, crates, piers, gates, tick } = state;
  const phys = boat.cargo ? CARGO_PHYSICS[boat.cargo] : EMPTY_PHYSICS;

  // Buoy grapple activation
  if (
    triggerGrapple &&
    boat.grappleCooldownTicks === 0 &&
    boat.grappleTicks === 0
  ) {
    const buoy = findBestGrappleBuoy(boat, map.buoys);
    if (buoy) {
      boat.grappleBuoyId = buoy.id;
      boat.grappleTicks = 24;
      boat.grappleCooldownTicks = 175;
      if (boat.isPlayer) {
        state.events.push({
          tick,
          kind: 'grapple',
          text: 'Buoy Whip!',
          x: buoy.x,
          y: buoy.y,
        });
      }
    }
  }

  if (boat.grappleCooldownTicks > 0) boat.grappleCooldownTicks--;
  if (boat.slowTicks > 0) boat.slowTicks--;
  if (boat.slingshotTicks > 0) boat.slingshotTicks--;

  // Check wake-drafting behind rivals (player drafts behind ghosts)
  let inWake = false;
  if (boat.isPlayer) {
    const myDir = angleToVec(boat.angle256);
    for (const ghost of state.ghosts) {
      for (let i = 0; i < ghost.wake.length; i++) {
        const wp = ghost.wake[i];
        if (!wp) continue;
        if (tick - wp.tick < 6 || tick - wp.tick > 95) continue;
        const dSq = distSq(boat.x, boat.y, wp.x, wp.y);
        if (dSq < 38 * 38) {
          const wpLen = Math.sqrt(wp.vx * wp.vx + wp.vy * wp.vy);
          if (wpLen > 1) {
            const dot = (myDir.x * wp.vx + myDir.y * wp.vy) / wpLen;
            if (dot > 0.3) {
              inWake = true;
              break;
            }
          }
        }
      }
      if (inWake) break;
    }
  }

  if (inWake) {
    if (!boat.draftActive && boat.isPlayer) {
      state.events.push({
        tick,
        kind: 'draft_start',
        text: 'Wake Draft +Speed',
        x: boat.x,
        y: boat.y,
      });
    }
    boat.draftActive = true;
    boat.draftCharge = clamp(boat.draftCharge + 1 / 40, 0, 1);
    boat.slingshotTicks = 65;
    if (boat.isPlayer) {
      state.draftTicks++;
      state.draftBonus = Math.min(
        DRAFT_BONUS_CAP,
        Math.floor((state.draftTicks * 10) / TICK_RATE)
      );
    }
  } else {
    boat.draftActive = false;
    boat.draftCharge = clamp(boat.draftCharge - 1 / 55, 0, 1);
  }

  // Rotation
  let turnDelta = steer * phys.turnRate;
  if (boat.grappleTicks > 0 && boat.grappleBuoyId) {
    const buoy = map.buoys.find((b) => b.id === boat.grappleBuoyId);
    if (buoy) {
      boat.grappleTicks--;
      const toBuoyX = buoy.x - boat.x;
      const toBuoyY = buoy.y - boat.y;
      const dir = angleToVec(boat.angle256);
      const side = dir.x * toBuoyY - dir.y * toBuoyX >= 0 ? 1 : -1;
      turnDelta += side * 2.2;
      if (boat.grappleTicks === 0) boat.grappleBuoyId = null;
    } else {
      boat.grappleTicks = 0;
      boat.grappleBuoyId = null;
    }
  }
  boat.angle256 = roundFixed(wrapAngle256(boat.angle256 + turnDelta));

  const dir = angleToVec(boat.angle256);

  // Speed multipliers
  let speed = phys.speed * boat.botSpeedMult;
  if (boat.draftActive || boat.slingshotTicks > 0) {
    const boost = boat.draftActive
      ? 0.14 + 0.18 * boat.draftCharge
      : 0.18 * (boat.slingshotTicks / 65);
    speed *= 1 + boost;
  }
  if (boat.grappleTicks > 0) speed *= 1.32;
  if (boat.slowTicks > 0) speed *= 0.56;

  // River current pushes slightly southward (+y) based on weekday currentMult
  const currentPushY = 16 * map.dayInfo.weather.currentMult;
  let vx = dir.x * speed;
  let vy = dir.y * speed + currentPushY;

  // Hazard effects
  for (const haz of hazards) {
    const dx = haz.curX - boat.x;
    const dy = haz.curY - boat.y;
    const dSq = dx * dx + dy * dy;
    if (haz.kind === 'whirlpool') {
      const pullR = haz.r * 1.7;
      if (dSq < pullR * pullR && dSq > 4) {
        const d = Math.sqrt(dSq);
        const strength = (1 - d / pullR) * 145;
        const nx = dx / d;
        const ny = dy / d;
        // Pull inward + swirl tangentially
        vx += nx * strength * 0.75 - ny * haz.spinDir * strength * 0.9;
        vy += ny * strength * 0.75 + nx * haz.spinDir * strength * 0.9;
      }
    } else if (haz.kind === 'timber') {
      const hitR = haz.r + BOAT_RADIUS;
      if (dSq < hitR * hitR && dSq > 0.01) {
        const d = Math.sqrt(dSq);
        const push = hitR - d;
        boat.x = roundFixed(boat.x - (dx / d) * push);
        boat.y = roundFixed(boat.y - (dy / d) * push);
        if (boat.slowTicks === 0) {
          boat.slowTicks = 55;
          if (boat.isPlayer) {
            state.events.push({
              tick,
              kind: 'timber_hit',
              text: 'Timber Hit!',
              x: haz.curX,
              y: haz.curY,
            });
          }
        }
      }
    }
  }

  boat.vx = roundFixed(vx);
  boat.vy = roundFixed(vy);

  const dt = 1 / TICK_RATE;
  boat.x = roundFixed(clamp(boat.x + boat.vx * dt, 48 + BOAT_RADIUS, WORLD_WIDTH - 48 - BOAT_RADIUS));
  boat.y = roundFixed(clamp(boat.y + boat.vy * dt, 64 + BOAT_RADIUS, WORLD_HEIGHT - 48 - BOAT_RADIUS));

  // Resolve island collisions
  for (const isl of map.islands) {
    resolveCapsuleObstacle(boat, isl.x1, isl.y1, isl.x2, isl.y2, isl.r);
  }

  // Resolve locked channel gates
  for (const gate of gates) {
    if (tick >= gate.lockTick) {
      resolveCapsuleObstacle(boat, gate.x1, gate.y1, gate.x2, gate.y2, gate.thickness * 0.5);
    }
  }

  // Record wake every 3 ticks
  if (tick % 3 === 0) {
    boat.wake.push({
      x: boat.x,
      y: boat.y,
      vx: boat.vx,
      vy: boat.vy,
      tick,
    });
    if (boat.wake.length > 36) boat.wake.shift();
  }

  // Crate pickup (auto-pickup when empty)
  if (boat.cargo === null) {
    const pickupRSq = (BOAT_RADIUS + 20) * (BOAT_RADIUS + 20);
    for (const crate of crates) {
      if (crate.respawnTimer > 0) continue;
      if (distSq(boat.x, boat.y, crate.x, crate.y) <= pickupRSq) {
        boat.cargo = crate.cargoType;
        crate.respawnTimer = 360; // Respawn in 6s for other runs/bots
        if (boat.isPlayer) {
          state.events.push({
            tick,
            kind: 'pickup',
            text: `${crate.cargoType.toUpperCase()} Crate`,
            x: crate.x,
            y: crate.y,
          });
        }
        break;
      }
    }
  }

  // Pier delivery check ("First dock takes all")
  if (boat.cargo !== null) {
    for (const pier of piers) {
      const dockR = pier.r + BOAT_RADIUS;
      if (distSq(boat.x, boat.y, pier.x, pier.y) > dockR * dockR) continue;
      if (pier.requestedCargo !== boat.cargo) continue;

      if (boat.isPlayer) {
        if (pier.claimedBy === null) {
          const pts = Math.round(CARGO_BASE_VALUE[boat.cargo] * FIRST_DOCK_MULT);
          pier.claimedBy = boat.id;
          pier.claimedLabel = boat.label;
          pier.claimedByPlayer = true;
          pier.claimedTick = tick;
          state.firstDocks++;
          state.deliveryScore += pts;
          boat.cargo = null;
          state.events.push({
            tick,
            kind: 'pier_claimed',
            text: `FIRST DOCK! +${pts}`,
            x: pier.x,
            y: pier.y,
            points: pts,
          });
          break;
        }
      } else {
        // Ghost boat arriving
        if (!boat.botClaimedPierIds.includes(pier.id)) {
          boat.botClaimedPierIds.push(pier.id);
          boat.cargo = null;
          if (pier.claimedBy === null) {
            pier.claimedBy = boat.id;
            pier.claimedLabel = boat.label;
            pier.claimedByPlayer = false;
            pier.claimedTick = tick;
            state.events.push({
              tick,
              kind: 'pier_stolen',
              text: `${boat.label} took ${pier.name}!`,
              x: pier.x,
              y: pier.y,
            });
          } else if (pier.claimedByPlayer && !pier.voidedGhosts.includes(boat.id)) {
            // Player beat this ghost! Ghost's claim is voided visually and carries on.
            pier.voidedGhosts.push(boat.id);
            state.events.push({
              tick,
              kind: 'claim_voided',
              text: `Beat ${boat.label} to ${pier.name}!`,
              x: pier.x,
              y: pier.y,
            });
          }
          break;
        }
      }
    }
  }
};

export const stepSimulation = (
  state: SimState,
  playerSteer: SteerDir,
  playerGrapple: boolean
): void => {
  if (state.finished) return;

  state.tick++;
  const tick = state.tick;

  // Update drifting timber hazards using deterministic triangle wave (no Math.sin!)
  for (const haz of state.hazards) {
    if (haz.kind === 'timber') {
      const period = 360;
      const phase = (tick % period) / (period / 2); // [0, 2)
      const wave = (phase <= 1 ? phase : 2 - phase) * 2 - 1; // [-1, 1]
      haz.curX = roundFixed(haz.x + haz.driftX * wave);
      haz.curY = roundFixed(haz.y + haz.driftY * wave);
    }
  }

  // Update crate respawn timers
  for (const crate of state.crates) {
    if (crate.respawnTimer > 0) crate.respawnTimer--;
  }

  // Emit gate warnings & lock events
  for (const gate of state.gates) {
    if (tick >= gate.warnTick && !state.warnedGateIds.includes(gate.id)) {
      state.warnedGateIds.push(gate.id);
      state.events.push({
        tick,
        kind: 'gate_warn',
        text: `${gate.label} closing soon!`,
        x: (gate.x1 + gate.x2) * 0.5,
        y: (gate.y1 + gate.y2) * 0.5,
      });
    }
    if (tick >= gate.lockTick && !state.lockedGateIds.includes(gate.id)) {
      state.lockedGateIds.push(gate.id);
      state.events.push({
        tick,
        kind: 'gate_locked',
        text: `${gate.label} SEALED`,
        x: (gate.x1 + gate.x2) * 0.5,
        y: (gate.y1 + gate.y2) * 0.5,
      });
    }
  }

  // Step ghosts first (independent of player)
  for (const ghost of state.ghosts) {
    const input =
      ghost.replayInputs !== undefined
        ? readReplayInput(ghost)
        : computeBotInput(ghost, state);
    stepSingleBoat(ghost, input.steer, input.grapple, state);
  }

  // Step player
  stepSingleBoat(state.player, playerSteer, playerGrapple, state);

  state.score = state.deliveryScore + state.draftBonus;

  // Check completion: either all 5 piers claimed OR time up
  const openPiers = state.piers.filter((p) => p.claimedBy === null).length;
  if (openPiers === 0 || state.tick >= TOTAL_TICKS) {
    state.finished = true;
    state.elapsedMs = Math.round((state.tick / TICK_RATE) * 1000);
  }
};

export const simulateFullRun = (
  dayNumber: number,
  playerCargo: CargoType,
  inputs: readonly InputSpan[],
  ghostDefs: readonly GhostDefinition[],
  nowMs: number = Date.now()
): {
  score: number;
  deliveryScore: number;
  firstDocks: number;
  totalPiers: number;
  draftBonus: number;
  elapsedMs: number;
  ticksSimulated: number;
} => {
  const state = initSimulation(dayNumber, playerCargo, ghostDefs, nowMs);
  let spanIdx = 0;
  let spanTick = 0;

  while (!state.finished && state.tick < TOTAL_TICKS) {
    let steer: SteerDir = 0;
    let grapple = false;
    while (spanIdx < inputs.length) {
      const span = inputs[spanIdx];
      if (!span) break;
      if (spanTick < span.ticks) {
        steer = span.steer;
        grapple = span.grapple && spanTick === 0;
        spanTick++;
        break;
      }
      spanIdx++;
      spanTick = 0;
    }
    stepSimulation(state, steer, grapple);
  }

  return {
    score: state.score,
    deliveryScore: state.deliveryScore,
    firstDocks: state.firstDocks,
    totalPiers: state.piers.length,
    draftBonus: state.draftBonus,
    elapsedMs: state.elapsedMs,
    ticksSimulated: state.tick,
  };
};

export const getNearestGrappleTarget = (state: SimState): BuoyDef | null => {
  if (state.player.grappleCooldownTicks > 0 || state.player.grappleTicks > 0) {
    return null;
  }
  return findBestGrappleBuoy(state.player, state.map.buoys);
};

export const formatShareLine = (params: {
  dayNumber: number;
  firstDocks: number;
  totalPiers: number;
  elapsedMs: number;
  cargoType: CargoType;
  rank: number;
}): string => {
  const totalSec = Math.max(1, Math.round(params.elapsedMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  const cargoLabel =
    params.cargoType.charAt(0).toUpperCase() + params.cargoType.slice(1);
  return `First Pier #${params.dayNumber} · ${params.firstDocks}/${params.totalPiers} first docks · ${mins}:${secs} · ${cargoLabel} cargo · rank ${params.rank}`;
};

export const buildEmptyInputs = (): InputSpan[] => [];

export const normalizeInputSpans = (spans: readonly InputSpan[]): InputSpan[] => {
  const cleaned: InputSpan[] = [];
  let totalTicks = 0;
  for (const s of spans) {
    if (totalTicks >= TOTAL_TICKS) break;
    const ticks = Math.min(TOTAL_TICKS - totalTicks, Math.max(0, Math.floor(s.ticks)));
    if (ticks <= 0) continue;
    const steer: SteerDir = s.steer === -1 ? -1 : s.steer === 1 ? 1 : 0;
    const grapple = Boolean(s.grapple);
    const prev = cleaned[cleaned.length - 1];
    if (prev && prev.steer === steer && !prev.grapple && !grapple) {
      prev.ticks += ticks;
    } else {
      cleaned.push({ steer, grapple, ticks });
    }
    totalTicks += ticks;
  }
  return cleaned;
};

export const FULL_CIRCLE_LUT = LUT_SIZE;
