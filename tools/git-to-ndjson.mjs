#!/usr/bin/env node
// Export a git repository's history as a Lanternwork protocol v1 NDJSON stream.
//
//   node tools/git-to-ndjson.mjs [repo] [-o out.ndjson] [--all] [--since 2024-01-01] [--no-messages] [--emails]
//
// Co-authors from `Co-authored-by:` trailers become `coActors`. --all walks every branch, not just HEAD.
// Contributor ids are a short hash of the email unless --emails is given, so exports can be shared without
// publishing addresses. Names are kept (they are already public in the history you are exporting).

import { createWriteStream } from 'node:fs';
import { basename, resolve } from 'node:path';
import { exportGit } from './git-export.mjs';

const args = process.argv.slice(2);
const opts = { all: false, since: null, messages: true, emails: false };
let repo = '.';
let outPath = null;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-o' || a === '--out') outPath = args[++i];
  else if (a === '--since') opts.since = args[++i];
  else if (a === '--no-messages') opts.messages = false;
  else if (a === '--emails') opts.emails = true;
  else if (a === '--all') opts.all = true;
  else if (a === '-h' || a === '--help') {
    console.log('usage: git-to-ndjson [repo] [-o out.ndjson] [--all] [--since DATE] [--no-messages] [--emails]');
    process.exit(0);
  } else repo = a;
}
repo = resolve(repo);
const out = outPath ? createWriteStream(outPath) : process.stdout;

try {
  const { commits, changes } = await exportGit(repo, (rec) => out.write(JSON.stringify(rec) + '\n'), { ...opts, name: basename(repo) });
  const done = () => console.error(`exported ${commits} commits, ${changes} changes from ${repo}`);
  if (outPath) out.end(done);
  else done();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
