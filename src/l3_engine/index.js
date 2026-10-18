/**
 * L3: Unified Command Registry, Undo/Redo, 2D Sketch Constraint Solver (OSNAP), 3D Mates & Clash Engine
 * Strict Layer 3: Imports only from L0, L1, L2. Zero dependencies on L4, L5 or DOM/Three.js.
 */

const { Vec2, Vec3, AABB3, computeSolidMetrology, computeSheetMetalUnfold, resolveISOToleranceFit, intersectSegments2D } = require('../l0_math/index.js');
const { parseDXF, exportDXF, parseSTL, parseOBJ, parseSTEP, generateCNCGCode } = require('../l1_codecs/index.js');
const { CADDocument, buildPartCAPPRoute, generateGOST2106Specification } = require('../l2_document/index.js');


/**
 * 2D OSNAP (Object Snap) Finder: Endpoint, Midpoint, Center, Intersection, Grid
 */
function findOSnapPoint(sketch, cursorPt, snapRadiusMm = 12) {
  const cursor = new Vec2(cursorPt.x, cursorPt.y);
  let bestSnap = null;
  let bestDist = snapRadiusMm;

  const checkCandidate = (pt, snapType, entityId) => {
    const d = cursor.distanceTo(pt);
    if (d <= bestDist) {
      bestDist = d;
      bestSnap = { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)), snapType, distanceMm: Number(d.toFixed(2)), entityId };
    }
  };

  // Origin snap
  checkCandidate(new Vec2(0, 0), 'origin', 'origin');

  const entities = (sketch && sketch.entities) || [];
  const segments = [];

  for (const ent of entities) {
    if (ent.type === 'line' && ent.p1 && ent.p2) {
      const p1 = new Vec2(ent.p1.x, ent.p1.y);
      const p2 = new Vec2(ent.p2.x, ent.p2.y);
      checkCandidate(p1, 'endpoint', ent.id);
      checkCandidate(p2, 'endpoint', ent.id);
      checkCandidate(p1.midpoint(p2), 'midpoint', ent.id);
      segments.push({ p1, p2, id: ent.id });
    } else if (ent.type === 'rect') {
      const x = ent.x || 0, y = ent.y || 0, w = ent.widthMm || 100, h = ent.heightMm || 80;
      const corners = [
        new Vec2(x, y),
        new Vec2(x + w, y),
        new Vec2(x + w, y + h),
        new Vec2(x, y + h)
      ];
      corners.forEach(c => checkCandidate(c, 'endpoint', ent.id));
      checkCandidate(new Vec2(x + w * 0.5, y + h * 0.5), 'center', ent.id);
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4];
        checkCandidate(a.midpoint(b), 'midpoint', ent.id);
        segments.push({ p1: a, p2: b, id: ent.id });
      }
    } else if (ent.type === 'circle') {
      const c = new Vec2(ent.cx || 0, ent.cy || 0);
      const r = ent.radius || (ent.diameterMm ? ent.diameterMm * 0.5 : 10);
      checkCandidate(c, 'center', ent.id);
      checkCandidate(new Vec2(c.x + r, c.y), 'quadrant', ent.id);
      checkCandidate(new Vec2(c.x - r, c.y), 'quadrant', ent.id);
      checkCandidate(new Vec2(c.x, c.y + r), 'quadrant', ent.id);
      checkCandidate(new Vec2(c.x, c.y - r), 'quadrant', ent.id);
    }
  }

  // Segment-Segment intersections
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const inter = intersectSegments2D(segments[i].p1, segments[i].p2, segments[j].p1, segments[j].p2);
      if (inter) {
        checkCandidate(inter, 'intersection', `${segments[i].id}+${segments[j].id}`);
      }
    }
  }

  if (bestSnap) return bestSnap;

  // Grid fallback (5mm step)
  const gx = Math.round(cursor.x / 5) * 5;
  const gy = Math.round(cursor.y / 5) * 5;
  return { x: gx, y: gy, snapType: 'grid', distanceMm: Number(cursor.distanceTo(new Vec2(gx, gy)).toFixed(2)), entityId: null };
}

/**
 * 2D Parametric Constraint Solver (Horizontal, Vertical, Parallel, Perpendicular, Equal, Distance, Radius, Coincident)
 */
