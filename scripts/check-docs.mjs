import { readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsers } from 'prettier/plugins/markdown';

function* walk(nodes) {
  for (const node of nodes) {
    yield node;
    if (node.children) yield* walk(node.children);
  }
}

function headingText(node) {
  return node.children?.map(headingText).join('') ?? node.value ?? '';
}

// GitHub-style slugs for the repository's Markdown headings.
function anchors(nodes) {
  const ids = new Set();
  for (const node of nodes) {
    if (node.type !== 'heading') continue;
    const base = headingText(node)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-');
    let id = base;
    for (let i = 1; ids.has(id); i++) id = base + '-' + i;
    ids.add(id);
  }
  return ids;
}

export function checkDocs(root) {
  const errors = [];
  const cache = new Map();
  function document(path) {
    if (!cache.has(path)) {
      const { children } = parsers.markdown.parse(readFileSync(path, 'utf8'));
      cache.set(path, { children, ids: anchors(children) });
    }
    return cache.get(path);
  }
  const required = new Set([
    'docs/maintenance.md#current-work',
    'docs/index.md',
    'docs/architecture.md',
    'docs/security-architecture.md',
    'docs/repository-contracts.md',
    'docs/browser-debugging.md',
    'CONTRIBUTING.md',
  ]);
  let count = 0;
  for (const source of ['AGENTS.md', 'docs/index.md', 'docs/maintenance.md']) {
    const path = resolve(root, source);
    let { children } = document(path);
    if (source === 'docs/maintenance.md') {
      const start = children.findIndex(
        (node) =>
          node.type === 'heading' &&
          node.depth === 2 &&
          headingText(node) === 'Current work',
      );
      if (start < 0) {
        errors.push(source + ': missing Current work section');
        continue;
      }
      children = children.slice(start + 1);
      const end = children.findIndex(
        (node) => node.type === 'heading' && node.depth <= 2,
      );
      if (end >= 0) children = children.slice(0, end);
    }
    for (const node of walk(children)) {
      if (node.type !== 'link' || /^(?:[a-z][\w+.-]*:|\/)/i.test(node.url))
        continue;
      count++;
      const location = source + ':' + node.position.start.line + ' ' + node.url;
      try {
        const [file, hash] = node.url.split('#');
        const name = decodeURIComponent(file.split('?')[0]);
        const target = name ? resolve(dirname(path), name) : path;
        if (source === 'AGENTS.md') {
          const destination = relative(root, target).split(sep).join('/');
          required.delete(destination);
          if (hash)
            required.delete(destination + '#' + decodeURIComponent(hash));
        }
        if (
          !target.startsWith(resolve(root) + sep) ||
          !statSync(target, { throwIfNoEntry: false })?.isFile()
        ) {
          errors.push(location + ' (missing repository file)');
        } else if (
          hash &&
          !document(target).ids.has(decodeURIComponent(hash))
        ) {
          errors.push(location + ' (missing heading)');
        }
      } catch (error) {
        errors.push(location + ' ' + error.message);
      }
    }
    if (source === 'AGENTS.md') {
      for (const link of required)
        errors.push('AGENTS.md: missing required link to ' + link);
    }
  }
  return { count, errors };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { count, errors } = checkDocs(
    fileURLToPath(new URL('..', import.meta.url)),
  );
  console.log('Checked ' + count + ' documentation links.');
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
}
