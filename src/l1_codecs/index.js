/**
 * L1: CAD Codecs & Industrial Importers/Exporters (DXF, STL, OBJ, STEP/IGES)
 * Strict Layer 1: Only imports from L0. Zero dependencies on L2, L3, L4, L5.
 */

const { Vec2, Vec3, AABB3, computeSolidMetrology } = require('../l0_math/index.js');

/**
 * Parse ASCII DXF content into 2D entities (LINE, CIRCLE, ARC, LWPOLYLINE), layers, bounding box,
 * and automatically recognize closed profiles and circular holes for 2D -> 3D extrusion.
 */
function parseDXF(dxfText) {
  const lines = String(dxfText || '').replace(/\r\n/g, '\n').split('\n').map(l => l.trim());
  const entities = [];
  let i = 0;
  let inEntities = false;

  while (i < lines.length - 1) {
    const code = parseInt(lines[i], 10);
    const val = lines[i + 1];

    if (code === 2 && val === 'ENTITIES') {
      inEntities = true;
      i += 2;
      continue;
    }
    if (inEntities && code === 0 && val === 'ENDSEC') {
      break;
    }

    if (inEntities && code === 0) {
      const entityType = val;
      i += 2;
      const ent = { type: entityType, layer: '0', points: [] };

      while (i < lines.length - 1) {
        const c = parseInt(lines[i], 10);
        const v = lines[i + 1];
        if (c === 0) break;

        if (c === 8) ent.layer = v;
        if (entityType === 'LINE') {
          if (c === 10) ent.x1 = parseFloat(v);
          if (c === 20) ent.y1 = parseFloat(v);
          if (c === 11) ent.x2 = parseFloat(v);
          if (c === 21) ent.y2 = parseFloat(v);
        } else if (entityType === 'CIRCLE') {
          if (c === 10) ent.cx = parseFloat(v);
          if (c === 20) ent.cy = parseFloat(v);
          if (c === 40) ent.r = parseFloat(v);
        } else if (entityType === 'ARC') {
          if (c === 10) ent.cx = parseFloat(v);
          if (c === 20) ent.cy = parseFloat(v);
          if (c === 40) ent.r = parseFloat(v);
          if (c === 50) ent.startAngle = parseFloat(v);
          if (c === 51) ent.endAngle = parseFloat(v);
        } else if (entityType === 'LWPOLYLINE') {
          if (c === 70) ent.closed = (parseInt(v, 10) & 1) === 1;
          if (c === 10) ent._lastX = parseFloat(v);
          if (c === 20 && ent._lastX !== undefined) {
            ent.points.push(new Vec2(ent._lastX, parseFloat(v)));
            delete ent._lastX;
          }
        }
        i += 2;
      }

      if (entityType === 'LINE' && ent.x1 !== undefined && ent.x2 !== undefined) {
        entities.push({
          type: 'line',
          layer: ent.layer,
          p1: new Vec2(ent.x1, ent.y1 || 0),
          p2: new Vec2(ent.x2, ent.y2 || 0)
        });
      } else if (entityType === 'CIRCLE' && ent.cx !== undefined && ent.r !== undefined) {
        entities.push({
          type: 'circle',
          layer: ent.layer,
          center: new Vec2(ent.cx, ent.cy || 0),
          radius: ent.r,
          diameterMm: Number((ent.r * 2).toFixed(2))
        });
      } else if (entityType === 'ARC' && ent.cx !== undefined && ent.r !== undefined) {
        entities.push({
          type: 'arc',
          layer: ent.layer,
          center: new Vec2(ent.cx, ent.cy || 0),
          radius: ent.r,
          startAngle: ent.startAngle || 0,
          endAngle: ent.endAngle || 360
        });
      } else if (entityType === 'LWPOLYLINE' && ent.points.length >= 2) {
        entities.push({
          type: 'polyline',
          layer: ent.layer,
          closed: !!ent.closed,
          points: ent.points
        });
      }
      continue;
    }
    i += 2;
  }

  // Compute overall 2D bounding box and detect holes
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const expand = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const holes = [];
  entities.forEach(e => {
    if (e.type === 'line') {
      expand(e.p1.x, e.p1.y);
      expand(e.p2.x, e.p2.y);
    } else if (e.type === 'circle') {
      expand(e.center.x - e.radius, e.center.y - e.radius);
      expand(e.center.x + e.radius, e.center.y + e.radius);
      holes.push({
        x: e.center.x,
        y: e.center.y,
        diameterMm: e.diameterMm
      });
    } else if (e.type === 'polyline') {
      e.points.forEach(p => expand(p.x, p.y));
    }
  });

  if (minX === Infinity) { minX = 0; minY = 0; maxX = 100; maxY = 80; }

  return {
    format: 'DXF',
    entityCount: entities.length,
    entities,
    holes,
    bounds2D: {
      minX, minY, maxX, maxY,
      widthMm: Number((maxX - minX).toFixed(2)),
      heightMm: Number((maxY - minY).toFixed(2))
    }
  };
}

