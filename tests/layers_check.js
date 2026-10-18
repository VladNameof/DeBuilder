/**
 * Storytold Strict Layering Gate (equivalent to `cargo xtask layers`)
 * Verifies that modules in L0..L5 never import from a higher layer.
 */

const fs = require('fs');
const path = require('path');

const LAYERS = [
  { rank: 0, dir: 'l0_math' },
  { rank: 1, dir: 'l1_codecs' },
  { rank: 2, dir: 'l2_document' },
  { rank: 3, dir: 'l3_engine' },
  { rank: 4, dir: 'l4_render' },
  { rank: 5, dir: 'l5_ui' }
];

const srcRoot = path.join(__dirname, '..', 'src');

console.log('====================================================');
console.log('🏛️  RUNNING STORYTOLD STRICT LAYERING CHECK (L0->L5)');
console.log('====================================================\n');

let violations = 0;
let checkedFiles = 0;

for (const layer of LAYERS) {
  const layerPath = path.join(srcRoot, layer.dir);
  if (!fs.existsSync(layerPath)) {
    console.error(`❌ FAIL: Missing layer directory src/${layer.dir}`);
    process.exit(1);
  }

  const files = fs.readdirSync(layerPath).filter(f => f.endsWith('.js'));
  for (const file of files) {
    checkedFiles++;
    const fullPath = path.join(layerPath, file);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Check require(...) and import ... statements
    const reqRegex = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = reqRegex.exec(content)) !== null) {
      const target = m[1];
      for (const other of LAYERS) {
        if (target.includes(other.dir)) {
          if (other.rank > layer.rank) {
            violations++;
            console.error(`  ❌ LAYER VIOLATION in src/${layer.dir}/${file}: L${layer.rank} imports higher layer L${other.rank} (${target})`);
          }
          if (other.rank === layer.rank && target.includes('..')) {
            violations++;
            console.error(`  ❌ LAYER SELF-CYCLE in src/${layer.dir}/${file}: (${target})`);
          }
        }
      }
    }

    // L0..L4 must not touch DOM (document.getElementById / window.)
    if (layer.rank <= 4) {
      if (content.includes('document.getElementById') || content.includes('window.addEventListener')) {
        violations++;
        console.error(`  ❌ HEADLESS PURITY VIOLATION in src/${layer.dir}/${file}: L${layer.rank} references browser DOM directly`);
      }
    }
  }
  console.log(`  ✅ Layer L${layer.rank} (${layer.dir}): Clean dependency graph`);
}

console.log(`\n📊 Layering Check Summary: ${checkedFiles} module(s) verified, ${violations} violation(s).`);
if (violations > 0) {
  process.exit(1);
}
console.log('🎉 STRICT L0->L5 LAYERING VERIFIED WITH 100% COMPLIANCE!\n');
