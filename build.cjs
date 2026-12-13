'use strict';

const fs = require('node:fs');
const path = require('node:path');

const dir = __dirname;
const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');
const core = fs.readFileSync(path.join(dir, 'core.js'), 'utf8');
const ui = fs.readFileSync(path.join(dir, 'ui.js'), 'utf8');

let out = tpl.replace('/*__CORE_JS__*/', () => core);
out = out.replace('/*__UI_JS__*/', () => ui);

if (out.includes('/*__CORE_JS__*/') || out.includes('/*__UI_JS__*/')) {
  throw new Error('Template placeholder replacement failed');
}

const outPath = path.join(dir, 'index.html');
fs.writeFileSync(outPath, out, 'utf8');
console.log('Built', outPath, Buffer.byteLength(out, 'utf8'), 'bytes');
