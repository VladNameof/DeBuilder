/**
 * Deterministic CPU Oracle & Corpus Tests for DeBuilder CAD/CAPP Module
 * Tests L0 Math/Metrology, L1 Codecs (DXF/STL/OBJ/STEP), L2 CAPP Route Sheets,
 * L3 Command Registry, OSNAP, Constraints, Mates & Clash Detection, L4 Oracle, L5 Bridge.
 */

const assert = require('assert');
const { Vec2, Vec3, AABB3, computeSolidMetrology } = require('../src/l0_math/index.js');
const { parseDXF, exportDXF, parseSTL, parseOBJ, parseSTEP } = require('../src/l1_codecs/index.js');
const { buildPartCAPPRoute, CADDocument } = require('../src/l2_document/index.js');
const { findOSnapPoint, solveSketchConstraints, solveAssemblyMatesAndCollisions, CommandSession } = require('../src/l3_engine/index.js');
const { evaluateSceneCPUOracle, buildCSGPerforatedSolidContour, generateESKDDrawingSVG } = require('../src/l4_render/index.js');
const { DEBUILDER_PALETTE, buildContextualHUDActions, DeBuilderControlBridge } = require('../src/l5_ui/index.js');

console.log('====================================================');
console.log('🔬 RUNNING CAD/CAPP DETERMINISTIC ORACLE & CORPUS TESTS');
console.log('====================================================\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✅ PASS: ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ❌ FAIL: ${name}`);
    console.error(`     ${err.message}`);
  }
}

// 1. L0 Math & Metrology
test('L0: Exact solid metrology (Box 100x80x10mm with 2 Ø10mm holes in Steel St3)', () => {
  const met = computeSolidMetrology({
    kind: 'box',
    lengthMm: 100,
    widthMm: 80,
    heightMm: 10,
    materialId: 'steel_st3',
    holes: [{ diameterMm: 10, depthMm: 10 }, { diameterMm: 10, depthMm: 10 }]
  });
  assert.strictEqual(met.bbox.lengthMm, 100);
  assert.strictEqual(met.bbox.widthMm, 80);
  assert.strictEqual(met.bbox.heightMm, 10);
  assert.strictEqual(met.holeCount, 2);
  // 100*80*10 = 80,000 mm3 minus 2 * pi * 25 * 10 (~1570.8 mm3) = 78429.2 mm3 = 78.429 cm3
  assert(Math.abs(met.volumeCm3 - 78.429) < 0.01, `Unexpected volumeCm3: ${met.volumeCm3}`);
  assert(met.massKg > 0.61 && met.massKg < 0.62, `Unexpected massKg: ${met.massKg}`);
});

// 2. L1 Codecs Round-Trip (DXF, STL, OBJ, STEP)
test('L1: DXF round-trip (export -> parse) preserves outline and holes', () => {
  const dxfStr = exportDXF(
    [{ type: 'rect', x: 0, y: 0, widthMm: 150, heightMm: 90 }],
    [{ x: 25, y: 25, diameterMm: 12 }, { x: 125, y: 65, diameterMm: 12 }]
  );
  const parsed = parseDXF(dxfStr);
  assert.strictEqual(parsed.format, 'DXF');
  assert.strictEqual(parsed.bounds2D.widthMm, 150);
  assert.strictEqual(parsed.bounds2D.heightMm, 90);
  assert.strictEqual(parsed.holes.length, 2);
  assert.strictEqual(parsed.holes[0].diameterMm, 12);
});

test('L1: STEP ISO 10303-21 parser extracts product, BBox and cylindrical holes', () => {
  const sampleSTEP = `
ISO-10303-21;
HEADER;
FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));
ENDSEC;
DATA;
#10 = PRODUCT('BRK-01','Кронштейн опоры Шпиндель','',(#2));
#20 = CARTESIAN_POINT('',(0.0,0.0,0.0));
#21 = CARTESIAN_POINT('',(140.0,90.0,12.0));
#30 = CYLINDRICAL_SURFACE('',#15,5.0);
#31 = CYLINDRICAL_SURFACE('',#16,5.0);
ENDSEC;
END-ISO-10303-21;`;
  const res = parseSTEP(sampleSTEP, 'steel_aisi304');
  assert.strictEqual(res.schema, 'AP214');
  assert.strictEqual(res.products[0].name, 'Кронштейн опоры Шпиндель');
  assert.strictEqual(res.recognizedHoles.length, 2);
  assert.strictEqual(res.recognizedHoles[0].diameterMm, 10);
  assert.strictEqual(res.metrology.bbox.lengthMm, 140);
  assert.strictEqual(res.metrology.bbox.widthMm, 90);
  assert.strictEqual(res.metrology.bbox.heightMm, 12);
});

