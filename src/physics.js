import { clamp, distance2, normalize2 } from './math.js';

const UNBRACED_FALL_ENERGY = 8;
const LUNGE_FALL_ENERGY = 24;
const PUCK_MASS = 0.24;
const PLAYER_MASS = 1;
const PUCK_RESTITUTION = 0.45;
const PICKUP_IMPACT_LIMIT = 6;
const MAX_PICKUP_SPEED = 6;
const PICKUP_COOLDOWN = 0.16;
const PICKUP_RELEASE_DISTANCE = 1.5;

export const RINK = {
  cornerRadius: 4,
  halfLength: 14,
  halfWidth: 6,
  goalX: 12.1,
  goalHalfWidth: 1.12,
  goalHeight: 0.95,
};

export function createPuck() {
  return {
    x: 0, y: 0, z: 0.16, vx: 0, vy: 0, vz: 0, radius: 0.19,
    owner: null, lastTouch: -1, pickupCooldown: 0, pickupBlockedPlayers: [],
  };
}

export function stepPuck(puck, players, dt, onGoal) {
  const previousX = puck.x;
  const previousY = puck.y;
  puck.pickupCooldown = Math.max(0, puck.pickupCooldown - dt);
  if (puck.owner?.knockdown > 0) {
    puck.lastTouch = puck.owner.id;
    puck.owner = null;
  }
  if (puck.owner) {
    const carrier = puck.owner;
    const facing = carrier.angle;
    const direction = { x: Math.cos(facing), y: Math.sin(facing) };
    const side = { x: -direction.y, y: direction.x };
    const bladeReach = 0.34 + 0.85 + 0.28;
    puck.x = carrier.x + direction.x * bladeReach + side.x * 0.23;
    puck.y = carrier.y + direction.y * bladeReach + side.y * 0.23;
    puck.z = 0.16;
    puck.vx = carrier.vx;
    puck.vy = carrier.vy;
    collideWithGoalNet(puck, previousX, previousY);
    if (checkGoalCrossing(previousX, puck, onGoal)) return;
    return;
  }

  puck.vz -= 9.8 * dt;
  puck.x += puck.vx * dt;
  puck.y += puck.vy * dt;
  puck.z += puck.vz * dt;
  if (puck.z < 0.16) {
    puck.z = 0.16;
    puck.vz = Math.abs(puck.vz) > 1.15 ? Math.abs(puck.vz) * 0.35 : 0;
  }

  const speed = Math.hypot(puck.vx, puck.vy);
  const drag = Math.exp(-(puck.z > 0.2 ? 0.28 : 0.78) * dt);
  puck.vx *= drag;
  puck.vy *= drag;
  if (speed < 0.09 && puck.z <= 0.17) puck.vx = puck.vy = 0;

  collideWithGoalNet(puck, previousX, previousY);

  for (const goalSide of [-1, 1]) {
    const frameX = goalSide * (RINK.goalX - 0.08);
    for (const postY of [-RINK.goalHalfWidth, RINK.goalHalfWidth]) {
      const dx = puck.x - frameX;
      const dy = puck.y - postY;
      const distance = Math.hypot(dx, dy);
      if (puck.z < RINK.goalHeight + puck.radius && distance < puck.radius + 0.12) {
        const nx = distance > 1e-6 ? dx / distance : -goalSide;
        const ny = distance > 1e-6 ? dy / distance : 0;
        puck.vx += nx * 3.2;
        puck.vy += ny * 3.2;
      }
    }
    const frameDx = puck.x - frameX;
    if (Math.abs(frameDx) < puck.radius + 0.1
      && Math.abs(puck.y) < RINK.goalHalfWidth
      && Math.abs(puck.z - RINK.goalHeight) < puck.radius + 0.1) {
      puck.vx = -Math.sign(frameDx || goalSide) * Math.max(Math.abs(puck.vx) * 0.72, 1.8);
      puck.vz = Math.max(1.1, Math.abs(puck.vz) * 0.5);
    }
  }

  if (checkGoalCrossing(previousX, puck, onGoal)) return;

  collideWithRinkBoards(puck, puck.radius);

  collidePuckWithPlayers(puck, players, previousX, previousY);
}

