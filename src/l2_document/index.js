/**
 * L2: Pure Document Model (Parametric Feature Tree, B-Rep Solids, Sketches, BOM, CAPP Routing)
 * Strict Layer 2: Imports only from L0 and L1. Zero dependencies on L3, L4, L5.
 */

const { Vec2, Vec3, AABB3, MATERIALS_DB, computeSolidMetrology } = require('../l0_math/index.js');
const { parseDXF, parseSTL, parseOBJ, parseSTEP } = require('../l1_codecs/index.js');

/**
 * Standard CAPP operation templates (Технологические переходы по ЕСТД / ISO)
 */
const CAPP_OPERATION_CATALOG = {
  op_blank: {
    opCode: '005',
    title: 'Заготовительная (Входной контроль и разметка)',
    workcenter: 'Заготовительный участок / Склад металла',
    baseSetupMin: 5,
    baseCycleMin: 2.0,
    hourlyRateRub: 1800
  },
  op_laser_cut: {
    opCode: '010',
    title: 'Лазерная резка / Раскрой по контуру ЧПУ',
    workcenter: 'Станок лазерной резки Trumpf / Маятниковая пила',
    baseSetupMin: 12,
    baseCycleMin: 3.5,
    hourlyRateRub: 3200
  },
  op_cnc_bend: {
    opCode: '015',
    title: 'Гибка листовая ЧПУ / Формовка',
    workcenter: 'Листогибочный пресс Amada ЧПУ',
    baseSetupMin: 15,
    baseCycleMin: 2.5,
    hourlyRateRub: 2600
  },
  op_cnc_mill_drill: {
    opCode: '020',
    title: 'Токарно-фрезерная и сверлильная обработка (Отверстия / Фаски)',
    workcenter: 'Вертикально-фрезерный центр ОЦ / Сверлильный пост',
    baseSetupMin: 20,
    baseCycleMin: 4.5,
    hourlyRateRub: 3500
  },
  op_weld_assy: {
    opCode: '025',
    title: 'Сварка / Слесарная сборка в кондукторе',
    workcenter: 'Пост сварки MIG/MAG и сборочный стапель',
    baseSetupMin: 10,
    baseCycleMin: 8.0,
    hourlyRateRub: 2400
  },
  op_coat_paint: {
    opCode: '030',
    title: 'Порошковая покраска / Защитное покрытие',
    workcenter: 'Линия полимерно-порошкового окрашивания (RAL / ESD)',
    baseSetupMin: 15,
    baseCycleMin: 5.0,
    hourlyRateRub: 2100
  },
  op_qc_final: {
    opCode: '035',
    title: 'Технический контроль ОТК (Геометрия, Момент затяжки, Коллизии)',
    workcenter: 'Стенд ОТК и метрологии',
    baseSetupMin: 5,
    baseCycleMin: 3.0,
    hourlyRateRub: 2200
  }
};

/**
 * Automatically synthesize a CAPP technological route (Маршрутная карта) for a given part or assembly
 */
