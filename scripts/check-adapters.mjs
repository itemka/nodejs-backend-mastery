// Enforce thin-adapter discipline — see .agents/README.md:
// 1. Tool-specific adapter files must stay within MAX_LINES.
// 2. Every .claude/ adapter must have a matching .agents/ source, and every
//    portable skill and agent must have a .claude/ adapter.
// 3. Path-scoped .claude/rules/ files are size-checked only — they are a
//    Claude-native surface with no .agents/ counterpart (see ADR-0004) — and
//    each must declare `paths` frontmatter so it stays conditionally loaded.
// 4. Adapters must satisfy Claude Code's discovery contract. A subagent file
//    with no `name`, or whose opening `---` is not the first line, is skipped
//    as documentation without being reported; a bad `name` or a missing
//    `description` surfaces only in the debug log. Both fail silently at
//    runtime, so they are checked here instead.
//    Reference: https://code.claude.com/docs/en/subagents
// 5. Every relative Markdown link in the entry points, the agent docs, and
//    docs/ must resolve to an existing file or folder, so a removed or moved
//    file cannot leave a dangling link behind. URLs, mail links, and same-file
//    anchors are not checked, and neither are links inside code.

import { existsSync, readFileSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import * as ui from '@workspaces/cli-output';
import { parseDocument } from 'yaml';

const MAX_LINES = 30;

const ADAPTER_GLOBS = ['.claude/skills/**/*.md', '.claude/agents/*.md'];
const SOURCE_GLOBS = ['.agents/skills/*/SKILL.md', '.agents/agents/*.md'];
const SCOPED_RULE_GLOBS = ['.claude/rules/**/*.md'];
const AGENT_GLOBS = ['.claude/agents/*.md'];
const LINKED_DOC_GLOBS = [
  'AGENTS.md',
  'CLAUDE.md',
  '.agents/**/*.md',
  '.claude/**/*.md',
  'docs/**/*.md',
];

// docs/plan-* files are local working plans that are never committed, and
// .claude/worktrees/ holds whole extra checkouts (ESLint ignores it too).
const isOutsideLinkScope = (filePath) =>
  filePath.startsWith('docs/plan-') || filePath.startsWith('.claude/worktrees/');

// Templates under docs/templates/ use `…` as a link target still to be filled in.
const PLACEHOLDER_TARGETS = new Set(['…']);

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE_PATTERN = /(`+).+?\1/g;
const LINK_PATTERN = /\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

// Parse the same YAML surface the client reads; recognizing field names alone
// would accept malformed YAML that Claude ignores at load time.
const readFrontmatter = (filePath) => {
  const text = readFileSync(filePath, 'utf8');
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (match === null)
    return { problem: 'frontmatter must open with `---` on the first line and close with `---`' };
  const document = parseDocument(match[1]);
  if (document.errors.length > 0 || document.warnings.length > 0)
    return { problem: 'frontmatter must contain valid YAML with supported tags' };
  let fields;
  try {
    fields = document.toJS();
  } catch {
    return { problem: 'frontmatter contains invalid YAML aliases' };
  }
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields))
    return { problem: 'frontmatter must be a YAML mapping' };
  return { fields };
};

const scalarField = (fields, key) =>
  typeof fields[key] === 'string' && fields[key].trim() ? fields[key].trim() : null;

const ruleScopeProblem = (filePath) => {
  const { fields, problem } = readFrontmatter(filePath);
  if (problem) return problem;
  const paths = typeof fields.paths === 'string' ? fields.paths.split(',') : fields.paths;
  if (
    !Array.isArray(paths) ||
    paths.length === 0 ||
    paths.some((path) => typeof path !== 'string' || !path.trim())
  )
    return '`paths` must contain non-empty string patterns';
  return null;
};

// Mirrors the skip rules in Claude Code's subagent docs.
const agentDiscoveryProblem = (filePath) => {
  const { fields, problem } = readFrontmatter(filePath);
  if (problem) return problem;

  const name = scalarField(fields, 'name');
  if (name === null) return 'missing `name` or non-string value — expected a non-empty string';
  if (name.startsWith('-')) return `invalid \`name\` (${name}) — must not start with a hyphen`;
  if (name.includes(':')) return `invalid \`name\` (${name}) — \`:\` is reserved for plugins`;

  if (scalarField(fields, 'description') === null)
    return 'missing `description` or non-string value — expected a non-empty string';
  return null;
};

// Inline links and images outside fenced code blocks and inline code spans.
const listLinks = (markdown) => {
  const links = [];
  let fence = null;
  for (const [index, line] of markdown.split(/\r?\n/).entries()) {
    const marker = FENCE_PATTERN.exec(line)?.[1];
    if (fence !== null) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && line.trim() === marker)
        fence = null;
      continue;
    }
    if (marker !== undefined) {
      fence = marker;
      continue;
    }
    const prose = line.replaceAll(INLINE_CODE_PATTERN, (span) => ' '.repeat(span.length));
    for (const match of prose.matchAll(LINK_PATTERN))
      links.push({ line: index + 1, target: match[1].replace(/^<(.*)>$/, '$1') });
  }
  return links;
};