test('L1: STL & OBJ parsers compute triangle count and bounding boxes', () => {
  const sampleSTL = `
solid cube
  facet normal 0 0 1
    outer loop
      vertex 0 0 0
      vertex 50 0 0
      vertex 50 40 20
    endloop
  endfacet
endsolid cube`;
  const stlRes = parseSTL(sampleSTL);
  assert.strictEqual(stlRes.triangleCount, 1);
  assert.strictEqual(stlRes.metrology.bbox.lengthMm, 50);

  const sampleOBJ = `
v 0 0 0
v 60 0 0
v 60 30 15
v 0 30 15
f 1 2 3 4`;
  const objRes = parseOBJ(sampleOBJ);
  assert.strictEqual(objRes.vertexCount, 4);
  assert.strictEqual(objRes.triangleCount, 2);
  assert.strictEqual(objRes.metrology.bbox.lengthMm, 60);
});

// 3. L2 & L3: Sketcher OSNAP + Parametric Constraint Solver
test('L3: 2D Sketcher OSNAP finds Endpoint, Midpoint, Center & Intersection accurately', () => {
  const session = new CommandSession();
  const sk = session.execute('sketch.create', { plane: 'XY' });
  session.execute('sketch.add_line', { sketchId: sk.id, x1: 0, y1: 0, x2: 100, y2: 0 });
  session.execute('sketch.add_line', { sketchId: sk.id, x1: 50, y1: -40, x2: 50, y2: 40 });

  const midSnap = session.execute('sketch.osnap', { sketchId: sk.id, x: 49, y: 1, radiusMm: 10 });
  assert(midSnap.snapType === 'midpoint' || midSnap.snapType === 'intersection');
  assert.strictEqual(midSnap.x, 50);
  assert.strictEqual(midSnap.y, 0);

  const endSnap = session.execute('sketch.osnap', { sketchId: sk.id, x: 98, y: 2, radiusMm: 10 });
  assert.strictEqual(endSnap.snapType, 'endpoint');
  assert.strictEqual(endSnap.x, 100);
  assert.strictEqual(endSnap.y, 0);
});

test('L3: Parametric Constraint Solver updates dimensions and reports Fully Constrained status', () => {
  const session = new CommandSession();
  const sk = session.execute('sketch.create', { plane: 'XY' });
  const rect = session.execute('sketch.add_rect', { sketchId: sk.id, x: 0, y: 0, widthMm: 80, heightMm: 50 });
  session.execute('sketch.constrain', { sketchId: sk.id, entityId: rect.id, type: 'dimensions', widthMm: 160, heightMm: 100 });
  const res = session.execute('sketch.constrain', { sketchId: sk.id, entityId: rect.id, type: 'coincident', targetPt: { x: 0, y: 0 } });
  assert.strictEqual(res.solved, true);
  assert.strictEqual(res.status, 'fully_constrained');
  assert.strictEqual(res.colorToken, '#0ECB81');
  assert.strictEqual(rect.widthMm, 160);
  assert.strictEqual(rect.heightMm, 100);
});

// 4. L3: Everything is a Command, Undo/Redo, CAPP Route Generation
test('L3: Everything is a Command + Undo/Redo restores exact document topology', () => {
  const session = new CommandSession();
  const s1 = session.execute('solid.extrude', { name: 'Плита А', lengthMm: 200, widthMm: 100, depthMm: 12 });
  assert.strictEqual(session.doc.solids.length, 1);
  session.execute('solid.hole', { solidId: s1.id, diameterMm: 10 });
  assert.strictEqual(session.doc.solids[0].holes.length, 1);

  session.undo();
  assert.strictEqual(session.doc.solids[0].holes.length, 0);
  session.redo();
  assert.strictEqual(session.doc.solids[0].holes.length, 1);
});