function buildPartCAPPRoute(partSpec) {
  const metrology = partSpec.metrology || computeSolidMetrology(partSpec);
  const ops = [];

  // 005: Blank selection
  const blankDim = `${metrology.bbox.lengthMm}×${metrology.bbox.widthMm}×${metrology.bbox.heightMm} мм`;
  ops.push({
    ...CAPP_OPERATION_CATALOG.op_blank,
    description: `Заготовка из материала «${metrology.material.name}», габарит ${blankDim}, расчетная масса ${metrology.massKg} кг.`,
    previewStage: 'blank'
  });

  // 010: Cutting / Laser / Saw
  ops.push({
    ...CAPP_OPERATION_CATALOG.op_laser_cut,
    description: partSpec.kind === 'pipe'
      ? `Отрезка трубы Ø${partSpec.outerDiameterMm || 28} мм в размер L=${metrology.bbox.lengthMm} мм (±0.5 мм), зачистка заусенцев торцов.`
      : `Вырезка внешнего контура детали (${metrology.bbox.lengthMm}×${metrology.bbox.widthMm} мм) по 2D-эскизу/DXF.`,
    previewStage: 'cut'
  });

  // 015: Sheet metal bend if bendAngle or sheet metal
  if (partSpec.bendAngleDeg || partSpec.kind === 'bracket' || partSpec.bends > 0) {
    ops.push({
      ...CAPP_OPERATION_CATALOG.op_cnc_bend,
      description: `Гибка полок кронштейна по линии гиба на угол ${partSpec.bendAngleDeg || 90}° (R=${partSpec.filletMm || 2} мм).`,
      previewStage: 'bend'
    });
  }

  // 020: Drilling / Chamfer / Fillet
  if ((metrology.holeCount && metrology.holeCount > 0) || partSpec.chamferMm > 0 || partSpec.filletMm > 0) {
    const holeText = metrology.holeCount > 0 ? `Сверление ${metrology.holeCount} отв. (${metrology.holesSummary.join(', ')})` : '';
    const edgeText = (partSpec.chamferMm > 0 || partSpec.filletMm > 0)
      ? `Снятие фасок C${partSpec.chamferMm || 0}мм / скруглений R${partSpec.filletMm || 0}мм`
      : '';
    ops.push({
      ...CAPP_OPERATION_CATALOG.op_cnc_mill_drill,
      description: [holeText, edgeText].filter(Boolean).join('. ') + '.',
      previewStage: 'machined'
    });
  }

  // 025: Assembly / Fastening
  ops.push({
    ...CAPP_OPERATION_CATALOG.op_weld_assy,
    description: `Установка в сборочный узел (Шаг ${partSpec.step || 1}), базирование по сопряжениям, затяжка крепежа (${partSpec.torque || '9.8 Н·м'}).`,
    previewStage: 'assembled'
  });

  // 030: Surface Coating
  ops.push({
    ...CAPP_OPERATION_CATALOG.op_coat_paint,
    description: `Покрытие поверхности S=${metrology.surfaceAreaM2} м² (антикоррозионное / порошковое).`,
    previewStage: 'coated'
  });

  // 035: QC Final
  ops.push({
    ...CAPP_OPERATION_CATALOG.op_qc_final,
    description: `Контроль линейных размеров ${blankDim}, проверка отсутствия коллизий и клеймение ОТК.`,
    previewStage: 'qc'
  });

  let totalSetupMin = 0;
  let totalCycleMin = 0;
  let totalCostRub = 0;
  ops.forEach(op => {
    totalSetupMin += op.baseSetupMin;
    totalCycleMin += op.baseCycleMin;
    totalCostRub += ((op.baseSetupMin + op.baseCycleMin) / 60.0) * op.hourlyRateRub;
  });

  const matCostRub = metrology.massKg * 185; // ~185 RUB/kg base metal rate

  return {
    partId: partSpec.id || 'part_1',
    partName: partSpec.name || 'Деталь CAD',
    materialName: metrology.material.name,
    blankDimensionsMm: blankDim,
    massKg: metrology.massKg,
    surfaceAreaM2: metrology.surfaceAreaM2,
    operations: ops,
    summary: {
      operationCount: ops.length,
      totalSetupMin: Number(totalSetupMin.toFixed(1)),
      totalCycleMin: Number(totalCycleMin.toFixed(1)),
      totalTimeMin: Number((totalSetupMin + totalCycleMin).toFixed(1)),
      materialCostRub: Number(matCostRub.toFixed(2)),
      manufacturingCostRub: Number((totalCostRub + matCostRub).toFixed(2))
    }
  };
}

/**
 * Pure Document State container for a DeBuilder CAD/CAPP session
 */
class CADDocument {
  constructor(title = 'Новая 3D-Сборка DeBuilder') {
    this.id = 'doc_' + Date.now();
    this.title = title;
    this.units = 'mm';
    this.sketches = [];       // 2D parametric sketches
    this.features = [];       // Parametric Feature Tree (Extrude, Cut, Revolve, Fillet, Chamfer, Hole, Import)
    this.solids = [];         // Evaluated 3D B-Rep / Solid parts in scene
    this.mates = [];          // 3D Assembly Mates (Coincident, Concentric, Parallel, Distance, Revolute, Slider)
    this.cappRoutes = {};     // Map partId -> CAPP Route Sheet
    this.sectionPlane = { enabled: false, axis: 'x', offsetMm: 0 };
  }

