export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const length2 = (v) => Math.hypot(v.x, v.y);
export const normalize2 = (v) => {
  const length = length2(v);
  return length > 1e-8 ? { x: v.x / length, y: v.y / length } : { x: 0, y: 0 };
};
export const distance2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const add3 = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a, scale) => ({ x: a.x * scale, y: a.y * scale, z: a.z * scale });
export const distance3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

const COS_30 = Math.cos(Math.PI / 6);
const SIN_30 = Math.sin(Math.PI / 6);

export function project(point, camera) {
  return {
    x: camera.centerX + (point.x - point.y) * COS_30 * camera.scale,
    y: camera.centerY + (point.x + point.y) * SIN_30 * camera.scale - point.z * camera.scale,
  };
}

export function solveIK2Bone(root, target, upperLength, lowerLength, bend = 1, bendDirection = null) {
  const delta = sub3(target, root);
  const rawDistance = Math.hypot(delta.x, delta.y, delta.z);
  const distance = clamp(rawDistance, Math.abs(upperLength - lowerLength) + 1e-5, upperLength + lowerLength - 1e-5);
  const direction = rawDistance > 1e-8 ? scale3(delta, 1 / rawDistance) : { x: 1, y: 0, z: 0 };
  const midpointDistance = (upperLength * upperLength - lowerLength * lowerLength + distance * distance) / (2 * distance);
  const height = Math.sqrt(Math.max(0, upperLength * upperLength - midpointDistance * midpointDistance));
  let perpendicular;
  if (bendDirection) {
    const bendX = bendDirection.x ?? 0;
    const bendY = bendDirection.y ?? 0;
    const bendZ = bendDirection.z ?? 0;
    const projection = bendX * direction.x + bendY * direction.y + bendZ * direction.z;
    perpendicular = {
      x: bendX - direction.x * projection,
      y: bendY - direction.y * projection,
      z: bendZ - direction.z * projection,
    };
  } else {
    perpendicular = { x: -direction.y, y: direction.x, z: 0 };
    if (Math.hypot(perpendicular.x, perpendicular.y) < 1e-5) perpendicular = { x: 1, y: 0, z: 0 };
  }
  perpendicular = scale3(normalize3(perpendicular), bend);
  const elbow = add3(add3(root, scale3(direction, midpointDistance)), scale3(perpendicular, height));
  return { joint: elbow, end: add3(root, scale3(direction, distance)) };
}

export function normalize3(v) {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 1e-8 ? scale3(v, 1 / length) : { x: 0, y: 0, z: 0 };
}
