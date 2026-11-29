import { identity, multiply, orthonormalize, rotateAxis } from "../math/mat4.js";
import {
  ARROW_LIT, ARROW_REACH, AIM_MARGIN, AIM_SPACING, AIM_SPEED_STEP,
  AIM_TARGET_SPREAD, AIM_TARGET_STEP, BALL_RADIUS, COMBO_STEP, COMBO_TIMEOUT,
  FIELDS, FLIPPER_Y, GATE_HALF, GRAVITY, LAUNCH_CHARGE_SPEED, LAUNCH_FLASH,
  LAUNCH_SPEED, LANE_X, MAX_ACTIVE_BALLS, MAX_MULTIPLIER, MAX_SPEED,
  MULTIBALL_RESPAWN_BASE, MULTIBALL_RESPAWN_CAP, MULTIBALL_RESPAWN_ESCALATION,
  MULTIBALL_SCORE, MULTIBALL_THIRD_BALL_BONUS, SUBSTEPS, TILT_GRAVITY, TILT_MAX,
  TILT_SPEED, WALL_SOUND_DV, fieldIndexForY, flipperTip, table,
} from "./table.js";

function createBall(p = [0, 0], v = [0, 0], tint = null) {
  return {
    p,
    v,
    rotation: identity(),
    tint,
    bumperContacts: new Set(),
    arrowContacts: new Set(),
    flipperKicks: new Set(),
  };
}

export const game = {
  ball: createBall(),
  activeBalls: [],
  score: 0,
  combo: 0,
  comboTimer: 0,
  multiplier: 1,
  balls: 3,
  field: 0,
  tilt: [0, 0],
  tilting: [false, false, false, false],
  tiltStick: [0, 0],
  difficulty: 0.5,
  state: "ready",
  attract: true,
  charge: 0,
  charging: false,
  launch: 0,
  nextMultiballScore: MULTIBALL_SCORE,
  multiballFloorScore: 0,
  multiballsEarned: 0,
  multiballNotice: 0,
  multiballCandidate: null,
  sounds: new Set(),
};

const ballOnPlunger = ball => ball.p[0] > LANE_X && ball.p[1] < 2;

function resetCombo() {
  game.combo = 0;
  game.comboTimer = 0;
  game.multiplier = 1;
}

function registerBumperHit(points) {
  game.combo++;
  game.comboTimer = COMBO_TIMEOUT;
  game.multiplier = Math.min(MAX_MULTIPLIER, 1 + Math.floor((game.combo - 1) / COMBO_STEP));
  game.score += points * game.multiplier;
}

function nextRespawnGap() {
  return Math.min(
    MULTIBALL_RESPAWN_CAP,
    MULTIBALL_RESPAWN_BASE + Math.max(0, game.multiballsEarned - 1) * MULTIBALL_RESPAWN_ESCALATION,
  );
}

export function nextMultiballTarget() {
  if (game.activeBalls.length >= MAX_ACTIVE_BALLS) return null;
  const thirdBallExtra = game.activeBalls.length >= 2 ? MULTIBALL_THIRD_BALL_BONUS : 0;
  return game.nextMultiballScore + thirdBallExtra;
}

export function multiballProgress() {
  const target = nextMultiballTarget();
  if (target === null) return { target: null, progress: 1 };
  const span = Math.max(1, target - game.multiballFloorScore);
  const progress = Math.max(0, Math.min(1, (game.score - game.multiballFloorScore) / span));
  return { target, progress };
}

export function resetBall() {
  game.ball = createBall([(LANE_X + FIELDS[0].x1) / 2, 0.5 + BALL_RADIUS]);
  game.activeBalls = [game.ball];
  game.multiballCandidate = null;
  game.multiballsEarned = 0;
  game.multiballFloorScore = game.score;
  game.nextMultiballScore = game.score + MULTIBALL_SCORE;
  resetCombo();
  game.charging = false;
  game.charge = 0;
  game.launch = 0;
  game.field = 0;
  game.state = "ready";
}

function clearTableLights() {
  for (const bp of table.bumpers) bp.lit = 0;
  for (const a of table.arrows) a.lit = 0;
}

export function teleportBall(position, field = fieldIndexForY(position[1])) {
  game.ball = createBall([...position]);
  game.activeBalls = [game.ball];
  game.multiballCandidate = null;
  if (game.score >= game.nextMultiballScore) {
    game.multiballFloorScore = game.score;
    game.nextMultiballScore = game.score + MULTIBALL_SCORE;
  }
  resetCombo();
  game.charging = false;
  game.charge = 0;
  game.field = field;
  game.state = "play";
  game.attract = false;
}

