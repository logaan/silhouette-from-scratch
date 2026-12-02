function midpoint(a, b) {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function distanceToChord(point, start, end) {
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1,
    ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared
  )) : 0;
  return Math.hypot(point[0] - start[0] - t * dx, point[1] - start[1] - t * dy);
}

function flattenCubic(a, b, c, d, points, depth = 0) {
  if (points.length >= 20000 || depth > 32) throw Error('Curve is too large or complex');
  if (Math.max(distanceToChord(b, a, d), distanceToChord(c, a, d)) <= 0.025) {
    points.push(d);
    return;
  }
  const ab = midpoint(a, b), bc = midpoint(b, c), cd = midpoint(c, d);
  const left = midpoint(ab, bc), right = midpoint(bc, cd), split = midpoint(left, right);
  flattenCubic(a, ab, left, split, points, depth + 1);
  flattenCubic(split, right, cd, d, points, depth + 1);
}

export function splinePoints(entity, toMillimetres, hasWeights) {
  const {controlPoints = [], knotValues = [], normalVector} = entity;
  const unsupported = 'Unsupported SPLINE. Convert it to a 2D cubic Bézier path or polyline.';
  if (entity.degreeOfSplineCurve !== 3 || entity.rational || hasWeights ||
      controlPoints.length < 4 || (controlPoints.length - 1) % 3 !== 0 ||
      knotValues.length !== controlPoints.length + 4) throw Error(unsupported);
  if (normalVector && (normalVector.x || normalVector.y || normalVector.z !== 1)) throw Error(unsupported);
  const controls = controlPoints.map(({x, y, z}) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || (z !== undefined && z !== 0)) throw Error(unsupported);
    return toMillimetres([x, y]);
  });
  for (let i = 0; i < knotValues.length;) {
    const knot = knotValues[i];
    const count = i === 0 || i === knotValues.length - 4 ? 4 : 3;
    if (!Number.isFinite(knot) || (i && knot <= knotValues[i - 1]) ||
        !knotValues.slice(i, i + count).every(value => value === knot)) throw Error(unsupported);
    i += count;
  }
  const points = [controls[0]];
  for (let i = 0; i < controls.length - 1; i += 3) {
    flattenCubic(controls[i], controls[i + 1], controls[i + 2], controls[i + 3], points);
  }
  if (entity.closed && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) > 0.000001) {
    throw Error(unsupported);
  }
  if (entity.closed) points[points.length - 1] = points[0];
  return points;
}
