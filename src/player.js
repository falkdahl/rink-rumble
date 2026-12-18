import { clamp, normalize2 } from './math.js';
import { clampToRink, knockdownPlayer } from './physics.js';

export function createPlayer(id, x, y, color, keys, aimX) {
  return {
    id, x, y, z: 0, vx: 0, vy: 0, angle: aimX > 0 ? 0 : Math.PI,
    aim: { x: aimX, y: 0 }, color, keys, hasStick: true,
    balance: 1, knockdown: 0, brace: 0,
    lungeTimer: 0, lungePower: 0, shootCharge: 0,
    fallType: null, fallDuration: 0, fallAge: 0, fallHeight: 0, fallVelocityZ: 0,
    bodyPitch: 0, fallPitchTarget: 0, angularVelocity: 0, pitchVelocity: 0,
    impactSquash: 0, impactFlash: 0, stickSwing: 0, step: 0,
    controls: Object.fromEntries(['check', 'shoot'].map((name) => [name, { down: false, pressed: false, released: false }])),
    aimInput: { x: aimX, y: 0 }, turnInput: 0, thrustInput: 0, checkTurned: false,
  };
}

export function updateInput(player, keysDown, dt, puck) {
  const [up, left, down, right] = player.keys.move;
  for (const name of ['check', 'shoot']) {
    const action = player.controls[name];
    const downNow = keysDown.has(player.keys[name]);
    action.pressed = downNow && !action.down;
    action.released = !downNow && action.down;
    action.down = downNow;
  }

  player.turnInput = Number(keysDown.has(right)) - Number(keysDown.has(left));
  player.thrustInput = Number(keysDown.has(up)) - Number(keysDown.has(down));
  if (player.controls.check.down && player.turnInput) player.checkTurned = true;

  if (player.controls.shoot.pressed) {
    player.shootCharge = 0;
    if (puck.owner === player) {
      puck.owner = null;
      puck.lastTouch = player.id;
    }
  }
  if (player.controls.shoot.down) {
    player.shootCharge = Math.min(1.8, player.shootCharge + dt);
  }
  if (player.controls.shoot.released && player.shootCharge > 0) {
    fireShot(player, puck);
  }

  if (player.controls.check.down) {
    player.brace = Math.min(1, player.brace + dt * 3.8);
  } else {
    const charge = player.brace;
    player.brace = Math.max(0, player.brace - dt * 3.2);
    if (player.controls.check.released) {
      if (player.knockdown <= 0 && !player.checkTurned) beginLunge(player, charge);
      player.checkTurned = false;
    }
  }
}

function beginLunge(player, charge) {
  const direction = player.aim.x || player.aim.y
    ? player.aim
    : { x: Math.cos(player.angle), y: Math.sin(player.angle) };
  player.lungePower = 0.45 + charge * 1.15;
  player.lungeTimer = 0.34;
  player.vx += direction.x * (1.1 + charge * 2.5);
  player.vy += direction.y * (1.1 + charge * 2.5);
  player.fallHeight = 0;
  player.fallVelocityZ = 1.5 + charge * 0.5;
  player.brace = 0;
  player.impactSquash = 0;
}

function fireShot(player, puck) {
  const direction = normalize2(player.aim);
  const lightTapDuration = 0.18;
  const fullChargeDuration = 1.5;
  const chargeProgress = clamp(
    (player.shootCharge - lightTapDuration) / (fullChargeDuration - lightTapDuration),
    0,
    1,
  );
  const spread = player.shootCharge <= lightTapDuration ? 0 : (1 - chargeProgress) * Math.PI / 9;
  const shotAngle = Math.atan2(direction.y, direction.x) + (Math.random() * 2 - 1) * spread;
  const charge = clamp(player.shootCharge / 1.5, 0.2, 1);
  const closeEnough = Math.hypot(puck.x - player.x, puck.y - player.y) < 1.7 && puck.z < 0.8;
  if (puck.owner === player || (!puck.owner && closeEnough)) {
    if (puck.owner === player) puck.owner = null;
    const speed = 10 + charge * 15 + charge ** 3 * 7;
    puck.vx = Math.cos(shotAngle) * speed + player.vx * 0.12;
    puck.vy = Math.sin(shotAngle) * speed + player.vy * 0.12;
    puck.vz = 0.35 + charge * 0.7;
    puck.lastTouch = player.id;
    player.stickSwing = 0.32;
  }
  player.shootCharge = 0;
}

