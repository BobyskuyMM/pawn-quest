// Writes the SHA-256 of every program file into the FILES list of sw.js. Run before each release: node tools/hashes.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const ENTRY = /^( {2}'([^']+)': ')[0-9a-f]*(',)$/gm;

// `read(file)` gives the contents of a file by its path in the list.
const rewrite = (source, read) =>
  source.replace(ENTRY, (line, head, file, tail) => head + createHash('sha256').update(read(file)).digest('hex') + tail);

if (require.main === module) {
  const root = path.join(__dirname, '..'), sw = path.join(root, 'sw.js');
  fs.writeFileSync(sw, rewrite(fs.readFileSync(sw, 'utf8'), (file) => fs.readFileSync(path.join(root, file))));
}

module.exports = { rewrite };
