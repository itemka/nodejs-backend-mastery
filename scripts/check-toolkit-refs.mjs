// Check that the docs' references to agent-toolkit resolve at the commit the
// @claude workflow installs (TOOLKIT_SHA in .github/workflows/claude.yml), so a
// rename in the toolkit cannot leave a broken link or name behind unnoticed:
// 1. A link to a toolkit file or folder names TOOLKIT_SHA, its path exists at
//    that commit, and its #anchor matches a heading in the file.
// 2. Every kit- name is a skill or a role of the toolkit at that commit.
// 3. A `§ _Heading_` that follows a toolkit link or kit- name in the same
//    paragraph names a heading of that file.
// Only Markdown files that Git tracks are read, outside fenced code. Links
// inside inline code are not links, but kit- names inside it still count.
//
// The toolkit is read with git: from AGENT_TOOLKIT_DIR when it is set (a clone
// that has the commit), otherwise by fetching that one commit from TOOLKIT_URL,
// which needs network access. That is why this check runs in CI and is not
// part of validate:all, which stays offline.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as ui from '@workspaces/cli-output';

import { blankInlineCode, headingSlug, headingSlugs, proseLines } from './lib/markdown.mjs';
import { gitEnvForOtherRepo } from './lib/repo.mjs';

const WORKFLOW = '.github/workflows/claude.yml';
const DOC_PATHS = ['AGENTS.md', 'CLAUDE.md', 'README.md', '.agents', '.claude', 'docs'];

// docs/plan-* files are local working plans, and .claude/worktrees/ holds whole
// extra checkouts; check-adapters.mjs skips them too.
const isInScope = (path) =>
  path.endsWith('.md') && !path.startsWith('docs/plan-') && !path.startsWith('.claude/worktrees/');

const URL_PATTERN = /https:\/\/github\.com\/itemka\/agent-toolkit\/(?:blob|tree)\/[^\s)>"'`]+/g;
const LINK_PATTERN = /\]\(\s*<?[^)\s>]+>?(?:\s+"[^"]*")?\s*\)/g;
const NAME_PATTERN = /(?<![\w-])kit-[a-z0-9]+(?:-[a-z0-9]+)*(?![\w-])/g;
const QUALIFIER_AFTER = /^`?\s+(skill|role|subagent)\b/i;
const QUALIFIER_BEFORE = /\b(skill|role|subagent)\s+`?$/i;
const LIST_ITEM_PATTERN = /^\s*(?:[-+*]|\d{1,9}[.)])\s+/;
const TABLE_DIVIDER_PATTERN = /^:?-+:?\s*\|/;
const SECTION_PATTERN = /§\s*(_[^_]+_(?:\s*(?:,\s*and|,|and)\s*_[^_]+_)*)/g;
const SHA_PATTERN = /^[0-9a-f]{40}$/;

class SetupError extends Error {}

