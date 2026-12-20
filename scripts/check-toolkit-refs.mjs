// Check the docs against one snapshot of agent-toolkit's main branch.
// The @claude workflow pins its installer independently.
// 1. A link to a toolkit file or folder has the form
//    https://github.com/itemka/agent-toolkit/(blob|tree)/main/<path>, its
//    path exists at that commit, and its #anchor matches a heading in the
//    file. Other forms (http, www, raw, blame) are reported, because the
//    check cannot verify them.
// 2. Every kit- name is a skill or a role of the toolkit at that commit.
// 3. A `§ _Heading_` that follows a toolkit link or kit- name in the same
//    paragraph names a heading of that file. A local link or a code span
//    such as `repo-map.md` in between ends that reference.
// Only Markdown files that Git tracks are read, outside fenced code. Links
// inside inline code are not links, but kit- names inside it still count.
//
// AGENT_TOOLKIT_DIR selects a clone's local main branch for offline checks.
// CI fetches main from TOOLKIT_URL, so the check stays outside validate:all.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as ui from '@workspaces/cli-output';

import {
  blankInlineCode,
  headingSlug,
  headingSlugs,
  inlineCodeSpans,
  proseLines,
} from './lib/markdown.mjs';
import { gitEnvForOtherRepo } from './lib/repo.mjs';

const WORKFLOW = '.github/workflows/claude.yml';
const TOOLKIT_BRANCH = 'main';
const TOOLKIT_REF = `refs/heads/${TOOLKIT_BRANCH}`;
const DOC_PATHS = ['AGENTS.md', 'CLAUDE.md', 'README.md', '.agents', '.claude', 'docs'];

// docs/plan-* files are local working plans, and .claude/worktrees/ holds whole
// extra checkouts; check-adapters.mjs skips them too.
const isInScope = (path) =>
  path.endsWith('.md') && !path.startsWith('docs/plan-') && !path.startsWith('.claude/worktrees/');

// Any link to a toolkit file or folder, in each spelling GitHub serves. The
// lookbehind leaves out `_`, so a URL in _emphasis_ is still found.
const URL_PATTERN =
  /(?<![A-Za-z0-9./-])(?:https?:\/\/)?(?:www\.)?(?:github\.com\/itemka\/agent-toolkit\/(?:blob|tree|raw|blame)\/|raw\.githubusercontent\.com\/itemka\/agent-toolkit\/)[^\s)>"'`]*/gi;
// The one form the check can resolve.
const CHECKED_URL_PATTERN = /^https:\/\/github\.com\/itemka\/agent-toolkit\/(?:blob|tree)\//;
// Like GitHub's autolinks, a bare URL does not take the punctuation after it.
// A link destination, an <autolink>, or a reference definition keeps it.
const TRAILING_PUNCTUATION_PATTERN = /[.,:;!?*_~]+$/;
const DESTINATION_START_PATTERN = /(?:\]\(\s*<?|<|^\s{0,3}\[[^\]]+\]:\s*<?)$/;
const LINK_PATTERN = /\]\(\s*<?[^)\s>]+>?(?:\s+"[^"]*")?\s*\)/g;
const NAME_PATTERN = /(?<![\w-])kit-[a-z0-9]+(?:-[a-z0-9]+)*(?![\w-])/g;
const HAS_NAME_PATTERN = new RegExp(NAME_PATTERN.source);
const QUALIFIER_AFTER = /^`?\s+(skill|role|subagent)\b/i;
const QUALIFIER_BEFORE = /\b(skill|role|subagent)\s+`?$/i;
const LIST_ITEM_PATTERN = /^\s*(?:[-+*]|\d{1,9}[.)])\s+/;
const TABLE_DIVIDER_PATTERN = /^:?-+:?\s*\|/;
const SECTION_PATTERN = /§\s*(_[^_]+_(?:\s*(?:,\s*and|,|and)\s*_[^_]+_)*)/g;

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

