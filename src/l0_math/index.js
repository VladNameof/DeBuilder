/**
 * L0: Math, Units, Precision Primitives & Metrology
 * Strict Layer 0: ZERO dependencies on L1, L2, L3, L4, L5 or DOM/Three.js.
 */

const UNIT_SCALE_MM_TO_SCENE = 1 / 3.2;
const UNIT_SCALE_SCENE_TO_MM = 3.2;

const MATERIALS_DB = {
  steel_st3: { id: 'steel_st3', name: 'Сталь Ст3 (ГОСТ 380)', densityGcm3: 7.85, colorHex: '#94A3B8', yieldMPa: 245 },
  steel_aisi304: { id: 'steel_aisi304', name: 'Нержавейка AISI 304', densityGcm3: 7.93, colorHex: '#CBD5E1', yieldMPa: 215 },
  alu_ad31: { id: 'alu_ad31', name: 'Алюминий АД31 (6063)', densityGcm3: 2.70, colorHex: '#E2E8F0', yieldMPa: 145 },
  wood_dsp: { id: 'wood_dsp', name: 'Плита ДСП ЛДСП 16мм', densityGcm3: 0.68, colorHex: '#D97706', yieldMPa: 15 },
  plastic_abs: { id: 'plastic_abs', name: 'Пластик ABS ESD', densityGcm3: 1.05, colorHex: '#1E293B', yieldMPa: 42 },
  rubber_tmksch: { id: 'rubber_tmksch', name: 'Резина ТМКЩ', densityGcm3: 1.25, colorHex: '#334155', yieldMPa: 8 }
};

class Vec2 {
  constructor(x = 0, y = 0) {
    this.x = Number(x) || 0;
    this.y = Number(y) || 0;
  }
  clone() { return new Vec2(this.x, this.y); }
  add(v) { return new Vec2(this.x + v.x, this.y + v.y); }
  sub(v) { return new Vec2(this.x - v.x, this.y - v.y); }
  scale(s) { return new Vec2(this.x * s, this.y * s); }
  dot(v) { return this.x * v.x + this.y * v.y; }
  cross(v) { return this.x * v.y - this.y * v.x; }
  length() { return Math.hypot(this.x, this.y); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y); }
  normalize() {
    const len = this.length();
    return len > 1e-9 ? new Vec2(this.x / len, this.y / len) : new Vec2(0, 0);
  }
  midpoint(v) { return new Vec2((this.x + v.x) * 0.5, (this.y + v.y) * 0.5); }
}

class Vec3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = Number(x) || 0;
    this.y = Number(y) || 0;
    this.z = Number(z) || 0;
  }
  clone() { return new Vec3(this.x, this.y, this.z); }
  add(v) { return new Vec3(this.x + v.x, this.y + v.y, this.z + v.z); }
  sub(v) { return new Vec3(this.x - v.x, this.y - v.y, this.z - v.z); }
  scale(s) { return new Vec3(this.x * s, this.y * s, this.z * s); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) {
    return new Vec3(
      this.y * v.z - this.z * v.y,
      this.z * v.x - this.x * v.z,
      this.x * v.y - this.y * v.x
    );
  }
  length() { return Math.hypot(this.x, this.y, this.z); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  normalize() {
    const len = this.length();
    return len > 1e-9 ? new Vec3(this.x / len, this.y / len, this.z / len) : new Vec3(0, 0, 0);
  }
}