function solveSketchConstraints(sketch) {
  if (!sketch) return { solved: false, status: 'empty', dof: 0 };
  const entities = sketch.entities || [];
  const constraints = sketch.constraints || [];
  let conflict = false;

  for (const c of constraints) {
    const target = entities.find(e => e.id === c.entityId) || entities[0];
    if (!target) continue;

    if (c.type === 'horizontal' && target.type === 'line') {
      target.p2.y = target.p1.y;
    } else if (c.type === 'vertical' && target.type === 'line') {
      target.p2.x = target.p1.x;
    } else if (c.type === 'length' && target.type === 'line' && c.valueMm > 0) {
      const v = new Vec2(target.p2.x - target.p1.x, target.p2.y - target.p1.y);
      const dir = v.length() > 1e-6 ? v.normalize() : new Vec2(1, 0);
      target.p2.x = Number((target.p1.x + dir.x * c.valueMm).toFixed(3));
      target.p2.y = Number((target.p1.y + dir.y * c.valueMm).toFixed(3));
    } else if (c.type === 'dimensions' && target.type === 'rect') {
      if (c.widthMm !== undefined && c.widthMm <= 0) conflict = true;
      if (c.widthMm > 0) target.widthMm = Number(c.widthMm);
      if (c.heightMm > 0) target.heightMm = Number(c.heightMm);
    } else if (c.type === 'diameter' && target.type === 'circle' && c.diameterMm > 0) {
      target.diameterMm = Number(c.diameterMm);
      target.radius = Number(c.diameterMm) * 0.5;
    } else if (c.type === 'coincident' && target.p1 && c.targetPt) {
      target.p1.x = c.targetPt.x;
      target.p1.y = c.targetPt.y;
    } else if (c.type === 'conflict_test') {
      conflict = true;
    }
  }

  const dof = Math.max(0, entities.length * 2 - constraints.length);
  sketch.status = conflict ? 'over_constrained' : (dof === 0 && entities.length > 0 ? 'fully_constrained' : 'under_constrained');
  return {
    solved: !conflict,
    status: sketch.status,
    dof,
    colorToken: conflict ? '#F6465D' : (sketch.status === 'fully_constrained' ? '#0ECB81' : '#F7A600')
  };
}

/**
 * 3D Assembly Mates & Kinematics Solver + Collision (Clash) Detection
 */
function solveAssemblyMatesAndCollisions(doc) {
  const solids = doc.solids || [];
  const mates = doc.mates || [];

  // Apply mates sequentially (partB relative to anchor partA)
  for (const mate of mates) {
    const partA = solids.find(s => s.id === mate.partAId);
    const partB = solids.find(s => s.id === mate.partBId);
    if (!partA || !partB) continue;

    if (mate.type === 'coincident') {
      // Align mating face of B flush on top/+X/+Z of A
      const axis = mate.axis || 'y';
      const offset = ((partA.heightMm || 20) + (partB.heightMm || 20)) * 0.5;
      if (axis === 'y') {
        partB.positionMm.x = partA.positionMm.x + (mate.offsetX || 0);
        partB.positionMm.y = partA.positionMm.y + offset;
        partB.positionMm.z = partA.positionMm.z + (mate.offsetZ || 0);
      } else if (axis === 'x') {
        partB.positionMm.x = partA.positionMm.x + ((partA.lengthMm || 20) + (partB.lengthMm || 20)) * 0.5;
      }
    } else if (mate.type === 'concentric') {
      // Align coaxial axes (X and Z centers match)
      partB.positionMm.x = partA.positionMm.x;
      partB.positionMm.z = partA.positionMm.z;
      if (mate.offsetY !== undefined) {
        partB.positionMm.y = partA.positionMm.y + Number(mate.offsetY);
      }
    } else if (mate.type === 'distance') {
      const dist = Number(mate.distanceMm || 50);
      const axis = mate.axis || 'z';
      partB.positionMm[axis] = partA.positionMm[axis] + dist;
    } else if (mate.type === 'parallel') {
      partB.rotationDeg = { ...partA.rotationDeg };
    } else if (mate.type === 'revolute') {
      const angle = Number(mate.angleDeg || 0);
      partB.rotationDeg.y = angle;
    } else if (mate.type === 'slider') {
      const stroke = Math.max(mate.minMm ?? -500, Math.min(mate.maxMm ?? 500, Number(mate.positionMm || 0)));
      const axis = mate.axis || 'x';
      partB.positionMm[axis] = partA.positionMm[axis] + stroke;
    }
  }

  // Clash / Interference Detection across all pairs of solids
  const collisions = [];
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const sA = solids[i];
      const sB = solids[j];
      const boxA = doc.getSolidAABB(sA);
      const boxB = doc.getSolidAABB(sB);
      // Ignore flush-touching surfaces by using 0.5mm tolerance
      if (boxA.intersects(boxB, 0.5)) {
        const overlap = boxA.intersectionBox(boxB);
        const sz = overlap ? overlap.size() : new Vec3(0, 0, 0);
        const overlapVolMm3 = sz.x * sz.y * sz.z;
        if (overlapVolMm3 > 1.0) {
          collisions.push({
            id: `clash_${sA.id}_${sB.id}`,
            partAId: sA.id,
            partAName: sA.name,
            partBId: sB.id,
            partBName: sB.name,
            overlapVolumeMm3: Number(overlapVolMm3.toFixed(1)),
            overlapCenterMm: overlap ? overlap.center() : new Vec3(0, 0, 0),
            severityColor: '#F6465D'
          });
        }
      }
    }
  }

  return {
    matesApplied: mates.length,
    collisionCount: collisions.length,
    hasCollisions: collisions.length > 0,
    collisions
  };
}

