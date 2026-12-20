import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, beforeEach, describe, it } from 'node:test';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'check-toolkit-refs.mjs');
const BASE = 'https://github.com/itemka/agent-toolkit';

const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  ).trim();

// The parent environment without AGENT_TOOLKIT_DIR, so a tester's own setting
// cannot leak into a run.
const withoutToolkitDir = () => {
  const env = { ...process.env };
  delete env.AGENT_TOOLKIT_DIR;
  return env;
};

const writeFiles = (root, files) => {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
};

describe('check-toolkit-refs', () => {
  let tempDir;
  let toolkitDir;
  let sha;
  let repoDir;

  before(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'check-toolkit-refs-test-'));
    toolkitDir = join(tempDir, 'toolkit');
    mkdirSync(toolkitDir);
    git(toolkitDir, 'init', '--quiet');
    writeFiles(toolkitDir, {
      'README.md': '# agent-toolkit\n\n### Update or remove\n\n```md\n## Not A Heading\n```\n',
      'skills/kit-plan/SKILL.md': [
        '# Plan',
        '## Plan Artifact Policy',
        '### Executing a Plan',
        '## Pass 1 — Triage and scope',
        '## `Code` heading',
        '',
      ].join('\n'),
      'skills/kit-plan/plan-file-template.md': '# Template\n',
      'agents/kit-debug.md': '# Debug\n\n## Boundaries\n',
    });
    git(toolkitDir, 'add', '-A');
    git(toolkitDir, 'commit', '--quiet', '-m', 'toolkit');
    sha = git(toolkitDir, 'rev-parse', 'HEAD');
  });

  after(() => {
    rmSync(tempDir, { force: true, recursive: true });
  });

  beforeEach(() => {
    repoDir = mkdtempSync(join(tempDir, 'repo-'));
    git(repoDir, 'init', '--quiet');
  });

  const workflow = ({ pin = sha, url = `${BASE}.git` } = {}) =>
    [
      'jobs:',
      '  claude:',
      '    env:',
      `      TOOLKIT_URL: ${url}`,
      `      TOOLKIT_SHA: ${pin}`,
      '',
    ].join('\n');

  // Writes and stages the given files; anything else in the repo stays untracked.
  const run = (files, { env = { AGENT_TOOLKIT_DIR: toolkitDir }, pin } = {}) => {
    const tracked = { '.github/workflows/claude.yml': workflow({ pin }), ...files };
    writeFiles(repoDir, tracked);
    git(repoDir, 'add', '--', ...Object.keys(tracked));
    return spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: repoDir,
      encoding: 'utf8',
      env: { ...withoutToolkitDir(), ...env },
    });
  };

  it('accepts links, anchors, names, and sections that resolve at TOOLKIT_SHA', () => {
    const result = run({
      'AGENTS.md': [
        `- [update](${BASE}/blob/${sha}/README.md#update-or-remove) and [skills](${BASE}/tree/${sha}/skills/)`,
        `- <${BASE}/blob/${sha}/skills/kit-plan/plan-file-template.md> and [repo](${BASE})`,
        '- Use the `kit-plan` skill § _Plan Artifact Policy_ and _Executing a Plan_, and the kit-debug role.',
        '',
      ].join('\n'),
      'docs/adr/0001-x.md': [
        `Read [kit-plan/SKILL.md](${BASE}/blob/${sha}/skills/kit-plan/SKILL.md)`,
        '§ _Pass 1 — Triage',
        '  and scope_ and [local](./README.md) § _Not In The Toolkit_.',
        '',
        `[debug](${BASE}/blob/${sha}/agents/kit-debug.md#boundaries) § _Boundaries_; § _Boundaries_`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`resolves at ${sha.slice(0, 7)}`));
  });

  it('rejects a link that does not use TOOLKIT_SHA', () => {
    const result = run({
      'CLAUDE.md': `See [plan](${BASE}/blob/main/skills/kit-plan/SKILL.md).\n`,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /do not use TOOLKIT_SHA/);
    assert.match(
      result.stderr,
      /CLAUDE\.md:1 -> .*\/blob\/main\/skills\/kit-plan\/SKILL\.md \(uses main\)/,
    );
  });

  for (const [label, link] of [
    ['a missing file', `blob/${sha}/skills/kit-old/SKILL.md`],
    ['a missing folder', `tree/${sha}/rules`],
    ['a folder linked as a file', `blob/${sha}/skills/kit-plan`],
  ]) {
    it(`rejects a link to ${label}`, () => {
      const result = run({ '.agents/README.md': `# Agents\n\n[x](${BASE}/${link})\n` });

      assert.equal(result.status, 1);
      assert.match(result.stderr, /to a path that .* does not have/);
      assert.match(result.stderr, /\.agents\/README\.md:3 -> /);
    });
  }

  it('rejects an anchor that no heading creates, including one inside a code block', () => {
    const result = run({
      'docs/guide.md': [
        `[a](${BASE}/blob/${sha}/README.md#update)`,
        `[b](${BASE}/blob/${sha}/README.md#not-a-heading)`,
        `[c](${BASE}/blob/${sha}/skills/kit-plan/SKILL.md#code-heading)`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/guide\.md:1 -> .*#update$/m);
    assert.match(result.stderr, /docs\/guide\.md:2 -> .*#not-a-heading$/m);
    assert.doesNotMatch(result.stderr, /#code-heading/);
  });

  it('rejects a kit- name that is neither a skill nor a role', () => {
    const result = run({
      '.claude/README.md':
        'Use the `kit-old-plan` skill. A `kit-` prefix and `kit-*` are not names.\n',
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /not a skill or role/);
    assert.match(result.stderr, /\.claude\/README\.md:1 -> kit-old-plan/);
    assert.doesNotMatch(result.stderr, /-> kit-$/m);
  });

  it('rejects a section that the toolkit file does not have, after wrapped lines', () => {
    const result = run({
      'docs/adr/0002-x.md': [
        'The `kit-plan` skill § _Plan Artifact Policy_ and _Running a',
        '  Plan_.',
        '',
        `[template](${BASE}/blob/${sha}/skills/kit-plan/plan-file-template.md) § _Goal_`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /0002-x\.md:1 -> skills\/kit-plan\/SKILL\.md § Running a Plan/);
    assert.match(result.stderr, /0002-x\.md:4 -> skills\/kit-plan\/plan-file-template\.md § Goal/);
    assert.doesNotMatch(result.stderr, /§ Plan Artifact Policy/);
  });

  it('ignores fenced code, links in inline code, untracked files, and docs/plan-* files', () => {
    writeFiles(repoDir, { 'docs/untracked.md': 'The `kit-gone` skill.\n' });
    const result = run({
      'docs/guide.md': [
        '```md',
        `[x](${BASE}/blob/main/skills/kit-gone/SKILL.md) and kit-gone`,
        '```',
        '',
        `Write \`${BASE}/blob/main/README.md\` like this.`,
        '',
      ].join('\n'),
      'docs/plan-x.md': 'The `kit-gone` skill.\n',
    });

    assert.equal(result.status, 0, result.stderr);
  });

  it('checks Markdown files only', () => {
    const result = run({ 'docs/notes.txt': 'kit-gone\n' });

    assert.equal(result.status, 0, result.stderr);
  });

  it('rejects a TOOLKIT_SHA that is not a full commit SHA', () => {
    const result = run({ 'AGENTS.md': '# Agents\n' }, { pin: 'main' });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /TOOLKIT_SHA must be a full 40-character commit SHA, got 'main'/);
  });

  it('reports an AGENT_TOOLKIT_DIR that lacks the commit', () => {
    const result = run({ 'AGENTS.md': '# Agents\n' }, { pin: 'a'.repeat(40) });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /AGENT_TOOLKIT_DIR .* has no commit a{40}/);
  });

  it('fetches TOOLKIT_SHA from TOOLKIT_URL when AGENT_TOOLKIT_DIR is not set', () => {
    writeFiles(repoDir, {
      '.github/workflows/claude.yml': workflow({ url: `file://${toolkitDir}` }),
      'AGENTS.md': 'Use the `kit-plan` skill § _Plan Artifact Policy_.\n',
    });
    git(repoDir, 'add', '-A');
    const result = spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: repoDir,
      encoding: 'utf8',
      env: withoutToolkitDir(),
    });

    assert.equal(result.status, 0, result.stderr);
  });
});