class AABB3 {
  constructor(min = new Vec3(Infinity, Infinity, Infinity), max = new Vec3(-Infinity, -Infinity, -Infinity)) {
    this.min = min.clone();
    this.max = max.clone();
  }
  expandByPoint(p) {
    if (p.x < this.min.x) this.min.x = p.x;
    if (p.y < this.min.y) this.min.y = p.y;
    if (p.z < this.min.z) this.min.z = p.z;
    if (p.x > this.max.x) this.max.x = p.x;
    if (p.y > this.max.y) this.max.y = p.y;
    if (p.z > this.max.z) this.max.z = p.z;
    return this;
  }
  size() {
    if (this.min.x > this.max.x) return new Vec3(0, 0, 0);
    return new Vec3(
      Math.max(0, this.max.x - this.min.x),
      Math.max(0, this.max.y - this.min.y),
      Math.max(0, this.max.z - this.min.z)
    );
  }
  center() {
    if (this.min.x > this.max.x) return new Vec3(0, 0, 0);
    return new Vec3(
      (this.min.x + this.max.x) * 0.5,
      (this.min.y + this.max.y) * 0.5,
      (this.min.z + this.max.z) * 0.5
    );
  }
  intersects(other, clearanceMm = 0) {
    return (
      this.max.x - clearanceMm > other.min.x &&
      this.min.x + clearanceMm < other.max.x &&
      this.max.y - clearanceMm > other.min.y &&
      this.min.y + clearanceMm < other.max.y &&
      this.max.z - clearanceMm > other.min.z &&
      this.min.z + clearanceMm < other.max.z
    );
  }
  intersectionBox(other) {
    if (!this.intersects(other)) return null;
    return new AABB3(
      new Vec3(Math.max(this.min.x, other.min.x), Math.max(this.min.y, other.min.y), Math.max(this.min.z, other.min.z)),
      new Vec3(Math.min(this.max.x, other.max.x), Math.min(this.max.y, other.max.y), Math.min(this.max.z, other.max.z))
    );
  }
}

/**
 * Compute polygon area and perimeter in 2D (Shoelace formula, units in mm)
 */
function computePolygon2DMetrics(points2D) {
  if (!points2D || points2D.length < 3) return { areaMm2: 0, perimeterMm: 0 };
  let area2 = 0;
  let perimeter = 0;
  const n = points2D.length;
  for (let i = 0; i < n; i++) {
    const p1 = points2D[i];
    const p2 = points2D[(i + 1) % n];
    area2 += p1.x * p2.y - p2.x * p1.y;
    perimeter += Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }
  return {
    areaMm2: Math.abs(area2) * 0.5,
    perimeterMm: perimeter
  };
}

/**
 * Compute exact mass properties for a parametric solid or mesh (in mm, cm3, m2, kg)
 */