  createSketch(plane = 'XY', name = null) {
    const idx = this.sketches.length + 1;
    const sketch = {
      id: `sketch_${idx}`,
      name: name || `Эскиз ${idx} (${plane})`,
      plane,
      entities: [],
      constraints: [],
      status: 'under_constrained' // 'under_constrained' | 'fully_constrained' | 'over_constrained'
    };
    this.sketches.push(sketch);
    this.features.push({
      id: sketch.id,
      type: 'sketch',
      name: sketch.name,
      plane,
      timestamp: Date.now()
    });
    return sketch;
  }

  addSolidPart(spec) {
    const id = spec.id || `solid_${this.solids.length + 1}`;
    const materialId = spec.materialId || 'steel_st3';
    const metrology = computeSolidMetrology({ ...spec, materialId });
    const pos = spec.positionMm || { x: 0, y: 0, z: 0 };
    const rot = spec.rotationDeg || { x: 0, y: 0, z: 0 };

    const solid = {
      id,
      name: spec.name || `Твердое тело ${this.solids.length + 1}`,
      kind: spec.kind || 'box',
      step: spec.step || 1,
      materialId,
      lengthMm: metrology.bbox.lengthMm,
      widthMm: metrology.bbox.widthMm,
      heightMm: metrology.bbox.heightMm,
      outerDiameterMm: spec.outerDiameterMm || 28,
      wallThicknessMm: spec.wallThicknessMm !== undefined ? spec.wallThicknessMm : 1.2,
      filletMm: spec.filletMm || 0,
      chamferMm: spec.chamferMm || 0,
      holes: Array.isArray(spec.holes) ? spec.holes.slice() : [],
      profile2D: spec.profile2D || null,
      positionMm: { x: Number(pos.x || 0), y: Number(pos.y || 0), z: Number(pos.z || 0) },
      rotationDeg: { x: Number(rot.x || 0), y: Number(rot.y || 0), z: Number(rot.z || 0) },
      metrology
    };

    this.solids.push(solid);
    this.features.push({
      id: `feat_${this.features.length + 1}`,
      type: spec.featureType || `solid.${solid.kind}`,
      targetSolidId: solid.id,
      name: `${solid.name} (${metrology.bbox.lengthMm}×${metrology.bbox.widthMm}×${metrology.bbox.heightMm} мм)`,
      timestamp: Date.now()
    });

    this.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
    return solid;
  }

  getSolidAABB(solid) {
    const cx = solid.positionMm.x;
    const cy = solid.positionMm.y;
    const cz = solid.positionMm.z;
    const hx = (solid.lengthMm || 50) * 0.5;
    const hy = (solid.heightMm || 50) * 0.5;
    const hz = (solid.widthMm || 50) * 0.5;
    return new AABB3(
      new Vec3(cx - hx, cy - hy, cz - hz),
      new Vec3(cx + hx, cy + hy, cz + hz)
    );
  }

  toJSON() {
    return {
      version: '3.0.0',
      format: 'debuilder.cad.bundle',
      id: this.id,
      title: this.title,
      units: this.units,
      sketches: this.sketches,
      features: this.features,
      solids: this.solids,
      mates: this.mates,
      cappRoutes: this.cappRoutes,
      sectionPlane: this.sectionPlane
    };
  }

  exportProjectBundleJSON() {
    return JSON.stringify(this.toJSON(), null, 2);
  }