function collideWithGoalNet(puck, previousX, previousY) {
  if (puck.z >= RINK.goalHeight + puck.radius) return;
  for (const side of [-1, 1]) {
    const front = side * RINK.goalX;
    const back = front + side * 0.42;
    const previousAlong = side * previousX;
    const currentAlong = side * puck.x;
    const backAlong = side * back;

    const wasBehindGoal = previousAlong >= backAlong;
    const isBehindGoal = currentAlong >= backAlong;
    if (wasBehindGoal !== isBehindGoal && Math.abs(puck.y) < RINK.goalHalfWidth + puck.radius) {
      const bounceDirection = wasBehindGoal ? 1 : -1;
      puck.x = side * (backAlong + bounceDirection * puck.radius);
      puck.vx = side * bounceDirection * Math.max(Math.abs(puck.vx) * 0.72, 1.8);
    }

    const currentAlongFront = side * front;
    if (currentAlong >= currentAlongFront - puck.radius && currentAlong <= backAlong + puck.radius) {
      for (const sign of [-1, 1]) {
        const wasOutside = sign * previousY > RINK.goalHalfWidth;
        const isOutside = sign * puck.y > RINK.goalHalfWidth;
        if (wasOutside !== isOutside) {
          const bounceDirection = wasOutside ? 1 : -1;
          puck.y = sign * (RINK.goalHalfWidth + bounceDirection * puck.radius);
          puck.vy = sign * bounceDirection * Math.max(Math.abs(puck.vy) * 0.72, 1.8);
        }
      }
    }
  }
}

function checkGoalCrossing(previousX, puck, onGoal) {
  for (const goalSide of [-1, 1]) {
    const goalLine = goalSide * RINK.goalX;
    const inGoalLane = Math.abs(puck.y) < RINK.goalHalfWidth && puck.z < RINK.goalHeight;
    const crossed = goalSide < 0
      ? previousX >= goalLine && puck.x < goalLine
      : previousX <= goalLine && puck.x > goalLine;
    if (crossed && inGoalLane) {
      onGoal(goalSide);
      return true;
    }
  }
  return false;
}

export function tryPickup(puck, players) {
  if (puck.owner || puck.pickupCooldown > 0 || Math.hypot(puck.vx, puck.vy) > MAX_PICKUP_SPEED) return;
  let closestPlayer = null;
  let closestDistance = 1.25;
  for (const player of players) {
    if (player.controls?.shoot.down) continue;
    const distance = distance2(puck, player);
    const blockedIndex = puck.pickupBlockedPlayers.indexOf(player);
    if (blockedIndex >= 0) {
      if (distance < PICKUP_RELEASE_DISTANCE) continue;
      puck.pickupBlockedPlayers.splice(blockedIndex, 1);
    }
    if (player.knockdown <= 0 && distance < closestDistance && puck.z < 0.28) {
      closestPlayer = player;
      closestDistance = distance;
    }
  }
  if (closestPlayer) {
    puck.owner = closestPlayer;
    puck.lastTouch = closestPlayer.id;
  }
}