const readToolkitUrl = () => {
  if (!existsSync(WORKFLOW)) throw new SetupError(`${WORKFLOW} is missing.`);
  const workflow = readFileSync(WORKFLOW, 'utf8');
  const values = [...workflow.matchAll(/^\s*TOOLKIT_URL:\s*(\S+)\s*$/gm)].map((match) =>
    match[1].replace(/^(['"])(.*)\1$/, '$2'),
  );
  if (values.length !== 1)
    throw new SetupError(`${WORKFLOW} must set TOOLKIT_URL exactly once, found ${values.length}.`);
  return values[0];
};

const resolveCommit = (root, ref) => git(['rev-parse', '--verify', `${ref}^{commit}`], root).trim();

const openToolkit = () => {
  const localDir = process.env.AGENT_TOOLKIT_DIR;
  if (localDir) {
    try {
      return { root: localDir, sha: resolveCommit(localDir, TOOLKIT_REF), close: () => {} };
    } catch {
      throw new SetupError(
        `Cannot read local ${TOOLKIT_BRANCH} in AGENT_TOOLKIT_DIR (${localDir}). Use a clone with that branch or unset AGENT_TOOLKIT_DIR to fetch it.`,
      );
    }
  }
  const url = readToolkitUrl();
  const root = mkdtempSync(join(tmpdir(), 'agent-toolkit-'));
  const close = () => rmSync(root, { force: true, recursive: true });
  try {
    git(['init', '--quiet'], root);
    git(['fetch', '--quiet', '--depth', '1', '--no-tags', '--', url, TOOLKIT_REF], root);
    return { root, sha: resolveCommit(root, 'FETCH_HEAD'), close };
  } catch (error) {
    close();
    throw new SetupError(
      `Could not fetch ${TOOLKIT_BRANCH} from ${url}. For offline checks, set AGENT_TOOLKIT_DIR to a clone with a local ${TOOLKIT_BRANCH} branch. (${error.message})`,
    );
  }
};

const toolkitReader = ({ root, sha }) => {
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

const checkFile = (path, toolkit, problems) => {
  for (const paragraph of paragraphs(readFileSync(path, 'utf8'))) {
    const at = (offset) => `${path}:${lineAt(paragraph, offset)}`;
    const prose = blankInlineCode(paragraph.text);
    // Each reference a § can follow: its end, and the toolkit file it names
    // (null for a link to a file in this repository).
    const references = [];
    const urlSpans = [];

    for (const match of prose.matchAll(URL_PATTERN)) {
      const isBare = !DESTINATION_START_PATTERN.test(
        prose.slice(prose.lastIndexOf('\n', match.index - 1) + 1, match.index),
      );
      const url = isBare ? match[0].replace(TRAILING_PUNCTUATION_PATTERN, '') : match[0];
      const end = match.index + url.length;
      urlSpans.push([match.index, end]);
      if (!CHECKED_URL_PATTERN.test(url)) {
        problems.form.push(`${at(match.index)} -> ${url}`);
        references.push({ end, file: null });
        continue;
      }
      const { pathname, hash } = new URL(url);
      const [kind, ref, ...parts] = pathname.split('/').slice(3);
      const anchor = decodeComponent(hash.slice(1));
      const filePath = decodeComponent(parts.join('/')).replace(/\/+$/, '');
      references.push({ end, file: kind === 'blob' && filePath.endsWith('.md') ? filePath : null });
      if (ref !== TOOLKIT_BRANCH) problems.ref.push(`${at(match.index)} -> ${url} (uses ${ref})`);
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

    // A code span without a kit- name, such as `repo-map.md`, names something
    // outside the toolkit.
    for (const span of inlineCodeSpans(paragraph.text))
      if (!HAS_NAME_PATTERN.test(span.text)) references.push({ end: span.end, file: null });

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
  const docs = git(['ls-files', '-z', '--cached', '--', ...DOC_PATHS])
    .split('\0')
    .filter((path) => isInScope(path) && existsSync(path));
  const opened = openToolkit();
  const problems = { form: [], ref: [], path: [], anchor: [], name: [], section: [] };
  try {
    const toolkit = toolkitReader(opened);
    for (const path of docs) checkFile(path, toolkit, problems);
  } finally {
    opened.close();
  }

  const revision = `${TOOLKIT_BRANCH} (${opened.sha.slice(0, 7)})`;
  const failures = [
    {
      label: `toolkit links in a form the check cannot verify (use https://github.com/itemka/agent-toolkit/blob/${TOOLKIT_BRANCH}/… or /tree/${TOOLKIT_BRANCH}/…):`,
      items: problems.form,
    },
    { label: `toolkit links that do not use ${TOOLKIT_BRANCH}:`, items: problems.ref },
    { label: 'toolkit links to a missing path:', items: problems.path },
    { label: 'toolkit links to a heading the file does not have:', items: problems.anchor },
    { label: 'kit- names that are not a skill or role:', items: problems.name },
    { label: 'sections (§) that the toolkit file does not have:', items: problems.section },
  ].filter(({ items }) => items.length > 0);

  if (failures.length === 0) {
    console.log(
      `${ui.prefix('[check:toolkit-refs]')} ${ui.ok(
        `every agent-toolkit link, section, and kit- name resolves on ${revision}`,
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
      `\nUse toolkit links on ${TOOLKIT_BRANCH} and check the paths, names, and headings against ${revision}.`,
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
