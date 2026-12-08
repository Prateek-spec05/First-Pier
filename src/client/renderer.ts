import type { CargoType } from '../shared/api';
import { TICK_RATE, WORLD_HEIGHT, WORLD_WIDTH } from '../shared/deltaMap';
import { angleToVec, clamp, distSq } from '../shared/math';
import type { BoatState, SimPierState, SimState } from '../shared/sim';
import { getNearestGrappleTarget } from '../shared/sim';

const PALETTE = {
  ink: '#0F2933',
  river: '#1E6D7D',
  riverLight: '#2D8A9C',
  parchment: '#F5EDE0',
  terracotta: '#D94E28',
  ochre: '#DDA13B',
} as const;

export type FloatingPopup = {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
  ageTicks: number;
  maxTicks: number;
};

const drawCargoShape = (
  ctx: CanvasRenderingContext2D,
  cargo: CargoType,
  x: number,
  y: number,
  size: number,
  fill: string,
  stroke: string
): void => {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;

  if (cargo === 'light') {
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (cargo === 'medium') {
    ctx.beginPath();
    ctx.moveTo(0, -size * 1.15);
    ctx.lineTo(size * 1.15, 0);
    ctx.lineTo(0, size * 1.15);
    ctx.lineTo(-size * 1.15, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 - Math.PI / 6;
      const px = Math.cos(ang) * size * 1.1;
      const py = Math.sin(ang) * size * 1.1;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.fillStyle = stroke;
  ctx.font = `900 ${Math.max(9, Math.round(size * 1.05))}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const letter = cargo === 'light' ? 'L' : cargo === 'medium' ? 'M' : 'H';
  ctx.fillText(letter, 0, 0.5);
  ctx.restore();
};

const drawWake = (
  ctx: CanvasRenderingContext2D,
  boat: BoatState,
  currentTick: number,
  highlighted: boolean
): void => {
  if (boat.wake.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 1; i < boat.wake.length; i++) {
    const prev = boat.wake[i - 1];
    const cur = boat.wake[i];
    if (!prev || !cur) continue;
    const age = currentTick - cur.tick;
    if (age > 95) continue;
    const alpha = Math.max(0, 1 - age / 95);
    ctx.strokeStyle = highlighted
      ? `rgba(221, 161, 59, ${(alpha * 0.72).toFixed(2)})`
      : `rgba(245, 237, 224, ${(alpha * 0.34).toFixed(2)})`;
    ctx.lineWidth = (1 - i / boat.wake.length) * 6 + (highlighted ? 10 : 6);
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.stroke();
  }
  ctx.restore();
};

const drawBoat = (ctx: CanvasRenderingContext2D, boat: BoatState): void => {
  const dir = angleToVec(boat.angle256);
  const rot = Math.atan2(dir.y, dir.x) + Math.PI / 2;

  ctx.save();
  ctx.translate(boat.x, boat.y);

  // Drafting aura
  if (boat.isPlayer && (boat.draftActive || boat.slingshotTicks > 0)) {
    ctx.save();
    ctx.strokeStyle = PALETTE.ochre;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.rotate(rot);

  // Drop shadow for paper-cut elevation
  ctx.fillStyle = 'rgba(15, 41, 51, 0.32)';
  ctx.beginPath();
  ctx.moveTo(0, -18 + 3);
  ctx.lineTo(12, 12 + 3);
  ctx.lineTo(0, 7 + 3);
  ctx.lineTo(-12, 12 + 3);
  ctx.closePath();
  ctx.fill();

  const hullColor = boat.isPlayer
    ? PALETTE.terracotta
    : boat.tier === 'gold'
      ? PALETTE.ochre
      : boat.tier === 'silver'
        ? '#D8D4C9'
        : '#8B684A';

  ctx.globalAlpha = boat.isPlayer ? 1 : 0.88;
  ctx.fillStyle = hullColor;
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = boat.isPlayer ? 2.8 : 2.2;
  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.quadraticCurveTo(13, 0, 11, 14);
  ctx.lineTo(0, 8);
  ctx.lineTo(-11, 14);
  ctx.quadraticCurveTo(-13, 0, 0, -19);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bow stripe for player
  if (boat.isPlayer) {
    ctx.fillStyle = PALETTE.parchment;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(4, -5);
    ctx.lineTo(-4, -5);
    ctx.closePath();
    ctx.fill();
  }

  // Cargo on deck
  if (boat.cargo) {
    const cargoFill =
      boat.cargo === 'heavy'
        ? PALETTE.ochre
        : boat.cargo === 'medium'
          ? PALETTE.parchment
          : '#A8DADC';
    drawCargoShape(ctx, boat.cargo, 0, 2, 6.5, cargoFill, PALETTE.ink);
  }

  ctx.restore();

  // Name tag for ghosts
  if (!boat.isPlayer) {
    ctx.font = '700 10px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    const label = boat.label.slice(0, 14);
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(245, 237, 224, 0.9)';
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-w / 2, 18, w, 15, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.fillText(label, 0, 28.5);
  }

  ctx.restore();
};

const drawPier = (
  ctx: CanvasRenderingContext2D,
  pier: SimPierState,
  playerCargo: CargoType | null,
  tick: number
): void => {
  ctx.save();
  ctx.translate(pier.x, pier.y);

  const isOpen = pier.claimedBy === null;
  const matchesPlayer = isOpen && playerCargo === pier.requestedCargo;

  // Beacon ring when open
  if (isOpen) {
    const pulse = (tick % 60) / 60;
    ctx.strokeStyle = matchesPlayer ? PALETTE.ochre : PALETTE.parchment;
    ctx.lineWidth = matchesPlayer ? 3 : 2;
    ctx.globalAlpha = 1 - pulse;
    ctx.beginPath();
    ctx.arc(0, 0, pier.r + pulse * 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Paper-cut wooden deck platform
  ctx.fillStyle = 'rgba(15, 41, 51, 0.32)';
  ctx.beginPath();
  ctx.roundRect(-30, -24, 60, 52, 10);
  ctx.fill();

  ctx.fillStyle = pier.claimedByPlayer
    ? PALETTE.ochre
    : isOpen
      ? PALETTE.parchment
      : '#B7B2A6';
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-30, -28, 60, 52, 10);
  ctx.fill();
  ctx.stroke();

  // Timber plank lines
  ctx.strokeStyle = 'rgba(15, 41, 51, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-24, -10);
  ctx.lineTo(24, -10);
  ctx.moveTo(-24, 8);
  ctx.lineTo(24, 8);
  ctx.stroke();

  // Requested cargo badge
  const badgeFill =
    pier.requestedCargo === 'heavy'
      ? PALETTE.ochre
      : pier.requestedCargo === 'medium'
        ? PALETTE.parchment
        : '#A8DADC';
  drawCargoShape(ctx, pier.requestedCargo, 0, -3, 12, badgeFill, PALETTE.ink);

  // Status banner below pier
  ctx.font = '800 10px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  const statusText = pier.claimedByPlayer
    ? 'FIRST DOCK ✓'
    : pier.claimedBy
      ? `TAKEN · ${pier.claimedLabel?.split(' ')[0] ?? 'RIVAL'}`
      : pier.name.toUpperCase();
  const tagW = Math.max(66, ctx.measureText(statusText).width + 12);
  ctx.fillStyle = pier.claimedByPlayer
    ? PALETTE.ochre
    : isOpen
      ? PALETTE.ink
      : PALETTE.terracotta;
  ctx.beginPath();
  ctx.roundRect(-tagW / 2, 28, tagW, 17, 6);
  ctx.fill();

  ctx.fillStyle = pier.claimedByPlayer ? PALETTE.ink : PALETTE.parchment;
  ctx.fillText(statusText, 0, 39.5);

  ctx.restore();
};

const drawMiniRadar = (
  ctx: CanvasRenderingContext2D,
  state: SimState,
  viewW: number
): void => {
  const mapW = 78;
  const mapH = 117;
  const x0 = viewW - mapW - 12;
  const y0 = 64;
  const sx = mapW / WORLD_WIDTH;
  const sy = mapH / WORLD_HEIGHT;

  ctx.save();
  ctx.fillStyle = 'rgba(245, 237, 224, 0.9)';
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x0, y0, mapW, mapH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.roundRect(x0 + 2, y0 + 2, mapW - 4, mapH - 4, 8);
  ctx.clip();

  // Water fill
  ctx.fillStyle = PALETTE.river;
  ctx.fillRect(x0, y0, mapW, mapH);

  // Islands
  ctx.fillStyle = PALETTE.parchment;
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1;
  for (const isl of state.map.islands) {
    ctx.beginPath();
    ctx.moveTo(x0 + isl.x1 * sx, y0 + isl.y1 * sy);
    ctx.lineTo(x0 + isl.x2 * sx, y0 + isl.y2 * sy);
    ctx.lineWidth = isl.r * 2 * sx;
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.parchment;
    ctx.stroke();
  }

  // Gates
  for (const g of state.gates) {
    if (state.tick < g.warnTick) continue;
    const locked = state.tick >= g.lockTick;
    ctx.strokeStyle = locked ? PALETTE.terracotta : PALETTE.ochre;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0 + g.x1 * sx, y0 + g.y1 * sy);
    ctx.lineTo(x0 + g.x2 * sx, y0 + g.y2 * sy);
    ctx.stroke();
  }

  // Piers
  for (const pier of state.piers) {
    ctx.fillStyle = pier.claimedByPlayer
      ? PALETTE.ochre
      : pier.claimedBy
        ? '#8D99AE'
        : PALETTE.parchment;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x0 + pier.x * sx, y0 + pier.y * sy, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Ghosts
  for (const g of state.ghosts) {
    ctx.fillStyle = PALETTE.ochre;
    ctx.beginPath();
    ctx.arc(x0 + g.x * sx, y0 + g.y * sy, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player
  ctx.fillStyle = PALETTE.terracotta;
  ctx.strokeStyle = PALETTE.parchment;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x0 + state.player.x * sx, y0 + state.player.y * sy, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
};

export const renderGameCanvas = (
  ctx: CanvasRenderingContext2D,
  state: SimState,
  popups: readonly FloatingPopup[],
  viewW: number,
  viewH: number
): void => {
  ctx.save();
  // Base deep water
  ctx.fillStyle = PALETTE.river;
  ctx.fillRect(0, 0, viewW, viewH);

  // Camera tracks player with slight forward (northward) lead
  const dir = angleToVec(state.player.angle256);
  const camTargetX = state.player.x + dir.x * 55;
  const camTargetY = state.player.y + dir.y * 75 - 25;
  const zoom = viewW < 480 ? 0.92 : 1.02;

  const camX = clamp(
    camTargetX,
    viewW / (2 * zoom) - 40,
    WORLD_WIDTH - viewW / (2 * zoom) + 40
  );
  const camY = clamp(
    camTargetY,
    viewH / (2 * zoom) - 40,
    WORLD_HEIGHT - viewH / (2 * zoom) + 40
  );

  ctx.save();
  ctx.translate(viewW / 2, viewH / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-camX, -camY);

  // Lighter channel wash strips
  ctx.fillStyle = PALETTE.riverLight;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(100, 80, 210, WORLD_HEIGHT - 160);
  ctx.fillRect(695, 80, 210, WORLD_HEIGHT - 160);
  ctx.fillRect(1290, 80, 210, WORLD_HEIGHT - 160);
  ctx.globalAlpha = 1;

  // Flowing river current chevrons (scrolling southward +y)
  const flowOffset = (state.tick * 1.4 * state.map.dayInfo.weather.currentMult) % 140;
  ctx.strokeStyle = 'rgba(245, 237, 224, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let gx = 200; gx <= 1400; gx += 300) {
    for (let gy = 100; gy <= WORLD_HEIGHT - 100; gy += 140) {
      const y = gy + flowOffset;
      ctx.beginPath();
      ctx.moveTo(gx - 12, y - 6);
      ctx.lineTo(gx, y + 6);
      ctx.lineTo(gx + 12, y - 6);
      ctx.stroke();
    }
  }

  // Outer river banks (paper-cut border)
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 10;
  ctx.fillStyle = 'transparent';
  ctx.strokeRect(48, 64, WORLD_WIDTH - 96, WORLD_HEIGHT - 112);

  ctx.fillStyle = PALETTE.parchment;
  ctx.fillRect(0, 0, WORLD_WIDTH, 64);
  ctx.fillRect(0, WORLD_HEIGHT - 48, WORLD_WIDTH, 48);
  ctx.fillRect(0, 0, 48, WORLD_HEIGHT);
  ctx.fillRect(WORLD_WIDTH - 48, 0, 48, WORLD_HEIGHT);

  // Paper-cut Silt-Bank Islands
  for (const isl of state.map.islands) {
    ctx.lineCap = 'round';
    // Ink drop-shadow
    ctx.strokeStyle = 'rgba(15, 41, 51, 0.42)';
    ctx.lineWidth = isl.r * 2 + 12;
    ctx.beginPath();
    ctx.moveTo(isl.x1 + 5, isl.y1 + 9);
    ctx.lineTo(isl.x2 + 5, isl.y2 + 9);
    ctx.stroke();

    // Ink outline
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = isl.r * 2 + 7;
    ctx.beginPath();
    ctx.moveTo(isl.x1, isl.y1);
    ctx.lineTo(isl.x2, isl.y2);
    ctx.stroke();

    // Parchment land fill
    ctx.strokeStyle = PALETTE.parchment;
    ctx.lineWidth = isl.r * 2;
    ctx.beginPath();
    ctx.moveTo(isl.x1, isl.y1);
    ctx.lineTo(isl.x2, isl.y2);
    ctx.stroke();

    // Inner topographic contour
    ctx.strokeStyle = 'rgba(15, 41, 51, 0.14)';
    ctx.lineWidth = isl.r * 1.25;
    ctx.beginPath();
    ctx.moveTo(isl.x1, isl.y1);
    ctx.lineTo(isl.x2, isl.y2);
    ctx.stroke();
  }

  // Channel Floodgates (Rising water schedule)
  for (const gate of state.gates) {
    const locked = state.tick >= gate.lockTick;
    const warning = !locked && state.tick >= gate.warnTick;
    if (!locked && !warning) continue;

    ctx.save();
    ctx.lineCap = 'round';
    if (warning) {
      const secsLeft = Math.max(1, Math.ceil((gate.lockTick - state.tick) / TICK_RATE));
      ctx.strokeStyle = PALETTE.ochre;
      ctx.lineWidth = gate.thickness;
      ctx.setLineDash([16, 12]);
      ctx.lineDashOffset = -(state.tick * 1.2);
      ctx.beginPath();
      ctx.moveTo(gate.x1, gate.y1);
      ctx.lineTo(gate.x2, gate.y2);
      ctx.stroke();

      ctx.setLineDash([]);
      const mx = (gate.x1 + gate.x2) * 0.5;
      const my = (gate.y1 + gate.y2) * 0.5;
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.roundRect(mx - 42, my - 12, 84, 24, 12);
      ctx.fill();
      ctx.fillStyle = PALETTE.ochre;
      ctx.font = '800 11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`CLOSING ${secsLeft}s`, mx, my + 0.5);
    } else {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = gate.thickness + 6;
      ctx.beginPath();
      ctx.moveTo(gate.x1, gate.y1);
      ctx.lineTo(gate.x2, gate.y2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.terracotta;
      ctx.lineWidth = gate.thickness - 4;
      ctx.beginPath();
      ctx.moveTo(gate.x1, gate.y1);
      ctx.lineTo(gate.x2, gate.y2);
      ctx.stroke();

      const mx = (gate.x1 + gate.x2) * 0.5;
      const my = (gate.y1 + gate.y2) * 0.5;
      ctx.fillStyle = PALETTE.parchment;
      ctx.font = '900 11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SEALED', mx, my);
    }
    ctx.restore();
  }

  // Hazards: Whirlpools & Drifting Timber
  for (const haz of state.hazards) {
    ctx.save();
    ctx.translate(haz.curX, haz.curY);
    if (haz.kind === 'whirlpool') {
      const spin = (state.tick * 0.06 * haz.spinDir) % (Math.PI * 2);
      ctx.rotate(spin);
      ctx.strokeStyle = PALETTE.parchment;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.65;
      for (let r = 14; r <= haz.r; r += 13) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 1.45);
        ctx.stroke();
      }
      ctx.fillStyle = PALETTE.ink;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Drifting Timber
      ctx.fillStyle = 'rgba(15, 41, 51, 0.32)';
      ctx.beginPath();
      ctx.roundRect(-26, -9, 52, 22, 9);
      ctx.fill();

      ctx.fillStyle = '#7A4E2D';
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-26, -12, 52, 22, 9);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = PALETTE.parchment;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-16, -2);
      ctx.lineTo(14, -2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hydro-Buoys + active/ready tow-line
  const readyBuoy = getNearestGrappleTarget(state);
  const activeBuoy = state.player.grappleBuoyId
    ? state.map.buoys.find((b) => b.id === state.player.grappleBuoyId) ?? null
    : null;

  for (const buoy of state.map.buoys) {
    const isTarget = readyBuoy?.id === buoy.id || activeBuoy?.id === buoy.id;
    ctx.save();
    ctx.translate(buoy.x, buoy.y);
    if (isTarget) {
      ctx.strokeStyle = PALETTE.ochre;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = PALETTE.ochre;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Tow-line visual
  const lineBuoy = activeBuoy ?? readyBuoy;
  if (lineBuoy) {
    ctx.save();
    ctx.strokeStyle = activeBuoy ? PALETTE.parchment : PALETTE.ochre;
    ctx.lineWidth = activeBuoy ? 3.5 : 2;
    if (!activeBuoy) ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(state.player.x, state.player.y);
    ctx.lineTo(lineBuoy.x, lineBuoy.y);
    ctx.stroke();
    ctx.restore();
  }

  // Floating Crates
  for (const crate of state.crates) {
    if (crate.respawnTimer > 0) continue;
    const bob = ((state.tick % 90) / 45 <= 1 ? (state.tick % 90) / 45 : 2 - (state.tick % 90) / 45) * 3;
    const fill =
      crate.cargoType === 'heavy'
        ? PALETTE.ochre
        : crate.cargoType === 'medium'
          ? PALETTE.parchment
          : '#A8DADC';
    drawCargoShape(ctx, crate.cargoType, crate.x, crate.y - bob, 13, fill, PALETTE.ink);
  }

  // Stilt-Village Piers
  for (const pier of state.piers) {
    drawPier(ctx, pier, state.player.cargo, state.tick);
  }

  // Wakes first, then Boats
  for (const ghost of state.ghosts) {
    drawWake(ctx, ghost, state.tick, state.player.draftActive);
  }
  drawWake(ctx, state.player, state.tick, false);

  for (const ghost of state.ghosts) {
    drawBoat(ctx, ghost);
  }
  drawBoat(ctx, state.player);

  // Floating Popups
  for (const p of popups) {
    const progress = p.ageTicks / p.maxTicks;
    const alpha = clamp(1 - progress, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '900 14px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    const y = p.y - 26 - progress * 28;
    ctx.lineWidth = 4;
    ctx.strokeStyle = PALETTE.ink;
    ctx.strokeText(p.text, p.x, y);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, p.x, y);
    ctx.restore();
  }

  ctx.restore(); // end world camera

  // Edge Compass Arrows toward Open Piers (screen-space)
  const halfW = viewW * 0.5;
  const halfH = viewH * 0.5;
  for (const pier of state.piers) {
    if (pier.claimedBy !== null) continue;
    const sx = (pier.x - camX) * zoom + halfW;
    const sy = (pier.y - camY) * zoom + halfH;
    if (sx >= 24 && sx <= viewW - 24 && sy >= 70 && sy <= viewH - 70) {
      continue; // Already visible on screen
    }
    const dx = sx - halfW;
    const dy = sy - halfH;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1) continue;
    const ux = dx / len;
    const uy = dy / len;
    const padX = halfW - 34;
    const padY = halfH - 84;
    const t = Math.min(
      Math.abs(ux) > 0.001 ? padX / Math.abs(ux) : 9999,
      Math.abs(uy) > 0.001 ? padY / Math.abs(uy) : 9999
    );
    const ix = halfW + ux * t;
    const iy = halfH + uy * t;

    const matches = state.player.cargo === pier.requestedCargo;
    ctx.save();
    ctx.translate(ix, iy);
    ctx.fillStyle = matches ? PALETTE.ochre : PALETTE.parchment;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, matches ? 16 : 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.ink;
    ctx.font = '900 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const letter =
      pier.requestedCargo === 'light'
        ? 'L'
        : pier.requestedCargo === 'medium'
          ? 'M'
          : 'H';
    ctx.fillText(letter, 0, 0.5);

    // Little directional arrow outside circle
    const ang = Math.atan2(uy, ux);
    ctx.rotate(ang);
    ctx.fillStyle = matches ? PALETTE.terracotta : PALETTE.ink;
    ctx.beginPath();
    ctx.moveTo(matches ? 23 : 19, 0);
    ctx.lineTo(matches ? 16 : 13, -5);
    ctx.lineTo(matches ? 16 : 13, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Mini-Radar
  drawMiniRadar(ctx, state, viewW);

  // Subtle nearest-open-pier indicator distance check unused warning suppressed cleanly
  void distSq;

  ctx.restore();
};