function collidePuckWithPlayers(puck, players, previousX, previousY) {
  const contactDistance = 0.62;
  const motionX = puck.x - previousX;
  const motionY = puck.y - previousY;
  const motionLengthSquared = motionX * motionX + motionY * motionY;
  for (const player of players) {
    if (puck.z >= 0.9) continue;
    const projection = motionLengthSquared > 1e-8
      ? clamp(((player.x - previousX) * motionX + (player.y - previousY) * motionY) / motionLengthSquared, 0, 1)
      : 0;
    let dx = previousX + motionX * projection - player.x;
    let dy = previousY + motionY * projection - player.y;
    let distance = Math.hypot(dx, dy);
    if (distance >= contactDistance) continue;

    if (distance <= 1e-6) {
      const relativeX = puck.vx - player.vx;
      const relativeY = puck.vy - player.vy;
      const speed = Math.hypot(relativeX, relativeY);
      dx = speed > 1e-6 ? -relativeX / speed : 1;
      dy = speed > 1e-6 ? -relativeY / speed : 0;
    } else {
      dx /= distance;
      dy /= distance;
    }

    const normal = { x: dx, y: dy };
    puck.x = player.x + normal.x * contactDistance;
    puck.y = player.y + normal.y * contactDistance;

    const relativeX = puck.vx - player.vx;
    const relativeY = puck.vy - player.vy;
    const closingSpeed = -(relativeX * normal.x + relativeY * normal.y);
    if (closingSpeed <= 0.05) continue;

    const impulse = (1 + PUCK_RESTITUTION) * closingSpeed
      / (1 / PUCK_MASS + 1 / PLAYER_MASS);
    puck.vx += normal.x * (impulse / PUCK_MASS);
    puck.vy += normal.y * (impulse / PUCK_MASS);

    const playerImpact = impulse / PLAYER_MASS;
    const impactSpeed = playerImpact / 0.64;
    const playerSide = { x: -Math.sin(player.angle), y: Math.cos(player.angle) };
    const offCenter = clamp(normal.x * playerSide.x + normal.y * playerSide.y, -1, 1);
    applyImpact(
      player,
      null,
      { x: -normal.x, y: -normal.y },
      impactSpeed,
      offCenter,
      0,
      0.5 * PLAYER_MASS * playerImpact * playerImpact,
    );
    if (impactSpeed > PICKUP_IMPACT_LIMIT) {
      puck.pickupCooldown = PICKUP_COOLDOWN;
      if (!puck.pickupBlockedPlayers.includes(player)) puck.pickupBlockedPlayers.push(player);
    }
  }
}

export function resolvePlayerCollisions(players, puck = null) {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= 0.78) continue;
      let nx;
      let ny;
      if (distance > 1e-6) {
        nx = dx / distance;
        ny = dy / distance;
      } else {
        const relativeX = a.vx - b.vx;
        const relativeY = a.vy - b.vy;
        const relativeSpeed = Math.hypot(relativeX, relativeY);
        nx = relativeSpeed > 1e-6 ? relativeX / relativeSpeed : 1;
        ny = relativeSpeed > 1e-6 ? relativeY / relativeSpeed : 0;
      }
      const overlap = 0.78 - distance;
      a.x -= nx * overlap * 0.5;
      a.y -= ny * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.y += ny * overlap * 0.5;
      const aStationary = Math.hypot(a.vx, a.vy) < 0.2;
      const bStationary = Math.hypot(b.vx, b.vy) < 0.2;
      const stationaryContact = aStationary !== bStationary;
      const closingSpeed = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closingSpeed > 0) {
        const impact = Math.min(7, closingSpeed);
        a.vx -= nx * impact * 0.62;
        a.vy -= ny * impact * 0.62;
        b.vx += nx * impact * 0.62;
        b.vy += ny * impact * 0.62;
        if (impact > 1.2) {
          const attacker = chooseAttacker(a, b, nx, ny);
          const victim = attacker === a ? b : a;
          const away = attacker === a ? { x: nx, y: ny } : { x: -nx, y: -ny };
          const dxToVictim = victim.x - attacker.x;
          const dyToVictim = victim.y - attacker.y;
          const attackerSide = { x: -Math.sin(attacker.angle), y: Math.cos(attacker.angle) };
          const offCenter = clamp(dxToVictim * attackerSide.x + dyToVictim * attackerSide.y, -0.78, 0.78) / 0.78;
          const attackerImpactEnergy = 0.5 * impact * impact;
          applyImpact(victim, attacker, away, impact, offCenter, attacker.lungePower, undefined, !stationaryContact);
          const attackerFallThreshold = attacker.lungeTimer > 0
            ? LUNGE_FALL_ENERGY
            : UNBRACED_FALL_ENERGY;
          if (attacker.brace < 0.1
            && attackerImpactEnergy > attackerFallThreshold
            && attacker.knockdown <= 0) {
            knockdownPlayer(attacker, { x: -away.x, y: -away.y }, impact, -offCenter);
          }
          if (puck?.owner === victim || puck?.owner === attacker) {
            const carrier = puck.owner;
            puck.owner = null;
            puck.lastTouch = carrier.id;
          }
          attacker.impactSquash = Math.max(attacker.impactSquash, 0.18);
          attacker.impactFlash = Math.max(attacker.impactFlash, 0.12);
          attacker.angularVelocity -= offCenter * impact * 0.22;
          attacker.pitchVelocity += offCenter * impact * 0.38;
          attacker.balance = Math.max(0.08, attacker.balance - impact * 0.045);
          attacker.lungeTimer = 0;
          if (stationaryContact) {
            const velocityTowardContact = attacker.vx * away.x + attacker.vy * away.y;
            if (velocityTowardContact < 0) {
              attacker.vx -= away.x * velocityTowardContact;
              attacker.vy -= away.y * velocityTowardContact;
            }
          }
        }
      }
    }
  }
}