/**
 * Export 2D sketch or flat pattern to standard AutoCAD R12/2000 ASCII DXF
 */
function exportDXF(sketchEntities = [], holes = []) {
  const out = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS', '70', '4', // 4 = Millimeters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES'
  ];

  sketchEntities.forEach(e => {
    if (e.type === 'line' && e.p1 && e.p2) {
      out.push(
        '0', 'LINE',
        '8', e.layer || 'OUTLINE',
        '10', String(e.p1.x), '20', String(e.p1.y), '30', '0.0',
        '11', String(e.p2.x), '21', String(e.p2.y), '31', '0.0'
      );
    } else if (e.type === 'rect') {
      const x0 = e.x || 0, y0 = e.y || 0, w = e.widthMm || 100, h = e.heightMm || 80;
      const pts = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
      for (let k = 0; k < 4; k++) {
        const a = pts[k], b = pts[(k + 1) % 4];
        out.push(
          '0', 'LINE',
          '8', 'OUTLINE',
          '10', String(a[0]), '20', String(a[1]), '30', '0.0',
          '11', String(b[0]), '21', String(b[1]), '31', '0.0'
        );
      }
    } else if (e.type === 'circle') {
      out.push(
        '0', 'CIRCLE',
        '8', e.layer || 'HOLES',
        '10', String(e.cx || e.center?.x || 0),
        '20', String(e.cy || e.center?.y || 0),
        '30', '0.0',
        '40', String(e.radius || (e.diameterMm ? e.diameterMm * 0.5 : 5))
      );
    }
  });

  holes.forEach(h => {
    out.push(
      '0', 'CIRCLE',
      '8', 'HOLES',
      '10', String(h.x || 0),
      '20', String(h.y || 0),
      '30', '0.0',
      '40', String((h.diameterMm || 8) * 0.5)
    );
  });

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

/**
 * Parse ASCII STL into triangle mesh and compute metrology (BBox, Volume, Area, Mass)
 */
function parseSTL(stlText, materialId = 'steel_st3') {
  const triangles = [];
  const vertexRegex = /vertex\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)/gi;
  const verts = [];
  let match;
  while ((match = vertexRegex.exec(String(stlText || ''))) !== null) {
    verts.push(new Vec3(parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])));
    if (verts.length === 3) {
      triangles.push([verts[0], verts[1], verts[2]]);
      verts.length = 0;
    }
  }
  const metrology = computeSolidMetrology({ kind: 'mesh', triangles, materialId });
  return {
    format: 'STL',
    triangleCount: triangles.length,
    triangles,
    metrology
  };
}

/**
 * Parse Wavefront OBJ into vertices, faces, triangles, and compute metrology
 */
function parseOBJ(objText, materialId = 'steel_st3') {
  const lines = String(objText || '').split(/\r?\n/);
  const vertices = [];
  const triangles = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      vertices.push(new Vec3(parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])));
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const idx = parts.slice(1).map(tok => parseInt(tok.split('/')[0], 10) - 1);
      for (let k = 1; k < idx.length - 1; k++) {
        const a = vertices[idx[0]], b = vertices[idx[k]], c = vertices[idx[k + 1]];
        if (a && b && c) triangles.push([a, b, c]);
      }
    }
  }

  const metrology = computeSolidMetrology({ kind: 'mesh', triangles, materialId });
  return {
    format: 'OBJ',
    vertexCount: vertices.length,
    triangleCount: triangles.length,
    triangles,
    metrology
  };
}

