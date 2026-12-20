// Shared repo-root and git helpers. Used by both `scripts/` and the agent
// lifecycle hooks so we maintain one canonical repo-root detection that
// honors CLAUDE_PROJECT_DIR / CODEX_PROJECT_DIR and the hook payload `cwd`.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Hooks can export absolute paths to the caller's repository and index.
// Changing cwd alone does not isolate a Git command in another checkout.
export const gitEnvForOtherRepo = () => {
  const env = { ...process.env };
  const keys = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  for (const key of keys.trim().split(/\r?\n/)) delete env[key];
  return env;
};

const candidateRoots = (payload = {}) => [
  process.env.CLAUDE_PROJECT_DIR,
  process.env.CODEX_PROJECT_DIR,
  payload.cwd,
  process.cwd(),
];

export const repoRoot = (payload = {}) => {
  for (const candidate of candidateRoots(payload)) {
    if (!candidate || !existsSync(candidate)) continue;

    try {
      return execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: candidate,
        encoding: 'utf8',
      }).trim();
    } catch {
      /* try the next candidate */
    }
  }

  return resolve(process.cwd());
};

export const git = (args, { root } = {}) => {
  try {
    return execFileSync('git', args, { cwd: root ?? repoRoot(), encoding: 'utf8' });
  } catch {
    return '';
  }
};
