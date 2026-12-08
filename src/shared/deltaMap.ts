import type { CargoType } from './api';
import { createRng, getDayInfo } from './rng';
import type { DayInfo } from './rng';

export const WORLD_WIDTH = 1600;
export const WORLD_HEIGHT = 2400;
export const RUN_DURATION_SECONDS = 75;
export const TICK_RATE = 60;
export const TOTAL_TICKS = RUN_DURATION_SECONDS * TICK_RATE;

export type IslandCapsule = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
};

export type PierDef = {
  id: string;
  name: string;
  x: number;
  y: number;
  r: number;
  requestedCargo: CargoType;
  nodeId: string;
};

export type CrateSpawn = {
  id: string;
  x: number;
  y: number;
  cargoType: CargoType;
  respawnTicks: number;
};

export type HazardKind = 'whirlpool' | 'timber';

export type HazardDef = {
  id: string;
  kind: HazardKind;
  x: number;
  y: number;
  r: number;
  spinDir: -1 | 1;
  driftX: number;
  driftY: number;
};

export type BuoyDef = {
  id: string;
  x: number;
  y: number;
  r: number;
};

export type ChannelGate = {
  id: string;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  warnTick: number;
  lockTick: number;
  edgeFrom: string;
  edgeTo: string;
};

export type NavNode = {
  id: string;
  x: number;
  y: number;
};

export type NavEdge = {
  a: string;
  b: string;
  gateId?: string;
};

export type BotRoute = {
  tier: 'bronze' | 'silver' | 'gold';
  label: string;
  cargoType: CargoType;
  speedMult: number;
  waypoints: readonly { x: number; y: number }[];
};

export type DailyDeltaMap = {
  dayInfo: DayInfo;
  width: number;
  height: number;
  startPos: { x: number; y: number };
  islands: readonly IslandCapsule[];
  piers: readonly PierDef[];
  crates: readonly CrateSpawn[];
  hazards: readonly HazardDef[];
  buoys: readonly BuoyDef[];
  gates: readonly ChannelGate[];
  navNodes: readonly NavNode[];
  navEdges: readonly NavEdge[];
  botRoutes: readonly BotRoute[];
  validatedReachablePiers: number;
};

const BASE_ISLANDS: readonly IslandCapsule[] = [
  // Lower islands (y ~ 1530..1920)
  { id: 'isl-lw', x1: 455, y1: 1640, x2: 535, y2: 1810, r: 120 },
  { id: 'isl-le', x1: 1145, y1: 1640, x2: 1065, y2: 1810, r: 120 },
  // Mid islands (y ~ 880..1300)
  { id: 'isl-mw', x1: 535, y1: 990, x2: 455, y2: 1185, r: 120 },
  { id: 'isl-me', x1: 1065, y1: 990, x2: 1145, y2: 1185, r: 120 },
  // North islands (y ~ 270..625)
  { id: 'isl-nw', x1: 465, y1: 380, x2: 535, y2: 525, r: 112 },
  { id: 'isl-ne', x1: 1135, y1: 380, x2: 1065, y2: 525, r: 112 },
];

const BASE_BUOYS: readonly BuoyDef[] = [
  { id: 'buoy-1', x: 325, y: 1515, r: 22 },
  { id: 'buoy-2', x: 1275, y: 1515, r: 22 },
  { id: 'buoy-3', x: 675, y: 1320, r: 22 },
  { id: 'buoy-4', x: 925, y: 1320, r: 22 },
  { id: 'buoy-5', x: 325, y: 860, r: 22 },
  { id: 'buoy-6', x: 1275, y: 860, r: 22 },
  { id: 'buoy-7', x: 675, y: 650, r: 22 },
  { id: 'buoy-8', x: 925, y: 650, r: 22 },
];

const NAV_NODES: readonly NavNode[] = [
  { id: 'start', x: 800, y: 2150 },
  { id: 'sw-entry', x: 200, y: 2060 },
  { id: 'c-low', x: 800, y: 1730 },
  { id: 'se-entry', x: 1400, y: 2060 },

  { id: 'w-mid', x: 200, y: 1420 },
  { id: 'c-mid', x: 800, y: 1420 },
  { id: 'e-mid', x: 1400, y: 1420 },

  { id: 'w-up', x: 200, y: 760 },
  { id: 'c-up', x: 800, y: 760 },
  { id: 'e-up', x: 1400, y: 760 },

  { id: 'w-top', x: 200, y: 170 },
  { id: 'c-top', x: 800, y: 170 },
  { id: 'e-top', x: 1400, y: 170 },
];