const linkTargetPath = (filePath, target) => {
  if (SCHEME_PATTERN.test(target) || target.startsWith('#') || PLACEHOLDER_TARGETS.has(target))
    return null;
  const path = target.split('#')[0].split('?')[0];
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // A malformed escape is checked as written and reported if it does not exist.
  }
  // GitHub resolves a leading `/` from the repository root.
  return decoded.startsWith('/') ? `.${decoded}` : join(dirname(filePath), decoded);
};

const countLines = (filePath) => {
  const text = readFileSync(filePath, 'utf8').replace(/\r?\n$/, '');
  return text === '' ? 0 : text.split(/\r?\n/).length;
};

const main = async () => {
  const oversized = [];
  const missingSources = [];
  const missingAdapters = [];
  const unscopedRules = [];
  const undiscoverable = [];
  const brokenLinks = [];

  for (const pattern of AGENT_GLOBS) {
    for await (const filePath of glob(pattern)) {
      const problem = agentDiscoveryProblem(filePath);
      if (problem !== null) undiscoverable.push(`${filePath}: ${problem}`);
    }
  }

  for (const pattern of ADAPTER_GLOBS) {
    for await (const filePath of glob(pattern)) {
      const lines = countLines(filePath);
      if (lines > MAX_LINES) oversized.push(`${filePath}: ${lines} lines`);
      const source = filePath.replace(/^\.claude\//, '.agents/');
      if (!existsSync(source)) missingSources.push(`${filePath} -> missing ${source}`);
    }
  }

  for (const pattern of SOURCE_GLOBS) {
    for await (const filePath of glob(pattern)) {
      const adapter = filePath.replace(/^\.agents\//, '.claude/');
      if (!existsSync(adapter)) missingAdapters.push(`${filePath} -> missing ${adapter}`);
    }
  }

  for (const pattern of SCOPED_RULE_GLOBS) {
    for await (const filePath of glob(pattern)) {
      const lines = countLines(filePath);
      if (lines > MAX_LINES) oversized.push(`${filePath}: ${lines} lines`);
      const problem = ruleScopeProblem(filePath);
      if (problem !== null) unscopedRules.push(`${filePath}: ${problem}`);
    }
  }

  for await (const filePath of glob(LINKED_DOC_GLOBS)) {
    if (isOutsideLinkScope(filePath)) continue;
    for (const { line, target } of listLinks(readFileSync(filePath, 'utf8'))) {
      const targetPath = linkTargetPath(filePath, target);
      if (targetPath !== null && !existsSync(targetPath))
        brokenLinks.push(`${filePath}:${line} -> ${target}`);
    }
  }

  const failures = [
    { label: `adapters exceed ${MAX_LINES}-line limit:`, items: oversized },
    { label: 'adapters without a matching .agents/ source:', items: missingSources },
    { label: 'portable sources without a .claude/ adapter:', items: missingAdapters },
    { label: 'path-scoped rules with invalid frontmatter or `paths`:', items: unscopedRules },
    { label: 'subagents Claude Code would skip at load time:', items: undiscoverable },
    { label: 'relative Markdown links with a missing target:', items: brokenLinks },
  ].filter(({ items }) => items.length > 0);

  if (failures.length === 0) {
    console.log(
      `${ui.prefix('[check:adapters]')} ${ui.ok(
        `all adapters are within ${MAX_LINES} lines, map 1:1 to .agents/ sources, every .claude/rules/ file is path-scoped, every subagent is discoverable, and every relative Markdown link resolves`,
      )}`,
    );
    return 0;
  }

  for (const { label, items } of failures) {
    console.error(`${ui.prefix('[check:adapters]')} ${ui.fail(label)}`);
    for (const item of items) console.error(`  ${ui.muted(item)}`);
  }
  if (failures.some(({ items }) => items !== brokenLinks))
    console.error(
      ui.muted(
        `\nAdapters must be thin pointers into .agents/ — move workflow content to the matching skill and keep .claude/ and .agents/ in 1:1 sync.`,
      ),
    );
  if (brokenLinks.length > 0)
    console.error(
      ui.muted(
        `\nPoint each link at a file that exists. A file that moved to another repository is linked by its URL there.`,
      ),
    );
  return 1;
};

process.exit(await main());