function computeSolidMetrology(spec) {
  const mat = MATERIALS_DB[spec.materialId] || MATERIALS_DB.steel_st3;
  let volumeMm3 = 0;
  let surfaceAreaMm2 = 0;
  let bbox = { lengthMm: 0, widthMm: 0, heightMm: 0 };
  const holes = Array.isArray(spec.holes) ? spec.holes : [];

  if (spec.kind === 'box' || spec.kind === 'plate' || spec.kind === 'extrude_rect') {
    const L = Number(spec.lengthMm || spec.width || 100);
    const W = Number(spec.widthMm || spec.depth || 80);
    const H = Number(spec.heightMm || spec.thicknessMm || 10);
    bbox = { lengthMm: L, widthMm: W, heightMm: H };
    volumeMm3 = L * W * H;
    surfaceAreaMm2 = 2 * (L * W + L * H + W * H);
  } else if (spec.kind === 'pipe' || spec.kind === 'cylinder') {
    const outerD = Number(spec.outerDiameterMm || 28);
    const wallT = Number(spec.wallThicknessMm !== undefined ? spec.wallThicknessMm : 1.2);
    const L = Number(spec.lengthMm || 750);
    const rOut = outerD * 0.5;
    const rIn = Math.max(0, rOut - wallT);
    bbox = { lengthMm: L, widthMm: outerD, heightMm: outerD };
    volumeMm3 = Math.PI * (rOut * rOut - rIn * rIn) * L;
    surfaceAreaMm2 = 2 * Math.PI * rOut * L + 2 * Math.PI * (rOut * rOut - rIn * rIn);
  } else if (spec.kind === 'revolve') {
    const rOut = Number(spec.outerRadiusMm || 40);
    const rIn = Number(spec.innerRadiusMm || 12);
    const H = Number(spec.heightMm || 50);
    const angleRatio = Math.min(360, Math.max(1, Number(spec.angleDeg || 360))) / 360;
    bbox = { lengthMm: rOut * 2, widthMm: rOut * 2, heightMm: H };
    volumeMm3 = Math.PI * (rOut * rOut - rIn * rIn) * H * angleRatio;
    surfaceAreaMm2 = (2 * Math.PI * (rOut + rIn) * H + 2 * Math.PI * (rOut * rOut - rIn * rIn)) * angleRatio;
  } else if (spec.kind === 'extrude_poly' && Array.isArray(spec.profile2D)) {
    const { areaMm2, perimeterMm } = computePolygon2DMetrics(spec.profile2D);
    const H = Number(spec.heightMm || spec.depthMm || 10);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    spec.profile2D.forEach(p => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
    bbox = {
      lengthMm: Math.max(0, maxX - minX),
      widthMm: Math.max(0, maxY - minY),
      heightMm: H
    };
    volumeMm3 = areaMm2 * H;
    surfaceAreaMm2 = 2 * areaMm2 + perimeterMm * H;
  } else if (spec.kind === 'mesh' && Array.isArray(spec.triangles)) {
    // Signed tetrahedron volume + triangle area + AABB
    const aabb = new AABB3();
    let signedVol6 = 0;
    let area = 0;
    for (const tri of spec.triangles) {
      const a = new Vec3(tri[0].x, tri[0].y, tri[0].z);
      const b = new Vec3(tri[1].x, tri[1].y, tri[1].z);
      const c = new Vec3(tri[2].x, tri[2].y, tri[2].z);
      aabb.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      signedVol6 += a.dot(b.cross(c));
      area += b.sub(a).cross(c.sub(a)).length() * 0.5;
    }
    const sz = aabb.size();
    bbox = { lengthMm: sz.x, widthMm: sz.y, heightMm: sz.z };
    volumeMm3 = Math.abs(signedVol6) / 6.0;
    surfaceAreaMm2 = area;
  }

  // Subtract holes & cutouts
  for (const h of holes) {
    const d = Number(h.diameterMm || 8);
    const depth = Number(h.depthMm || bbox.heightMm || 10);
    const r = d * 0.5;
    const hVol = Math.PI * r * r * depth;
    volumeMm3 = Math.max(0, volumeMm3 - hVol);
    surfaceAreaMm2 = Math.max(0, surfaceAreaMm2 - 2 * Math.PI * r * r + 2 * Math.PI * r * depth);
  }

  // Subtract fillets/chamfers approximation if present
  if (spec.chamferMm > 0) {
    const c = Number(spec.chamferMm);
    const edgeLen = bbox.lengthMm || 100;
    volumeMm3 = Math.max(0, volumeMm3 - 0.5 * c * c * edgeLen);
  }
  if (spec.filletMm > 0) {
    const r = Number(spec.filletMm);
    const edgeLen = bbox.lengthMm || 100;
    volumeMm3 = Math.max(0, volumeMm3 - (1 - Math.PI / 4) * r * r * edgeLen);
  }

  const volumeCm3 = volumeMm3 / 1000.0;
  const surfaceAreaM2 = surfaceAreaMm2 / 1e6;
  const massKg = (volumeCm3 * mat.densityGcm3) / 1000.0;

  return {
    bbox: {
      lengthMm: Number(bbox.lengthMm.toFixed(2)),
      widthMm: Number(bbox.widthMm.toFixed(2)),
      heightMm: Number(bbox.heightMm.toFixed(2))
    },
    volumeMm3: Number(volumeMm3.toFixed(2)),
    volumeCm3: Number(volumeCm3.toFixed(3)),
    surfaceAreaMm2: Number(surfaceAreaMm2.toFixed(2)),
    surfaceAreaM2: Number(surfaceAreaM2.toFixed(4)),
    massGrams: Number((volumeCm3 * mat.densityGcm3).toFixed(2)),
    massKg: Number(massKg.toFixed(4)),
    material: mat,
    holeCount: holes.length,
    holesSummary: holes.map(h => `Ø${h.diameterMm}мм × ${h.depthMm || bbox.heightMm}мм`)
  };
}

/**
 * Line-Line intersection in 2D (for OSNAP Intersection)
 */
function intersectSegments2D(p1, p2, p3, p4) {
  const s1x = p2.x - p1.x;
  const s1y = p2.y - p1.y;
  const s2x = p4.x - p3.x;
  const s2y = p4.y - p3.y;
  const denom = -s2x * s1y + s1x * s2y;
  if (Math.abs(denom) < 1e-9) return null;
  const s = (-s1y * (p1.x - p3.x) + s1x * (p1.y - p3.y)) / denom;
  const t = (s2x * (p1.y - p3.y) - s2y * (p1.x - p3.x)) / denom;
  if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
    return new Vec2(p1.x + t * s1x, p1.y + t * s1y);
  }
  return null;
}