export function newGame() {
  game.score = 0;
  game.balls = 3;
  game.multiballNotice = 0;
  game.attract = true;
  clearTableLights();
  resetBall();
}

export function setPlunger(down) {
  if (game.state === "over") { if (down) newGame(); return; }
  if (down) { game.charging = true; return; }
  const plungerBalls = game.activeBalls.filter(ballOnPlunger);
  if (game.charging && plungerBalls.length) {
    const speed = LAUNCH_SPEED + LAUNCH_CHARGE_SPEED * game.charge;
    for (const ball of plungerBalls) ball.v = [0, speed];
    game.state = "play";
    game.attract = false;
    game.launch = LAUNCH_FLASH;
    game.sounds.add("launch");
  }
  game.charging = false;
  game.charge = 0;
}

export function setTilt(i, down) { game.tilting[i] = down; }
export function setTiltStick(x, y) { game.tiltStick = [x, y]; }

export function setFlipper(i, down) {
  for (const f of table.flippers) if (f.side === (i === 0 ? 1 : -1)) f.pressed = down;
  if (down) game.sounds.add("flipper");
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function closestOnSegment(p, a, b) {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return [a[0] + ab[0] * t, a[1] + ab[1] * t];
}

function resolve(ball, q, reach, restitution, vs = [0, 0]) {
  const d = sub(ball.p, q);
  const dist = Math.hypot(d[0], d[1]);
  if (dist >= reach || dist === 0) return false;
  const n = [d[0] / dist, d[1] / dist];
  ball.p[0] += n[0] * (reach - dist);
  ball.p[1] += n[1] * (reach - dist);
  const vn = dot(sub(ball.v, vs), n);
  if (vn < 0) {
    ball.v[0] -= (1 + restitution) * vn * n[0];
    ball.v[1] -= (1 + restitution) * vn * n[1];
  }
  return true;
}

function collideWalls(ball) {
  for (const w of table.walls) {
    const [vx, vy] = ball.v;
    if (resolve(ball, closestOnSegment(ball.p, w.a, w.b), BALL_RADIUS, 0.5)
        && Math.hypot(ball.v[0] - vx, ball.v[1] - vy) > WALL_SOUND_DV) game.sounds.add("wall");
  }
}

function collideBumpers(ball) {
  for (const bp of table.bumpers) {
    if (!resolve(ball, bp.c, BALL_RADIUS + bp.r, 0.9)) {
      ball.bumperContacts.delete(bp);
      continue;
    }
    const n = sub(ball.p, bp.c);
    const len = Math.hypot(n[0], n[1]);
    const vn = dot(ball.v, n) / len;
    if (vn < bp.kick) {
      ball.v[0] += (bp.kick - vn) * n[0] / len;
      ball.v[1] += (bp.kick - vn) * n[1] / len;
    }
    if (!ball.bumperContacts.has(bp)) {
      registerBumperHit(bp.points);
      bp.lit = 0.15;
      ball.bumperContacts.add(bp);
      game.sounds.add("bumper");
      const target = nextMultiballTarget();
      if (target !== null && game.score >= target)
        game.multiballCandidate = ball;
    }
  }
}

function collideFlippers(ball) {
  for (const f of table.flippers) {
    const q = closestOnSegment(ball.p, f.pivot, flipperTip(f));
    const r = sub(q, f.pivot);
    const vs = [-f.omega * r[1], f.omega * r[0]];
    const touching = resolve(ball, q, BALL_RADIUS + f.radius, 0.3, vs);
    if (!f.pressed) ball.flipperKicks.delete(f);
    if (touching && f.side * f.omega > 0) ball.flipperKicks.add(f);
    else if (!touching && ball.flipperKicks.has(f)) {
      ball.flipperKicks.delete(f);
      aimShot(ball, f);
    }
  }
}

function crossArrows(ball) {
  for (const a of table.arrows) {
    const over = Math.hypot(ball.p[0] - a.p[0], ball.p[1] - a.p[1]) < ARROW_REACH;
    if (over && !ball.arrowContacts.has(a)) {
      a.lit = ARROW_LIT;
      ball.v[0] += a.boost * a.dir[0];
      ball.v[1] += a.boost * a.dir[1];
      ball.arrowContacts.add(a);
    }
    if (!over) ball.arrowContacts.delete(a);
  }
}

function collideBalls(balls) {
  const diameter = BALL_RADIUS * 2;
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], b = balls[j];
      const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1];
      const distance = Math.hypot(dx, dy);
      if (distance >= diameter) continue;

      const relativeX = b.v[0] - a.v[0], relativeY = b.v[1] - a.v[1];
      const relativeLength = Math.hypot(relativeX, relativeY);
      const nx = distance > 1e-8 ? dx / distance : relativeLength > 1e-8 ? -relativeX / relativeLength : 1;
      const ny = distance > 1e-8 ? dy / distance : relativeLength > 1e-8 ? -relativeY / relativeLength : 0;
      const overlap = (diameter - distance) / 2;
      a.p[0] -= nx * overlap;
      a.p[1] -= ny * overlap;
      b.p[0] += nx * overlap;
      b.p[1] += ny * overlap;

      const relativeSpeed = relativeX * nx + relativeY * ny;
      if (relativeSpeed < 0) {
        const impulse = -(1 + 0.9) * relativeSpeed / 2;
        a.v[0] -= impulse * nx;
        a.v[1] -= impulse * ny;
        b.v[0] += impulse * nx;
        b.v[1] += impulse * ny;
        if (Math.abs(relativeSpeed) > WALL_SOUND_DV) game.sounds.add("wall");
      }
    }
  }
}

