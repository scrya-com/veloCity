#!/usr/bin/env node
// Serve the built viewer (dist/) together with the git helper: `npm run build && npm run serve`.
// PORT and HOST come from the environment (defaults 4173, 127.0.0.1).

import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitHandler } from './git-handler.mjs';

const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.ndjson': 'application/x-ndjson', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};
const git = gitHandler();

createServer((req, res) => {
  git(req, res, () => {
    const path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    let file = normalize(join(root, path));
    if (!file.startsWith(root)) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
}).listen(Number(process.env.PORT ?? 4173), process.env.HOST ?? '127.0.0.1', function () {
  const { address, port } = this.address();
  console.log(`Lanternwork on http://${address}:${port}/`);
});