export function stepPlayer(player, dt, puck) {
  player.impactSquash = Math.max(0, player.impactSquash - dt * 3.5);
  player.impactFlash = Math.max(0, player.impactFlash - dt);
  player.stickSwing = Math.max(0, player.stickSwing - dt);
  player.lungeTimer = Math.max(0, player.lungeTimer - dt);
  if (player.lungeTimer === 0) player.lungePower = 0;
  player.angle += player.angularVelocity * dt;
  player.angularVelocity *= Math.exp(-2.4 * dt);
  stepVerticalMotion(player, dt);

  const knockedDown = player.knockdown > 0;
  if (knockedDown) {
    player.knockdown = Math.max(0, player.knockdown - dt);
    player.fallAge += dt;
    const downProgress = clamp(player.fallAge / 0.16, 0, 1);
    const recoverStart = player.fallDuration - 0.22;
    const recoverProgress = clamp((player.fallAge - recoverStart) / 0.22, 0, 1);
    const easeDown = downProgress * downProgress * (3 - 2 * downProgress);
    const easeRecover = recoverProgress * recoverProgress * (3 - 2 * recoverProgress);
    const targetPitch = player.fallPitchTarget * easeDown * (1 - easeRecover);
    player.bodyPitch += (targetPitch - player.bodyPitch) * (1 - Math.exp(-18 * dt));
    player.bodyPitch += player.pitchVelocity * dt;
    player.pitchVelocity *= Math.exp(-2.8 * dt);
    player.vx *= Math.exp(-1.35 * dt);
    player.vy *= Math.exp(-1.35 * dt);
    player.balance = Math.min(player.balance, 0.15);
    if (player.knockdown === 0) {
      player.fallType = null;
      player.bodyPitch = 0;
      player.balance = 0.48;
      player.angularVelocity = 0;
    }
  } else {
    player.bodyPitch += player.pitchVelocity * dt;
    player.pitchVelocity *= Math.exp(-(player.brace > 0.1 ? 7 : 3.8) * dt);
    player.bodyPitch += (0 - player.bodyPitch) * (1 - Math.exp(-5 * dt));

    if (player.turnInput) {
      const turnRate = player.controls.check.down ? 4.8 : 2.9;
      const turnDelta = player.turnInput * turnRate * dt;
      player.angle += turnDelta;
      const cosTurn = Math.cos(turnDelta);
      const sinTurn = Math.sin(turnDelta);
      const vx = player.vx;
      const vy = player.vy;
      player.vx = vx * cosTurn - vy * sinTurn;
      player.vy = vx * sinTurn + vy * cosTurn;
    }
    player.aimInput = { x: Math.cos(player.angle), y: Math.sin(player.angle) };
    player.aim = player.aimInput;

    if (player.lungeTimer <= 0 && player.thrustInput) {
      const acceleration = 12.5 * (1 - player.brace * 0.45) * player.thrustInput;
      player.vx += Math.cos(player.angle) * acceleration * dt;
      player.vy += Math.sin(player.angle) * acceleration * dt;
    }

    const forward = { x: Math.cos(player.angle), y: Math.sin(player.angle) };
    const side = { x: -forward.y, y: forward.x };
    const lateral = player.vx * side.x + player.vy * side.y;
    const tightTurn = player.controls.check.down && player.turnInput !== 0;
    const carve = tightTurn ? 0.25 : player.controls.check.down ? 4 : 2.5;
    player.vx -= side.x * lateral * (1 - Math.exp(-carve * dt));
    player.vy -= side.y * lateral * (1 - Math.exp(-carve * dt));
    if (tightTurn) {
      const forwardSpeed = player.vx * forward.x + player.vy * forward.y;
      const turnBrake = Math.exp(-0.15 * Math.abs(player.turnInput) * dt);
      player.vx += forward.x * forwardSpeed * (turnBrake - 1);
      player.vy += forward.y * forwardSpeed * (turnBrake - 1);
    }
    const dragRate = player.controls.shoot.down
      ? 0.34
      : tightTurn ? 0.3 : player.brace > 0.1 ? 1.8 : 1.1;
    const drag = Math.exp(-dragRate * dt);
    player.vx *= drag;
    player.vy *= drag;

    if (player.lungeTimer > 0) player.fallType = 'lunge';
    else if (player.fallType === 'lunge') player.fallType = null;

    const speed = Math.hypot(player.vx, player.vy);
    if (speed > 0.18) player.step += dt * (7 + speed * 1.8);
    const carryingPuck = puck.owner === player;
    const maxSpeed = player.brace > 0.1
      ? carryingPuck ? 6.5 : 7.5
      : carryingPuck ? 8.2 : 9.8;
    if (speed > maxSpeed) {
      player.vx *= maxSpeed / speed;
      player.vy *= maxSpeed / speed;
    }
    const targetBalance = player.brace > 0.1 ? 1 : 0.85;
    player.balance += (targetBalance - player.balance) * (1 - Math.exp(-(4 + player.brace * 10) * dt));
  }

  const previousX = player.x;
  const previousY = player.y;
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  clampToRink(player);
  if (player.x !== previousX + player.vx * dt) player.vx *= -0.3;
  if (player.y !== previousY + player.vy * dt) player.vy *= -0.3;

  if (player.knockdown === 0 && player.balance < 0.12) {
    const direction = Math.hypot(player.vx, player.vy) > 0.1
      ? normalize2({ x: player.vx, y: player.vy })
      : { x: Math.cos(player.angle), y: Math.sin(player.angle) };
    knockdownPlayer(player, direction, 2.6, 0);
  }
}

function stepVerticalMotion(player, dt) {
  if (player.fallHeight <= 0 && player.fallVelocityZ <= 0) return;
  player.fallHeight += player.fallVelocityZ * dt;
  player.fallVelocityZ -= 9.8 * dt;
  if (player.fallHeight < 0) {
    player.fallHeight = 0;
    player.fallVelocityZ = Math.abs(player.fallVelocityZ) > 0.6 ? Math.abs(player.fallVelocityZ) * 0.1 : 0;
  }
}