/**
 * Storytold "Everything is a Command" Engine & Session Manager
 */
class CommandSession {
  constructor(title = 'DeBuilder CAD/CAPP Session') {
    this.doc = new CADDocument(title);
    this.undoStack = [];
    this.redoStack = [];
    this.commandLog = [];
    this.registry = this._buildRegistry();
  }

  _snapshot(reason) {
    this.undoStack.push({
      reason,
      stateJSON: JSON.stringify(this.doc.toJSON())
    });
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.undoStack.length === 0) return { ok: false, message: 'История отмен пуста' };
    const snap = this.undoStack.pop();
    this.redoStack.push({
      reason: snap.reason,
      stateJSON: JSON.stringify(this.doc.toJSON())
    });
    this._restoreJSON(JSON.parse(snap.stateJSON));
    return { ok: true, restoredReason: snap.reason };
  }

  redo() {
    if (this.redoStack.length === 0) return { ok: false, message: 'Нет команд для повтора' };
    const snap = this.redoStack.pop();
    this.undoStack.push({
      reason: snap.reason,
      stateJSON: JSON.stringify(this.doc.toJSON())
    });
    this._restoreJSON(JSON.parse(snap.stateJSON));
    return { ok: true, redoneReason: snap.reason };
  }

  _restoreJSON(data) {
    Object.assign(this.doc, data);
  }

  listCommands() {
    return Object.keys(this.registry).map(id => ({
      id,
      label: this.registry[id].label,
      category: this.registry[id].category
    }));
  }

  execute(commandId, params = {}) {
    const cmd = this.registry[commandId];
    if (!cmd) {
      throw new Error(`Unknown command ID: ${commandId}`);
    }
    if (cmd.mutates !== false) {
      this._snapshot(commandId);
    }
    const result = cmd.handler(params);
    this.commandLog.push({
      commandId,
      params,
      timestamp: Date.now()
    });
    return result;
  }

  /**
   * Natural language AI Technologist & Constructor parser -> executes commands automatically
   */
  executeNaturalLanguagePrompt(promptText) {
    const text = String(promptText || '').trim();
    const lower = text.toLowerCase();
    const executed = [];

    // Pattern: Dimensions LxWxH (e.g., 120x80x6 or 120×80×10)
    const dimMatch = text.match(/(\d+(?:\.\d+)?)\s*[xх×*]\s*(\d+(?:\.\d+)?)(?:\s*[xх×*]\s*(\d+(?:\.\d+)?))?/i);
    const lengthMm = dimMatch ? parseFloat(dimMatch[1]) : 120;
    const widthMm = dimMatch ? parseFloat(dimMatch[2]) : 80;
    const heightMm = dimMatch && dimMatch[3] ? parseFloat(dimMatch[3]) : 8;

    // Pattern: Holes (e.g., "4 отверстиями М8" or "отверстие Ø10")
    const holeCountMatch = text.match(/(\d+)\s*отверст/i);
    const holeDiaMatch = text.match(/[мmød]\s*(\d+(?:\.\d+)?)/i);
    const holeCount = holeCountMatch ? parseInt(holeCountMatch[1], 10) : (lower.includes('отверст') || lower.includes('hole') ? 2 : 0);
    const holeDia = holeDiaMatch ? parseFloat(holeDiaMatch[1]) : 8;

    // Material detection
    let materialId = 'steel_st3';
    if (lower.includes('алюм') || lower.includes('ад31') || lower.includes('alu')) materialId = 'alu_ad31';
    else if (lower.includes('нерж') || lower.includes('aisi') || lower.includes('304')) materialId = 'steel_aisi304';
    else if (lower.includes('дсп') || lower.includes('дерев')) materialId = 'wood_dsp';
    else if (lower.includes('abs') || lower.includes('пласт')) materialId = 'plastic_abs';

    // Create sketch + extrude solid
    const sketch = this.execute('sketch.create', { plane: 'XY', name: 'Эскиз ИИ-Конструктора' });
    executed.push('sketch.create');
    this.execute('sketch.add_rect', { sketchId: sketch.id, x: 0, y: 0, widthMm: lengthMm, heightMm: widthMm });
    executed.push('sketch.add_rect');

    const solid = this.execute('solid.extrude', {
      sketchId: sketch.id,
      name: lower.includes('кронштейн') ? 'Кронштейн силовой CAD' : (lower.includes('фланец') ? 'Фланец стальной CAD' : 'Пластина базовая CAD'),
      lengthMm,
      widthMm,
      depthMm: heightMm,
      materialId,
      bendAngleDeg: lower.includes('гибк') || lower.includes('кронштейн') ? 90 : 0
    });
    executed.push('solid.extrude');

    // Add holes if requested
    for (let i = 0; i < holeCount; i++) {
      this.execute('solid.hole', {
        solidId: solid.id,
        diameterMm: holeDia,
        depthMm: heightMm
      });
      executed.push('solid.hole');
    }

    // Chamfer / Fillet if mentioned
    if (lower.includes('фаск') || lower.includes('chamfer')) {
      this.execute('solid.chamfer', { solidId: solid.id, chamferMm: 2 });
      executed.push('solid.chamfer');
    }
    if (lower.includes('скругл') || lower.includes('fillet') || lower.includes('радиус')) {
      this.execute('solid.fillet', { solidId: solid.id, filletMm: 4 });
      executed.push('solid.fillet');
    }

    // Generate CAPP route
    const route = this.execute('capp.generate_route', { solidId: solid.id });
    executed.push('capp.generate_route');

    return {
      prompt: text,
      executedCommands: executed,
      solid,
      cappRoute: route
    };
  }

  _buildRegistry() {
    return {
      'sketch.create': {
        category: 'sketch',
        label: 'Создать 2D-Эскиз на плоскости',
        handler: ({ plane = 'XY', name = null }) => this.doc.createSketch(plane, name)
      },
      'sketch.add_line': {
        category: 'sketch',
        label: 'Добавить отрезок в эскиз',
        handler: ({ sketchId, x1 = 0, y1 = 0, x2 = 100, y2 = 0 }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.createSketch('XY');
          const ent = { id: `line_${sk.entities.length + 1}`, type: 'line', p1: new Vec2(x1, y1), p2: new Vec2(x2, y2) };
          sk.entities.push(ent);
          return ent;
        }
      },
      'sketch.add_rect': {
        category: 'sketch',
        label: 'Добавить прямоугольник в эскиз',
        handler: ({ sketchId, x = 0, y = 0, widthMm = 100, heightMm = 80 }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.createSketch('XY');
          const ent = { id: `rect_${sk.entities.length + 1}`, type: 'rect', x: Number(x), y: Number(y), widthMm: Number(widthMm), heightMm: Number(heightMm) };
          sk.entities.push(ent);
          return ent;
        }
      },
      'sketch.add_circle': {
        category: 'sketch',
        label: 'Добавить окружность в эскиз',
        handler: ({ sketchId, cx = 0, cy = 0, diameterMm = 20 }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.createSketch('XY');
          const ent = { id: `circle_${sk.entities.length + 1}`, type: 'circle', cx: Number(cx), cy: Number(cy), diameterMm: Number(diameterMm), radius: Number(diameterMm) * 0.5 };
          sk.entities.push(ent);
          return ent;
        }
      },
      'sketch.osnap': {
        category: 'sketch',
        label: 'Найти точную объектную привязку OSNAP',
        mutates: false,
        handler: ({ sketchId, x = 0, y = 0, radiusMm = 12 }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.sketches[0];
          return findOSnapPoint(sk, { x, y }, radiusMm);
        }
      },
      'sketch.constrain': {
        category: 'sketch',
        label: 'Наложить параметрическое ограничение на эскиз',
        handler: ({ sketchId, type, entityId, valueMm, widthMm, heightMm, diameterMm, targetPt }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.sketches[0];
          if (!sk) throw new Error('Sketch not found');
          sk.constraints.push({ id: `cst_${sk.constraints.length + 1}`, type, entityId, valueMm, widthMm, heightMm, diameterMm, targetPt });
          return solveSketchConstraints(sk);
        }
      },
      'solid.extrude': {
        category: 'solid',
        label: 'Вытянуть 3D-бобышку (Extrude)',
        handler: (params) => {
          const sk = this.doc.sketches.find(s => s.id === params.sketchId) || this.doc.sketches[this.doc.sketches.length - 1];
          let L = Number(params.lengthMm || 120);
          let W = Number(params.widthMm || 80);
          const H = Number(params.depthMm || params.heightMm || 15);
          const holes = [];

          if (sk && sk.entities.length > 0) {
            const rect = sk.entities.find(e => e.type === 'rect');
            if (rect && !params.lengthMm) {
              L = rect.widthMm;
              W = rect.heightMm;
            }
            sk.entities.filter(e => e.type === 'circle').forEach(c => {
              holes.push({ x: c.cx, y: c.cy, diameterMm: c.diameterMm, depthMm: H });
            });
          }

          return this.doc.addSolidPart({
            name: params.name || 'Вытянутая 3D-деталь (Extrude)',
            kind: 'extrude_rect',
            featureType: 'solid.extrude',
            lengthMm: L,
            widthMm: W,
            heightMm: H,
            holes,
            materialId: params.materialId || 'steel_st3',
            bendAngleDeg: params.bendAngleDeg || 0,
            positionMm: params.positionMm || { x: 0, y: H * 0.5, z: 0 },
            step: params.step || 1
          });
        }
      },
      'solid.cut': {
        category: 'solid',
        label: 'Вырезать объём из тела (Extrude Cut)',
        handler: ({ solidId, diameterMm = 12, depthMm = null }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Target solid not found for Cut');
          const d = Number(diameterMm);
          const dep = Number(depthMm || solid.heightMm);
          solid.holes.push({ diameterMm: d, depthMm: dep });
          solid.metrology = computeSolidMetrology(solid);
          this.doc.features.push({
            id: `feat_${this.doc.features.length + 1}`,
            type: 'solid.cut',
            targetSolidId: solid.id,
            name: `Вырез Ø${d}×${dep} мм`,
            timestamp: Date.now()
          });
          this.doc.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
          return solid;
        }
      },
      'solid.revolve': {
        category: 'solid',
        label: 'Тело вращения (Revolve 360°)',
        handler: ({ name = 'Втулка / Фланец (Revolve)', outerRadiusMm = 40, innerRadiusMm = 15, heightMm = 50, angleDeg = 360, materialId = 'steel_st3', positionMm, step = 1 }) => {
          return this.doc.addSolidPart({
            name,
            kind: 'revolve',
            featureType: 'solid.revolve',
            outerRadiusMm: Number(outerRadiusMm),
            innerRadiusMm: Number(innerRadiusMm),
            heightMm: Number(heightMm),
            angleDeg: Number(angleDeg),
            materialId,
            positionMm: positionMm || { x: 0, y: Number(heightMm) * 0.5, z: 0 },
            step
          });
        }
      },
      'solid.hole': {
        category: 'solid',
        label: 'Отверстие по ГОСТ/ISO (Hole Wizard)',
        handler: ({ solidId, diameterMm = 8, depthMm = null, x = 0, y = 0 }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Target solid not found for Hole');
          const dep = Number(depthMm || solid.heightMm);
          solid.holes.push({ diameterMm: Number(diameterMm), depthMm: dep, x, y });
          solid.metrology = computeSolidMetrology(solid);
          this.doc.features.push({
            id: `feat_${this.doc.features.length + 1}`,
            type: 'solid.hole',
            targetSolidId: solid.id,
            name: `Отверстие Ø${diameterMm} мм`,
            timestamp: Date.now()
          });
          this.doc.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
          return solid;
        }
      },
      'solid.fillet': {
        category: 'solid',
        label: 'Скругление ребра (Fillet R)',
        handler: ({ solidId, filletMm = 5 }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Target solid not found for Fillet');
          solid.filletMm = Number(filletMm);
          solid.metrology = computeSolidMetrology(solid);
          this.doc.features.push({
            id: `feat_${this.doc.features.length + 1}`,
            type: 'solid.fillet',
            targetSolidId: solid.id,
            name: `Скругление R${filletMm} мм`,
            timestamp: Date.now()
          });
          this.doc.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
          return solid;
        }
      },
      'solid.chamfer': {
        category: 'solid',
        label: 'Фаска ребра (Chamfer C)',
        handler: ({ solidId, chamferMm = 2 }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Target solid not found for Chamfer');
          solid.chamferMm = Number(chamferMm);
          solid.metrology = computeSolidMetrology(solid);
          this.doc.features.push({
            id: `feat_${this.doc.features.length + 1}`,
            type: 'solid.chamfer',
            targetSolidId: solid.id,
            name: `Фаска C${chamferMm}×45°`,
            timestamp: Date.now()
          });
          this.doc.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
          return solid;
        }
      },
      'cad.import_dxf_to_3d': {
        category: 'codec',
        label: 'Импорт 2D-чертежа DXF и поднятие 3D-модели (2D -> 3D)',
        handler: ({ dxfText, thicknessMm = 10, name = 'Деталь по чертежу DXF', materialId = 'steel_st3' }) => {
          const parsed = parseDXF(dxfText);
          const sk = this.doc.createSketch('XY', `${name} (Контур DXF)`);
          sk.entities = parsed.entities;
          const solid = this.doc.addSolidPart({
            name,
            kind: 'extrude_rect',
            featureType: 'cad.dxf_to_3d',
            lengthMm: parsed.bounds2D.widthMm || 120,
            widthMm: parsed.bounds2D.heightMm || 80,
            heightMm: Number(thicknessMm),
            holes: parsed.holes,
            materialId
          });
          return { parsed, sketch: sk, solid };
        }
      },
      'cad.export_dxf': {
        category: 'codec',
        label: 'Экспорт развёртки / чертежа в DXF',
        mutates: false,
        handler: ({ solidId }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[0];
          const entities = solid
            ? [{ type: 'rect', x: 0, y: 0, widthMm: solid.lengthMm, heightMm: solid.widthMm }]
            : [];
          const holes = solid ? solid.holes : [];
          return exportDXF(entities, holes);
        }
      },
      'cad.import_step': {
        category: 'codec',
        label: 'Импорт 3D-модели STEP (ISO 10303-21)',
        handler: ({ stepText, materialId = 'steel_st3', name }) => {
          const parsed = parseSTEP(stepText, materialId);
          const prodName = name || (parsed.products[0] && parsed.products[0].name) || 'Импорт STEP';
          const solid = this.doc.addSolidPart({
            name: prodName,
            kind: 'box',
            featureType: 'cad.import_step',
            lengthMm: parsed.metrology.bbox.lengthMm,
            widthMm: parsed.metrology.bbox.widthMm,
            heightMm: parsed.metrology.bbox.heightMm,
            holes: parsed.recognizedHoles,
            materialId
          });
          return { parsed, solid };
        }
      },
      'cad.import_stl': {
        category: 'codec',
        label: 'Импорт 3D-сетки STL',
        handler: ({ stlText, materialId = 'steel_st3', name = 'Импорт STL' }) => {
          const parsed = parseSTL(stlText, materialId);
          const solid = this.doc.addSolidPart({
            name,
            kind: 'mesh',
            featureType: 'cad.import_stl',
            triangles: parsed.triangles,
            lengthMm: parsed.metrology.bbox.lengthMm,
            widthMm: parsed.metrology.bbox.widthMm,
            heightMm: parsed.metrology.bbox.heightMm,
            materialId
          });
          return { parsed, solid };
        }
      },
      'cad.import_obj': {
        category: 'codec',
        label: 'Импорт 3D-модели OBJ',
        handler: ({ objText, materialId = 'steel_st3', name = 'Импорт OBJ' }) => {
          const parsed = parseOBJ(objText, materialId);
          const solid = this.doc.addSolidPart({
            name,
            kind: 'mesh',
            featureType: 'cad.import_obj',
            triangles: parsed.triangles,
            lengthMm: parsed.metrology.bbox.lengthMm,
            widthMm: parsed.metrology.bbox.widthMm,
            heightMm: parsed.metrology.bbox.heightMm,
            materialId
          });
          return { parsed, solid };
        }
      },
      'cad.section_plane': {
        category: 'viewport',
        label: 'Управление плоскостью 3D-сечения (Section View)',
        handler: ({ enabled = true, axis = 'x', offsetMm = 0 }) => {
          this.doc.sectionPlane = { enabled: !!enabled, axis, offsetMm: Number(offsetMm) };
          return this.doc.sectionPlane;
        }
      },
      'mate.add': {
        category: 'assembly',
        label: 'Добавить инженерное сопряжение (Mate)',
        handler: ({ type = 'coincident', partAId, partBId, axis = 'y', distanceMm = 0, angleDeg = 0, positionMm = 0 }) => {
          const mate = {
            id: `mate_${this.doc.mates.length + 1}`,
            type,
            partAId,
            partBId,
            axis,
            distanceMm,
            angleDeg,
            positionMm
          };
          this.doc.mates.push(mate);
          const kinematics = solveAssemblyMatesAndCollisions(this.doc);
          return { mate, kinematics };
        }
      },
      'mate.solve_kinematics': {
        category: 'assembly',
        label: 'Пересчитать кинематику сборки и проверить коллизии (Clash Detection)',
        mutates: false,
        handler: () => solveAssemblyMatesAndCollisions(this.doc)
      },
      'capp.generate_route': {
        category: 'capp',
        label: 'Сформировать маршрутную карту техпроцесса (CAPP)',
        handler: ({ solidId }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Solid not found for CAPP route generation');
          const route = buildPartCAPPRoute(solid);
          this.doc.cappRoutes[solid.id] = route;
          return route;
        }
      },
      'capp.preview_stage': {
        category: 'capp',
        label: '3D-Превью технологического перехода (Blank / Cut / Bend / Machined / Coated / QC)',
        mutates: false,
        handler: ({ solidId, opCode = '010', stage = 'cut' }) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Solid not found for CAPP stage preview');
          const L = solid.lengthMm;
          const W = solid.widthMm;
          const H = solid.heightMm;
          const stageMap = {
            '005': { stage: 'blank', dimsMm: { lengthMm: L + 10, widthMm: W + 10, heightMm: H }, showHoles: false, showChamfer: false, isBent: false, finishHex: '#64748B', label: '005 Заготовка (Плита с припуском +5 мм)' },
            '010': { stage: 'cut', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: false, showChamfer: false, isBent: false, finishHex: '#94A3B8', label: '010 Лазерная резка (Чистый габарит по контуру)' },
            '015': { stage: 'bend', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: false, showChamfer: false, isBent: true, bendAngleDeg: solid.bendAngleDeg || 90, finishHex: '#94A3B8', label: '015 Гибка ЧПУ (Формовка полки 90°)' },
            '020': { stage: 'machined', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: true, showChamfer: true, isBent: true, finishHex: '#CBD5E1', label: `020 Мехобработка ЧПУ (${(solid.holes || []).length} отв. + фаски)` },
            '025': { stage: 'assembled', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: true, showChamfer: true, isBent: true, finishHex: '#CBD5E1', label: '025 Сборка в кондукторе (Базирование по Mates)' },
            '030': { stage: 'coated', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: true, showChamfer: true, isBent: true, finishHex: '#F7A600', label: '030 Порошковая покраска (Защитный слой RAL/ESD)' },
            '035': { stage: 'qc', dimsMm: { lengthMm: L, widthMm: W, heightMm: H }, showHoles: true, showChamfer: true, isBent: true, finishHex: '#0ECB81', label: '035 Контроль ОТК (Геометрия принята ✓)' }
          };
          return stageMap[opCode] || stageMap['020'];
        }
      },
      'sketch.add_slot': {
        category: 'sketch',
        label: 'Добавить продолговатый паз (Slot) в эскиз',
        handler: ({ sketchId, x1 = -20, y1 = 0, x2 = 20, y2 = 0, widthMm = 10 }) => {
          const sk = this.doc.sketches.find(s => s.id === sketchId) || this.doc.createSketch('XY');
          const ent = { id: `slot_${sk.entities.length + 1}`, type: 'slot', p1: new Vec2(x1, y1), p2: new Vec2(x2, y2), widthMm: Number(widthMm) };
          sk.entities.push(ent);
          return ent;
        }
      },
      'drawing.generate_eskd': {
        category: 'drawing',
        label: 'Сформировать 2D-Чертёж по ГОСТ 2.104 ЕСКД (3 проекции + Изометрия + Штамп)',
        mutates: false,
        handler: ({ solidId, docCode = 'АБВГ.741124.001 СБ', scale = '1:1', author = 'Конструктор ЧПУ' } = {}) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1] || {
            id: 'default_eskd',
            name: 'Кронштейн силовой Compute Shelf',
            lengthMm: 140,
            widthMm: 90,
            heightMm: 12,
            materialId: 'steel_st3',
            holes: [{ diameterMm: 10, x: -45, y: -25 }, { diameterMm: 10, x: 45, y: -25 }, { diameterMm: 10, x: -45, y: 25 }, { diameterMm: 10, x: 45, y: 25 }],
            chamferMm: 2,
            filletMm: 4
          };
          const met = solid.metrology || computeSolidMetrology(solid);
          return {
            standard: 'ГОСТ 2.104-2006 (Форма 1)',
            format: 'A3 (420×297 мм)',
            docCode,
            partName: solid.name,
            materialName: met.material.name,
            massKg: met.massKg,
            scale,
            author,
            views: [
              { id: 'front', title: 'Главный вид (Спереди X–Y)', widthMm: met.bbox.lengthMm, heightMm: met.bbox.heightMm },
              { id: 'top', title: 'Вид сверху (План X–Z)', widthMm: met.bbox.lengthMm, heightMm: met.bbox.widthMm },
              { id: 'left', title: 'Вид слева (Профиль Z–Y)', widthMm: met.bbox.widthMm, heightMm: met.bbox.heightMm },
              { id: 'iso', title: 'Изометрия (Аксонометрия 30°)', widthMm: met.bbox.lengthMm, heightMm: met.bbox.widthMm }
            ],
            dimensions: [
              { type: 'linear_h', label: `${met.bbox.lengthMm}`, targetView: 'top' },
              { type: 'linear_v', label: `${met.bbox.widthMm}`, targetView: 'top' },
              { type: 'thickness', label: `s${met.bbox.heightMm}`, targetView: 'front' },
              ...(met.holeCount > 0 ? [{ type: 'diameter', label: `⌀${solid.holes[0].diameterMm} (${met.holeCount} отв.)`, targetView: 'top' }] : []),
              ...(solid.chamferMm > 0 ? [{ type: 'chamfer', label: `${solid.chamferMm}×45°`, targetView: 'front' }] : []),
              ...(solid.filletMm > 0 ? [{ type: 'fillet', label: `R${solid.filletMm}`, targetView: 'top' }] : [])
            ]
          };
        }
      },
      'solid.sheet_metal_bend': {
        category: 'solid',
        label: 'Листовая гибка ЧПУ с расчётом развёртки по K-фактору (Sheet Metal Bend & Unfold)',
        handler: ({ solidId, profileType = 'L', flangeLengthMm = 45, bendAngleDeg = 90, innerRadiusMm = 3, kFactor = 0.44 } = {}) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Solid not found for sheet metal bend');
          const unfold = computeSheetMetalUnfold({
            lengthMm: solid.lengthMm,
            widthMm: solid.widthMm,
            heightMm: solid.heightMm,
            profileType,
            flangeLengthMm,
            bendAngleDeg,
            innerRadiusMm,
            kFactor
          });
          solid.profileType = unfold.profileType;
          solid.flangeLengthMm = unfold.flangeLengthMm;
          solid.bendAngleDeg = unfold.bendAngleDeg;
          solid.innerRadiusMm = unfold.innerRadiusMm;
          solid.kFactor = unfold.kFactor;
          solid.unfoldedLengthMm = unfold.unfoldedLengthMm;
          solid.bendLinesMm = unfold.bendLinesMm;
          solid.sheetMetalUnfold = unfold;
          this.doc.features.push({
            id: `feat_${this.doc.features.length + 1}`,
            type: 'solid.sheet_metal_bend',
            targetSolidId: solid.id,
            name: `Гибка листа ${unfold.profileType}-профиль (${unfold.bendAngleDeg}°, R=${unfold.innerRadiusMm}мм, K=${unfold.kFactor}, Lразв=${unfold.unfoldedLengthMm}мм)`,
            timestamp: Date.now()
          });
          this.doc.cappRoutes[solid.id] = buildPartCAPPRoute(solid);
          return { solid, unfold };
        }
      },
      'cad.tolerance_assign': {
        category: 'drawing',
        label: 'Назначить посадку ISO 286 / ГОСТ 25347, шероховатость Ra и допуск формы GD&T',
        handler: ({ solidId, fitCode = 'H7/g6', roughnessRa = 'Ra 3.2', gdtSpec = '⊥ 0.05 A' } = {}) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1];
          if (!solid) throw new Error('Solid not found for tolerance assignment');
          const nomDia = (solid.holes && solid.holes[0] && solid.holes[0].diameterMm) || 10;
          const tol = resolveISOToleranceFit(nomDia, fitCode, roughnessRa, gdtSpec);
          solid.fitCode = tol.fitCode;
          solid.roughnessRa = tol.roughnessRa;
          solid.gdtSpec = tol.gdtSpec;
          solid.toleranceSpec = tol;
          return tol;
        }
      },
      'cam.generate_gcode': {
        category: 'cam',
        label: 'Сгенерировать управляющую программу ЧПУ G-Code (ISO 6983) и траекторию инструмента',
        mutates: false,
        handler: ({ solidId, machineType = 'mill_fanuc', feedRateMmMin = 650, spindleRpm = 4500 } = {}) => {
          const solid = this.doc.solids.find(s => s.id === solidId) || this.doc.solids[this.doc.solids.length - 1] || {
            name: 'Кронштейн ЧПУ',
            lengthMm: 140,
            widthMm: 90,
            heightMm: 12,
            holes: [{ diameterMm: 10, x: -35, y: 0 }, { diameterMm: 10, x: 35, y: 0 }]
          };
          return generateCNCGCode(solid, { machineType, feedRateMmMin, spindleRpm });
        }
      },
      'doc.save_bundle': {
        category: 'document',
        label: 'Экспортировать проект в контейнер .debuilder.json',
        mutates: false,
        handler: () => ({
          filename: `${(this.doc.title || 'debuilder_project').replace(/\s+/g, '_').toLowerCase()}.debuilder.json`,
          bundleJSON: this.doc.exportProjectBundleJSON()
        })
      },
      'doc.load_bundle': {
        category: 'document',
        label: 'Загрузить проект из контейнера .debuilder.json',
        handler: ({ bundleJSON }) => this.doc.importProjectBundleJSON(bundleJSON)
      },
      'doc.specification_gost': {
        category: 'document',
        label: 'Сформировать сводную спецификацию по ГОСТ 2.106-96',
        mutates: false,
        handler: ({ leanBomItems = [] } = {}) => generateGOST2106Specification(this.doc, leanBomItems)
      },
      'ai.prompt': {
        category: 'ai',
        label: 'Выполнить текстовое ТЗ ИИ-Технолога / Конструктора',
        handler: ({ prompt }) => this.executeNaturalLanguagePrompt(prompt)
      }
    };
  }
}

module.exports = {
  findOSnapPoint,
  solveSketchConstraints,
  solveAssemblyMatesAndCollisions,
  CommandSession
};