const MULTIBALL_FALLBACKS = [[9.2, 29], [9.2, 57], [9.2, 72]];
const MULTIBALL_TINTS = [
  [0.95, 0.36, 0.06],
  [0.12, 0.92, 0.65],
];

function segmentsIntersect(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = cross(a, b, c), d2 = cross(a, b, d);
  const d3 = cross(c, d, a), d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0))
    && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function isValidSpawn(p, sourcePos, field, checkCrossing = true) {
  const margin = BALL_RADIUS + 0.05;
  if (p[0] < field.x0 + margin || p[0] > field.x1 - margin
      || p[1] < field.y0 + margin || p[1] > field.y1 - margin) return false;
  if (game.activeBalls.some(ball => Math.hypot(p[0] - ball.p[0], p[1] - ball.p[1]) < BALL_RADIUS * 2.1))
    return false;
  if (table.bumpers.some(bp => Math.hypot(p[0] - bp.c[0], p[1] - bp.c[1]) < BALL_RADIUS + bp.r + 0.05))
    return false;
  if (table.walls.some(w => {
    const q = closestOnSegment(p, w.a, w.b);
    return Math.hypot(p[0] - q[0], p[1] - q[1]) < margin
      || (checkCrossing && segmentsIntersect(sourcePos, p, w.a, w.b));
  })) return false;
  if (table.flippers.some(f => {
    const q = closestOnSegment(p, f.pivot, flipperTip(f));
    return Math.hypot(p[0] - q[0], p[1] - q[1]) < BALL_RADIUS + f.radius + 0.05;
  })) return false;
  return true;
}

function addMultiball() {
  const source = game.activeBalls.includes(game.multiballCandidate)
    ? game.multiballCandidate
    : game.activeBalls[0];
  if (!source) return;

  const fieldIndex = fieldIndexForY(source.p[1]);
  const field = FIELDS[fieldIndex];
  const speed = Math.hypot(source.v[0], source.v[1]);
  const perpendicular = speed > 1e-8
    ? [-source.v[1] / speed, source.v[0] / speed]
    : [1, 0];
  const offset = BALL_RADIUS * 2.4;
  const diag = offset * Math.SQRT1_2;
  const candidates = [
    [source.p[0] + perpendicular[0] * offset, source.p[1] + perpendicular[1] * offset],
    [source.p[0] - perpendicular[0] * offset, source.p[1] - perpendicular[1] * offset],
    [source.p[0] + offset, source.p[1]],
    [source.p[0] - offset, source.p[1]],
    [source.p[0], source.p[1] - offset],
    [source.p[0], source.p[1] + offset],
    [source.p[0] + diag, source.p[1] - diag],
    [source.p[0] - diag, source.p[1] - diag],
    [source.p[0] + diag, source.p[1] + diag],
    [source.p[0] - diag, source.p[1] + diag],
  ];
  const fallback = MULTIBALL_FALLBACKS[fieldIndex] ?? MULTIBALL_FALLBACKS[0];
  const position = candidates.find(p => isValidSpawn(p, source.p, field, true))
    ?? (isValidSpawn(fallback, source.p, field, false) ? [...fallback] : [...MULTIBALL_FALLBACKS[0]]);
  const direction = source.v[0] < 0 ? -1 : 1;
  const angle = direction * 0.35;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const usedTints = new Set(game.activeBalls.map(b => b.tint).filter(Boolean));
  const tint = MULTIBALL_TINTS.find(color => !usedTints.has(color)) ?? MULTIBALL_TINTS[0];
  const ball = createBall(position, speed > 1e-8
    ? [source.v[0] * cos - source.v[1] * sin, source.v[0] * sin + source.v[1] * cos]
    : [12, 12], tint);
  game.activeBalls.push(ball);
  game.multiballCandidate = null;
  game.multiballsEarned++;
  game.multiballFloorScore = game.score;
  game.nextMultiballScore = game.score + nextRespawnGap();
  game.multiballNotice = 3;
  game.sounds.add("bumper");
}