  importProjectBundleJSON(rawInput) {
    const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid .debuilder.json bundle payload');
    }
    this.id = parsed.id || this.id;
    this.title = parsed.title || this.title;
    this.units = parsed.units || 'mm';
    this.sketches = Array.isArray(parsed.sketches) ? parsed.sketches : [];
    this.features = Array.isArray(parsed.features) ? parsed.features : [];
    this.solids = Array.isArray(parsed.solids) ? parsed.solids : [];
    this.mates = Array.isArray(parsed.mates) ? parsed.mates : [];
    this.cappRoutes = parsed.cappRoutes || {};
    this.sectionPlane = parsed.sectionPlane || { enabled: false, axis: 'x', offsetMm: 0 };
    return this.toJSON();
  }
}

/**
 * Generate Unified Assembly Specification per GOST 2.106-96 (ЕСКД Спецификация)
 * Combines Documentation, Custom B-Rep / Sheet Metal Parts, and Standard Lean Pipe / Fastener Items
 */
function generateGOST2106Specification(doc, leanBomItems = []) {
  const rows = [];
  let pos = 1;

  // Section 1: Документация (Documentation)
  rows.push({
    section: 'Документация',
    pos: '-',
    format: 'А3',
    code: 'ДЕБ.741124.001 СБ',
    name: `${doc.title || 'Сборочная единица DeBuilder'} — Сборочный чертёж`,
    qty: 1,
    note: 'ГОСТ 2.104-2006'
  });
  rows.push({
    section: 'Документация',
    pos: '-',
    format: 'А4',
    code: 'ДЕБ.741124.001 МК',
    name: 'Маршрутная карта техпроцесса (CAPP ЕСТД)',
    qty: 1,
    note: 'ГОСТ 3.1118-82'
  });
  rows.push({
    section: 'Документация',
    pos: '-',
    format: 'ЭД',
    code: 'ДЕБ.741124.001 УП',
    name: 'Управляющая программа ЧПУ (ISO 6983 G-Code)',
    qty: 1,
    note: '.NC / .TAP'
  });

  // Section 2: Детали (Custom CAD / Sheet Metal B-Rep Parts)
  (doc.solids || []).forEach((s, idx) => {
    const met = s.metrology || computeSolidMetrology(s);
    const bendNote = s.bendAngleDeg > 0 ? `, гибка ${s.bendAngleDeg}° (Lразв=${s.unfoldedLengthMm || s.lengthMm}мм)` : '';
    rows.push({
      section: 'Детали',
      pos: pos++,
      format: 'А3',
      code: `ДЕБ.741124.${String(idx + 1).padStart(3, '0')}`,
      name: `${s.name} (${met.bbox.lengthMm}×${met.bbox.widthMm}×${met.bbox.heightMm} мм, ${met.material.name}${bendNote})`,
      qty: 1,
      massKg: met.massKg,
      note: s.fitCode ? `${s.fitCode}, ${s.roughnessRa || 'Ra 3.2'}` : `${met.massKg} кг`
    });
  });

  // Section 3: Стандартные изделия и материалы (Lean Pipe & Fasteners)
  const defaultStandard = leanBomItems.length > 0 ? leanBomItems : [
    { code: 'LP-28-1.2', name: 'Труба стальная с ABS-покрытием Ø28×1.2 мм', qty: 8, note: 'Lean Standard' },
    { code: 'HJ-1', name: 'Соединитель металлический угловой HJ-1 (Чёрный)', qty: 8, note: 'M6×25 в компл.' },
    { code: 'ISO 4762 M6x25', name: 'Болт с цилиндрической головкой М6×25 ГОСТ 11738-84', qty: 16, note: 'Кл. прочн. 8.8' }
  ];
  defaultStandard.forEach(item => {
    rows.push({
      section: 'Стандартные изделия',
      pos: pos++,
      format: 'БЧ',
      code: item.code || 'СТД-01',
      name: item.name,
      qty: item.qty || 1,
      note: item.note || 'ГОСТ / ISO'
    });
  });

  return {
    standard: 'ГОСТ 2.106-96 (Форма 1)',
    docTitle: doc.title,
    totalPositions: rows.length,
    rows
  };
}

module.exports = {
  CAPP_OPERATION_CATALOG,
  buildPartCAPPRoute,
  CADDocument,
  generateGOST2106Specification
};

