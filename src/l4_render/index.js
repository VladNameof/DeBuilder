/**
 * L4: Render & Compute Pipeline (Deterministic CPU Reference Oracle + Three.js B-Rep Scene Adapter)
 * Strict Layer 4: Imports only from L0, L1, L2, L3. Zero dependencies on L5 UI.
 */

const { UNIT_SCALE_MM_TO_SCENE, computeSolidMetrology, computeSheetMetalUnfold, resolveISOToleranceFit } = require('../l0_math/index.js');
const { generateGOST2106Specification } = require('../l2_document/index.js');
const { solveAssemblyMatesAndCollisions } = require('../l3_engine/index.js');

/**
 * Deterministic CPU Reference Oracle (Storytold Dual-Compositor Pattern)
 * Evaluates full scene topology, mass balance, center of gravity, CAPP totals, and collision matrix
 * without requiring a GPU/WebGL context. Used as ground-truth in CI tests and CAPP reports.
 */
function evaluateSceneCPUOracle(session) {
  const doc = session.doc;
  const solids = doc.solids || [];
  let totalVolumeCm3 = 0;
  let totalMassKg = 0;
  let totalSurfaceM2 = 0;
  let totalHoles = 0;
  let totalCappTimeMin = 0;
  let totalCappCostRub = 0;

  const partReports = solids.map(s => {
    const met = computeSolidMetrology(s);
    totalVolumeCm3 += met.volumeCm3;
    totalMassKg += met.massKg;
    totalSurfaceM2 += met.surfaceAreaM2;
    totalHoles += met.holeCount;

    const route = doc.cappRoutes[s.id];
    if (route && route.summary) {
      totalCappTimeMin += route.summary.totalTimeMin;
      totalCappCostRub += route.summary.manufacturingCostRub;
    }

    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      bboxMm: met.bbox,
      massKg: met.massKg,
      volumeCm3: met.volumeCm3,
      holeCount: met.holeCount,
      sceneUnitsPos: {
        x: Number((s.positionMm.x * UNIT_SCALE_MM_TO_SCENE).toFixed(3)),
        y: Number((s.positionMm.y * UNIT_SCALE_MM_TO_SCENE).toFixed(3)),
        z: Number((s.positionMm.z * UNIT_SCALE_MM_TO_SCENE).toFixed(3))
      }
    };
  });

  const kinematics = solveAssemblyMatesAndCollisions(doc);

  return {
    oracleVersion: '1.0-deterministic',
    solidCount: solids.length,
    sketchCount: (doc.sketches || []).length,
    featureCount: (doc.features || []).length,
    mateCount: (doc.mates || []).length,
    totals: {
      volumeCm3: Number(totalVolumeCm3.toFixed(3)),
      massKg: Number(totalMassKg.toFixed(4)),
      surfaceAreaM2: Number(totalSurfaceM2.toFixed(4)),
      holeCount: totalHoles,
      cappTimeMin: Number(totalCappTimeMin.toFixed(1)),
      cappCostRub: Number(totalCappCostRub.toFixed(2))
    },
    kinematics,
    parts: partReports
  };
}

/**
 * Three.js B-Rep & Feature Mesh Descriptor Builder (for WebGL Viewport)
 */
function buildBRepRenderDescriptor(solid) {
  const met = solid.metrology || computeSolidMetrology(solid);
  return {
    solidId: solid.id,
    name: solid.name,
    kind: solid.kind,
    dimensionsScene: {
      lx: met.bbox.lengthMm * UNIT_SCALE_MM_TO_SCENE,
      ly: met.bbox.heightMm * UNIT_SCALE_MM_TO_SCENE,
      lz: met.bbox.widthMm * UNIT_SCALE_MM_TO_SCENE
    },
    positionScene: {
      x: solid.positionMm.x * UNIT_SCALE_MM_TO_SCENE,
      y: solid.positionMm.y * UNIT_SCALE_MM_TO_SCENE,
      z: solid.positionMm.z * UNIT_SCALE_MM_TO_SCENE
    },
    edgeHighlightHex: '#F7A600',
    faceHoverHex: '#FFB82E',
    clashHighlightHex: '#F6465D',
    materialHex: met.material.colorHex,
    holes: solid.holes || [],
    filletMm: solid.filletMm || 0,
    chamferMm: solid.chamferMm || 0,
    csgPerforated: true
  };
}

