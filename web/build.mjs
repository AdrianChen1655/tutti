import { readFileSync, writeFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

// Single-file build for offline use. Source modules have named imports only.
const modules = [
  'strings-score/pitch.mjs',
  'strings-score/strings.mjs',
  'strings-score/xml.mjs',
  'strings-score/engrave.js',
  'field/align.mjs',
  'field/core.mjs',
  'field/analysis.mjs',
  'field/curve.mjs',
  'field/teacher.js',
  'field/studio.js',
  'field/pair.js',
  'field/lab.js',
];
const inline = (name) =>
  read(name)
    .replace(/^import\s*\{[^}]*\}\s*from\s*['"][^'"]+['"];?/gm, '')
    .replace(/^export /gm, '');
const bundle = [
  'const symbols = ' + read('strings-score/symbols.json'),
  'const license = ' + JSON.stringify(read('strings-score/OFL.txt')),
  ...modules.map(inline),
].join('\n;\n');
new Function(bundle);
const template = read('field/page.html');
if (!template.includes('/*CODE*/')) throw Error('Missing script slot');
const html = template.replace('/*CODE*/', () => bundle);
writeFileSync(new URL('../index.html', import.meta.url), html);
