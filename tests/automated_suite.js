/**
 * DeBuilder Automated Test Suite (Unit, Geometry, i18n & Integration)
 * Run locally or in CI: node tests/automated_suite.js
 */

const fs = require('fs');
const path = require('path');

console.log('====================================================');
console.log('🧪 RUNNING DEBUILDER AUTOMATED TEST SUITE');
console.log('====================================================\n');

const htmlPath = path.join(__dirname, '..', 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error('❌ FAIL: index.html not found at', htmlPath);
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function it(desc, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  ✅ PASS: ${desc}`);
  } catch (err) {
    failedTests++;
    console.error(`  ❌ FAIL: ${desc}`);
    console.error(`     Reason: ${err.message}`);
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || 'Assertion failed');
  }
}

// ----------------------------------------------------
// TEST GROUP 1: HTML & STATIC INTEGRITY
// ----------------------------------------------------
console.log('📋 Test Group 1: HTML Structure & Dependencies');

it('index.html contains valid HTML5 doctype and charset', () => {
  assert(html.includes('<!DOCTYPE html>'), 'Missing <!DOCTYPE html>');
  assert(html.includes('<meta charset="UTF-8">'), 'Missing UTF-8 charset');
});

it('Clean script tags with zero broken syntax fragments', () => {
  assert(!html.includes('</script>ipt>'), 'Found broken </script>ipt>');
  assert(!html.includes('</script>pt>'), 'Found broken </script>pt>');
  assert(html.includes('src="https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js"'), 'Missing Three.js CDN');
  assert(html.includes('src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"'), 'Missing OrbitControls CDN');
  assert(html.includes('src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/TransformControls.js"'), 'Missing TransformControls CDN');
});

it('No raw GitHub links or external repository links present in HTML', () => {
  const matches = html.match(/href\s*=\s*['"]https?:\/\/(?:www\.)?github\.com[^'"]*['"]/gi);
  assert(!matches || matches.length === 0, `Found GitHub links in HTML: ${matches}`);
});

it('Essential 3D canvas and container exist in DOM', () => {
  assert(html.includes('id="threeContainer"'), 'Missing #threeContainer');
  assert(html.includes('id="threeCanvas"'), 'Missing #threeCanvas');
});

it('Essential UI panels exist in DOM', () => {
  assert(html.includes('id="floatingStepCard"'), 'Missing #floatingStepCard');
  assert(html.includes('id="cadToolboxPanel"'), 'Missing #cadToolboxPanel');
  assert(html.includes('id="inspectorSelectedView"'), 'Missing #inspectorSelectedView');
  assert(html.includes('id="modalLibrary"'), 'Missing #modalLibrary');
  assert(html.includes('id="drawerBOM"'), 'Missing #drawerBOM');
  assert(html.includes('id="viewSOPOverlay"'), 'Missing #viewSOPOverlay');
  assert(html.includes('id="viewGraphOverlay"'), 'Missing #viewGraphOverlay');
});

// ----------------------------------------------------
// TEST GROUP 2: i18n & LOCALIZATION PARITY
// ----------------------------------------------------
console.log('\n🌐 Test Group 2: i18n Dictionary Parity');

// Extract i18n and projectsLocale objects
const i18nStart = html.indexOf('const i18n = {');
const i18nEnd = html.indexOf('const projectsLocale = {', i18nStart);
assert(i18nStart !== -1 && i18nEnd !== -1, 'Could not locate i18n object');

const i18nCode = html.slice(i18nStart, i18nEnd);
const getI18n = new Function(i18nCode + '; return i18n;');
const i18n = getI18n();

it('i18n object has ru, en, and pl languages', () => {
  assert(!!i18n.ru, 'Missing Russian (ru)');
  assert(!!i18n.en, 'Missing English (en)');
  assert(!!i18n.pl, 'Missing Polish (pl)');
});

it('100% key parity across all 3 languages (zero missing translations)', () => {
  const ruKeys = Object.keys(i18n.ru);
  const enKeys = new Set(Object.keys(i18n.en));
  const plKeys = new Set(Object.keys(i18n.pl));

  assert(ruKeys.length >= 220, `Too few keys in RU: ${ruKeys.length}`);
  const missingInEn = ruKeys.filter(k => !enKeys.has(k));
  const missingInPl = ruKeys.filter(k => !plKeys.has(k));

  assert(missingInEn.length === 0, `Missing in EN: ${missingInEn.join(', ')}`);
  assert(missingInPl.length === 0, `Missing in PL: ${missingInPl.join(', ')}`);
});

// ----------------------------------------------------
// TEST GROUP 3: PROJECTS DATABASE INTEGRITY
// ----------------------------------------------------
console.log('\n📦 Test Group 3: Built-in Projects (6 Lean Models)');

const pLocStart = html.indexOf('const projectsLocale = {');
const pLocEnd = html.indexOf('function t(key, fallback', pLocStart);
assert(pLocStart !== -1 && pLocEnd !== -1, 'Could not locate projectsLocale');

const pLocCode = html.slice(pLocStart, pLocEnd);
const getProjectsLocale = new Function(pLocCode + '; return projectsLocale;');
const projectsLocale = getProjectsLocale();

const expectedProjects = ['fixture_shelf', 'lean_workstation', 'klt_cart', 'fifo_rack', 'rivet_cabinet', 'rivet_trolley'];

it('All 6 projects exist across RU, EN, and PL', () => {
  ['ru', 'en', 'pl'].forEach(lang => {
    expectedProjects.forEach(pid => {
      const proj = projectsLocale[lang][pid];
      assert(!!proj, `Project ${pid} missing in ${lang}`);
      assert(!!proj.title, `Project ${pid} in ${lang} missing title`);
      assert(!!proj.sopSubtitle, `Project ${pid} in ${lang} missing sopSubtitle`);
      assert(!!proj.bom, `Project ${pid} in ${lang} missing BOM`);
      assert(Object.keys(proj.steps || {}).length >= 5, `Project ${pid} in ${lang} has fewer than 5 steps`);
    });
  });
});

it('BOM specifications for each project have valid items and quantities', () => {
  expectedProjects.forEach(pid => {
    const bom = projectsLocale.ru[pid].bom;
    assert(bom.pipes && bom.pipes.length > 0, `${pid} missing pipes BOM`);
    assert(bom.hardware && bom.hardware.length > 0, `${pid} missing hardware BOM`);
  });
});

// ----------------------------------------------------
// TEST GROUP 4: 3D PROCEDURAL BUILDER PARITY
// ----------------------------------------------------
console.log('\n📐 Test Group 4: Procedural 3D Geometry Builders');

it('Procedural builder functions are defined for all 6 projects', () => {
  assert(html.includes('function buildComputeShelfFixture()'), 'Missing buildComputeShelfFixture');
  assert(html.includes('function buildLeanWorkstation()'), 'Missing buildLeanWorkstation');
  assert(html.includes('function buildKLTCart()'), 'Missing buildKLTCart');
  assert(html.includes('function buildFIFORack()'), 'Missing buildFIFORack');
  assert(html.includes('function buildRivetCabinet()'), 'Missing buildRivetCabinet');
  assert(html.includes('function buildRivetTrolley()'), 'Missing buildRivetTrolley');
  assert(html.includes('function createRivetGunMesh()'), 'Missing createRivetGunMesh');
});

it('HJ-1, HJ-2, Foot M12, Caster, and Roller Track constructors exist', () => {
  assert(html.includes('function createHJ1GroupMesh('), 'Missing createHJ1GroupMesh');
  assert(html.includes('function createHJ2GroupMesh('), 'Missing createHJ2GroupMesh');
  assert(html.includes('function createM12FootMesh('), 'Missing createM12FootMesh');
  assert(html.includes('function createCasterWheelMesh('), 'Missing createCasterWheelMesh');
  assert(html.includes('function createRollerTrackMesh('), 'Missing createRollerTrackMesh');
});

it('3D Billboard Dimension system is implemented', () => {
  assert(html.includes('function rebuildDimensionsForProject('), 'Missing rebuildDimensionsForProject');
  assert(html.includes('function createDimensionSprite('), 'Missing createDimensionSprite');
  assert(html.includes('function createDimLine('), 'Missing createDimLine');
  assert(html.includes('const dimLabels = {'), 'Missing dimLabels mapping');
});

// ----------------------------------------------------
// TEST GROUP 5: RUNTIME RESILIENCE & RUNNER
// ----------------------------------------------------
console.log('\n🛡️ Test Group 5: WebGL & Script Runtime Resilience');

it('Main application script syntax is 100% valid', () => {
  const scriptStart = html.lastIndexOf('<script>');
  const scriptEnd = html.lastIndexOf('</script>');
  const script = html.slice(scriptStart + 8, scriptEnd);
  new Function(script); // Syntax validation
  assert(script.length > 50000, 'Script is unexpectedly short');
});

it('projectsDB is explicitly declared to prevent ReferenceError', () => {
  assert(html.includes('let projectsDB = {};'), 'projectsDB is not explicitly declared');
  assert(html.includes('function initProjectsDatabase(lang)'), 'initProjectsDatabase function missing');
  assert(html.includes('initProjectsDatabase(currentLang);'), 'initProjectsDatabase call at parse time missing');
  assert(html.includes('loadProject(projId)'), 'loadProject function missing');
});

// ----------------------------------------------------
// TEST GROUP 6: STORYTOLD L0-L5 CAD/CAPP & AI ENGINE
// ----------------------------------------------------
console.log('\n⚙️  Test Group 6: Storytold L0–L5 CAD/CAPP Studio & AI Bridge');

it('All 5 CAD/CAPP Studio Pillars & Contextual HUD exist in index.html', () => {
  assert(html.includes('id="solidCadStudioModal"'), 'Missing #solidCadStudioModal');
  assert(html.includes('id="contextualCadHUD"'), 'Missing #contextualCadHUD');
  assert(html.includes('id="paneCadBrep"'), 'Missing Pillar 1 #paneCadBrep');
  assert(html.includes('id="paneCadCapp"'), 'Missing Pillar 2 #paneCadCapp');
  assert(html.includes('id="paneCadMates"'), 'Missing Pillar 3 #paneCadMates');
  assert(html.includes('id="paneCadCodecs"'), 'Missing Pillar 4 #paneCadCodecs');
  assert(html.includes('id="paneCadAI"'), 'Missing Pillar 5 #paneCadAI');
});

it('Unified Command Session (window.DeBuilderSession) & handlers are integrated', () => {
  assert(html.includes('window.DeBuilderSession = DeBuilderSession;'), 'Missing window.DeBuilderSession');
  assert(html.includes('function execCadCommandUI('), 'Missing execCadCommandUI');
  assert(html.includes('function runAITechnologistPromptUI('), 'Missing runAITechnologistPromptUI');
  assert(html.includes('function runClashDetectionUI('), 'Missing runClashDetectionUI');
  assert(html.includes('function exportCAPPRouteSheetCSV('), 'Missing exportCAPPRouteSheetCSV');
});

it('Comprehensive Modules 1–4 (2D Sketcher OSNAP, CSG Extrude Holes, GOST ESKD Sheet, CAPP 3D Stages & Kinematic Drive) are active', () => {
  assert(html.includes('id="tabModeESKD"'), 'Missing #tabModeESKD button');
  assert(html.includes('id="viewESKDOverlay"'), 'Missing #viewESKDOverlay container');
  assert(html.includes('id="sketcher2DCanvas"'), 'Missing #sketcher2DCanvas');
  assert(html.includes('function rebuildCSGSolidMesh('), 'Missing rebuildCSGSolidMesh');
  assert(html.includes('function drawSketcher2DCanvas('), 'Missing drawSketcher2DCanvas');
  assert(html.includes('function renderESKDDrawingSheetUI('), 'Missing renderESKDDrawingSheetUI');
  assert(html.includes('function previewCAPPStageIn3D('), 'Missing previewCAPPStageIn3D');
  assert(html.includes('function onKinematicDriveChangeUI('), 'Missing onKinematicDriveChangeUI');
});

it('Phase 3 Release Candidate Modules (Sheet Metal K-Factor, CAM G-Code ISO 6983, ISO 286 Tolerances & GOST 2.106 Specification) are active', () => {
  assert(html.includes('function applySheetMetalBendUI('), 'Missing applySheetMetalBendUI');
  assert(html.includes('function applyToleranceAndRoughnessUI('), 'Missing applyToleranceAndRoughnessUI');
  assert(html.includes('function generateAndPreviewCAMGCodeUI('), 'Missing generateAndPreviewCAMGCodeUI');
  assert(html.includes('function saveProjectBundleFileUI('), 'Missing saveProjectBundleFileUI');
  assert(html.includes('function exportGOST2106SpecificationCSV('), 'Missing exportGOST2106SpecificationCSV');
});

it('Phase 3 Release Suite: Interactive GOST 2.106-96 Specification Sheet UI, Sheet Switch Tabs & Vector PDF Print', () => {
  assert(html.includes('id="btnESKDTabDrawing"'), 'Missing #btnESKDTabDrawing');
  assert(html.includes('id="btnESKDTabSpec"'), 'Missing #btnESKDTabSpec');
  assert(html.includes('id="btnESKDPrint"'), 'Missing #btnESKDPrint');
  assert(html.includes('id="eskdSpecificationSheetContainer"'), 'Missing #eskdSpecificationSheetContainer');
  assert(html.includes('function setESKDSheetTab('), 'Missing setESKDSheetTab');
  assert(html.includes('function buildESKDSpecificationSVGMarkup('), 'Missing buildESKDSpecificationSVGMarkup');
  assert(html.includes('function renderESKDSpecificationSheetUI('), 'Missing renderESKDSpecificationSheetUI');
  assert(html.includes('function printESKDSheetUI('), 'Missing printESKDSheetUI');
  assert(html.includes('@media print'), 'Missing @media print style');
  assert(html.includes('margin: 5mm 5mm 5mm 20mm;'), 'Missing GOST 2.104 binding margin 20mm in print styles');
});

// ----------------------------------------------------
// SUMMARY
// ----------------------------------------------------
console.log('\n====================================================');
console.log(`📊 TESTS SUMMARY: ${passedTests}/${totalTests} PASSED`);
if (failedTests > 0) {
  console.log(`❌ ${failedTests} TEST(S) FAILED`);
  console.log('====================================================\n');
  process.exit(1);
} else {
  console.log('🎉 ALL AUTOMATED TESTS COMPLETED WITH 100% SUCCESS!');
  console.log('====================================================\n');
  process.exit(0);
}
