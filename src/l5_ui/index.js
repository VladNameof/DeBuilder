/**
 * L5: Thin UI & AI Control Surface (DeBuilder Bybit Palette Tokens, Contextual HUD, Dual-Mode MCP Bridge)
 * Strict Layer 5: Top-most layer. Imports from L0, L1, L2, L3, L4.
 */

const { MATERIALS_DB } = require('../l0_math/index.js');
const { CommandSession } = require('../l3_engine/index.js');
const { evaluateSceneCPUOracle, buildBRepRenderDescriptor, buildCSGPerforatedSolidContour, generateESKDDrawingSVG, generateGOST2106SpecificationSVG } = require('../l4_render/index.js');

/**
 * 100% Preserved DeBuilder Brand Design System Tokens (Bybit Dark + Safety Gold + Neon Green)
 */
const DEBUILDER_PALETTE = {
  black: '#0B0E14',
  surface: '#12161F',
  card: '#181C26',
  border: '#262C3A',
  borderLight: '#323B4E',
  gold: '#F7A600',
  goldHover: '#FFB82E',
  green: '#0ECB81',
  red: '#F6465D',
  gray: '#848E9C',
  lightGray: '#ADB5BD',
  glassPanelBg: 'rgba(18, 22, 31, 0.88)'
};

/**
 * Contextual HUD (Shapr3D / Plasticity style cursor controls) descriptor
 */
function buildContextualHUDActions(selectionContext) {
  if (!selectionContext) {
    return [
      { id: 'sketch.create', icon: '✏️', label: 'Новый 2D-Эскиз', color: DEBUILDER_PALETTE.gold },
      { id: 'cad.import_dxf_to_3d', icon: '📐', label: '2D Чертеж → 3D', color: DEBUILDER_PALETTE.gold },
      { id: 'drawing.generate_eskd', icon: '📏', label: 'Чертёж ЕСКД', color: DEBUILDER_PALETTE.gold },
      { id: 'ai.prompt', icon: '🤖', label: 'ИИ-Конструктор (Ctrl+K)', color: DEBUILDER_PALETTE.green }
    ];
  }

  if (selectionContext.type === 'sketch_profile') {
    return [
      { id: 'solid.extrude', icon: '⬆️', label: 'Вытянуть (Extrude)', paramLabel: 'Глубина (мм)', defaultVal: 15, color: DEBUILDER_PALETTE.gold },
      { id: 'solid.revolve', icon: '🔄', label: 'Вращать (Revolve)', paramLabel: 'Угол (°)', defaultVal: 360, color: DEBUILDER_PALETTE.gold },
      { id: 'sketch.constrain', icon: '🔒', label: 'Зафиксировать размеры', color: DEBUILDER_PALETTE.green }
    ];
  }

  if (selectionContext.type === 'solid_face' || selectionContext.type === 'solid_edge' || selectionContext.type === 'solid') {
    return [
      { id: 'solid.extrude', icon: '⬆️', label: 'Бобышка / Вытянуть', paramLabel: 'H (мм)', defaultVal: 10, color: DEBUILDER_PALETTE.gold },
      { id: 'solid.hole', icon: '⭕', label: 'Отверстие ГОСТ', paramLabel: 'Ø (мм)', defaultVal: 8, color: DEBUILDER_PALETTE.gold },
      { id: 'solid.fillet', icon: '╭', label: 'Скругление R', paramLabel: 'R (мм)', defaultVal: 4, color: DEBUILDER_PALETTE.gold },
      { id: 'solid.chamfer', icon: '╱', label: 'Фаска C', paramLabel: 'C (мм)', defaultVal: 2, color: DEBUILDER_PALETTE.gold },
      { id: 'drawing.generate_eskd', icon: '📏', label: 'Чертёж ГОСТ ЕСКД', color: DEBUILDER_PALETTE.gold },
      { id: 'mate.add', icon: '🔗', label: 'Сопряжение (Mate)', color: DEBUILDER_PALETTE.green },
      { id: 'capp.generate_route', icon: '📋', label: 'Маршрутная карта CAPP', color: DEBUILDER_PALETTE.green }
    ];
  }

  return [];
}

/**
 * Dual-Mode Control Bridge (Storytold Headless + Live Bridge JSON Protocol)
 */
class DeBuilderControlBridge {
  constructor(session = new CommandSession()) {
    this.session = session;
    this.mode = 'headless'; // 'headless' | 'live_bridge'
  }

  handleJSONCommand(payload) {
    const req = typeof payload === 'string' ? JSON.parse(payload) : payload;
    if (req.action === 'list_commands') {
      return { ok: true, commands: this.session.listCommands() };
    }
    if (req.action === 'oracle_snapshot') {
      return { ok: true, oracle: evaluateSceneCPUOracle(this.session) };
    }
    if (req.action === 'generate_eskd_svg') {
      const solid = this.session.doc.solids[this.session.doc.solids.length - 1];
      return {
        ok: true,
        eskdSpec: this.session.execute('drawing.generate_eskd', req.params || {}),
        svg: generateESKDDrawingSVG(solid || { name: 'Кронштейн ЧПУ', lengthMm: 140, widthMm: 90, heightMm: 12, holes: [{ diameterMm: 10 }] }, req.params || {})
      };
    }
    if (req.action === 'generate_gcode') {
      return {
        ok: true,
        cam: this.session.execute('cam.generate_gcode', req.params || {})
      };
    }
    if (req.action === 'save_bundle') {
      return {
        ok: true,
        bundle: this.session.execute('doc.save_bundle', {})
      };
    }
    if (req.action === 'load_bundle') {
      return {
        ok: true,
        loaded: this.session.execute('doc.load_bundle', { bundleJSON: req.bundleJSON })
      };
    }
    if (req.action === 'specification_gost') {
      return {
        ok: true,
        specification: this.session.execute('doc.specification_gost', req.params || {})
      };
    }
    if (req.action === 'generate_specification_svg') {
      const spec = this.session.execute('doc.specification_gost', req.params || {});
      return {
        ok: true,
        specification: spec,
        svg: generateGOST2106SpecificationSVG(this.session.doc, req.params || {})
      };
    }
    if (req.action === 'execute') {
      const res = this.session.execute(req.commandId, req.params || {});
      return {
        ok: true,
        commandId: req.commandId,
        result: res,
        oracle: evaluateSceneCPUOracle(this.session)
      };
    }
    if (req.action === 'ai_prompt') {
      const res = this.session.executeNaturalLanguagePrompt(req.prompt);
      return {
        ok: true,
        aiResult: res,
        oracle: evaluateSceneCPUOracle(this.session)
      };
    }
    return { ok: false, error: `Unsupported bridge action: ${req.action}` };
  }
}

module.exports = {
  DEBUILDER_PALETTE,
  MATERIALS_DB,
  buildContextualHUDActions,
  DeBuilderControlBridge,
  CommandSession,
  evaluateSceneCPUOracle,
  buildBRepRenderDescriptor,
  buildCSGPerforatedSolidContour,
  generateESKDDrawingSVG,
  generateGOST2106SpecificationSVG
};

