import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join } from 'node:path';

const require = createRequire(import.meta.url);
const gltfpack = require.resolve('gltfpack/cli.js');

const args = process.argv.slice(2);
const ktx2 = args.includes('--ktx2');
const [input, outputArg] = args.filter((arg) => !arg.startsWith('--'));

if (!input) {
  console.error('usage: npm run optimize -- <model.glb> [output.glb] [--ktx2]');
  console.error('  --ktx2  also compress textures (needs a native gltfpack build, see README)');
  process.exit(1);
}

const output =
  outputArg ?? join('public/models', `${basename(input, extname(input))}.optimized.glb`);

mkdirSync(dirname(output), { recursive: true });

const before = statSync(input).size;

// -cc: meshopt geometry compression. Both this and Draco are decoded at runtime by
// createGltfLoader(). Texture compression (-tc) is native-build only, because the npm
// build of gltfpack ships without BasisU.
const flags = ['-cc'];
if (ktx2) flags.push('-tc');

execFileSync(process.execPath, [gltfpack, '-i', input, '-o', output, ...flags], {
  stdio: 'inherit',
});

const after = statSync(output).size;
const saving = Math.round((1 - after / before) * 100);
const mb = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

console.log(`\n${basename(input)}: ${mb(before)} -> ${mb(after)} (${saving}% smaller)`);
console.log(`wrote ${output}`);
