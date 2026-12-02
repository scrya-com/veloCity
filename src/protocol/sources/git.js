// Remote git repositories, through the git helper (tools/git-handler.mjs) which clones and streams protocol NDJSON.
// Accepts https/ssh URLs, git@host:owner/repo, and owner/repo for GitHub.

import { ndjsonSource } from './ndjson.js';

export const GIT_HELPER = '/api/git';

export function gitSource({ url, all = false, since = null }) {
  const q = new URLSearchParams({ url });
  if (all) q.set('all', '1');
  if (since) q.set('since', since);
  const name = url.replace(/\.git$/, '').split(/[/:]/).filter(Boolean).slice(-2).join('/');
  const src = ndjsonSource({ url: `${GIT_HELPER}?${q}`, label: name });
  return { ...src, loadingText: `Fetching ${name} history…` };
}

/** Looks like a repository address rather than a data file? */
export function looksLikeGitRemote(s) {
  if (/\.(nd)?jsonl?(\?|$)|\.(log|txt)(\?|$)/i.test(s)) return false;
  return /^(https?|ssh|git):\/\/[^/]+\/[^/]+\/[^/]+/i.test(s) || /^[\w.-]+@[\w.-]+:[\w./~-]+$/.test(s) || /^[\w.-]+\/[\w.-]+$/.test(s);
}
