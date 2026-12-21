import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it } from 'node:test';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'check-adapters.mjs');

const VALID_FRONTMATTER = [
  '---',
  'name: repo-reviewer',
  'description: Reviews diffs.',
  '---',
  '',
].join('\n');

describe('check-adapters subagent discovery', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'check-adapters-test-'));
    mkdirSync(join(tempDir, '.agents', 'agents'), { recursive: true });
    mkdirSync(join(tempDir, '.claude', 'agents'), { recursive: true });
    // A matching .agents/ source keeps the 1:1 adapter checks quiet, so the
    // assertions below can only be tripped by the discovery contract.
    writeFileSync(join(tempDir, '.agents', 'agents', 'reviewer.md'), '# Reviewer\n');
  });

  afterEach(() => {
    rmSync(tempDir, { force: true, recursive: true });
  });

  const writeAdapter = (contents) => {
    writeFileSync(join(tempDir, '.claude', 'agents', 'reviewer.md'), contents);
    return spawnSync(process.execPath, [SCRIPT_PATH], { cwd: tempDir, encoding: 'utf8' });
  };

  it('accepts an adapter that Claude Code can discover', () => {
    const result = writeAdapter(`${VALID_FRONTMATTER}Body.\n`);

    assert.equal(result.status, 0, result.stderr);
  });

  it('rejects frontmatter that does not open on the first line', () => {
    const result = writeAdapter(`\n${VALID_FRONTMATTER}Body.\n`);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /must open with `---` on the first line/);
  });

  it('rejects a missing name, which Claude Code skips without reporting', () => {
    const result = writeAdapter('---\ndescription: Reviews diffs.\n---\nBody.\n');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing `name`/);
  });

  it('rejects a missing description', () => {
    const result = writeAdapter('---\nname: repo-reviewer\n---\nBody.\n');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing `description`/);
  });

  for (const [label, fields] of [
    ['malformed YAML', 'name: repo-reviewer\ndescription: [unterminated'],
    ['a comment-only description', 'name: repo-reviewer\ndescription: # TODO'],
    ['a list description', 'name: repo-reviewer\ndescription: [Reviews diffs.]'],
    ['a numeric name', 'name: 123\ndescription: Reviews diffs.'],
    ['duplicate fields', 'name: repo-reviewer\nname: other\ndescription: Reviews diffs.'],
  ]) {
    it(`rejects ${label}`, () => {
      const result = writeAdapter(`---\n${fields}\n---\nBody.\n`);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /subagents Claude Code would skip/);
    });
  }

  it('accepts quoted fields, comments, and a block scalar description', () => {
    const result = writeAdapter(
      '---\nname: "repo-reviewer" # comment\ndescription: >-\n  Reviews diffs\n  for correctness.\n---\nBody.\n',
    );
    assert.equal(result.status, 0, result.stderr);
  });

  for (const [label, paths] of [
    ['malformed YAML', '[unterminated'],
    ['an empty field', ''],
    ['an empty list', '[]'],
    ['a comment-only field', '# TODO'],
    ['a blank list entry', '[" "]'],
    ['a mixed-type list', '["src/**", 42]'],
    ['a mapping', '{src: "**"}'],
  ]) {
    it(`rejects rule paths with ${label}`, () => {
      mkdirSync(join(tempDir, '.claude', 'rules'));
      writeFileSync(
        join(tempDir, '.claude', 'rules', 'example.md'),
        `---\npaths: ${paths}\n---\nRule.\n`,
      );
      const result = writeAdapter(`${VALID_FRONTMATTER}Body.\n`);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /path-scoped rules with invalid frontmatter or `paths`/);
    });
  }

  for (const paths of ['["src/**", "test/**"]', '"src/**, test/**"']) {
    it(`accepts scoped rule paths ${paths}`, () => {
      mkdirSync(join(tempDir, '.claude', 'rules'));
      writeFileSync(
        join(tempDir, '.claude', 'rules', 'example.md'),
        `---\npaths: ${paths}\n---\nRule.\n`,
      );
      const result = writeAdapter(`${VALID_FRONTMATTER}Body.\n`);
      assert.equal(result.status, 0, result.stderr);
    });
  }

  for (const [label, name] of [
    ['a plugin-reserved colon', 'repo:reviewer'],
    ['a leading hyphen', '-reviewer'],
  ]) {
    it(`rejects a name with ${label}`, () => {
      const result = writeAdapter(`---\nname: ${name}\ndescription: Reviews diffs.\n---\nBody.\n`);

      assert.equal(result.status, 1);
      assert.match(result.stderr, /invalid `name`/);
    });
  }
});

