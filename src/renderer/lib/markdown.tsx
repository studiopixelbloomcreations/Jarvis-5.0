import { Fragment, type ReactNode } from 'react';

/**
 * Minimal, dependency-free Markdown renderer for task artifacts.
 *
 * It renders React nodes (never raw HTML), so a generated report cannot inject
 * markup into the HUD. Coverage is exactly what the report writer emits:
 * headings, paragraphs, lists, blockquotes, fenced code and pipe tables.
 */
function inline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let n = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${prefix}-i${n++}`;
    if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (link) {
        nodes.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener">
            {link[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

const isTableSeparator = (line: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

export function Markdown({ text }: { text: string }): JSX.Element {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (!line.trim()) { i += 1; continue; }

    if (line.startsWith('```')) {
      const language = line.slice(3).trim();
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').startsWith('```')) { body.push(lines[i] ?? ''); i += 1; }
      i += 1;
      blocks.push(
        <pre className="md-code" key={`b${key++}`}>
          {language && <span className="md-code-lang">{language}</span>}
          <code>{body.join('\n')}</code>
        </pre>
      );
      continue;
    }

    if (line.trim() === '---') { blocks.push(<hr key={`b${key++}`} />); i += 1; continue; }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] ?? '').length;
      const content = inline(heading[2] ?? '', `h${key}`);
      if (level === 1) blocks.push(<h2 key={`b${key++}`}>{content}</h2>);
      else if (level === 2) blocks.push(<h3 key={`b${key++}`}>{content}</h3>);
      else if (level === 3) blocks.push(<h4 key={`b${key++}`}>{content}</h4>);
      else blocks.push(<h5 key={`b${key++}`}>{content}</h5>);
      i += 1;
      continue;
    }

    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const header = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) { rows.push(cells(lines[i] ?? '')); i += 1; }
      blocks.push(
        <div className="md-table" key={`b${key++}`}>
          <table>
            <thead><tr>{header.map((h, ci) => <th key={ci}>{inline(h, `th${ci}`)}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>{header.map((_, ci) => <td key={ci}>{inline(row[ci] ?? '', `td${ri}-${ci}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) { items.push((lines[i] ?? '').replace(/^\s*[-*]\s+/, '')); i += 1; }
      blocks.push(<ul key={`b${key++}`}>{items.map((it, ii) => <li key={ii}>{inline(it, `li${ii}`)}</li>)}</ul>);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) { items.push((lines[i] ?? '').replace(/^\s*\d+\.\s+/, '')); i += 1; }
      blocks.push(<ol key={`b${key++}`}>{items.map((it, ii) => <li key={ii}>{inline(it, `li${ii}`)}</li>)}</ol>);
      continue;
    }

    if (line.trim().startsWith('>')) {
      const quoted: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) { quoted.push((lines[i] ?? '').replace(/^\s*>\s?/, '')); i += 1; }
      blocks.push(<blockquote key={`b${key++}`}>{inline(quoted.join(' '), `q${key}`)}</blockquote>);
      continue;
    }

    const paragraph: string[] = [line];
    i += 1;
    while (i < lines.length && (lines[i] ?? '').trim() && !/^(#{1,4}\s|\s*[-*]\s|\s*\d+\.\s|>|```|\|)/.test(lines[i] ?? '')) {
      paragraph.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push(<p key={`b${key++}`}>{inline(paragraph.join(' '), `p${key}`)}</p>);
  }

  return <div className="md">{blocks.map((block, index) => <Fragment key={index}>{block}</Fragment>)}</div>;
}
