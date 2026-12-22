// Generate a distinct, atomic shell cache for each build.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const files = ['index.html', 'assets/ryansgym.js', 'assets/ryansgym.css', 'manifest.webmanifest', 'icon.png'];
const worker = await readFile('src/worker.js', 'utf8');
const hash = createHash('sha256').update(worker);
for (const path of [...files, 'push.js']) hash.update(await readFile('public/' + path));
const cache = 'ryansgym-shell-' + hash.digest('hex').slice(0, 16);
await writeFile('public/sw.js', `const shell = ${JSON.stringify(files.map(name => '/' + name))};
const version = '${cache}';
${worker}`);