const NAV_EDGES: readonly NavEdge[] = [
  { a: 'start', b: 'sw-entry' },
  { a: 'start', b: 'c-low' },
  { a: 'start', b: 'se-entry' },

  { a: 'sw-entry', b: 'w-mid' },
  { a: 'c-low', b: 'c-mid' },
  { a: 'se-entry', b: 'e-mid' },

  { a: 'w-mid', b: 'c-mid', gateId: 'gate-mid-cross-w' },
  { a: 'c-mid', b: 'e-mid', gateId: 'gate-mid-cross-e' },

  { a: 'w-mid', b: 'w-up', gateId: 'gate-west-mid' },
  { a: 'c-mid', b: 'c-up', gateId: 'gate-center-mid' },
  { a: 'e-mid', b: 'e-up', gateId: 'gate-east-mid' },

  { a: 'w-up', b: 'c-up', gateId: 'gate-upper-cross-w' },
  { a: 'c-up', b: 'e-up', gateId: 'gate-upper-cross-e' },

  { a: 'w-up', b: 'w-top' },
  { a: 'c-up', b: 'c-top' },
  { a: 'e-up', b: 'e-top' },

  { a: 'w-top', b: 'c-top' },
  { a: 'c-top', b: 'e-top' },
];

const CANDIDATE_GATES: readonly Omit<ChannelGate, 'warnTick' | 'lockTick'>[] = [
  {
    id: 'gate-center-mid',
    label: 'Center Narrows',
    x1: 660,
    y1: 1090,
    x2: 940,
    y2: 1090,
    thickness: 28,
    edgeFrom: 'c-mid',
    edgeTo: 'c-up',
  },
  {
    id: 'gate-west-mid',
    label: 'West Lock',
    x1: 50,
    y1: 1090,
    x2: 335,
    y2: 1090,
    thickness: 28,
    edgeFrom: 'w-mid',
    edgeTo: 'w-up',
  },
  {
    id: 'gate-east-mid',
    label: 'East Causeway',
    x1: 1265,
    y1: 1090,
    x2: 1550,
    y2: 1090,
    thickness: 28,
    edgeFrom: 'e-mid',
    edgeTo: 'e-up',
  },
  {
    id: 'gate-mid-cross-w',
    label: 'Mid West Cut',
    x1: 500,
    y1: 1300,
    x2: 500,
    y2: 1530,
    thickness: 26,
    edgeFrom: 'w-mid',
    edgeTo: 'c-mid',
  },
  {
    id: 'gate-mid-cross-e',
    label: 'Mid East Cut',
    x1: 1100,
    y1: 1300,
    x2: 1100,
    y2: 1530,
    thickness: 26,
    edgeFrom: 'c-mid',
    edgeTo: 'e-mid',
  },
  {
    id: 'gate-upper-cross-w',
    label: 'Upper West Cut',
    x1: 500,
    y1: 645,
    x2: 500,
    y2: 880,
    thickness: 26,
    edgeFrom: 'w-up',
    edgeTo: 'c-up',
  },
  {
    id: 'gate-upper-cross-e',
    label: 'Upper East Cut',
    x1: 1100,
    y1: 645,
    x2: 1100,
    y2: 880,
    thickness: 26,
    edgeFrom: 'c-up',
    edgeTo: 'e-up',
  },
];

const PIER_TEMPLATES: readonly {
  id: string;
  name: string;
  x: number;
  y: number;
  nodeId: string;
}[] = [
  { id: 'pier-sw', name: 'Mangrove Pier', x: 135, y: 1470, nodeId: 'w-mid' },
  { id: 'pier-se', name: 'Bamboo Wharf', x: 1465, y: 1470, nodeId: 'e-mid' },
  { id: 'pier-c', name: 'Sandbar Post', x: 800, y: 760, nodeId: 'c-up' },
  { id: 'pier-nw', name: 'Highwater Stilt', x: 150, y: 420, nodeId: 'w-top' },
  { id: 'pier-ne', name: 'Headwater Dock', x: 1450, y: 420, nodeId: 'e-top' },
];

const CRATE_SPOTS: readonly { x: number; y: number }[] = [
  { x: 200, y: 1920 },
  { x: 800, y: 1850 },
  { x: 1400, y: 1920 },
  { x: 500, y: 1420 },
  { x: 1100, y: 1420 },
  { x: 200, y: 1180 },
  { x: 800, y: 1200 },
  { x: 1400, y: 1180 },
  { x: 500, y: 760 },
  { x: 1100, y: 760 },
  { x: 220, y: 600 },
  { x: 800, y: 450 },
  { x: 1380, y: 600 },
  { x: 500, y: 170 },
  { x: 1100, y: 170 },
];

