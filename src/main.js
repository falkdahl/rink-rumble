import { clamp, project, solveIK2Bone } from './math.js';
import { RINK, createPuck, resolveGoalCollisions, resolvePlayerCollisions, stepPuck, tryPickup } from './physics.js';
import { createPlayer, stepPlayer, updateInput } from './player.js';

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const scoreBlue = document.querySelector('#score-blue');
const scoreOrange = document.querySelector('#score-orange');
const clockLabel = document.querySelector('#clock');
const toast = document.querySelector('#toast');
const blueRoster = document.querySelector('#blue-roster');
const orangeRoster = document.querySelector('#orange-roster');
const gameOverlay = document.querySelector('#game-overlay');
const overlayTitle = document.querySelector('#overlay-title');
const finalScore = document.querySelector('#final-score');
const modeChoices = document.querySelector('#mode-choices');
const gameAction = document.querySelector('#game-action');

const keysDown = new Set();
const keysUsed = new Set([
  'w', 'a', 's', 'd', 'z', 'x', 't', 'f', 'g', 'h', 'v', 'b',
  'arrowup', 'arrowleft', 'arrowdown', 'arrowright', ',', '.',
  'i', 'j', 'k', 'l', 'o', 'p',
]);
const players = [];
const teamSetup = [
  {
    name: 'BLUE',
    color: '#45b9ff',
    aimX: 1,
    roster: blueRoster,
    positions: [{ x: -9.2, y: -3.2 }, { x: -9.2, y: 3.2 }],
    controls: [
      { move: ['w', 'a', 's', 'd'], check: 'z', shoot: 'x' },
      { move: ['t', 'f', 'g', 'h'], check: 'v', shoot: 'b' },
    ],
  },
  {
    name: 'ORANGE',
    color: '#ff8847',
    aimX: -1,
    roster: orangeRoster,
    positions: [{ x: 9.2, y: -3.2 }, { x: 9.2, y: 3.2 }],
    controls: [
      { move: ['arrowup', 'arrowleft', 'arrowdown', 'arrowright'], check: ',', shoot: '.' },
      { move: ['i', 'j', 'k', 'l'], check: 'o', shoot: 'p' },
    ],
  },
];
let puck = createPuck();
let scores = [0, 0];
let gameTime = 180;
let gameStarted = false;
let gameOver = false;
let accumulator = 0;
let lastFrame = 0;
let notificationTimeout = 0;
const FIXED_STEP = 1 / 60;
const camera = { centerX: 0, centerY: 0, scale: 1 };

function resize() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * ratio);
  canvas.height = Math.round(window.innerHeight * ratio);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const rinkWidth = (RINK.halfLength + RINK.halfWidth) * 2 * Math.cos(Math.PI / 6) + 1;
  const rinkHeight = (RINK.halfLength + RINK.halfWidth) * 2 * Math.sin(Math.PI / 6) + 2.4;
  camera.scale = Math.min(width / rinkWidth, height / rinkHeight);
  camera.centerX = width / 2;
  camera.centerY = height * 0.51;
}

window.addEventListener('resize', resize);
function renderRosters() {
  for (const [teamIndex, team] of teamSetup.entries()) {
    const rosterPlayers = players.filter((player) => player.team === teamIndex);
    team.roster.replaceChildren();
    for (const player of rosterPlayers) {
      const row = team.roster.insertRow();
      row.insertCell().textContent = `P${player.id + 1}`;
      row.insertCell().textContent = player.keys.move.map(displayKey).join(', ');
      row.insertCell().textContent = displayKey(player.keys.check);
      row.insertCell().textContent = displayKey(player.keys.shoot);
    }
  }
}

function setupPlayers(blueCount, orangeCount) {
  players.length = 0;
  for (const [teamIndex, count] of [blueCount, orangeCount].entries()) {
    const team = teamSetup[teamIndex];
    for (let slot = 0; slot < count; slot++) {
      const position = team.positions[slot];
      const player = createPlayer(players.length, position.x, position.y, team.color, team.controls[slot], team.aimX);
      player.team = teamIndex;
      player.rosterSlot = slot;
      player.spawnX = position.x;
      player.spawnY = position.y;
      player.spawnAngle = team.aimX > 0 ? 0 : Math.PI;
      players.push(player);
    }
  }
  renderRosters();
}