// Only toolkit commands change repositories. Keep the project's index for ls-files.
let toolkitEnv;
const git = (args, cwd) => {
  try {
    if (cwd && !toolkitEnv) toolkitEnv = gitEnvForOtherRepo();
    return execFileSync('git', args, {
      cwd,
      env: cwd ? toolkitEnv : process.env,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = error.stderr?.toString().trim() || error.message;
    throw new SetupError(`git ${args[0]} failed: ${detail}`);
  }
};

const workflowValue = (workflow, key) => {
  const values = [...workflow.matchAll(new RegExp(String.raw`^\s*${key}:\s*(\S+)\s*$`, 'gm'))].map(
    (match) => match[1].replace(/^(['"])(.*)\1$/, '$2'),
  );
  if (values.length !== 1)
    throw new SetupError(`${WORKFLOW} must set ${key} exactly once, found ${values.length}.`);
  return values[0];
};

const readPin = () => {
  if (!existsSync(WORKFLOW)) throw new SetupError(`${WORKFLOW} is missing.`);
  const workflow = readFileSync(WORKFLOW, 'utf8');
  const sha = workflowValue(workflow, 'TOOLKIT_SHA');
  if (!SHA_PATTERN.test(sha))
    throw new SetupError(`TOOLKIT_SHA must be a full 40-character commit SHA, got '${sha}'.`);
  return { sha, url: workflowValue(workflow, 'TOOLKIT_URL') };
};

const openToolkit = ({ sha, url }) => {
  const localDir = process.env.AGENT_TOOLKIT_DIR;
  if (localDir) {
    try {
      git(['cat-file', '-e', `${sha}^{commit}`], localDir);
    } catch {
      throw new SetupError(
        `AGENT_TOOLKIT_DIR (${localDir}) has no commit ${sha}. Run git fetch there, or unset AGENT_TOOLKIT_DIR to fetch the commit.`,
      );
    }
    return { root: localDir, close: () => {} };
  }
  const root = mkdtempSync(join(tmpdir(), 'agent-toolkit-'));
  const close = () => rmSync(root, { force: true, recursive: true });
  try {
    git(['init', '--quiet'], root);
    git(['fetch', '--quiet', '--depth', '1', '--no-tags', url, sha], root);
  } catch (error) {
    close();
    throw new SetupError(
      `Could not fetch ${sha} from ${url}. The check needs network access, or AGENT_TOOLKIT_DIR set to a clone that has the commit. (${error.message})`,
    );
  }
  return { root, close };
};

const toolkitReader = ({ root }, sha) => {
  const files = new Set(git(['ls-tree', '-r', '-z', '--name-only', sha], root).split('\0'));
  files.delete('');
  const slugs = new Map();
  return {
    hasFile: (path) => files.has(path),
    hasFolder: (path) => path === '' || [...files].some((file) => file.startsWith(`${path}/`)),
    // Only unqualified names default to the skill when both files exist.
    nameFile: (name, qualifier) => {
      const skill = `skills/${name}/SKILL.md`;
      const role = `agents/${name}.md`;
      if ((!qualifier || qualifier === 'skill') && files.has(skill)) return skill;
      return qualifier !== 'skill' && files.has(role) ? role : null;
    },
    slugs: (path) => {
      if (!slugs.has(path)) slugs.set(path, headingSlugs(git(['show', `${sha}:${path}`], root)));
      return slugs.get(path);
    },
  };
};

const decodeComponent = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

// Join wrapped prose, keeping each list item and table row independent.
const paragraphs = (markdown) => {
  const groups = [];
  let current = null;
  let inTable = false;
  for (const { line, text } of proseLines(markdown)) {
    if (text.trim() === '') {
      current = null;
      inTable = false;
      continue;
    }
    // A table can omit its outer pipes, including on compact rows like "a|b".
    const row = text.trimStart();
    inTable =
      row.startsWith('|') || TABLE_DIVIDER_PATTERN.test(row) || (inTable && row.includes('|'));
    if (
      current === null ||
      line !== current.lastLine + 1 ||
      LIST_ITEM_PATTERN.test(text) ||
      inTable
    ) {
      current = { lastLine: line, starts: [], text: '' };
      groups.push(current);
    } else {
      current.text += '\n';
    }
    current.starts.push({ line, offset: current.text.length });
    current.text += text;
    current.lastLine = line;
    if (inTable) current = null;
  }
  return groups;
};

const lineAt = ({ starts }, offset) => starts.findLast((start) => start.offset <= offset).line;

const checkFile = (path, toolkit, sha, problems) => {
  for (const paragraph of paragraphs(readFileSync(path, 'utf8'))) {
    const at = (offset) => `${path}:${lineAt(paragraph, offset)}`;
    const prose = blankInlineCode(paragraph.text);
    // Each reference a § can follow: its end, and the toolkit file it names
    // (null for a link to a file in this repository).
    const references = [];
    const urlSpans = [];

    for (const match of prose.matchAll(URL_PATTERN)) {
      const [url] = match;
      const { pathname, hash } = new URL(url);
      const [kind, ref, ...parts] = pathname.split('/').slice(3);
      const anchor = decodeComponent(hash.slice(1));
      const end = match.index + url.length;
      urlSpans.push([match.index, end]);
      const filePath = decodeComponent(parts.join('/')).replace(/\/+$/, '');
      references.push({ end, file: kind === 'blob' && filePath.endsWith('.md') ? filePath : null });
      if (ref !== sha) problems.ref.push(`${at(match.index)} -> ${url} (uses ${ref})`);
      const exists = kind === 'blob' ? toolkit.hasFile(filePath) : toolkit.hasFolder(filePath);
      if (!exists) {
        problems.path.push(`${at(match.index)} -> ${url}`);
        references.at(-1).file = null;
      } else if (anchor && filePath.endsWith('.md') && !toolkit.slugs(filePath).has(anchor)) {
        problems.anchor.push(`${at(match.index)} -> ${url}`);
      }
    }

    for (const match of prose.matchAll(LINK_PATTERN)) {
      const end = match.index + match[0].length;
      if (!urlSpans.some(([start, stop]) => start >= match.index && stop <= end))
        references.push({ end, file: null });
    }

    for (const match of paragraph.text.matchAll(NAME_PATTERN)) {
      const end = match.index + match[0].length;
      if (urlSpans.some(([start, stop]) => match.index >= start && end <= stop)) continue;
      const qualifier =
        QUALIFIER_AFTER.exec(paragraph.text.slice(end)) ??
        QUALIFIER_BEFORE.exec(paragraph.text.slice(0, match.index));
      const file = toolkit.nameFile(match[0], qualifier?.[1].toLowerCase());
      if (file === null) problems.name.push(`${at(match.index)} -> ${match[0]}`);
      references.push({ end, file });
    }

    for (const match of paragraph.text.matchAll(SECTION_PATTERN)) {
      let subject = null;
      for (const reference of references)
        if (reference.end <= match.index && (subject === null || reference.end > subject.end))
          subject = reference;
      if (subject?.file == null) continue;
      for (const [, heading] of match[1].matchAll(/_([^_]+)_/g)) {
        const name = heading.replaceAll(/\s+/g, ' ').trim();
        if (!toolkit.slugs(subject.file).has(headingSlug(name)))
          problems.section.push(`${at(match.index)} -> ${subject.file} § ${name}`);
      }
    }
  }
};

const main = () => {
  const pin = readPin();
  const docs = git(['ls-files', '-z', '--cached', '--', ...DOC_PATHS])
    .split('\0')
    .filter((path) => isInScope(path) && existsSync(path));
  const opened = openToolkit(pin);
  const problems = { ref: [], path: [], anchor: [], name: [], section: [] };
  try {
    const toolkit = toolkitReader(opened, pin.sha);
    for (const path of docs) checkFile(path, toolkit, pin.sha, problems);
  } finally {
    opened.close();
  }

  const short = pin.sha.slice(0, 7);
  const failures = [
    { label: `toolkit links that do not use TOOLKIT_SHA (${short}):`, items: problems.ref },
    { label: `toolkit links to a path that ${short} does not have:`, items: problems.path },
    { label: 'toolkit links to a heading the file does not have:', items: problems.anchor },
    { label: `kit- names that are not a skill or role at ${short}:`, items: problems.name },
    { label: 'sections (§) that the toolkit file does not have:', items: problems.section },
  ].filter(({ items }) => items.length > 0);

  if (failures.length === 0) {
    console.log(
      `${ui.prefix('[check:toolkit-refs]')} ${ui.ok(
        `every agent-toolkit link, section, and kit- name resolves at ${short}`,
      )}`,
    );
    return 0;
  }
  for (const { label, items } of failures) {
    console.error(`${ui.prefix('[check:toolkit-refs]')} ${ui.fail(label)}`);
    for (const item of items) console.error(`  ${ui.muted(item)}`);
  }
  console.error(
    ui.muted(
      `\nLink to the toolkit at TOOLKIT_SHA from ${WORKFLOW}, and use names and headings that exist at that commit. After moving TOOLKIT_SHA, put the same SHA in every toolkit link.`,
    ),
  );
  return 1;
};

try {
  process.exitCode = main();
} catch (error) {
  if (!(error instanceof SetupError)) throw error;
  console.error(`${ui.prefix('[check:toolkit-refs]')} ${ui.fail(error.message)}`);
  process.exitCode = 1;
}
