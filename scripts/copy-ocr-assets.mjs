import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const target = join(root, '..', 'public', 'ocr');
const core = join(root, '..', 'node_modules', 'tesseract.js-core');
const worker = join(root, '..', 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
const english = join(root, '..', 'node_modules', '@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz');
const licenses = [
  [join(root, '..', 'node_modules', 'tesseract.js', 'LICENSE.md'), 'LICENSE.tesseract-js.md'],
  [join(root, '..', 'node_modules', 'tesseract.js-core', 'LICENSE'), 'LICENSE.tesseract-js-core'],
  [join(root, '..', 'node_modules', '@tesseract.js-data', 'eng', 'README.md'), 'README.english-data.md'],
];

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
copyFileSync(worker, join(target, 'worker.min.js'));
copyFileSync(english, join(target, 'eng.traineddata.gz'));
copyFileSync(join(core, 'tesseract-core-lstm.wasm.js'), join(target, 'tesseract-core-lstm.wasm.js'));
for (const [source, name] of licenses) copyFileSync(source, join(target, name));
