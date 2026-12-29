// Renders the Markdown that AI replies and saved notes use (headings, lists, code, quotes, tables,
// emphasis, links) as React elements. It never inserts HTML, so saved content cannot run scripts.
import { Fragment } from 'react';
import { Link } from 'react-router-dom';

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\[([^\]\n]+)\]\(<?(https?:\/\/[^\s)<>]+|\/(?![\/\\])[\w\-./?=&%#]*)>?\))|((?<![\w*])\*[^*\n]+\*(?![\w*]))|((?<![\w])_[^_\n]+_(?![\w]))/g;

function inline(text, key) {
  const nodes = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const id = `${key}-${index++}`;
    if (match[1]) {
      nodes.push(<code key={id} className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[0.85em]">{token.slice(1, -1)}</code>);
    } else if (match[2]) {
      nodes.push(<strong key={id}>{inline(token.slice(2, -2), id)}</strong>);
    } else if (match[3] && match[5].startsWith('/')) {
      // A link to a page of this app (e.g. an admin report the AI found) opens in the app itself.
      nodes.push(<Link key={id} to={match[5]} className="text-teal-700 underline">{inline(match[4], id)}</Link>);
    } else if (match[3]) {
      nodes.push(
        <a key={id} href={match[5]} target="_blank" rel="noopener noreferrer" className="text-teal-700 underline">
          {inline(match[4], id)}
        </a>,
      );
    } else {
      nodes.push(<em key={id}>{inline(token.slice(1, -1), id)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

// Keeps single line breaks inside a paragraph or list item.
function lines(text, key) {
  return text.split('\n').map((line, index) => (
    <Fragment key={`${key}-${index}`}>
      {index > 0 && <br />}
      {inline(line, `${key}-${index}`)}
    </Fragment>
  ));
}

const FENCE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function cells(row) {
  return row.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
}

function startsBlock(line, next) {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || /^\s*>/.test(line)
    || BULLET.test(line) || NUMBERED.test(line) || (line.includes('|') && TABLE_DIVIDER.test(next || ''));
}

export function parseMarkdown(markdown) {
  const source = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < source.length) {
    const line = source[i];
    const fence = FENCE.exec(line);
    if (fence) {
      const body = [];
      i += 1;
      while (i < source.length && !source[i].trim().startsWith(fence[1])) body.push(source[i++]);
      i += 1;
      blocks.push({ type: 'code', language: fence[2], text: body.join('\n') });
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      i += 1;
      continue;
    }
    if (RULE.test(line)) { blocks.push({ type: 'rule' }); i += 1; continue; }
    if (line.includes('|') && TABLE_DIVIDER.test(source[i + 1] || '')) {
      const header = cells(line);
      const rows = [];
      i += 2;
      while (i < source.length && source[i].includes('|') && source[i].trim()) rows.push(cells(source[i++]));
      blocks.push({ type: 'table', header, rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < source.length && /^\s*>/.test(source[i])) body.push(source[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ type: 'quote', blocks: parseMarkdown(body.join('\n')) });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = NUMBERED.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      const pattern = ordered ? NUMBERED : BULLET;
      const items = [];
      while (i < source.length) {
        const match = pattern.exec(source[i]);
        if (match) {
          items.push(ordered ? match[3] : match[2]);
          i += 1;
        } else if (source[i].trim() && /^\s{2,}\S/.test(source[i]) && items.length) {
          // An indented line continues the item (quiz options, explanations).
          items[items.length - 1] += `\n${source[i].trim()}`;
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: ordered ? 'ol' : 'ul', start: ordered ? Number(numbered[2]) : 1, items });
      continue;
    }
    const body = [line];
    i += 1;
    while (i < source.length && source[i].trim() && !startsBlock(source[i], source[i + 1])) body.push(source[i++]);
    blocks.push({ type: 'paragraph', text: body.join('\n') });
  }
  return blocks;
}

const HEADING_STYLES = {
  1: 'text-xl font-bold', 2: 'text-lg font-bold', 3: 'text-base font-semibold',
  4: 'text-sm font-semibold', 5: 'text-sm font-semibold', 6: 'text-sm font-medium',
};
const COMPACT_HEADING_STYLES = {
  1: 'text-base font-bold', 2: 'text-base font-semibold', 3: 'text-sm font-semibold',
  4: 'text-sm font-semibold', 5: 'text-sm font-medium', 6: 'text-sm font-medium',
};

function Blocks({ blocks, prefix, compact = false }) {
  const headingStyles = compact ? COMPACT_HEADING_STYLES : HEADING_STYLES;
  return blocks.map((block, index) => {
    const key = `${prefix}-${index}`;
    switch (block.type) {
      case 'heading': {
        const Tag = `h${block.level}`;
        return <Tag key={key} className={`${headingStyles[block.level]} ${compact ? 'mt-3' : 'mt-4'} first:mt-0 text-slate-900`}>{inline(block.text, key)}</Tag>;
      }
      case 'code':
        return (
          <pre key={key} className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">
            <code>{block.text}</code>
          </pre>
        );
      case 'rule':
        return <hr key={key} className="my-4 border-slate-200" />;
      case 'quote':
        return (
          <blockquote key={key} className="mt-3 border-l-4 border-slate-300 pl-3 text-slate-600">
            <Blocks blocks={block.blocks} prefix={key} compact={compact} />
          </blockquote>
        );
      case 'ul':
        return (
          <ul key={key} className="mt-2 list-disc space-y-1 pl-5">
            {block.items.map((item, itemIndex) => <li key={itemIndex}>{lines(item, `${key}-${itemIndex}`)}</li>)}
          </ul>
        );
      case 'ol':
        return (
          <ol key={key} start={block.start} className="mt-2 list-decimal space-y-1 pl-5">
            {block.items.map((item, itemIndex) => <li key={itemIndex}>{lines(item, `${key}-${itemIndex}`)}</li>)}
          </ol>
        );
      case 'table':
        return (
          <div key={key} className="mt-3 overflow-x-auto">
            <table data-no-cards="" className="min-w-full border-collapse text-left text-xs">
              <thead>
                <tr>{block.header.map((cell, cellIndex) => (
                  <th key={cellIndex} className="border border-slate-200 bg-slate-100 px-2 py-1 font-semibold">{inline(cell, `${key}-h${cellIndex}`)}</th>
                ))}</tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>{row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="border border-slate-200 px-2 py-1 align-top">{inline(cell, `${key}-${rowIndex}-${cellIndex}`)}</td>
                  ))}</tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      default:
        return <p key={key} className="mt-2 first:mt-0 leading-relaxed">{lines(block.text, key)}</p>;
    }
  });
}

// compact: for chat bubbles (smaller headings and spacing).
export default function MarkdownPreview({ content, className = '', compact = false }) {
  return (
    <div className={`min-w-0 text-sm text-slate-800 ${className}`}>
      <Blocks blocks={parseMarkdown(content)} prefix="md" compact={compact} />
    </div>
  );
}