const HAZARD_CANDIDATES: readonly { x: number; y: number; preferKind?: HazardKind }[] = [
  { x: 800, y: 1620 },
  { x: 210, y: 1740 },
  { x: 1390, y: 1740 },
  { x: 800, y: 1340, preferKind: 'whirlpool' },
  { x: 480, y: 1420, preferKind: 'timber' },
  { x: 1120, y: 1420, preferKind: 'timber' },
  { x: 210, y: 980 },
  { x: 1390, y: 980 },
  { x: 800, y: 940, preferKind: 'whirlpool' },
  { x: 510, y: 760, preferKind: 'timber' },
  { x: 1090, y: 760, preferKind: 'timber' },
  { x: 800, y: 380, preferKind: 'whirlpool' },
  { x: 220, y: 260 },
  { x: 1380, y: 260 },
];

const countReachablePiersAtTick = (
  piers: readonly PierDef[],
  gates: readonly ChannelGate[],
  tick: number
): number => {
  const blockedGateIds = new Set<string>();
  for (const gate of gates) {
    if (tick >= gate.lockTick) {
      blockedGateIds.add(gate.id);
    }
  }

  const visited = new Set<string>(['start']);
  const queue: string[] = ['start'];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) continue;
    for (const edge of NAV_EDGES) {
      if (edge.gateId && blockedGateIds.has(edge.gateId)) continue;
      if (edge.a === cur && !visited.has(edge.b)) {
        visited.add(edge.b);
        queue.push(edge.b);
      } else if (edge.b === cur && !visited.has(edge.a)) {
        visited.add(edge.a);
        queue.push(edge.a);
      }
    }
  }

  let count = 0;
  for (const pier of piers) {
    if (visited.has(pier.nodeId)) count++;
  }
  return count;
};

const buildWaypointsForRoute = (
  nodeIds: readonly string[],
  nodeMap: ReadonlyMap<string, NavNode>,
  rng: ReturnType<typeof createRng>,
  jitter: number
): { x: number; y: number }[] => {
  const pts: { x: number; y: number }[] = [];
  for (const id of nodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    pts.push({
      x: Math.round(n.x + rng.range(-jitter, jitter)),
      y: Math.round(n.y + rng.range(-jitter, jitter)),
    });
  }
  return pts;
};