function isClear(p, v, goalY) {
  const fall = 0.5 * GRAVITY, t = (v[1] - Math.sqrt(v[1] * v[1] - 4 * fall * (goalY - p[1]))) / (2 * fall);
  if (!(t > 0)) return false;
  const steps = Math.ceil(Math.hypot(v[0], v[1]) * t / AIM_SPACING), path = [];
  for (let i = Math.ceil(BALL_RADIUS / AIM_SPACING); i <= steps; i++) {
    const s = t * i / steps;
    path.push([p[0] + v[0] * s, p[1] + v[1] * s - fall * s * s, s]);
  }
  const xs = path.map(q => q[0]), x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1;
  const hits = (closest, reach) => path.some(q => {
    const c = closest(q);
    return Math.hypot(q[0] - c[0], q[1] - c[1]) < reach + AIM_MARGIN;
  });
  const inRange = (a, b) => Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1
    && Math.max(a[1], b[1]) > p[1] - 1 && Math.min(a[1], b[1]) < goalY + 1;
  const reach = f => [[f.pivot[0] - f.length, f.pivot[1] - f.length], [f.pivot[0] + f.length, f.pivot[1] + f.length]];
  return !table.bumpers.some(bp => hits(() => bp.c, BALL_RADIUS + bp.r))
    && !table.walls.some(w => inRange(w.a, w.b) && hits(q => closestOnSegment(q, w.a, w.b), BALL_RADIUS))
    && !table.flippers.some(f => inRange(...reach(f)) && hits(q => closestOnSegment(q, f.pivot,
      flipperTip(f, approach(f.angle, f.pressed ? f.upAngle : f.restAngle, f.speed * q[2]))), BALL_RADIUS + f.radius));
}

function aimShot(ball, hitter) {
  const field = FIELDS.findLastIndex(f => hitter.pivot[1] >= f.y0);
  if (field + 1 >= FIELDS.length || Math.random() < game.difficulty) return;
  const gate = table.gates[field], goalY = FIELDS[field + 1].y0 + FLIPPER_Y + 1;
  const g = GRAVITY, dy = goalY - ball.p[1];
  for (let speed = Math.sqrt(g * (dy + Math.hypot(GATE_HALF, dy))); speed <= MAX_SPEED; speed += AIM_SPEED_STEP)
    for (let tx = gate.x - AIM_TARGET_SPREAD; tx <= gate.x + AIM_TARGET_SPREAD; tx += AIM_TARGET_STEP) {
      const dx = tx - ball.p[0], v2 = speed * speed;
      const disc = v2 * v2 - g * (g * dx * dx + 2 * dy * v2);
      if (disc < 0) continue;
      const angle = Math.atan2(v2 - Math.sqrt(disc), g * dx);
      const v = [speed * Math.cos(angle), speed * Math.sin(angle)];
      if (isClear(ball.p, v, goalY)) { ball.v = v; return; }
    }
}

const approach = (value, target, step) =>
  Math.abs(target - value) <= step ? target : value + Math.sign(target - value) * step;

function moveFlippers(dt) {
  for (const f of table.flippers) {
    const prev = f.angle;
    f.angle = approach(f.angle, f.pressed ? f.upAngle : f.restAngle, f.speed * dt);
    f.omega = f.side * (f.angle - prev) / dt;
  }
}