function displayKey(key) {
  if (key === 'control') return 'Ctrl';
  if (key === 'shift') return 'Shift';
  if (key.startsWith('arrow')) {
    const direction = key.slice(5);
    return direction[0].toUpperCase() + direction.slice(1);
  }
  return key.toUpperCase();
}

setupPlayers(1, 1);

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (keysUsed.has(key)) event.preventDefault();
  keysDown.add(key);
});
window.addEventListener('keyup', (event) => keysDown.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keysDown.clear());
resize();

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(notificationTimeout);
  notificationTimeout = window.setTimeout(() => toast.classList.remove('show'), 850);
}

function resetPlayersToStarts() {
  for (const player of players) {
    player.x = player.spawnX;
    player.y = player.spawnY;
    player.vx = 0;
    player.vy = 0;
    player.angle = player.spawnAngle;
    player.aim = { x: teamSetup[player.team].aimX, y: 0 };
    player.aimInput = { x: 0, y: 0 };
    player.balance = 1;
    player.knockdown = 0;
    player.brace = 0;
    player.lungeTimer = 0;
    player.lungePower = 0;
    player.shootCharge = 0;
    player.fallType = null;
    player.fallDuration = 0;
    player.fallAge = 0;
    player.fallHeight = 0;
    player.fallVelocityZ = 0;
    player.bodyPitch = 0;
    player.fallPitchTarget = 0;
    player.angularVelocity = 0;
    player.pitchVelocity = 0;
    player.spinAngle = 0;
    player.impactSquash = 0;
    player.impactFlash = 0;
    player.stickSwing = 0;
  }
}

function resetAfterGoal(goalSide, carried = false) {
  const scorer = goalSide > 0 ? 0 : 1;
  if (carried) {
    showToast('No Goal - Player in the crease');
  } else {
    scores[scorer] += 1;
    scoreBlue.textContent = String(scores[0]);
    scoreOrange.textContent = String(scores[1]);
    showToast(`${scorer === 0 ? 'BLUE' : 'ORANGE'} SCORES!`);
  }
  puck = createPuck();
  resetPlayersToStarts();
  const receiver = players.find((player) => player.team !== scorer);
  if (receiver) {
    puck.owner = receiver;
    puck.lastTouch = receiver.id;
  }
}

function finishGame() {
  gameStarted = false;
  gameOver = true;
  overlayTitle.textContent = 'Final score';
  finalScore.textContent = `BLUE ${scores[0]}  —  ${scores[1]} ORANGE`;
  finalScore.hidden = false;
  modeChoices.hidden = true;
  gameAction.textContent = 'OK';
  gameAction.hidden = false;
  gameOverlay.hidden = false;
}

function startNewGame(blueCount, orangeCount) {
  scores = [0, 0];
  scoreBlue.textContent = '0';
  scoreOrange.textContent = '0';
  gameTime = 180;
  clockLabel.textContent = '03:00';
  puck = createPuck();
  setupPlayers(blueCount, orangeCount);
  gameOver = false;
  keysDown.clear();
  gameStarted = true;
  gameOverlay.hidden = true;
}

for (const button of modeChoices.querySelectorAll('.mode-button')) {
  button.addEventListener('click', () => {
    startNewGame(Number(button.dataset.bluePlayers), Number(button.dataset.orangePlayers));
  });
}

gameAction.addEventListener('click', () => {
  gameStarted = false;
  gameOver = false;
  scores = [0, 0];
  scoreBlue.textContent = '0';
  scoreOrange.textContent = '0';
  gameTime = 180;
  clockLabel.textContent = '03:00';
  puck = createPuck();
  setupPlayers(1, 1);
  overlayTitle.textContent = 'Start new game';
  finalScore.hidden = true;
  modeChoices.hidden = false;
  gameAction.hidden = true;
  gameOverlay.hidden = false;
});