/**
 * Sheet Metal Bend Allowance (BA), Bend Deduction (BD) & Flat Pattern Unfold Calculator (GOST / DIN 6935)
 * BA = (pi * alpha / 180) * (Ri + K * s)
 * OSSB = tan(alpha / 2) * (Ri + s)
 * BD = 2 * OSSB - BA
 */
function computeSheetMetalUnfold(spec = {}) {
  const L = Number(spec.lengthMm || 140);
  const W = Number(spec.widthMm || 90);
  const s = Number(spec.heightMm || spec.thicknessMm || 3);
  const flangeMm = Number(spec.flangeLengthMm || 40);
  const alphaDeg = Math.max(0, Math.min(165, Number(spec.bendAngleDeg !== undefined ? spec.bendAngleDeg : 90)));
  const Ri = Math.max(0.5, Number(spec.innerRadiusMm !== undefined ? spec.innerRadiusMm : s));
  const K = Math.max(0.25, Math.min(0.5, Number(spec.kFactor !== undefined ? spec.kFactor : 0.44)));
  const bendCount = spec.profileType === 'U' || spec.profileType === 'Z' ? 2 : (alphaDeg > 0 ? 1 : 0);

  if (bendCount === 0 || alphaDeg === 0) {
    return {
      isBent: false,
      profileType: 'flat',
      thicknessMm: s,
      bendAngleDeg: 0,
      innerRadiusMm: Ri,
      kFactor: K,
      bendCount: 0,
      bendAllowanceMm: 0,
      bendDeductionMm: 0,
      unfoldedLengthMm: Number(L.toFixed(2)),
      unfoldedWidthMm: Number(W.toFixed(2)),
      bendLinesMm: []
    };
  }

  const alphaRad = (alphaDeg * Math.PI) / 180.0;
  const ba = alphaRad * (Ri + K * s);
  const ossb = Math.tan(alphaRad * 0.5) * (Ri + s);
  const bd = 2 * ossb - ba;
  const unfoldedLengthMm = L + bendCount * flangeMm - bendCount * bd;

  const bendLinesMm = bendCount === 1
    ? [{ xMm: Number((L * 0.5 - flangeMm * 0.5).toFixed(2)), angleDeg: alphaDeg, radiusMm: Ri, direction: 'UP' }]
    : [
        { xMm: Number((-L * 0.32).toFixed(2)), angleDeg: alphaDeg, radiusMm: Ri, direction: 'UP' },
        { xMm: Number((L * 0.32).toFixed(2)), angleDeg: spec.profileType === 'Z' ? -alphaDeg : alphaDeg, radiusMm: Ri, direction: spec.profileType === 'Z' ? 'DOWN' : 'UP' }
      ];

  return {
    isBent: true,
    profileType: spec.profileType || 'L',
    thicknessMm: s,
    flangeLengthMm: flangeMm,
    bendAngleDeg: alphaDeg,
    innerRadiusMm: Ri,
    kFactor: K,
    bendCount,
    bendAllowanceMm: Number(ba.toFixed(3)),
    outsideSetbackMm: Number(ossb.toFixed(3)),
    bendDeductionMm: Number(bd.toFixed(3)),
    unfoldedLengthMm: Number(unfoldedLengthMm.toFixed(2)),
    unfoldedWidthMm: Number(W.toFixed(2)),
    bendLinesMm
  };
}

