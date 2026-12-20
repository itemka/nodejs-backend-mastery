import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, beforeEach, describe, it } from 'node:test';

import { gitEnvForOtherRepo } from './lib/repo.mjs';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'check-toolkit-refs.mjs');
const BASE = 'https://github.com/itemka/agent-toolkit';
const fixtureEnv = gitEnvForOtherRepo();
delete fixtureEnv.AGENT_TOOLKIT_DIR;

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
    { cwd, encoding: 'utf8', env: fixtureEnv },
  ).trim();

const writeFiles = (root, files) => {
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), contents);
  }
};

describe('check-toolkit-refs', () => {
  let tempDir;
  let toolkitDir;
  let mainSha;
  let installerSha;
  let repoDir;

  before(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'check-toolkit-refs-test-'));
    toolkitDir = join(tempDir, 'toolkit');
    mkdirSync(toolkitDir);
    git(toolkitDir, 'init', '--quiet', '--initial-branch=main');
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
      'skills/kit-debug/SKILL.md': '# Debug\n\n## Safety Rules\n',
      'agents/kit-debug.md': '# Debug\n\n## Boundaries\n',
    });
    git(toolkitDir, 'add', '-A');
    git(toolkitDir, 'commit', '--quiet', '-m', 'toolkit');
    mainSha = git(toolkitDir, 'rev-parse', 'HEAD');

    // Neither the checked-out branch nor the installer pin has main's heading.
    git(toolkitDir, 'switch', '--quiet', '-c', 'other');
    writeFiles(toolkitDir, { 'README.md': '# Other branch\n' });
    git(toolkitDir, 'commit', '--quiet', '-am', 'change heading');
    installerSha = git(toolkitDir, 'rev-parse', 'HEAD');
  });

  after(() => {
    rmSync(tempDir, { force: true, recursive: true });
  });

  beforeEach(() => {
    repoDir = mkdtempSync(join(tempDir, 'repo-'));
    git(repoDir, 'init', '--quiet');
  });

  const workflow = () =>
    [
      'jobs:',
      '  claude:',
      '    env:',
      `      TOOLKIT_URL: file://${toolkitDir}`,
      `      TOOLKIT_SHA: ${installerSha}`,
      '',
    ].join('\n');

  // Writes and stages the given files; anything else in the repo stays untracked.
  const run = (files, { env = { AGENT_TOOLKIT_DIR: toolkitDir } } = {}) => {
    const tracked = { '.github/workflows/claude.yml': workflow(), ...files };
    writeFiles(repoDir, tracked);
    git(repoDir, 'add', '--', ...Object.keys(tracked));
    return spawnSync(process.execPath, [SCRIPT_PATH], {
      cwd: repoDir,
      encoding: 'utf8',
      env: { ...fixtureEnv, ...env },
    });
  };

  it('checks links, anchors, names, and sections on local main regardless of HEAD and the installer pin', () => {
    const result = run({
      'AGENTS.md': [
        `- [update](${BASE}/blob/main/README.md#update-or-remove) and [skills](${BASE}/tree/main/skills/)`,
        `- <${BASE}/blob/main/skills/kit-plan/plan-file-template.md> and [repo](${BASE})`,
        '- Use the `kit-plan` skill § _Plan Artifact Policy_ and _Executing a Plan_, and the kit-debug role.',
        '',
      ].join('\n'),
      'docs/adr/0001-x.md': [
        `Read [kit-plan/SKILL.md](${BASE}/blob/main/skills/kit-plan/SKILL.md)`,
        '§ _Pass 1 — Triage',
        '  and scope_ and [local](./README.md) § _Not In The Toolkit_.',
        '',
        `[debug](${BASE}/blob/main/agents/kit-debug.md#boundaries) § _Boundaries_; § _Boundaries_`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`main (${mainSha.slice(0, 7)})`));
  });

  it('rejects a link pinned to the installer commit', () => {
    const result = run({
      'CLAUDE.md': `See [plan](${BASE}/blob/${installerSha}/skills/kit-plan/SKILL.md).\n`,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /do not use main/);
    assert.ok(result.stderr.includes(`CLAUDE.md:1 -> ${BASE}/blob/${installerSha}/`));
  });

  for (const [label, kind, path] of [
    ['a missing file', 'blob', 'skills/kit-old/SKILL.md'],
    ['a missing folder', 'tree', 'rules'],
    ['a folder linked as a file', 'blob', 'skills/kit-plan'],
  ]) {
    it(`rejects a link to ${label}`, () => {
      const link = `${kind}/main/${path}`;
      const result = run({ '.agents/README.md': `# Agents\n\n[x](${BASE}/${link})\n` });

      assert.equal(result.status, 1);
      assert.doesNotMatch(result.stderr, /do not use main/);
      assert.match(result.stderr, /to a missing path/);
      assert.match(result.stderr, /\.agents\/README\.md:3 -> /);
    });
  }

  it('checks the branch on a tree root even without a trailing slash', () => {
    const result = run({
      'README.md': `[head](${BASE}/tree/main) and [other](${BASE}/tree/other)`,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /\/tree\/other \(uses other\)/);
    assert.doesNotMatch(result.stderr, /\/tree\/main|to a missing path/);
  });

  it('checks heading fragments after a query string', () => {
    const url = `${BASE}/blob/main/README.md?ref=docs`;
    const result = run({
      'README.md': `[valid](${url}#update-or-remove) and [broken](${url}#deleted)`,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /README\.md\?ref=docs#deleted/);
    assert.doesNotMatch(result.stderr, /#update-or-remove/);
  });

  it('leaves the punctuation after a bare URL out of the path', () => {
    const result = run({
      'README.md': [
        `See ${BASE}/blob/main/README.md. Read ${BASE}/blob/main/skills/kit-plan/SKILL.md#plan-artifact-policy, then`,
        `${BASE}/tree/main/skills: or ${BASE}/blob/main/GONE.md?`,
        '',
        `[link](${BASE}/blob/main/README.md.) and <${BASE}/blob/main/README.md.>`,
        '',
        `[ref]: ${BASE}/blob/main/README.md.`,
        '',
        `In emphasis: _${BASE}/blob/main/README.md_ and _${BASE}/blob/main/GONE.md_`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /README\.md:2 -> .*\/blob\/main\/GONE\.md$/m);
    assert.doesNotMatch(result.stderr, /README\.md:1 |\/skills:/);
    // A link destination keeps the punctuation, so README.md. is a missing path.
    assert.equal(result.stderr.match(/README\.md:4 -> .*\/README\.md\.$/gm)?.length, 2);
    assert.match(result.stderr, /README\.md:6 -> .*\/README\.md\.$/m);
    // A URL in _emphasis_ is checked, without the closing underscore.
    assert.equal(result.stderr.match(/README\.md:8 -> /g)?.length, 1);
    assert.match(result.stderr, /README\.md:8 -> .*\/blob\/main\/GONE\.md$/m);
  });

  it('reports toolkit links in a form the check cannot verify', () => {
    const result = run({
      'docs/guide.md': [
        '[a](http://github.com/itemka/agent-toolkit/blob/main/README.md)',
        '[b](https://www.github.com/itemka/agent-toolkit/blob/main/README.md)',
        `[c](${BASE}/raw/main/README.md) and [d](${BASE}/blame/main/README.md)`,
        '<https://raw.githubusercontent.com/itemka/agent-toolkit/main/README.md>',
        '[e](https://github.com/Itemka/agent-toolkit/blob/main/README.md)',
        `[repo](${BASE}), [clone](${BASE}.git), and [PR 14](${BASE}/pull/14)`,
        '_www.github.com/itemka/agent-toolkit/blob/main/README.md_',
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /in a form the check cannot verify/);
    for (const line of [1, 2, 3, 4, 5, 7])
      assert.match(result.stderr, new RegExp(String.raw`guide\.md:${line} -> `));
    assert.match(
      result.stderr,
      /guide\.md:3 -> .*\/raw\/main\/README\.md\n.*guide\.md:3 -> .*\/blame\//,
    );
    assert.doesNotMatch(result.stderr, /guide\.md:6/);
  });

  it('rejects an anchor that no heading creates, including one inside a code block', () => {
    const result = run({
      'docs/guide.md': [
        `[a](${BASE}/blob/main/README.md#update)`,
        `[b](${BASE}/blob/main/README.md#not-a-heading)`,
        `[c](${BASE}/blob/main/skills/kit-plan/SKILL.md#code-heading)`,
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
        `[template](${BASE}/blob/main/skills/kit-plan/plan-file-template.md) § _Goal_`,
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /0002-x\.md:1 -> skills\/kit-plan\/SKILL\.md § Running a Plan/);
    assert.match(result.stderr, /0002-x\.md:4 -> skills\/kit-plan\/plan-file-template\.md § Goal/);
    assert.doesNotMatch(result.stderr, /§ Plan Artifact Policy/);
  });

  it('uses the named role or skill when both have the same name', () => {
    const result = run({
      'AGENTS.md': [
        'Use the `kit-debug` role § _Boundaries_.',
        'Use the kit-debug skill § _Safety Rules_.',
        'Use the `kit-debug` subagent § _Safety Rules_.',
        'Use the `kit-debug` skill § _Boundaries_.',
        'Use the role `kit-debug` § _Boundaries_.',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stderr, /AGENTS\.md:[125] ->/);
    assert.match(result.stderr, /AGENTS\.md:3 -> agents\/kit-debug\.md § Safety Rules/);
    assert.match(result.stderr, /AGENTS\.md:4 -> skills\/kit-debug\/SKILL\.md § Boundaries/);
  });

  it('keeps section references within the same list item or table row', () => {
    const result = run({
      'docs/guide.md': [
        '- The `kit-plan` skill § _Plan Artifact Policy_.',
        '- See `repo-map.md` § _Config And CI_.',
        '1. Use the kit-debug role',
        '   § _Missing_.',
        '2. See `repo-map.md` § _Local_.',
        '',
        '| File | Section |',
        '| --- | --- |',
        '| kit-debug role | § _Boundaries_ |',
        '| repo-map.md | § _Local_ |',
        '',
        'File|Section',
        '---|---',
        'kit-plan|§ _Plan Artifact Policy_',
        'repo-map.md|§ _Local_',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /guide\.md:4 -> agents\/kit-debug\.md § Missing/);
    assert.doesNotMatch(result.stderr, /§ (Config And CI|Local|Boundaries)/);
  });

  it('ends a section reference at a code span that names a local file', () => {
    const result = run({
      'docs/guide.md': [
        'Use the `kit-plan` skill. For the layout, see `repo-map.md` § _Apps_.',
        '',
        'The `kit-plan` skill, then [repo map](./repo-map.md) § _Local_.',
        '',
        'The `kit-plan` skill § _Missing_.',
        '',
      ].join('\n'),
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /guide\.md:5 -> skills\/kit-plan\/SKILL\.md § Missing/);
    assert.doesNotMatch(result.stderr, /§ (Apps|Local)/);
  });

  it('ignores fenced code, links in inline code, untracked files, and docs/plan-* files', () => {
    writeFiles(repoDir, { 'docs/untracked.md': 'The `kit-gone` skill.\n' });
    const result = run({
      'docs/guide.md': [
        '```md',
        `[x](${BASE}/blob/other/skills/kit-gone/SKILL.md) and kit-gone`,
        '```',
        '',
        `Write \`${BASE}/blob/other/README.md\` like this.`,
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

  it('reports a missing toolkit URL before fetching', () => {
    const result = run({ '.github/workflows/claude.yml': 'jobs: {}\n' }, { env: {} });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /must set TOOLKIT_URL exactly once, found 0/);
  });

  it('reports an AGENT_TOOLKIT_DIR without local main', () => {
    const result = run({ 'AGENTS.md': '# Agents\n' }, { env: { AGENT_TOOLKIT_DIR: repoDir } });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot read local main in AGENT_TOOLKIT_DIR/);
  });

  it('reads the local toolkit independently of the project Git environment', () => {
    const result = run(
      { 'AGENTS.md': 'Use the `kit-plan` skill § _Plan Artifact Policy_.' },
      {
        env: {
          AGENT_TOOLKIT_DIR: toolkitDir,
          GIT_DIR: join(repoDir, '.git'),
          GIT_WORK_TREE: repoDir,
        },
      },
    );

    assert.equal(result.status, 0, result.stderr);
  });

  it('fetches main outside the project even when the default branch and installer pin differ', () => {
    const result = run(
      {
        'AGENTS.md': `[update](${BASE}/blob/main/README.md#update-or-remove)`,
      },
      { env: { GIT_DIR: join(repoDir, '.git'), GIT_WORK_TREE: repoDir } },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(`main (${mainSha.slice(0, 7)})`));
    assert.equal(existsSync(join(repoDir, '.git', 'FETCH_HEAD')), false);
  });
});