// 5. L3: 3D Mates, Kinematics & Clash Detection
test('L3: Assembly Mates & Clash Detection identifies overlapping solids and clears when mated', () => {
  const session = new CommandSession();
  const base = session.execute('solid.extrude', {
    name: 'Базовая плита',
    lengthMm: 100,
    widthMm: 100,
    depthMm: 20,
    positionMm: { x: 0, y: 0, z: 0 }
  });
  const block = session.execute('solid.extrude', {
    name: 'Прижимной блок',
    lengthMm: 60,
    widthMm: 60,
    depthMm: 20,
    positionMm: { x: 0, y: 5, z: 0 } // Overlapping inside base!
  });

  const clashCheck = session.execute('mate.solve_kinematics');
  assert.strictEqual(clashCheck.hasCollisions, true);
  assert.strictEqual(clashCheck.collisionCount, 1);
  assert.strictEqual(clashCheck.collisions[0].severityColor, '#F6465D');

  // Now apply Coincident Mate on top face -> resolves collision!
  const mated = session.execute('mate.add', {
    type: 'coincident',
    partAId: base.id,
    partBId: block.id,
    axis: 'y'
  });
  assert.strictEqual(mated.kinematics.hasCollisions, false);
  assert.strictEqual(mated.kinematics.collisionCount, 0);
});

// 6. L4: Real CSG Perforated Solid Contours & GOST 2.104-2006 ESKD Drawing Sheet
test('L4: CSG Perforated Solid Contour builds outer beveled polygon and inner hole loops', () => {
  const csg = buildCSGPerforatedSolidContour({
    lengthMm: 150,
    widthMm: 90,
    heightMm: 10,
    chamferMm: 4,
    filletMm: 3,
    holes: [{ diameterMm: 12, x: -40, y: 0 }, { diameterMm: 12, x: 40, y: 0 }]
  });
  assert.strictEqual(csg.outerContour.length, 8); // 8-point chamfered contour
  assert.strictEqual(csg.holePaths.length, 2);
  assert.strictEqual(csg.holePaths[0].radiusMm, 6);
  assert.strictEqual(csg.throughHoleCount, 2);
});

test('L4 & L3: GOST 2.104-2006 ESKD Drawing Generator produces valid 4-view SVG with stamp & CAPP stage preview', () => {
  const session = new CommandSession();
  const s = session.execute('solid.extrude', { name: 'Фланец ГОСТ', lengthMm: 160, widthMm: 100, depthMm: 12 });
  session.execute('solid.hole', { solidId: s.id, diameterMm: 14 });

  const stage005 = session.execute('capp.preview_stage', { solidId: s.id, opCode: '005' });
  assert.strictEqual(stage005.stage, 'blank');
  assert.strictEqual(stage005.showHoles, false);

  const stage020 = session.execute('capp.preview_stage', { solidId: s.id, opCode: '020' });
  assert.strictEqual(stage020.stage, 'machined');
  assert.strictEqual(stage020.showHoles, true);

  const eskd = session.execute('drawing.generate_eskd', { solidId: s.id });
  assert.strictEqual(eskd.standard, 'ГОСТ 2.104-2006 (Форма 1)');
  assert.strictEqual(eskd.views.length, 4);
  const svg = generateESKDDrawingSVG(s);
  assert(svg.includes('<svg') && svg.includes('ГОСТ 2.104 ЕСКД'), 'ESKD SVG must contain GOST 2.104 ESKD stamp');
});

// 7. L5: AI Technologist Prompt + Dual-Mode Control Bridge
test('L5: AI Technologist natural language prompt builds 3D part + holes + CAPP route via Bridge', () => {
  const bridge = new DeBuilderControlBridge();
  const resp = bridge.handleJSONCommand({
    action: 'ai_prompt',
    prompt: 'Построй кронштейн 120x80x6 мм из алюминия с 4 отверстиями М8, сними фаски и сформируй техпроцесс гибки'
  });
  assert.strictEqual(resp.ok, true);
  assert.strictEqual(resp.aiResult.solid.lengthMm, 120);
  assert.strictEqual(resp.aiResult.solid.widthMm, 80);
  assert.strictEqual(resp.aiResult.solid.heightMm, 6);
  assert.strictEqual(resp.aiResult.solid.holes.length, 4);
  assert.strictEqual(resp.aiResult.solid.materialId, 'alu_ad31');
  assert(resp.aiResult.cappRoute.operations.length >= 6);
  assert.strictEqual(DEBUILDER_PALETTE.gold, '#F7A600');
  assert.strictEqual(DEBUILDER_PALETTE.black, '#0B0E14');

  const eskdResp = bridge.handleJSONCommand({ action: 'generate_eskd_svg' });
  assert.strictEqual(eskdResp.ok, true);
  assert(eskdResp.svg.includes('ГОСТ 2.104 ЕСКД'));
});