export function resolveGoalCollisions(players, puck = null) {
  for (const player of players) {
    for (const side of [-1, 1]) {
      const frontX = side * RINK.goalX;
      const backX = frontX + side * 0.42;
      const segments = [
        [{ x: frontX, y: -RINK.goalHalfWidth }, { x: frontX, y: RINK.goalHalfWidth }],
        [{ x: frontX, y: -RINK.goalHalfWidth }, { x: backX, y: -RINK.goalHalfWidth }],
        [{ x: frontX, y: RINK.goalHalfWidth }, { x: backX, y: RINK.goalHalfWidth }],
        [{ x: backX, y: -RINK.goalHalfWidth }, { x: backX, y: RINK.goalHalfWidth }],
      ];
      for (const [start, end] of segments) {
        const closest = closestPointOnSegment(player, start, end);
        const dx = player.x - closest.x;
        const dy = player.y - closest.y;
        const distance = Math.hypot(dx, dy);
        const collisionRadius = 0.5;
        if (distance >= collisionRadius) continue;
        const speed = Math.hypot(player.vx, player.vy);
        const normal = distance > 1e-6
          ? { x: dx / distance, y: dy / distance }
          : speed > 1e-6
            ? { x: -player.vx / speed, y: -player.vy / speed }
            : { x: -side, y: 0 };
        player.x = closest.x + normal.x * collisionRadius;
        player.y = closest.y + normal.y * collisionRadius;
        const impactSpeed = -(player.vx * normal.x + player.vy * normal.y);
        if (impactSpeed > 1.2) {
          const energy = 0.5 * impactSpeed * impactSpeed;
          player.vx += normal.x * impactSpeed;
          player.vy += normal.y * impactSpeed;
          const facingSide = { x: -Math.sin(player.angle), y: Math.cos(player.angle) };
          const offCenter = clamp((-normal.x * facingSide.x - normal.y * facingSide.y), -1, 1);
          applyImpact(player, null, normal, 0, offCenter, 0, energy);
          player.impactFlash = Math.max(player.impactFlash, 0.12);
          if (puck?.owner === player) {
            puck.owner = null;
            puck.lastTouch = player.id;
          }
        }
        break;
      }
    }
  }
}

function chooseAttacker(a, b, nx, ny) {
  if (a.lungeTimer > 0 && b.lungeTimer <= 0) return a;
  if (b.lungeTimer > 0 && a.lungeTimer <= 0) return b;
  const aApproach = a.vx * nx + a.vy * ny;
  const bApproach = -(b.vx * nx + b.vy * ny);
  return aApproach >= bApproach ? a : b;
}

