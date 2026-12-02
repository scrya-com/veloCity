// HTTP helper: GET /api/git?url=<remote>[&all=1][&since=DATE] clones (or refreshes) the repository into a cache
// and streams its history as protocol NDJSON while `git log` runs.
//
// A plain Node (req, res, next) handler: mounted in the Vite dev and preview servers (vite.config.js), in
// tools/serve.mjs, and deployable unchanged as a container function (Cloud Run, Lambda, Fly…) for a hosted viewer.
// Browsers cannot speak the git protocol themselves, so this is the one piece that has to run server-side.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { exportGit, gitEnv } from './git-export.mjs';

const CACHE = process.env.LANTERNWORK_CACHE ?? join(homedir(), '.cache', 'lanternwork', 'repos');
const REFRESH_MS = 60_000;
const CLONE_TIMEOUT_MS = Number(process.env.LANTERNWORK_CLONE_TIMEOUT_MS ?? 10 * 60_000);

/** Expand shorthands and accept only remote git URLs (no local paths, no option-looking strings). */
export function resolveRemote(input) {
  let s = String(input ?? '').trim();
  if (!s || s.startsWith('-') || /\s/.test(s)) return null;
  if (/^[\w.-]+\/[\w.-]+$/.test(s)) s = `https://github.com/${s}`; // owner/repo
  s = s.replace(/^(gh|github):/, 'https://github.com/');
  if (/^https:\/\/(github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/[^/]+\/[^/]+?\/?$/i.test(s) && !s.endsWith('.git'))
    s = s.replace(/\/$/, '') + '.git';
  if (/^(https?|ssh|git):\/\/[^\s/]+\/.+/i.test(s)) return s;
  if (/^[\w.-]+@[\w.-]+:[\w./~-]+$/.test(s)) return s; // scp-like: git@host:owner/repo.git
  return null;
}

const repoName = (remote) => remote.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-1)[0] ?? 'repository';

function run(args, { timeout, lazy = false } = {}) {
  const env = gitEnv();
  if (lazy) delete env.GIT_NO_LAZY_FETCH;
  return new Promise((resolve, reject) => {
    const p = spawn('git', args, { stdio: ['ignore', 'ignore', 'pipe'], env, timeout });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || `git ${args[0]} failed (${code})`))));
  });
}

const inflight = new Map(); // dir -> Promise, so concurrent requests share one clone
const freshAt = new Map();

async function ensureRepo(remote) {
  mkdirSync(CACHE, { recursive: true });
  const dir = join(CACHE, createHash('sha1').update(remote).digest('hex').slice(0, 16) + '.git');
  if (inflight.has(dir)) return inflight.get(dir).then(() => dir);
  const job = (async () => {
    if (!existsSync(join(dir, 'HEAD'))) {
      // commits and trees only: enough for history, a fraction of the download
      await run(['clone', '--bare', '--filter=blob:none', '--quiet', '--', remote, dir], { timeout: CLONE_TIMEOUT_MS });
    } else if (Date.now() - (freshAt.get(dir) ?? 0) > REFRESH_MS) {
      await run(['-C', dir, 'fetch', '--quiet', '--prune', '--filter=blob:none', 'origin', '+refs/heads/*:refs/heads/*'], { timeout: CLONE_TIMEOUT_MS });
    }
    // The one file contents worth having: .mailmap, so people who committed under several emails are merged.
    await run(['-C', dir, 'cat-file', '-e', 'HEAD:.mailmap'], { lazy: true, timeout: 60_000 }).catch(() => {});
    freshAt.set(dir, Date.now());
  })();
  inflight.set(dir, job);
  try {
    await job;
  } finally {
    inflight.delete(dir);
  }
  return dir;
}

export function gitHandler({ prefix = '/api/git' } = {}) {
  return async (req, res, next) => {
    const u = new URL(req.url, 'http://local');
    if (u.pathname !== prefix) return next?.();
    const remote = resolveRemote(u.searchParams.get('url'));
    if (!remote) {
      res.writeHead(400, { 'content-type': 'text/plain' });
      return res.end('Give a remote git URL (https://…, ssh://…, git@host:owner/repo) or owner/repo.');
    }
    let dir;
    try {
      dir = await ensureRepo(remote);
    } catch (e) {
      res.writeHead(502, { 'content-type': 'text/plain' });
      return res.end(`Could not fetch ${remote}: ${e.message}`);
    }
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const ctrl = new AbortController();
    req.on('close', () => ctrl.abort());
    try {
      await exportGit(dir, (rec) => res.write(JSON.stringify(rec) + '\n'), {
        name: repoName(remote),
        url: remote,
        all: u.searchParams.get('all') === '1',
        since: u.searchParams.get('since') || null,
        signal: ctrl.signal,
      });
    } catch (e) {
      if (!ctrl.signal.aborted) res.write(JSON.stringify({ v: 1, kind: 'error', message: e.message }) + '\n');
    }
    res.end();
  };
}