// 8. Phase 3: Sheet Metal Bend & Unfold (K-Factor), ISO 286 Tolerances, CAM G-Code & GOST 2.106 Specification
test('Phase 3 (L0–L5): Sheet Metal K-Factor Unfold, ISO 286 Tolerances, CAM G-Code & .debuilder.json Bundle', () => {
  const bridge = new DeBuilderControlBridge();
  const s = bridge.session.execute('solid.extrude', { name: 'Кронштейн гнутый ЧПУ', lengthMm: 140, widthMm: 90, depthMm: 4 });
  bridge.session.execute('solid.hole', { solidId: s.id, diameterMm: 12, x: -30, y: 0 });
  bridge.session.execute('solid.hole', { solidId: s.id, diameterMm: 12, x: 30, y: 0 });

  // 1) Sheet Metal Bend 90 deg with K=0.44
  const bendRes = bridge.session.execute('solid.sheet_metal_bend', {
    solidId: s.id,
    profileType: 'L',
    flangeLengthMm: 45,
    bendAngleDeg: 90,
    innerRadiusMm: 4,
    kFactor: 0.44
  });
  assert.strictEqual(bendRes.unfold.isBent, true);
  assert(bendRes.unfold.bendAllowanceMm > 9.0, `Expected positive BA: ${bendRes.unfold.bendAllowanceMm}`);
  assert(bendRes.unfold.unfoldedLengthMm > 170, `Expected unfolded length > 170mm: ${bendRes.unfold.unfoldedLengthMm}`);

  // 2) ISO 286 Tolerance & Roughness Ra
  const tolRes = bridge.session.execute('cad.tolerance_assign', {
    solidId: s.id,
    fitCode: 'H7/g6',
    roughnessRa: 'Ra 1.6',
    gdtSpec: '⊥ 0.05 A'
  });
  assert.strictEqual(tolRes.fitCode, 'H7/g6');
  assert.strictEqual(tolRes.roughnessRa, 'Ra 1.6');
  assert(tolRes.formattedCallout.includes('H7/g6'));

  // 3) CAM G-Code Generator (ISO 6983)
  const camResp = bridge.handleJSONCommand({ action: 'generate_gcode', params: { solidId: s.id, machineType: 'mill_fanuc' } });
  assert.strictEqual(camResp.ok, true);
  assert(camResp.cam.gcodeText.includes('G21 G90 G17'));
  assert(camResp.cam.gcodeText.includes('G02 I-6.00'));
  assert(camResp.cam.segments.length >= 8);

  // 4) .debuilder.json Bundle Save/Load & GOST 2.106-96 Specification
  const bundleResp = bridge.handleJSONCommand({ action: 'save_bundle' });
  assert.strictEqual(bundleResp.ok, true);
  assert(bundleResp.bundle.bundleJSON.includes('debuilder.cad.bundle'));

  const specResp = bridge.handleJSONCommand({ action: 'specification_gost' });
  assert.strictEqual(specResp.ok, true);
  assert.strictEqual(specResp.specification.standard, 'ГОСТ 2.106-96 (Форма 1)');
  assert(specResp.specification.rows.length >= 6);

  const specSvgResp = bridge.handleJSONCommand({ action: 'generate_specification_svg' });
  assert.strictEqual(specSvgResp.ok, true);
  assert(specSvgResp.svg.includes('ГОСТ 2.106-96'));
  assert(specSvgResp.svg.includes('Формат'));
  assert(specSvgResp.svg.includes('Обозначение'));
});

console.log(`\n📊 Oracle Tests Summary: ${passed}/${passed + failed} passed.`);
if (failed > 0) {
  process.exit(1);
}
console.log('🎉 ALL CAD/CAPP ORACLE & CORPUS TESTS PASSED!\n');