function applyImpact(victim, attacker, away, impactSpeed, offCenter, lungePower, suppliedEnergy, affectAttacker = true) {
  const energy = suppliedEnergy ?? 0.5 * impactSpeed * impactSpeed + lungePower * 9;
  const towardAttacker = { x: -away.x, y: -away.y };
  const facing = { x: Math.cos(victim.angle), y: Math.sin(victim.angle) };
  const facingDot = facing.x * towardAttacker.x + facing.y * towardAttacker.y;
  const braceQuality = victim.brace * clamp((facingDot + 0.25) / 1.25, 0, 1);
  const absorbedEnergy = braceQuality > 0.1 ? Math.min(energy * 0.86, 5 + braceQuality * 15) : 0;
  const residualEnergy = Math.max(0, energy - absorbedEnergy);
  const impulse = (impactSpeed * 0.42 + lungePower * 1.8) * (1 - braceQuality * 0.45);
  victim.vx += away.x * impulse;
  victim.vy += away.y * impulse;
  victim.angularVelocity += offCenter * impactSpeed * 0.34 * (1 - braceQuality * 0.35);
  victim.pitchVelocity += offCenter * impactSpeed * 0.58 * (1 - braceQuality * 0.35);
  victim.impactSquash = Math.max(victim.impactSquash, 0.2);
  victim.impactFlash = Math.max(victim.impactFlash, 0.14);
  victim.balance = Math.max(0.04, victim.balance - residualEnergy * 0.035);

  const fallThreshold = victim.lungeTimer > 0
    ? LUNGE_FALL_ENERGY
    : braceQuality > 0.1 ? 8 + braceQuality * 10 : UNBRACED_FALL_ENERGY;
  if (residualEnergy > fallThreshold) {
    knockdownPlayer(victim, away, impactSpeed, offCenter);
  }
  if (attacker && affectAttacker) {
    attacker.vx -= away.x * (0.5 + impactSpeed * 0.2 + lungePower * 0.9);
    attacker.vy -= away.y * (0.5 + impactSpeed * 0.2 + lungePower * 0.9);
  }
}

export function knockdownPlayer(player, direction, impactSpeed, offCenter) {
  player.knockdown = Math.max(player.knockdown, 1.15);
  player.fallDuration = 1.15;
  player.fallAge = 0;
  player.fallType = 'fall';
  player.fallHeight = 0.015;
  player.fallVelocityZ = Math.min(1.7, 0.45 + impactSpeed * 0.18);
  const facing = { x: Math.cos(player.angle), y: Math.sin(player.angle) };
  player.fallPitchTarget = Math.sign(facing.x * direction.x + facing.y * direction.y || 1) * Math.PI / 2;
  player.pitchVelocity += offCenter * impactSpeed * 0.9;
  player.balance = 0.04;
  player.vx += direction.x * impactSpeed * 0.22;
  player.vy += direction.y * impactSpeed * 0.22;
  player.impactSquash = 0.35;
  player.impactFlash = 0.18;
}

function closestPointOnSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0
    ? clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1)
    : 0;
  return { x: start.x + t * dx, y: start.y + t * dy };
}

export function clampToRink(player, margin = 0.55) {
  const coreX = RINK.halfLength - RINK.cornerRadius;
  const coreY = RINK.halfWidth - RINK.cornerRadius;
  const closestX = clamp(player.x, -coreX, coreX);
  const closestY = clamp(player.y, -coreY, coreY);
  const dx = player.x - closestX;
  const dy = player.y - closestY;
  const distance = Math.hypot(dx, dy);
  const radius = RINK.cornerRadius - margin;
  if (distance > radius) {
    const scale = radius / distance;
    player.x = closestX + dx * scale;
    player.y = closestY + dy * scale;
  }
}

function collideWithRinkBoards(body, radius) {
  const coreX = RINK.halfLength - RINK.cornerRadius;
  const coreY = RINK.halfWidth - RINK.cornerRadius;
  const closestX = clamp(body.x, -coreX, coreX);
  const closestY = clamp(body.y, -coreY, coreY);
  const dx = body.x - closestX;
  const dy = body.y - closestY;
  const distance = Math.hypot(dx, dy);
  const limit = RINK.cornerRadius - radius;
  if (distance > limit) {
    const nx = dx / distance;
    const ny = dy / distance;
    body.x = closestX + nx * limit;
    body.y = closestY + ny * limit;
    const outwardSpeed = body.vx * nx + body.vy * ny;
    if (outwardSpeed > 0) {
      body.vx -= nx * outwardSpeed * 1.72;
      body.vy -= ny * outwardSpeed * 1.72;
    }
  }
}