function simulate(dt) {
  if (!gameStarted || gameOver) return;
  gameTime = Math.max(0, gameTime - dt);
  const seconds = Math.ceil(gameTime);
  clockLabel.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  if (gameTime === 0) {
    finishGame();
    return;
  }

  for (const player of players) {
    updateInput(player, keysDown, dt, puck);
    stepPlayer(player, dt, puck);
  }
  resolvePlayerCollisions(players, puck);
  resolveGoalCollisions(players, puck);
  stepPuck(puck, players, dt, resetAfterGoal);
  tryPickup(puck, players);
}

function drawIce() {
  const corners = rinkBoundary().map((point) => project({ ...point, z: 0 }, camera));
  ctx.beginPath();
  corners.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, camera.centerY - camera.scale * 5, 0, camera.centerY + camera.scale * 5);
  gradient.addColorStop(0, '#dff4fa');
  gradient.addColorStop(1, '#b9e2ed');
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = '#b5e7f2';
  ctx.lineWidth = 3;
  ctx.stroke();

  drawLine({ x: 0, y: -RINK.halfWidth }, { x: 0, y: RINK.halfWidth }, '#e65f70', 0.055);
  drawLine({ x: -4.5, y: -RINK.halfWidth }, { x: -4.5, y: RINK.halfWidth }, '#5b9bda', 0.05);
  drawLine({ x: 4.5, y: -RINK.halfWidth }, { x: 4.5, y: RINK.halfWidth }, '#5b9bda', 0.05);
  drawCircle({ x: 0, y: 0 }, 1.65, '#e65f70', 0.045);
  for (const x of [-9.2, 9.2]) {
    for (const y of [-3.2, 3.2]) {
      drawCircle({ x, y }, 1.05, '#668fc5', 0.04);
      drawCircle({ x, y }, 0.075, '#668fc5', 0.04);
    }
  }
  drawBoards();
  drawGoal(-1);
  drawGoal(1);
}

function drawLine(a, b, color, width) {
  const pa = project({ ...a, z: 0.025 }, camera);
  const pb = project({ ...b, z: 0.025 }, camera);
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.4, width * camera.scale);
  ctx.stroke();
}

function drawCircle(center, radius, color, width) {
  const point = project({ ...center, z: 0.025 }, camera);
  ctx.beginPath();
  ctx.ellipse(point.x, point.y, radius * camera.scale * 0.866, radius * camera.scale * 0.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, width * camera.scale);
  ctx.stroke();
}

function drawBoards() {
  const points = rinkBoundary().map((point) => project({ ...point, z: 0 }, camera));
  ctx.beginPath();
  points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.closePath();
  ctx.strokeStyle = '#5c849a';
  ctx.lineWidth = Math.max(4, camera.scale * 0.22);
  ctx.stroke();
}

function rinkBoundary() {
  const points = [];
  const samples = 24;
  for (let i = 0; i <= samples; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / (2 * samples);
    points.push({
      x: RINK.halfLength - RINK.cornerRadius + Math.cos(angle) * RINK.cornerRadius,
      y: -RINK.halfWidth + RINK.cornerRadius + Math.sin(angle) * RINK.cornerRadius,
    });
  }
  for (let i = 0; i <= samples; i++) {
    const angle = i * Math.PI / (2 * samples);
    points.push({
      x: RINK.halfLength - RINK.cornerRadius + Math.cos(angle) * RINK.cornerRadius,
      y: RINK.halfWidth - RINK.cornerRadius + Math.sin(angle) * RINK.cornerRadius,
    });
  }
  points.push({ x: -RINK.halfLength + RINK.cornerRadius, y: RINK.halfWidth });
  for (let i = 0; i <= samples; i++) {
    const angle = Math.PI / 2 + i * Math.PI / (2 * samples);
    points.push({
      x: -RINK.halfLength + RINK.cornerRadius + Math.cos(angle) * RINK.cornerRadius,
      y: RINK.halfWidth - RINK.cornerRadius + Math.sin(angle) * RINK.cornerRadius,
    });
  }
  for (let i = 0; i <= samples; i++) {
    const angle = Math.PI + i * Math.PI / (2 * samples);
    points.push({
      x: -RINK.halfLength + RINK.cornerRadius + Math.cos(angle) * RINK.cornerRadius,
      y: -RINK.halfWidth + RINK.cornerRadius + Math.sin(angle) * RINK.cornerRadius,
    });
  }
  return points;
}

