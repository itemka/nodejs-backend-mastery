// Shared Markdown helpers for the doc checks in scripts/. They read only the
// parts of a file that GitHub renders as prose: fenced code blocks are
// skipped, and inline code spans can be blanked out.

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE_PATTERN = /(`+).+?\1/g;
const LINK_PATTERN = /\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const HEADING_PATTERN = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

// Lines outside fenced code blocks, numbered from 1.
export const proseLines = (markdown) => {
  const lines = [];
  let fence = null;
  for (const [index, text] of markdown.split(/\r?\n/).entries()) {
    const marker = FENCE_PATTERN.exec(text)?.[1];
    if (fence !== null) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length && text.trim() === marker)
        fence = null;
      continue;
    }
    if (marker !== undefined) {
      fence = marker;
      continue;
    }
    lines.push({ line: index + 1, text });
  }
  return lines;
};

// Replaces each inline code span with spaces, so columns stay the same.
export const blankInlineCode = (text) =>
  text.replaceAll(INLINE_CODE_PATTERN, (span) => ' '.repeat(span.length));

// Each inline code span with its start and end offsets, backticks included.
export const inlineCodeSpans = (text) =>
  [...text.matchAll(INLINE_CODE_PATTERN)].map((match) => ({
    end: match.index + match[0].length,
    start: match.index,
    text: match[0],
  }));

// Inline links and images outside fenced code blocks and inline code spans.
export const listLinks = (markdown) => {
  const links = [];
  for (const { line, text } of proseLines(markdown)) {
    for (const match of blankInlineCode(text).matchAll(LINK_PATTERN))
      links.push({ line, target: match[1].replace(/^<(.*)>$/, '$1') });
  }
  return links;
};

// The anchor GitHub gives a heading: lower case, punctuation removed, spaces
// turned into hyphens (the github-slugger rules).
export const headingSlug = (text) =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-');

// Heading text as GitHub renders it: link text kept, code and emphasis marks
// dropped.
const renderedHeading = (text) =>
  text
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll('`', '')
    .replaceAll(/(\*{1,3})(\S(?:.*?\S)?)\1/g, '$2')
    .trim();

// Every anchor the headings of a file create, with GitHub's -1, -2 suffixes
// for repeated headings.
export const headingSlugs = (markdown) => {
  const slugs = new Set();
  const seen = new Map();
  for (const { text } of proseLines(markdown)) {
    const heading = HEADING_PATTERN.exec(text)?.[1];
    if (heading === undefined) continue;
    const slug = headingSlug(renderedHeading(heading));
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    slugs.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return slugs;
};