export const generateDailyDelta = (
  dayNumber: number,
  nowMs: number = Date.now()
): DailyDeltaMap => {
  const dayInfo = getDayInfo(nowMs, dayNumber);
  const rng = createRng(dayInfo.seed);

  // Assign cargo types to the 5 piers: ensure all 3 types appear at least once
  const cargoPool = rng.shuffle<CargoType>([
    'light',
    'medium',
    'heavy',
    rng.pick(['light', 'medium', 'heavy']),
    rng.pick(['light', 'medium', 'heavy']),
  ]);

  const piers: PierDef[] = PIER_TEMPLATES.map((tpl, idx) => {
    const jitterX = tpl.id === 'pier-c' ? rng.int(-35, 35) : rng.int(-12, 12);
    const jitterY = rng.int(-24, 24);
    return {
      id: tpl.id,
      name: tpl.name,
      x: tpl.x + jitterX,
      y: tpl.y + jitterY,
      r: 36,
      requestedCargo: cargoPool[idx] ?? 'medium',
      nodeId: tpl.nodeId,
    };
  });

  // Spawn crates across the 15 spots, balancing types needed by piers
  const cratePool: CargoType[] = [];
  for (let i = 0; i < CRATE_SPOTS.length; i++) {
    const req = cargoPool[i % cargoPool.length] ?? 'medium';
    cratePool.push(req);
  }
  const shuffledCrates = rng.shuffle(cratePool);
  const crates: CrateSpawn[] = CRATE_SPOTS.map((spot, idx) => ({
    id: `crate-${idx}`,
    x: spot.x + rng.int(-22, 22),
    y: spot.y + rng.int(-22, 22),
    cargoType: shuffledCrates[idx] ?? 'medium',
    respawnTicks: 420,
  }));

  // Select 2-8 hazards based on weekday curve
  const hazardSpots = rng.shuffle(HAZARD_CANDIDATES).slice(0, dayInfo.weather.hazardCount);
  const hazards: HazardDef[] = hazardSpots.map((spot, idx) => {
    const kind: HazardKind =
      spot.preferKind ?? (rng.next() < 0.45 ? 'whirlpool' : 'timber');
    return {
      id: `haz-${idx}`,
      kind,
      x: spot.x + rng.int(-24, 24),
      y: spot.y + rng.int(-24, 24),
      r: kind === 'whirlpool' ? 54 : 34,
      spinDir: rng.next() < 0.5 ? -1 : 1,
      driftX: kind === 'timber' ? rng.range(-18, 18) : 0,
      driftY: kind === 'timber' ? rng.range(10, 26) : 0,
    };
  });

  // Pick 4 lockable gates and validate that all 5 piers stay reachable early and >=3 late
  const lockMult = dayInfo.weather.lockSpeedMult;
  const baseLockSeconds = [28, 40, 52, 62];
  let chosenGates: ChannelGate[] = [];

  for (let attempt = 0; attempt < 8; attempt++) {
    const picked = rng.shuffle(CANDIDATE_GATES).slice(0, 4);
    // Avoid locking all 3 mid vertical channels simultaneously
    const midVertCount = picked.filter(
      (g) =>
        g.id === 'gate-center-mid' ||
        g.id === 'gate-west-mid' ||
        g.id === 'gate-east-mid'
    ).length;
    if (midVertCount >= 3 && attempt < 7) continue;

    const candidateList: ChannelGate[] = picked.map((g, idx) => {
      const lockSec = Math.round((baseLockSeconds[idx] ?? 45) / lockMult);
      const lockTick = Math.min(TOTAL_TICKS - 180, Math.max(20 * TICK_RATE, lockSec * TICK_RATE));
      const warnTick = Math.max(6 * TICK_RATE, lockTick - 8 * TICK_RATE);
      return {
        ...g,
        warnTick,
        lockTick,
      };
    });

    const midReach = countReachablePiersAtTick(piers, candidateList, 45 * TICK_RATE);
    if (midReach >= 4 || attempt === 7) {
      chosenGates = candidateList;
      break;
    }
  }

  const validatedReachablePiers = countReachablePiersAtTick(
    piers,
    chosenGates,
    Math.floor(RUN_DURATION_SECONDS * 0.7 * TICK_RATE)
  );

  // Build 3 scripted pace bot routes (Bronze, Silver, Gold)
  const nodeMap = new Map<string, NavNode>();
  for (const n of NAV_NODES) nodeMap.set(n.id, n);

  const botTemplates: readonly {
    tier: 'bronze' | 'silver' | 'gold';
    label: string;
    speedMult: number;
    pathOptions: readonly (readonly string[])[];
  }[] = [
    {
      tier: 'bronze',
      label: 'Bronze Skiff',
      speedMult: 0.78,
      pathOptions: [
        ['start', 'sw-entry', 'w-mid', 'w-up', 'w-top', 'c-top', 'e-top'],
        ['start', 'se-entry', 'e-mid', 'e-up', 'e-top', 'c-top', 'w-top'],
      ],
    },
    {
      tier: 'silver',
      label: 'Silver Courier',
      speedMult: 0.91,
      pathOptions: [
        ['start', 'c-low', 'c-mid', 'w-mid', 'w-up', 'c-up', 'e-up', 'e-top'],
        ['start', 'c-low', 'c-mid', 'e-mid', 'e-up', 'c-up', 'w-up', 'w-top'],
      ],
    },
    {
      tier: 'gold',
      label: 'Gold Ace',
      speedMult: 1.03,
      pathOptions: [
        ['start', 'sw-entry', 'w-mid', 'c-mid', 'c-up', 'w-up', 'w-top', 'c-top', 'e-top', 'e-mid'],
        ['start', 'se-entry', 'e-mid', 'c-mid', 'c-up', 'e-up', 'e-top', 'c-top', 'w-top', 'w-mid'],
      ],
    },
  ];

  const botRoutes: BotRoute[] = botTemplates.map((bot, idx) => {
    const path = rng.pick(bot.pathOptions);
    return {
      tier: bot.tier,
      label: bot.label,
      cargoType: cargoPool[idx % cargoPool.length] ?? 'medium',
      speedMult: bot.speedMult,
      waypoints: buildWaypointsForRoute(path, nodeMap, rng, 28),
    };
  });

  return {
    dayInfo,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    startPos: { x: 800, y: 2180 },
    islands: BASE_ISLANDS,
    piers,
    crates,
    hazards,
    buoys: BASE_BUOYS,
    gates: chosenGates,
    navNodes: NAV_NODES,
    navEdges: NAV_EDGES,
    botRoutes,
    validatedReachablePiers,
  };
};