function drawGoal(side) {
  const x = side * RINK.goalX;
  drawCrease(side);
  const near = project({ x, y: -RINK.goalHalfWidth, z: 0 }, camera);
  const far = project({ x, y: RINK.goalHalfWidth, z: 0 }, camera);
  const nearTop = project({ x, y: -RINK.goalHalfWidth, z: RINK.goalHeight }, camera);
  const farTop = project({ x, y: RINK.goalHalfWidth, z: RINK.goalHeight }, camera);
  const back = project({ x: x + side * 0.42, y: 0, z: 0 }, camera);
  const backTop = project({ x: x + side * 0.42, y: 0, z: RINK.goalHeight }, camera);
  ctx.beginPath();
  ctx.moveTo(near.x, near.y);
  ctx.lineTo(nearTop.x, nearTop.y);
  ctx.lineTo(farTop.x, farTop.y);
  ctx.lineTo(far.x, far.y);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = Math.max(4, camera.scale * 0.18);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nearTop.x, nearTop.y);
  ctx.lineTo(backTop.x, backTop.y);
  ctx.lineTo(farTop.x, farTop.y);
  ctx.moveTo(backTop.x, backTop.y);
  ctx.lineTo(back.x, back.y);
  ctx.strokeStyle = '#f14d61';
  ctx.lineWidth = Math.max(3, camera.scale * 0.12);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(near.x, near.y);
  ctx.lineTo(back.x, back.y);
  ctx.lineTo(far.x, far.y);
  ctx.strokeStyle = '#ffffff88';
  ctx.lineWidth = Math.max(1, camera.scale * 0.035);
  ctx.stroke();
  drawShadow(x + side * 0.16, 0, camera.scale * 0.65, camera.scale * 0.28);
}

