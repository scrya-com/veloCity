// Turn a git repository's history into Lanternwork protocol v1 records. Shared by the CLI exporter and the HTTP
// helper. Works on ordinary and on partial (`--filter=blob:none`) clones: only exact renames are detected, which
// needs no file contents, and lazy fetching is switched off so a missing blob can never stall an export.

import { aiAvatar } from '../src/protocol/ai.js';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';

const RS = '\x1e';
const US = '\x1f';
const GS = '\x1d';

export const gitEnv = () => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' });

/**
 * @param {string} repo  path to a work tree or bare repository
 * @param {(record: object) => void} emit
 * @param {{name?: string, all?: boolean, since?: string, messages?: boolean, emails?: boolean, url?: string,
 *          signal?: AbortSignal}} opts
 * @returns {Promise<{commits: number, changes: number}>}
 */
export function exportGit(repo, emit, opts = {}) {
  const { name, all = false, since = null, messages = true, emails = false, url = null, signal } = opts;
  const args = [
    '-C', repo, 'log', '--reverse', '--no-merges', '--name-status', '-M100%', '--no-color', '--date-order',
    `--format=${RS}%H${US}%at${US}%ai${US}%aN${US}%aE${US}%s${US}%(trailers:key=Co-authored-by,valueonly,separator=%x1d)`,
  ];
  if (since) args.push(`--since=${since}`);
  if (all) args.push('--all');

  // AI assistants get their GitHub avatar (people do not: nothing derived from their email is published)
  const withAvatar = (actor, email) => {
    const avatar = aiAvatar(actor.name, email);
    return avatar ? { ...actor, avatar } : actor;
  };
  const idFor = (email, nm) =>
    emails ? email || nm : createHash('sha256').update((email || nm).toLowerCase()).digest('hex').slice(0, 12);

  emit({ v: 1, kind: 'meta', name: name ?? repo.split('/').filter(Boolean).pop(), source: 'git', ...(url ? { url } : {}), generated: new Date().toISOString() });

  return new Promise((resolve, reject) => {
    const git = spawn('git', args, { stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv(), signal });
    let stderr = '';
    git.stderr.on('data', (d) => (stderr += d));
    const rl = createInterface({ input: git.stdout, crlfDelay: Infinity });
    let commit = null;
    let commits = 0;
    let changes = 0;
    rl.on('line', (line) => {
      if (line.startsWith(RS)) {
        const [hash, at, ai, an, ae, subject, trailers = ''] = line.slice(1).split(US);
        // author's own UTC offset, e.g. "+1100" -> 660 minutes
        const z = /([+-])(\d\d)(\d\d)$/.exec(ai ?? '');
        const tz = z ? (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3])) : undefined;
        const coActors = trailers
          .split(GS)
          .map((v) => /^\s*(.*?)\s*<([^>]*)>\s*$/.exec(v))
          .filter(Boolean)
          .map(([, n, e]) => withAvatar({ id: idFor(e, n), name: n }, e));
        commit = {
          t: Number(at) * 1000,
          ...(tz != null ? { tz } : {}),
          actor: withAvatar({ id: idFor(ae, an), name: an }, ae),
          ...(coActors.length ? { coActors } : {}),
          commit: messages ? { id: hash.slice(0, 10), message: subject } : { id: hash.slice(0, 10) },
        };
        commits++;
        return;
      }
      if (!commit || !line.trim()) return;
      const parts = line.split('\t');
      const status = parts[0][0];
      const base = { v: 1, kind: 'change', t: commit.t, ...(commit.tz != null ? { tz: commit.tz } : {}), actor: commit.actor, ...(commit.coActors ? { coActors: commit.coActors } : {}), commit: commit.commit };
      if (status === 'R') emit({ ...base, op: 'rename', from: parts[1], path: parts[2] });
      else if (status === 'C') emit({ ...base, op: 'add', path: parts[2] });
      else if (status === 'A') emit({ ...base, op: 'add', path: parts[1] });
      else if (status === 'D') emit({ ...base, op: 'delete', path: parts[1] });
      else emit({ ...base, op: 'modify', path: parts[1] });
      changes++;
    });
    git.on('error', reject);
    git.on('close', (code) => {
      if (code === 0) resolve({ commits, changes });
      else reject(new Error(stderr.trim().split('\n').pop() || `git log exited with ${code}`));
    });
  });
}