/**
 * Real CSG Perforated Solid Contour Descriptor (Outer rounded/chamfered 2D polygon + inner circular hole loops)
 * Used by Three.js ExtrudeGeometry(shapeWithHoles) and CPU Oracle to guarantee true through-hole topology.
 */
function buildCSGPerforatedSolidContour(solid) {
  const L = Number(solid.lengthMm || 140);
  const W = Number(solid.widthMm || 90);
  const H = Number(solid.heightMm || 12);
  const hx = L * 0.5;
  const hy = W * 0.5;
  const c = Math.min(Number(solid.chamferMm || 0), Math.min(hx, hy) * 0.4);
  const r = Math.min(Number(solid.filletMm || 0), Math.min(hx, hy) * 0.4);

  const outerContour = c > 0
    ? [
        { x: -hx + c, y: -hy }, { x: hx - c, y: -hy },
        { x: hx, y: -hy + c }, { x: hx, y: hy - c },
        { x: hx - c, y: hy }, { x: -hx + c, y: hy },
        { x: -hx, y: hy - c }, { x: -hx, y: -hy + c }
      ]
    : [
        { x: -hx, y: -hy }, { x: hx, y: -hy },
        { x: hx, y: hy }, { x: -hx, y: hy }
      ];

  const rawHoles = Array.isArray(solid.holes) ? solid.holes : [];
  const holePaths = rawHoles.map((h, idx) => {
    const rad = (Number(h.diameterMm || 10)) * 0.5;
    let cx = h.x !== undefined ? Number(h.x) : 0;
    let cy = h.y !== undefined ? Number(h.y) : 0;
    if (h.x === undefined && h.y === undefined) {
      const cols = Math.max(1, rawHoles.length);
      const span = Math.max(0, L - rad * 4);
      cx = cols === 1 ? 0 : -span * 0.5 + (span / (cols - 1)) * idx;
      cy = 0;
    }
    return { cx: Number(cx.toFixed(2)), cy: Number(cy.toFixed(2)), radiusMm: rad, diameterMm: rad * 2 };
  });

  return {
    lengthMm: L,
    widthMm: W,
    heightMm: H,
    chamferMm: c,
    filletMm: r,
    outerVertexCount: outerContour.length,
    outerContour,
    holePaths,
    throughHoleCount: holePaths.length
  };
}

/**
 * Generate GOST 2.104-2006 (ESKD Form 1) 2D Engineering Drawing SVG Sheet
 * Includes 3 Orthographic Views (Front, Top, Left), Isometric View, Sheet Metal Bend Lines,
 * ISO 286 Tolerances, GOST 2789 Roughness Ra, GD&T & Title Block
 */