function drawCrease(side) {
  const radius = 1.55;
  const points = [];
  for (let i = 0; i <= 20; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 20;
    points.push({
      x: side * RINK.goalX - side * Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
  }
  const projected = points.map((point) => project({ ...point, z: 0.03 }, camera));
  const goalLineStart = project({ x: side * RINK.goalX, y: radius, z: 0.03 }, camera);
  const goalLineEnd = project({ x: side * RINK.goalX, y: -radius, z: 0.03 }, camera);
  ctx.beginPath();
  ctx.moveTo(goalLineEnd.x, goalLineEnd.y);
  projected.forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.lineTo(goalLineStart.x, goalLineStart.y);
  ctx.closePath();
  ctx.fillStyle = '#6ca9e222';
  ctx.fill();
  ctx.strokeStyle = '#739fd1';
  ctx.lineWidth = Math.max(1.5, camera.scale * 0.05);
  ctx.stroke();
}

function drawShadow(x, y, rx, ry) {
  const point = project({ x, y, z: 0 }, camera);
  ctx.beginPath();
  ctx.ellipse(point.x, point.y + 2, Math.max(4, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
  ctx.fillStyle = '#18354a30';
  ctx.fill();
}

function drawStickSegment(from, to, color, width) {
  const a = project(from, camera);
  const b = project(to, camera);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, width * camera.scale);
  ctx.lineCap = 'round';
  ctx.stroke();
}

function drawGlove(point) {
  const projected = project(point, camera);
  ctx.beginPath();
  ctx.arc(projected.x, projected.y, Math.max(1.5, camera.scale * 0.07), 0, Math.PI * 2);
  ctx.fillStyle = '#080a0c';
  ctx.fill();
  ctx.strokeStyle = '#080a0c';
  ctx.lineWidth = Math.max(1, camera.scale * 0.025);
  ctx.stroke();
}

function drawSkater(player) {
  const speed = Math.hypot(player.vx, player.vy);
  const facing = player.angle + player.spinAngle;
  const forward = { x: Math.cos(facing), y: Math.sin(facing) };
  const side = { x: -forward.y, y: forward.x };
  const squash = clamp(player.impactSquash, 0, 0.5);
  const crouch = player.brace * 0.35 + (player.controls.shoot.down ? 0.04 : 0) + squash * 0.22;
  const shootWindup = clamp(player.shootCharge / 0.75, 0, 1);
  const bob = Math.sin(player.step) * Math.min(0.07, speed * 0.012);
  drawShadow(player.x, player.y, camera.scale * (0.48 + squash * 0.12), camera.scale * (0.22 + squash * 0.08));
  if (player.impactFlash > 0) {
    const ground = project({ x: player.x, y: player.y, z: 0 }, camera);
    const progress = 1 - player.impactFlash / 0.18;
    ctx.beginPath();
    ctx.ellipse(ground.x, ground.y, camera.scale * (0.28 + progress * 0.45), camera.scale * (0.14 + progress * 0.22), 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, player.impactFlash * 3)})`;
    ctx.lineWidth = Math.max(1.5, camera.scale * 0.05);
    ctx.stroke();
  }

  const pitch = player.bodyPitch;
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  const fallBlend = player.knockdown > 0 ? Math.abs(sinPitch) : 0;
  const pivotHeight = 0.9 - fallBlend * 0.78 - crouch + bob;
  const pose = (forwardOffset, sideOffset, height) => {
    const along = forwardOffset * cosPitch + height * sinPitch;
    const vertical = -forwardOffset * sinPitch + height * cosPitch;
    return {
      x: player.x + forward.x * along + side.x * sideOffset,
      y: player.y + forward.y * along + side.y * sideOffset,
      z: Math.max(0.025, pivotHeight + vertical + player.fallHeight),
    };
  };
  const head = pose(0.035, 0, 0.86);

  for (const sign of [-1, 1]) {
    const phase = player.step + (sign < 0 ? Math.PI : 0);
    const push = Math.max(0, Math.sin(phase));
    const stride = Math.min(0.48, 0.08 + speed * 0.075 + (player.lungeTimer > 0 ? 0.12 : 0));
    const skateOffset = Math.cos(phase) * stride;
    const skateWidth = sign * (0.3 + player.brace * 0.2 + push * 0.16);
    const lift = push * 0.09;
    const hipPoint = pose(0, sign * 0.16, 0);
    const target = pose(skateOffset, skateWidth, -0.75 + lift);
    const leg = solveIK2Bone(hipPoint, target, 0.52, 0.5, 1, forward);
    drawStickSegment(hipPoint, leg.joint, '#142536', 0.12);
    drawStickSegment(leg.joint, leg.end, '#172b3b', 0.11);
    const toe = pose(skateOffset + 0.25, skateWidth, -0.78 + lift);
    drawStickSegment(leg.end, toe, '#d9f6fc', 0.07);
  }

  const drawBodyAndHead = () => {
    const shoulderLeft = project(pose(0, -0.27, 0.55), camera);
    const shoulderRight = project(pose(0, 0.27, 0.55), camera);
    const hipLeft = project(pose(0, -0.23, 0), camera);
    const hipRight = project(pose(0, 0.23, 0), camera);
    ctx.beginPath();
    ctx.moveTo(hipLeft.x, hipLeft.y);
    ctx.lineTo(shoulderLeft.x, shoulderLeft.y);
    ctx.lineTo(shoulderRight.x, shoulderRight.y);
    ctx.lineTo(hipRight.x, hipRight.y);
    ctx.closePath();
    ctx.fillStyle = player.color;
    ctx.fill();
    ctx.strokeStyle = '#ffffffd0';
    ctx.lineWidth = Math.max(1, camera.scale * 0.035);
    ctx.stroke();

    const headPoint = project(head, camera);
    ctx.beginPath();
    ctx.ellipse(headPoint.x, headPoint.y, camera.scale * 0.17, camera.scale * 0.19, pitch, 0, Math.PI * 2);
    ctx.fillStyle = '#f1c7a2';
    ctx.fill();
    ctx.strokeStyle = '#ffffffd0';
    ctx.lineWidth = Math.max(1.5, camera.scale * 0.045);
    ctx.stroke();
  };
  const armsBehindBody = player.vx + player.vy < -0.1;
  if (!armsBehindBody) drawBodyAndHead();

  const hand = pose(0.34 - shootWindup * 0.22, 0.23, 0.17 + shootWindup * 0.55);
  let secondHand = pose(0.28, -0.25, 0.13);
  let shaftEnd;
  let blade;
  if (player.hasStick) {
    const followThrough = puck.owner === player || player.stickSwing <= 0
      ? 0
      : 1 - player.stickSwing / 0.38;
    const stickAngle = facing + shootWindup * 2.35 - followThrough * 0.8;
    const stickForward = { x: Math.cos(stickAngle), y: Math.sin(stickAngle) };
    const shaftLength = 0.85 - shootWindup * 0.18;
    shaftEnd = {
      x: hand.x + stickForward.x * shaftLength,
      y: hand.y + stickForward.y * shaftLength,
      z: 0.12 + shootWindup * 1.4,
    };
    blade = {
      x: shaftEnd.x + stickForward.x * (0.28 + shootWindup * 0.1),
      y: shaftEnd.y + stickForward.y * (0.28 + shootWindup * 0.1),
      z: shootWindup * 1.4,
    };
    secondHand = {
      x: hand.x + (shaftEnd.x - hand.x) * 0.22,
      y: hand.y + (shaftEnd.y - hand.y) * 0.22,
      z: hand.z + (shaftEnd.z - hand.z) * 0.22,
    };
  }

  const elbowRoot = pose(-0.02, 0.25, 0.4 + shootWindup * 0.24);
  const arm = solveIK2Bone(elbowRoot, hand, 0.38, 0.36, 1, side);
  drawStickSegment(pose(0, 0.27, 0.55), arm.joint, '#202d3a', 0.1);
  drawStickSegment(arm.joint, arm.end, '#080a0c', 0.075);
  const secondElbowRoot = pose(-0.02, -0.25, 0.4 + shootWindup * 0.24);
  const secondArm = solveIK2Bone(secondElbowRoot, secondHand, 0.38, 0.36, -1, side);
  drawStickSegment(pose(0, -0.27, 0.55), secondArm.joint, '#202d3a', 0.1);
  drawStickSegment(secondArm.joint, secondArm.end, '#080a0c', 0.075);

  if (player.hasStick) {
    drawStickSegment(hand, shaftEnd, '#a66f42', 0.045);
    drawStickSegment(shaftEnd, blade, '#313b43', 0.095);
    drawGlove(hand);
    drawGlove(secondHand);
  }
  if (armsBehindBody) drawBodyAndHead();
  drawPlayerIndicator(player, head);
}

function drawPlayerIndicator(player, head) {
  const point = project({ ...head, z: head.z + 0.38 }, camera);
  const fontSize = Math.max(10, camera.scale * 0.28);
  const label = `P${player.id + 1}`;
  ctx.font = `700 ${fontSize}px 'Courier New', monospace`;
  const width = ctx.measureText(label).width + 8;
  const height = fontSize + 6;
  ctx.fillStyle = '#071827e8';
  ctx.fillRect(point.x - width / 2, point.y - height / 2, width, height);
  ctx.strokeStyle = player.color;
  ctx.lineWidth = Math.max(1, camera.scale * 0.035);
  ctx.strokeRect(point.x - width / 2, point.y - height / 2, width, height);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, point.x, point.y);
}

function drawPuck() {
  const point = project({ ...puck, z: 0 }, camera);
  ctx.beginPath();
  ctx.ellipse(point.x, point.y, camera.scale * 0.22, camera.scale * 0.13, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#17232c';
  ctx.fill();
  ctx.strokeStyle = '#f4f6f7';
  ctx.lineWidth = Math.max(1, camera.scale * 0.035);
  ctx.stroke();
}

function render() {
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  drawIce();
  const objects = [...players.map((player) => ({ y: player.x + player.y, draw: () => drawSkater(player) }))];
  objects.push({ y: puck.x + puck.y, draw: drawPuck });
  objects.sort((a, b) => a.y - b.y);
  objects.forEach((object) => object.draw());
}

function frame(timestamp) {
  if (!lastFrame) lastFrame = timestamp;
  const elapsed = Math.min((timestamp - lastFrame) / 1000, 0.1);
  lastFrame = timestamp;
  accumulator += elapsed;
  while (accumulator >= FIXED_STEP) {
    simulate(FIXED_STEP);
    accumulator -= FIXED_STEP;
  }
  render();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
