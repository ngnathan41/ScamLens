import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const tesseract = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(createRequire(join(tesseract, 'package.json')).resolve('tesseract.js-core/package.json'));
const english = dirname(require.resolve('@tesseract.js-data/eng/package.json'));
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../public/ocr');

await rm(output, { recursive: true, force: true });
await Promise.all(['core', 'lang', 'notices'].map((folder) => mkdir(join(output, folder), { recursive: true })));
await copyFile(join(tesseract, 'dist/worker.min.js'), join(output, 'worker.min.js'));

const loaders = (await readdir(core)).filter((name) => /^tesseract-core.*\.wasm\.js$/.test(name));
if (!loaders.includes('tesseract-core-relaxedsimd-lstm.wasm.js')) {
  throw new Error('The installed Tesseract core is missing its expected v7 engine files. Reinstall dependencies.');
}
for (const loader of loaders) {
  await copyFile(join(core, loader), join(output, 'core', loader));
  const wasm = loader.slice(0, -3);
  await copyFile(join(core, wasm), join(output, 'core', wasm));
}
await copyFile(join(english, '4.0.0_best_int/eng.traineddata.gz'), join(output, 'lang/eng.traineddata.gz'));
await copyFile(join(tesseract, 'LICENSE.md'), join(output, 'notices/tesseract.js-LICENSE.md'));
await copyFile(join(tesseract, 'dist/worker.min.js.LICENSE.txt'), join(output, 'notices/worker-LICENSE.txt'));
await copyFile(join(core, 'LICENSE'), join(output, 'notices/tesseract.js-core-LICENSE'));

const notices = ['Generated local OCR assets. Regenerate with npm run prepare:ocr; do not edit these files.', ''];
for (const folder of [tesseract, core, english]) {
  const metadata = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8'));
  notices.push(`${metadata.name}@${metadata.version}: ${metadata.license}`, `Source: ${metadata.repository.url}`, '');
}
notices.push('English model: @tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz (LSTM integer model).',
  'The English package declares MIT in its npm package metadata; it ships no separate license file.',
  'Tesseract and core Apache-2.0 licenses and bundled worker notices are included in notices/.');
await writeFile(join(output, 'ASSET-NOTICES.txt'), `${notices.join('\n')}\n`);
console.log(`Prepared local OCR worker, ${loaders.length} engine variants, and English data.`);