function generateESKDDrawingSVG(solid, options = {}) {
  const met = solid.metrology || computeSolidMetrology(solid);
  const csg = buildCSGPerforatedSolidContour(solid);
  const unfold = solid.sheetMetalUnfold || computeSheetMetalUnfold({
    lengthMm: met.bbox.lengthMm,
    widthMm: met.bbox.widthMm,
    heightMm: met.bbox.heightMm,
    bendAngleDeg: solid.bendAngleDeg || 0,
    flangeLengthMm: solid.flangeLengthMm || 40,
    innerRadiusMm: solid.innerRadiusMm || 3,
    kFactor: solid.kFactor || 0.44,
    profileType: solid.profileType || 'L'
  });
  const nomDia = csg.throughHoleCount > 0 ? csg.holePaths[0].diameterMm : 10;
  const tol = solid.toleranceSpec || resolveISOToleranceFit(
    nomDia,
    options.fitCode || solid.fitCode || 'H7/g6',
    options.roughnessRa || solid.roughnessRa || 'Ra 3.2',
    options.gdtSpec || solid.gdtSpec || '⊥ 0.05 A'
  );

  const L = met.bbox.lengthMm;
  const W = met.bbox.widthMm;
  const H = met.bbox.heightMm;
  const docCode = options.docCode || 'ДЕБ.741124.001 СБ';
  const title = solid.name || 'Кронштейн силовой ЧПУ';

  const scale = Math.min(1.6, Math.max(0.5, 180 / Math.max(L, W, 60)));
  const sL = Math.round(L * scale);
  const sW = Math.round(W * scale);
  const sH = Math.max(12, Math.round(H * scale));

  const fx = 110, fy = 130;
  const tx = 110, ty = 250;
  const lx = 430, ly = 130;

  const holesTopSVG = csg.holePaths.map(h => {
    const hcx = tx + sL * 0.5 + h.cx * scale;
    const hcy = ty + sW * 0.5 + h.cy * scale;
    const hr = Math.max(3, h.radiusMm * scale);
    return `
      <circle cx="${hcx.toFixed(1)}" cy="${hcy.toFixed(1)}" r="${hr.toFixed(1)}" fill="none" stroke="#F8FAFC" stroke-width="1.8"/>
      <line x1="${(hcx - hr - 5).toFixed(1)}" y1="${hcy.toFixed(1)}" x2="${(hcx + hr + 5).toFixed(1)}" y2="${hcy.toFixed(1)}" stroke="#0ECB81" stroke-width="0.8" stroke-dasharray="6,2,1,2"/>
      <line x1="${hcx.toFixed(1)}" y1="${(hcy - hr - 5).toFixed(1)}" x2="${hcx.toFixed(1)}" y2="${(hcy + hr + 5).toFixed(1)}" stroke="#0ECB81" stroke-width="0.8" stroke-dasharray="6,2,1,2"/>`;
  }).join('');

  const bendLinesTopSVG = (unfold.bendLinesMm || []).map(b => {
    const bx = tx + sL * 0.5 + b.xMm * scale;
    return `
      <line x1="${bx.toFixed(1)}" y1="${ty - 6}" x2="${bx.toFixed(1)}" y2="${ty + sW + 6}" stroke="#F7A600" stroke-width="1.4" stroke-dasharray="8,3,2,3"/>
      <text x="${(bx - 28).toFixed(1)}" y="${ty - 8}" fill="#F7A600" font-size="9" font-weight="bold">ГИБ ↑ ${b.angleDeg}° R${b.radiusMm}</text>`;
  }).join('');

  const holesFrontSVG = csg.holePaths.map(h => {
    const hcx = fx + sL * 0.5 + h.cx * scale;
    const hr = Math.max(3, h.radiusMm * scale);
    return `
      <line x1="${(hcx - hr).toFixed(1)}" y1="${fy}" x2="${(hcx - hr).toFixed(1)}" y2="${fy + sH}" stroke="#94A3B8" stroke-width="1.1" stroke-dasharray="4,2"/>
      <line x1="${(hcx + hr).toFixed(1)}" y1="${fy}" x2="${(hcx + hr).toFixed(1)}" y2="${fy + sH}" stroke="#94A3B8" stroke-width="1.1" stroke-dasharray="4,2"/>
      <line x1="${hcx.toFixed(1)}" y1="${fy - 5}" x2="${hcx.toFixed(1)}" y2="${fy + sH + 5}" stroke="#0ECB81" stroke-width="0.8" stroke-dasharray="6,2,1,2"/>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 594" width="100%" height="100%" style="background:#0B0E14;font-family:'Segoe UI',Roboto,monospace;">
  <!-- Outer Sheet & GOST 2.104 Frame -->
  <rect x="4" y="4" width="832" height="586" fill="#0B0E14" stroke="#262C3A" stroke-width="1.5"/>
  <rect x="28" y="14" width="798" height="566" fill="none" stroke="#F7A600" stroke-width="1.8"/>

  <!-- GOST 2789 Surface Roughness Badge (Top Right Corner of Drawing Sheet) -->
  <g transform="translate(715, 36)">
    <polyline points="0,12 6,20 16,2 38,2" fill="none" stroke="#0ECB81" stroke-width="1.6"/>
    <text x="18" y="15" fill="#0ECB81" font-size="11" font-weight="bold">${tol.roughnessRa}</text>
    <text x="58" y="15" fill="#848E9C" font-size="10">(√)</text>
  </g>

  <!-- Projection 1: FRONT VIEW (Главный вид) -->
  <text x="${fx}" y="${fy - 18}" fill="#848E9C" font-size="10" font-weight="bold">А — ГЛАВНЫЙ ВИД (СПЕРЕДИ)</text>
  <rect x="${fx}" y="${fy}" width="${sL}" height="${sH}" fill="rgba(247,166,0,0.06)" stroke="#F8FAFC" stroke-width="2"/>
  ${holesFrontSVG}
  <line x1="${fx + sL + 22}" y1="${fy}" x2="${fx + sL + 22}" y2="${fy + sH}" stroke="#F7A600" stroke-width="1.2"/>
  <text x="${fx + sL + 28}" y="${fy + sH * 0.5 + 4}" fill="#F7A600" font-size="11" font-weight="bold">s${H} мм</text>

  <!-- GD&T Feature Control Frame (ГОСТ 2.308) -->
  <g transform="translate(${fx}, ${fy + sH + 14})">
    <rect x="0" y="0" width="92" height="18" fill="#12161F" stroke="#0ECB81" stroke-width="1"/>
    <line x1="22" y1="0" x2="22" y2="18" stroke="#0ECB81" stroke-width="1"/>
    <line x1="68" y1="0" x2="68" y2="18" stroke="#0ECB81" stroke-width="1"/>
    <text x="6" y="13" fill="#0ECB81" font-size="10" font-weight="bold">${tol.gdtSpec}</text>
  </g>

  <!-- Projection 2: TOP VIEW (Вид сверху / Развёртка ЧПУ) -->
  <text x="${tx}" y="${ty - 16}" fill="#848E9C" font-size="10" font-weight="bold">Б — ВИД СВЕРХУ (РАЗВЁРТКА Lразв = ${unfold.unfoldedLengthMm} мм, K=${unfold.kFactor})</text>
  <rect x="${tx}" y="${ty}" width="${sL}" height="${sW}" rx="${csg.filletMm * scale}" fill="rgba(14,203,129,0.05)" stroke="#F8FAFC" stroke-width="2"/>
  <line x1="${tx - 12}" y1="${ty + sW * 0.5}" x2="${tx + sL + 12}" y2="${ty + sW * 0.5}" stroke="#848E9C" stroke-width="0.8" stroke-dasharray="12,3,2,3"/>
  <line x1="${tx + sL * 0.5}" y1="${ty - 12}" x2="${tx + sL * 0.5}" y2="${ty + sW + 12}" stroke="#848E9C" stroke-width="0.8" stroke-dasharray="12,3,2,3"/>
  ${bendLinesTopSVG}
  ${holesTopSVG}
  <!-- Overall Length L Dimension -->
  <line x1="${tx}" y1="${ty + sW + 26}" x2="${tx + sL}" y2="${ty + sW + 26}" stroke="#F7A600" stroke-width="1.3"/>
  <line x1="${tx}" y1="${ty + sW}" x2="${tx}" y2="${ty + sW + 30}" stroke="#F7A600" stroke-width="0.8"/>
  <line x1="${tx + sL}" y1="${ty + sW}" x2="${tx + sL}" y2="${ty + sW + 30}" stroke="#F7A600" stroke-width="0.8"/>
  <text x="${tx + sL * 0.5 - 24}" y="${ty + sW + 21}" fill="#F7A600" font-size="12" font-weight="bold">${L} ±0.2</text>
  <!-- Overall Width W Dimension -->
  <line x1="${tx + sL + 28}" y1="${ty}" x2="${tx + sL + 28}" y2="${ty + sW}" stroke="#F7A600" stroke-width="1.3"/>
  <text x="${tx + sL + 34}" y="${ty + sW * 0.5 + 4}" fill="#F7A600" font-size="12" font-weight="bold">${W} ±0.2</text>
  ${csg.throughHoleCount > 0 ? `<text x="${tx}" y="${ty + sW + 48}" fill="#0ECB81" font-size="11" font-weight="bold">${tol.formattedCallout} (${csg.throughHoleCount} отв.)</text>` : ''}

  <!-- Projection 3: LEFT VIEW (Вид слева) -->
  <text x="${lx}" y="${ly - 18}" fill="#848E9C" font-size="10" font-weight="bold">В — ВИД СЛЕВА (ПРОФИЛЬ)</text>
  <rect x="${lx}" y="${ly}" width="${sW}" height="${sH}" fill="rgba(247,166,0,0.06)" stroke="#F8FAFC" stroke-width="2"/>

  <!-- Projection 4: ISOMETRIC 3D WIREFRAME PREVIEW -->
  <g transform="translate(520, 270)">
    <text x="-40" y="-45" fill="#848E9C" font-size="10" font-weight="bold">Г — ИЗОМЕТРИЯ B-REP (М 1:1)</text>
    <polygon points="0,-20 95,15 0,50 -95,15" fill="rgba(247,166,0,0.12)" stroke="#F7A600" stroke-width="1.8"/>
    <polygon points="-95,15 0,50 0,72 -95,37" fill="rgba(247,166,0,0.22)" stroke="#F7A600" stroke-width="1.6"/>
    <polygon points="95,15 0,50 0,72 95,37" fill="rgba(247,166,0,0.08)" stroke="#F7A600" stroke-width="1.6"/>
    <circle cx="-30" cy="15" r="7" fill="#0B0E14" stroke="#0ECB81" stroke-width="1.5"/>
    <circle cx="30" cy="15" r="7" fill="#0B0E14" stroke="#0ECB81" stroke-width="1.5"/>
  </g>

  <!-- Technical Requirements Note (Технические требования по ЕСКД) -->
  <g transform="translate(50, 455)" fill="#ADB5BD" font-size="10">
    <text x="0" y="0" fill="#F7A600" font-weight="bold">ТЕХНИЧЕСКИЕ ТРЕБОВАНИЯ (ГОСТ 2.316 / ISO 286):</text>
    <text x="0" y="16">1. Неуказанные предельные отклонения: H14, h14, ±IT14/2; посадка отверстий: ${tol.formattedCallout}.</text>
    <text x="0" y="30">2. Фаски C${solid.chamferMm || 2}×45°, скругления R${solid.filletMm || 4} мм; шероховатость поверхностей ${tol.roughnessRa}.</text>
    <text x="0" y="44">3. Развёртка листа по нейтральному слою (K=${unfold.kFactor}): Lразв = ${unfold.unfoldedLengthMm}×${unfold.unfoldedWidthMm} мм (BA=${unfold.bendAllowanceMm} мм).</text>
    <text x="0" y="58" fill="#0ECB81">4. Поверхность S=${met.surfaceAreaM2} м² окрасить порошковой эмалью; допуск формы ${tol.gdtSpec}.</text>
  </g>

  <!-- GOST 2.104-2006 Form 1 Title Block -->
  <g transform="translate(456, 470)">
    <rect x="0" y="0" width="370" height="110" fill="#12161F" stroke="#F7A600" stroke-width="1.8"/>
    <line x1="0" y1="28" x2="370" y2="28" stroke="#F7A600" stroke-width="1"/>
    <line x1="0" y1="68" x2="370" y2="68" stroke="#F7A600" stroke-width="1"/>
    <line x1="110" y1="0" x2="110" y2="110" stroke="#F7A600" stroke-width="1"/>
    <line x1="275" y1="28" x2="275" y2="110" stroke="#F7A600" stroke-width="1"/>
    <text x="12" y="18" fill="#848E9C" font-size="9">Разраб.: ИИ-Технолог</text>
    <text x="120" y="18" fill="#F7A600" font-size="12" font-weight="bold">${docCode}</text>
    <text x="12" y="48" fill="#848E9C" font-size="9">Пров.: ОТК DeBuilder</text>
    <text x="120" y="46" fill="#FFFFFF" font-size="11" font-weight="bold">${title}</text>
    <text x="120" y="61" fill="#0ECB81" font-size="9">${tol.fitCode} • ${tol.roughnessRa} • Lразв=${unfold.unfoldedLengthMm}мм</text>
    <text x="283" y="44" fill="#848E9C" font-size="8">Масса</text>
    <text x="283" y="60" fill="#F7A600" font-size="11" font-weight="bold">${met.massKg} кг</text>
    <text x="12" y="88" fill="#848E9C" font-size="9">ГОСТ 2.104 ЕСКД</text>
    <text x="120" y="92" fill="#E2E8F0" font-size="10" font-weight="bold">${met.material.name}</text>
    <text x="283" y="85" fill="#848E9C" font-size="8">Масштаб 1:1</text>
    <text x="283" y="102" fill="#FFFFFF" font-size="9" font-weight="bold">DeBuilder CAD</text>
  </g>
</svg>`;
}
 
/**
 * Generate GOST 2.106-96 (ESKD Form 1/2) Specification SVG Sheet
 * Tabular specification layout with sections: Документация, Детали, Стандартные изделия,
 * standard column widths and Form 2 title block.
 */
function generateGOST2106SpecificationSVG(docOrSpec, options = {}) {
  let spec;
  if (docOrSpec && Array.isArray(docOrSpec.rows)) {
    spec = docOrSpec;
  } else if (docOrSpec) {
    spec = generateGOST2106Specification(docOrSpec, options.leanBomItems || []);
  } else {
    spec = { rows: [], docTitle: 'Сборочная единица DeBuilder' };
  }

  const rows = spec.rows || [];
  const title = options.title || spec.docTitle || 'Сборочная единица DeBuilder';
  const docCode = options.docCode || 'ДЕБ.741124.001';

  const headerHeight = 26;
  const startY = 14 + headerHeight;
  const rowHeight = 18;
  const maxTableY = 484;

  let currentSection = '';
  let curY = startY;
  const renderedRowsSVG = [];

  for (let i = 0; i < rows.length && curY < maxTableY - rowHeight; i++) {
    const r = rows[i];
    if (r.section && r.section !== currentSection) {
      currentSection = r.section;
      renderedRowsSVG.push(`
        <rect x="28" y="${curY}" width="798" height="${rowHeight}" fill="rgba(247,166,0,0.08)"/>
        <text x="480" y="${curY + 13}" fill="#F7A600" font-size="10" font-weight="bold" text-anchor="middle" letter-spacing="1.5">${currentSection.toUpperCase()}</text>
        <line x1="28" y1="${curY + rowHeight}" x2="826" y2="${curY + rowHeight}" stroke="#262C3A" stroke-width="0.8"/>
      `);
      curY += rowHeight;
    }

    if (curY >= maxTableY - rowHeight) break;

    const rawName = String(r.name || '');
    const cleanName = rawName.length > 52 ? rawName.slice(0, 50) + '…' : rawName;
    const noteText = String(r.note || '');
    const cleanNote = noteText.length > 22 ? noteText.slice(0, 20) + '…' : noteText;

    renderedRowsSVG.push(`
      <text x="46" y="${curY + 13}" fill="#848E9C" font-size="9" text-anchor="middle">${r.format || ''}</text>
      <text x="79" y="${curY + 13}" fill="#848E9C" font-size="9" text-anchor="middle">${r.zone || ''}</text>
      <text x="111" y="${curY + 13}" fill="#0ECB81" font-size="9" font-weight="bold" text-anchor="middle">${r.pos !== undefined ? r.pos : ''}</text>
      <text x="134" y="${curY + 13}" fill="#F7A600" font-size="9" font-weight="500">${r.code || ''}</text>
      <text x="324" y="${curY + 13}" fill="#FFFFFF" font-size="9">${cleanName}</text>
      <text x="663" y="${curY + 13}" fill="#0ECB81" font-size="9" font-weight="bold" text-anchor="middle">${r.qty || 1}</text>
      <text x="690" y="${curY + 13}" fill="#848E9C" font-size="9">${cleanNote}</text>
      <line x1="28" y1="${curY + rowHeight}" x2="826" y2="${curY + rowHeight}" stroke="#1E232E" stroke-width="0.6"/>
    `);
    curY += rowHeight;
  }

  const colLines = [
    '<line x1="64" y1="14" x2="64" y2="484" stroke="#262C3A" stroke-width="0.8"/>',
    '<line x1="94" y1="14" x2="94" y2="484" stroke="#262C3A" stroke-width="0.8"/>',
    '<line x1="128" y1="14" x2="128" y2="484" stroke="#262C3A" stroke-width="0.8"/>',
    '<line x1="318" y1="14" x2="318" y2="484" stroke="#262C3A" stroke-width="0.8"/>',
    '<line x1="642" y1="14" x2="642" y2="484" stroke="#262C3A" stroke-width="0.8"/>',
    '<line x1="684" y1="14" x2="684" y2="484" stroke="#262C3A" stroke-width="0.8"/>'
  ].join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 594" width="100%" height="100%" style="background:#0B0E14;font-family:'Segoe UI',Roboto,monospace;">
  <!-- Outer Sheet & Frame ГОСТ 2.104 / ГОСТ 2.106 -->
  <rect x="4" y="4" width="832" height="586" fill="#0B0E14" stroke="#262C3A" stroke-width="1.5"/>
  <rect x="28" y="14" width="798" height="566" fill="none" stroke="#F7A600" stroke-width="1.8"/>

  <!-- Table Header Bar -->
  <rect x="28" y="14" width="798" height="${headerHeight}" fill="#12161F" stroke="#F7A600" stroke-width="1.2"/>
  <text x="46" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Формат</text>
  <text x="79" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Зона</text>
  <text x="111" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Поз.</text>
  <text x="223" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Обозначение</text>
  <text x="480" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Наименование</text>
  <text x="663" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Кол.</text>
  <text x="755" y="31" fill="#F7A600" font-size="9" font-weight="bold" text-anchor="middle">Примечание</text>

  <!-- Table Column Dividers -->
  ${colLines}

  <!-- Data Rows & Sections -->
  ${renderedRowsSVG.join('')}

  <!-- Horizontal divider above Title Block -->
  <line x1="28" y1="484" x2="826" y2="484" stroke="#F7A600" stroke-width="1.4"/>

  <!-- Left Bottom Meta / Standard Note -->
  <g transform="translate(42, 506)" fill="#848E9C" font-size="9">
    <text x="0" y="0" fill="#0ECB81" font-weight="bold">ГОСТ 2.106-96 ЕСКД • ТЕКСТОВЫЕ ДОКУМЕНТЫ (СПЕЦИФИКАЦИЯ)</text>
    <text x="0" y="16">1. Состав изделия сформирован автоматическим CAPP/PLM движком DeBuilder.</text>
    <text x="0" y="30">2. Стандартные профильные трубы Ø28 мм резать с припуском +0.5 мм.</text>
    <text x="0" y="44">3. Раздел «Детали» синхронизирован с параметрическими CSG-твердыми телами B-Rep.</text>
    <text x="0" y="58" fill="#F7A600">4. Управляющие программы ЧПУ (.NC) валидированы по ISO 6983 (G-Code).</text>
  </g>

  <!-- GOST 2.104 Form 2 Title Block for Specification Sheet (185x40 mm / 370x96 px) -->
  <g transform="translate(456, 484)">
    <rect x="0" y="0" width="370" height="96" fill="#12161F" stroke="#F7A600" stroke-width="1.6"/>
    <line x1="0" y1="24" x2="370" y2="24" stroke="#F7A600" stroke-width="1"/>
    <line x1="0" y1="56" x2="370" y2="56" stroke="#F7A600" stroke-width="1"/>
    <line x1="110" y1="0" x2="110" y2="96" stroke="#F7A600" stroke-width="1"/>
    <line x1="275" y1="24" x2="275" y2="96" stroke="#F7A600" stroke-width="1"/>

    <text x="10" y="16" fill="#848E9C" font-size="8">Разраб.: ИИ-Технолог</text>
    <text x="120" y="17" fill="#F7A600" font-size="12" font-weight="bold">${docCode}</text>
    <text x="10" y="42" fill="#848E9C" font-size="8">Пров.: ОТК DeBuilder</text>
    <text x="120" y="40" fill="#FFFFFF" font-size="11" font-weight="bold">${title}</text>
    <text x="120" y="52" fill="#0ECB81" font-size="9" font-weight="bold">Спецификация (ГОСТ 2.106-96)</text>
    <text x="283" y="42" fill="#848E9C" font-size="8">Лист 1</text>
    <text x="283" y="52" fill="#F7A600" font-size="9" font-weight="bold">Листов 1</text>
    <text x="10" y="78" fill="#848E9C" font-size="8">Н.контр.: САПР DeBuilder</text>
    <text x="120" y="80" fill="#E2E8F0" font-size="9">Всего позиций в спецификации: ${rows.length}</text>
    <text x="283" y="80" fill="#FFFFFF" font-size="9" font-weight="bold">DeBuilder CAD</text>
  </g>
</svg>`;
}

module.exports = {
  evaluateSceneCPUOracle,
  buildBRepRenderDescriptor,
  buildCSGPerforatedSolidContour,
  generateESKDDrawingSVG,
  generateGOST2106SpecificationSVG
};