export function stepPhysics(dt) {
  if (!(dt > 0)) return;
  const h = dt / SUBSTEPS;

  if (game.charging) game.charge = Math.min(1, game.charge + dt);
  game.launch = Math.max(0, game.launch - dt);
  game.multiballNotice = Math.max(0, game.multiballNotice - dt);
  if (game.comboTimer > 0) {
    game.comboTimer -= dt;
    if (game.comboTimer <= 0) resetCombo();
  }
  const [left, right, down, up] = game.tilting;
  const tiltTarget = [right - left + game.tiltStick[0], up - down + game.tiltStick[1]]
    .map(d => TILT_MAX * Math.max(-1, Math.min(1, d)));
  game.tilt = game.tilt.map((t, i) => approach(t, tiltTarget[i], TILT_SPEED * dt));
  for (const bp of table.bumpers) bp.lit = Math.max(0, bp.lit - dt);
  for (const a of table.arrows) a.lit = Math.max(0, a.lit - dt);

  for (let i = 0; i < SUBSTEPS; i++) {
    moveFlippers(h);
    if (game.state === "over") continue;
    const previousPositions = new Map();
    for (const ball of game.activeBalls) {
      previousPositions.set(ball, [...ball.p]);
      ball.v[0] += TILT_GRAVITY * Math.sin(game.tilt[0]) * h;
      ball.v[1] += (TILT_GRAVITY * Math.sin(game.tilt[1]) - GRAVITY) * h;
      const speed = Math.hypot(ball.v[0], ball.v[1]);
      if (speed > MAX_SPEED) { ball.v[0] *= MAX_SPEED / speed; ball.v[1] *= MAX_SPEED / speed; }
      ball.p[0] += ball.v[0] * h;
      ball.p[1] += ball.v[1] * h;

      collideWalls(ball);
      collideBumpers(ball);
      collideFlippers(ball);
      crossArrows(ball);
    }
    collideBalls(game.activeBalls);
    for (const ball of game.activeBalls) {
      const [x, y] = previousPositions.get(ball);
      const dx = ball.p[0] - x, dy = ball.p[1] - y, d = Math.hypot(dx, dy);
      if (d > 1e-6) ball.rotation = multiply(rotateAxis([-dy / d, dx / d, 0], d / BALL_RADIUS), ball.rotation);
      ball.rotation = orthonormalize(ball.rotation);
    }
  }

  if (game.state !== "over") {
    const previousCount = game.activeBalls.length;
    game.activeBalls = game.activeBalls.filter(ball => ball.p[1] >= -BALL_RADIUS * 2);
    const remaining = game.activeBalls.length;
    if (remaining > 0 && remaining < previousCount) {
      game.multiballCandidate = null;
      if (previousCount >= MAX_ACTIVE_BALLS) {
        game.multiballFloorScore = game.score;
        game.nextMultiballScore = game.score + nextRespawnGap();
      } else if (remaining === 1 && game.score >= game.nextMultiballScore) {
        const oldTarget = game.nextMultiballScore + MULTIBALL_THIRD_BALL_BONUS;
        const frac = Math.min(0.85, Math.max(0,
          (game.score - game.multiballFloorScore) / Math.max(1, oldTarget - game.multiballFloorScore)));
        const gap = nextRespawnGap();
        game.nextMultiballScore = Math.round(game.score + Math.max(1, gap * (1 - frac)));
        game.multiballFloorScore = Math.round(game.nextMultiballScore - gap);
      }
    }
  }
  if (game.state !== "over" && game.activeBalls.length === 0) {
    game.balls--;
    resetCombo();
    if (game.balls > 0) resetBall();
    else {
      game.state = "over";
      game.attract = true;
      game.charging = false;
      game.charge = 0;
      game.launch = 0;
      game.field = 0;
      clearTableLights();
    }
  }

  if (game.activeBalls.length) {
    if (!game.activeBalls.includes(game.ball)) game.ball = game.activeBalls[0];
    game.field = Math.min(...game.activeBalls.map(ball => fieldIndexForY(ball.p[1])));
  }
  if (game.state === "play" && game.activeBalls.length
      && game.activeBalls.every(ball => ballOnPlunger(ball) && ball.v[1] <= 0)) game.state = "ready";
  const multiballTarget = nextMultiballTarget();
  if (game.state === "play" && game.activeBalls.length > 0
      && multiballTarget !== null && game.score >= multiballTarget) {
    addMultiball();
  }
}