/**
 * ISO 286 / ГОСТ 25347 Limits & Fits Database + ГОСТ 2789 Surface Roughness (Ra)
 */
const ISO_TOLERANCE_FITS_DB = {
  'H7/g6': { code: 'H7/g6', name: 'Скользящая посадка (H7/g6)', holeUpperUm: 18, holeLowerUm: 0, shaftUpperUm: -6, shaftLowerUm: -17, fitKind: 'clearance' },
  'H8/f7': { code: 'H8/f7', name: 'Ходовая посадка (H8/f7)', holeUpperUm: 27, holeLowerUm: 0, shaftUpperUm: -16, shaftLowerUm: -34, fitKind: 'clearance' },
  'H7/k6': { code: 'H7/k6', name: 'Переходная посадка (H7/k6)', holeUpperUm: 18, holeLowerUm: 0, shaftUpperUm: 12, shaftLowerUm: 1, fitKind: 'transition' },
  'H7/p6': { code: 'H7/p6', name: 'Прессовая посадка (H7/p6)', holeUpperUm: 18, holeLowerUm: 0, shaftUpperUm: 29, shaftLowerUm: 18, fitKind: 'interference' },
  'H12':   { code: 'H12',   name: 'Свободный допуск отверстия ЧПУ (H12)', holeUpperUm: 180, holeLowerUm: 0, shaftUpperUm: 0, shaftLowerUm: -180, fitKind: 'free' },
  'H14/h14': { code: 'H14/h14', name: 'Общий допуск по ГОСТ 30893.1 (±IT14/2)', holeUpperUm: 430, holeLowerUm: 0, shaftUpperUm: 0, shaftLowerUm: -430, fitKind: 'general' }
};

function resolveISOToleranceFit(nominalMm = 10, fitCode = 'H7/g6', roughnessRa = 'Ra 3.2', gdtSpec = '⊥ 0.05 A') {
  const entry = ISO_TOLERANCE_FITS_DB[fitCode] || ISO_TOLERANCE_FITS_DB['H7/g6'];
  const scaleFactor = Math.max(0.7, Math.pow(Math.max(3, Number(nominalMm || 10)) / 10, 0.33));
  const holeUpperMm = Number(((entry.holeUpperUm * scaleFactor) / 1000).toFixed(3));
  const holeLowerMm = Number(((entry.holeLowerUm * scaleFactor) / 1000).toFixed(3));
  const shaftUpperMm = Number(((entry.shaftUpperUm * scaleFactor) / 1000).toFixed(3));
  const shaftLowerMm = Number(((entry.shaftLowerUm * scaleFactor) / 1000).toFixed(3));

  return {
    nominalMm: Number(nominalMm),
    fitCode: entry.code,
    fitName: entry.name,
    fitKind: entry.fitKind,
    holeDeviationMm: { upper: holeUpperMm, lower: holeLowerMm },
    shaftDeviationMm: { upper: shaftUpperMm, lower: shaftLowerMm },
    formattedCallout: `⌀${nominalMm} ${entry.code} (+${holeUpperMm.toFixed(3)}/${holeLowerMm.toFixed(3)})`,
    roughnessRa: roughnessRa || 'Ra 3.2',
    gdtSpec: gdtSpec || '⊥ 0.05 A'
  };
}

module.exports = {
  UNIT_SCALE_MM_TO_SCENE,
  UNIT_SCALE_SCENE_TO_MM,
  MATERIALS_DB,
  ISO_TOLERANCE_FITS_DB,
  Vec2,
  Vec3,
  AABB3,
  computePolygon2DMetrics,
  computeSolidMetrology,
  computeSheetMetalUnfold,
  resolveISOToleranceFit,
  intersectSegments2D
};