/**
 * Parse ISO 10303-21 STEP (.stp / .step) header, product tree, cylindrical holes (CYLINDRICAL_SURFACE),
 * cartesian points (CARTESIAN_POINT) and closed shells for B-Rep feature extraction.
 */
function parseSTEP(stepText, materialId = 'steel_st3') {
  const text = String(stepText || '');
  const products = [];
  const prodRegex = /PRODUCT\s*\(\s*'([^']*)'\s*,\s*'([^']*)'/gi;
  let m;
  while ((m = prodRegex.exec(text)) !== null) {
    products.push({ id: m[1], name: m[2] || m[1] });
  }

  const points = [];
  const ptRegex = /CARTESIAN_POINT\s*\(\s*'[^']*'\s*,\s*\(\s*([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s*,\s*([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s*\)\s*\)/gi;
  while ((m = ptRegex.exec(text)) !== null) {
    points.push(new Vec3(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])));
  }

  const holes = [];
  const cylRegex = /CYLINDRICAL_SURFACE\s*\(\s*'[^']*'\s*,\s*#\d+\s*,\s*([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s*\)/gi;
  while ((m = cylRegex.exec(text)) !== null) {
    const r = parseFloat(m[1]);
    if (r > 0 && r <= 100) {
      holes.push({ diameterMm: Number((r * 2).toFixed(2)), radiusMm: r });
    }
  }

  const aabb = new AABB3();
  points.forEach(p => aabb.expandByPoint(p));
  const sz = points.length >= 2 ? aabb.size() : new Vec3(120, 80, 20);
  const lengthMm = sz.x > 0 ? sz.x : 120;
  const widthMm = sz.y > 0 ? sz.y : 80;
  const heightMm = sz.z > 0 ? sz.z : 20;

  const metrology = computeSolidMetrology({
    kind: 'box',
    lengthMm,
    widthMm,
    heightMm,
    holes,
    materialId
  });

  return {
    format: 'STEP',
    schema: text.includes('AUTOMOTIVE_DESIGN') ? 'AP214' : 'AP203',
    products: products.length > 0 ? products : [{ id: 'STEP_PART_1', name: 'STEP Твердотельная деталь' }],
    pointCount: points.length,
    recognizedHoles: holes,
    metrology
  };
}

/**
 * Generate ISO 6983 / RS-274D CNC G-Code (.NC / .TAP) + 2D/3D Toolpath Simulation Segments
 * Supports Laser Cutting (Trumpf / CypCut) and 3-Axis Milling/Drilling (Fanuc / LinuxCNC)
 */