describe('check-adapters skill adapters', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'check-adapters-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { force: true, recursive: true });
  });

  const writeSkill = (root, name, contents = `---\nname: ${name}\n---\nBody.\n`) => {
    mkdirSync(join(tempDir, root, 'skills', name), { recursive: true });
    writeFileSync(join(tempDir, root, 'skills', name, 'SKILL.md'), contents);
  };

  const runCheck = () =>
    spawnSync(process.execPath, [SCRIPT_PATH], { cwd: tempDir, encoding: 'utf8' });

  it('accepts a project skill with its Claude adapter', () => {
    writeSkill('.agents', 'diagrams');
    writeSkill('.claude', 'diagrams');

    const result = runCheck();

    assert.equal(result.status, 0, result.stderr);
  });

  it('rejects a Claude skill adapter without a project skill', () => {
    writeSkill('.claude', 'diagrams');

    const result = runCheck();

    assert.equal(result.status, 1);
    assert.match(result.stderr, /adapters without a matching \.agents\/ source/);
    assert.match(result.stderr, /\.claude\/skills\/diagrams\/SKILL\.md/);
  });

  it('rejects a project skill without a Claude adapter', () => {
    writeSkill('.agents', 'diagrams');

    const result = runCheck();

    assert.equal(result.status, 1);
    assert.match(result.stderr, /portable sources without a \.claude\/ adapter/);
  });

  it('rejects a Claude skill adapter over the line limit', () => {
    writeSkill('.agents', 'diagrams');
    writeSkill('.claude', 'diagrams', `---\nname: diagrams\n---\n${'Line.\n'.repeat(30)}`);

    const result = runCheck();

    assert.equal(result.status, 1);
    assert.match(result.stderr, /adapters exceed 30-line limit/);
  });
});

describe('check-adapters Markdown links', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'check-adapters-test-'));
    mkdirSync(join(tempDir, 'docs', 'adr'), { recursive: true });
    writeFileSync(join(tempDir, 'docs', 'adr', 'README.md'), '# ADRs\n');
  });

  afterEach(() => {
    rmSync(tempDir, { force: true, recursive: true });
  });

  const writeDoc = (path, contents) => {
    const filePath = join(tempDir, path);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents);
    return spawnSync(process.execPath, [SCRIPT_PATH], { cwd: tempDir, encoding: 'utf8' });
  };

  it('accepts links that resolve or point outside the repository', () => {
    const result = writeDoc(
      'AGENTS.md',
      [
        '- [ADRs](docs/adr/README.md#index) and [folder](docs/adr/)',
        '- [root](/docs/adr/README.md) and [spaced](<docs/adr/README.md>)',
        '- ![image](docs/adr/README.md "title")',
        '- [toolkit](https://github.com/itemka/agent-toolkit) and [mail](mailto:a@b.c)',
        '- [anchor](#top) and [placeholder](…)',
        '',
      ].join('\n'),
    );

    assert.equal(result.status, 0, result.stderr);
  });

  it('reports a missing target with its file and line', () => {
    const result = writeDoc(
      '.agents/README.md',
      '# Agents\n\nSee [plan](./skills/plan/SKILL.md).\n',
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /relative Markdown links with a missing target/);
    assert.match(result.stderr, /\.agents\/README\.md:3 -> \.\/skills\/plan\/SKILL\.md/);
  });

  it('resolves a link from the folder of the file that holds it', () => {
    const result = writeDoc('docs/adr/0001-x.md', '[index](./README.md) and [wrong](docs/x.md)\n');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/adr\/0001-x\.md:1 -> docs\/x\.md/);
    assert.doesNotMatch(result.stderr, /-> \.\/README\.md/);
  });

  for (const [label, path] of [
    ['CLAUDE.md', 'CLAUDE.md'],
    ['a .claude/ file', '.claude/README.md'],
    ['a docs/ file', 'docs/guide.md'],
  ]) {
    it(`checks links in ${label}`, () => {
      const result = writeDoc(path, '[gone](missing.md)\n');

      assert.equal(result.status, 1);
      assert.match(result.stderr, /-> missing\.md/);
    });
  }

  it('ignores links inside fenced code blocks and inline code', () => {
    const result = writeDoc(
      'docs/guide.md',
      ['```md', '[gone](missing.md)', '```', '', 'Write `[gone](missing.md)` like this.', ''].join(
        '\n',
      ),
    );

    assert.equal(result.status, 0, result.stderr);
  });

  for (const path of ['docs/plan-cutover.md', '.claude/worktrees/feature/docs/guide.md']) {
    it(`skips ${path}`, () => {
      const result = writeDoc(path, '[gone](missing.md)\n');

      assert.equal(result.status, 0, result.stderr);
    });
  }
});
