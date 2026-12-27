// Gives every script and style a new address, so phones pick up changes at once.
// Run before each push: node tools/stamp.mjs
import fs from 'node:fs';
const v = process.argv[2] || new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const page = new URL('../index.html', import.meta.url);
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/\?v=[\w.-]+/g, '?v=' + v));
console.log('stamped', v);