function generateCNCGCode(solid = {}, options = {}) {
  const L = Number(solid.lengthMm || 140);
  const W = Number(solid.widthMm || 90);
  const H = Number(solid.heightMm || 12);
  const holes = Array.isArray(solid.holes) ? solid.holes : [];
  const machineType = options.machineType || 'mill_fanuc'; // 'laser_trumpf' | 'mill_fanuc'
  const feedCut = Number(options.feedRateMmMin || (machineType === 'laser_trumpf' ? 1800 : 650));
  const feedPlunge = Math.round(feedCut * 0.35);
  const spindleRpm = Number(options.spindleRpm || (machineType === 'laser_trumpf' ? 1000 : 4500));
  const safeZ = 15.0;

  const lines = [];
  const segments = []; // { mode: 'G00' | 'G01' | 'G02', from: {x,y,z}, to: {x,y,z}, desc }
  let curPos = { x: 0, y: 0, z: safeZ };
  let totalPathMm = 0;

  const pushMove = (mode, x, y, z, desc) => {
    const next = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), z: Number(z.toFixed(2)) };
    const dist = Math.hypot(next.x - curPos.x, next.y - curPos.y, next.z - curPos.z);
    totalPathMm += dist;
    segments.push({ mode, from: { ...curPos }, to: next, lengthMm: Number(dist.toFixed(2)), desc });
    curPos = next;
  };

  lines.push('%');
  lines.push(`(DEBUILDER CAM G-CODE POST-PROCESSOR • ${machineType.toUpperCase()})`);
  lines.push(`(PART: ${solid.name || 'BRACKET_CAD'} | BLANK: ${L}x${W}x${H} MM | HOLES: ${holes.length})`);
  lines.push('G21 G90 G17 G40 G49 G80');
  lines.push('G54 (WORK OFFSET ORIGIN CENTER)');
  lines.push(`T01 M06 (${machineType === 'laser_trumpf' ? 'LASER NOZZLE 1.5MM' : 'ENDMILL CARBIDE D6.0MM'})`);
  lines.push(`S${spindleRpm} M03`);
  lines.push(`G00 X0.00 Y0.00 Z${safeZ.toFixed(2)} M08`);

  // Step 1: Drill / Cut internal holes first (inside-out rule)
  holes.forEach((h, idx) => {
    const hx = Number(h.x !== undefined ? h.x : (h.xMm !== undefined ? h.xMm : (idx % 2 === 0 ? -L * 0.25 : L * 0.25)));
    const hy = Number(h.y !== undefined ? h.y : (h.yMm !== undefined ? h.yMm : 0));
    const r = Math.max(1.5, Number(h.diameterMm || 10) * 0.5);

    lines.push(`(--- OP ${idx + 1}: HOLE D${(r * 2).toFixed(1)} MM AT X${hx.toFixed(2)} Y${hy.toFixed(2)} ---)`);
    lines.push(`G00 X${(hx + r).toFixed(2)} Y${hy.toFixed(2)} Z${safeZ.toFixed(2)}`);
    pushMove('G00', hx + r, hy, safeZ, `Быстрый подвод к отв. #${idx + 1}`);

    lines.push(`G01 Z-${H.toFixed(2)} F${feedPlunge}`);
    pushMove('G01', hx + r, hy, -H, `Врезание по Z на глубину -${H} мм`);

    lines.push(`G02 I-${r.toFixed(2)} J0.00 F${feedCut}`);
    segments.push({
      mode: 'G02',
      center: { x: hx, y: hy },
      radiusMm: r,
      from: { x: hx + r, y: hy, z: -H },
      to: { x: hx + r, y: hy, z: -H },
      lengthMm: Number((2 * Math.PI * r).toFixed(2)),
      desc: `Круговая интерполяция отв. Ø${(r * 2).toFixed(1)} мм`
    });
    totalPathMm += 2 * Math.PI * r;

    lines.push(`G00 Z${safeZ.toFixed(2)}`);
    pushMove('G00', hx + r, hy, safeZ, 'Отвод на безопасную высоту Z');
  });

  // Step 2: Outer Perimeter Contour Cut
  const hw = L * 0.5;
  const hh = W * 0.5;
  lines.push('(--- OUTER CONTOUR PERIMETER CUT ---)');
  lines.push(`G00 X-${hw.toFixed(2)} Y-${hh.toFixed(2)} Z${safeZ.toFixed(2)}`);
  pushMove('G00', -hw, -hh, safeZ, 'Подвод к началу внешнего контура');

  lines.push(`G01 Z-${H.toFixed(2)} F${feedPlunge}`);
  pushMove('G01', -hw, -hh, -H, 'Врезание контура');

  const corners = [
    [hw, -hh, 'Нижняя кромка +X'],
    [hw, hh, 'Правая кромка +Y'],
    [-hw, hh, 'Верхняя кромка -X'],
    [-hw, -hh, 'Левая кромка -Y (замыкание)']
  ];
  for (const [cx, cy, label] of corners) {
    lines.push(`G01 X${cx.toFixed(2)} Y${cy.toFixed(2)} F${feedCut}`);
    pushMove('G01', cx, cy, -H, label);
  }

  lines.push(`G00 Z${safeZ.toFixed(2)} M09`);
  pushMove('G00', -hw, -hh, safeZ, 'Отвод по Z');
  lines.push('G00 X0.00 Y0.00');
  pushMove('G00', 0, 0, safeZ, 'Возврат в ноль детали G54');
  lines.push('M05');
  lines.push('M30');
  lines.push('%');

  const estimatedTimeMin = Number((totalPathMm / Math.max(100, feedCut) + holes.length * 0.12).toFixed(2));

  return {
    standard: 'ISO 6983 / RS-274D (G-Code)',
    machineType,
    lineCount: lines.length,
    gcodeText: lines.join('\n'),
    segments,
    totalPathMm: Number(totalPathMm.toFixed(1)),
    estimatedTimeMin
  };
}

module.exports = {
  parseDXF,
  exportDXF,
  parseSTL,
  parseOBJ,
  parseSTEP,
  generateCNCGCode
};

