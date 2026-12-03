// AI assistants and coding agents in commit history: who they are, and their GitHub avatar.
// No dependencies, so both the exporter (Node) and the viewer use it.

/** Names AI assistants and agents commit under (as author or `Co-authored-by`). */
const AI_NAME =
  /\b(copilot|claude|codex|chatgpt|gpt-?\d|openai|devin|cursor[ -]?agent|gemini(?:-code-assist)?|jules|aider|amazon q|coderabbit|tabnine|codeium|windsurf|sweep-?ai)\b/i;

const CANON = [
  [/^(chatgpt|gpt\d*|openai|codex)$/, 'codex'],
  [/^cursor/, 'cursor'],
  [/^gemini/, 'gemini'],
  [/^amazon/, 'amazonq'],
  [/^sweep/, 'sweep'],
];

/** The AI family an actor belongs to ("claude", "copilot", "codex", ...), or null for a person or plain bot. */
export function aiFamily(actor) {
  const m = AI_NAME.exec(actor?.name ?? '');
  if (!m) return null;
  const f = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [re, name] of CANON) if (re.test(f)) return name;
  return f;
}

// The GitHub account each assistant's commits are attributed to (numeric ids, so the avatar URL needs no redirect).
export const AI_GITHUB = {
  claude: 81847, // github.com/claude — Co-authored-by: Claude <noreply@anthropic.com>
  copilot: 198982749, // github.com/apps/copilot-swe-agent ("Copilot")
  cursor: 199161495, // github.com/cursoragent
  codex: 199175422, // chatgpt-codex-connector[bot]
  devin: 158243242, // devin-ai-integration[bot]
  gemini: 176961590, // gemini-code-assist[bot]
  jules: 161369871, // google-labs-jules[bot]
  coderabbit: 136622811, // coderabbitai[bot]
  windsurf: 189301087, // windsurf-bot[bot]
  amazonq: 208079219, // amazon-q-developer[bot]
};

const EMAIL_IDS = { 'noreply@anthropic.com': AI_GITHUB.claude, 'cursoragent@cursor.com': AI_GITHUB.cursor };

export const githubAvatarUrl = (id, size = 256) => `https://avatars.githubusercontent.com/u/${id}?s=${size}`;

/**
 * The GitHub avatar for an AI actor, from its commit email if that identifies a GitHub account
 * (`12345+name@users.noreply.github.com`, or a known assistant address), else from its family. Null for people:
 * the exporter does not publish anything derived from a person's email.
 */
export function aiAvatar(name, email) {
  const fam = aiFamily({ name });
  if (!fam) return null;
  const e = (email || '').toLowerCase();
  const gh = /^(\d+)\+[^@]+@users\.noreply\.github\.com$/.exec(e);
  const id = gh ? Number(gh[1]) : EMAIL_IDS[e] ?? AI_GITHUB[fam];
  return id ? githubAvatarUrl(id) : null;
}
