import React from "react";

interface MarkdownRendererProps {
  source: string;
  onInspectPath?: (pkgPath: string) => void;
}

const GNOWEB_ORIGIN = "https://onyx.testnets.gno.land";
const GNO_PATH_RE = /\b(gno\.land\/(?:r|p)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)/g;

function normalizeGnoPath(raw: string): string {
  const cleaned = raw.trim().replace(/[),.;:!?]+$/, "");
  return cleaned;
}

function renderTextWithPaths(
  text: string,
  keyPrefix: string,
  onInspectPath?: (pkgPath: string) => void,
  allowInspectTrigger = true
): React.ReactNode[] {
  if (!allowInspectTrigger || !onInspectPath) {
    return [text];
  }

  const out: React.ReactNode[] = [];
  let lastIdx = 0;
  const re = new RegExp(GNO_PATH_RE.source, "g");
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    const rawMatched = match[1] ?? "";
    const pkgPath = normalizeGnoPath(rawMatched);

    if (start > lastIdx) {
      out.push(text.slice(lastIdx, start));
    }

    out.push(
      <button
        key={`${keyPrefix}-path-${start}`}
        type="button"
        className="md-inspect-btn"
        onClick={() => onInspectPath(pkgPath)}
        title={`Inspect ${pkgPath}`}
      >
        <span>{pkgPath}</span>
        <span className="md-inspect-tag">Inspect</span>
      </button>
    );

    lastIdx = start + rawMatched.length;
  }

  if (lastIdx < text.length) {
    out.push(text.slice(lastIdx));
  }

  return out.length > 0 ? out : [text];
}

function renderInline(
  text: string,
  keyPrefix: string,
  onInspectPath?: (pkgPath: string) => void,
  allowInspectTrigger = true
): React.ReactNode[] {
  // Tokenize links [label](href), inline code `code`, bold **bold**, italic *italic*
  const tokenRe =
    /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    const start = match.index;
    const token = match[0] ?? "";
    if (start > lastIndex) {
      nodes.push(
        ...renderTextWithPaths(
          text.slice(lastIndex, start),
          `${keyPrefix}-txt-${idx}`,
          onInspectPath,
          allowInspectTrigger
        )
      );
    }

    if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1] ?? "";
        const href = (linkMatch[2] ?? "").trim();

        if (href.startsWith("gno.land/") && onInspectPath) {
          const pkgPath = normalizeGnoPath(href);
          nodes.push(
            <button
              key={`${keyPrefix}-lnk-${idx}`}
              type="button"
              className="md-inspect-btn"
              onClick={() => onInspectPath(pkgPath)}
              title={`Inspect ${pkgPath}`}
            >
              <span>{label}</span>
              <span className="md-inspect-tag">Inspect</span>
            </button>
          );
        } else if (href.startsWith("/r/") || href.startsWith("/p/")) {
          const fullUrl = `${GNOWEB_ORIGIN}${href}`;
          const cleanPkgSub = /^\/((?:r|p)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)$/.exec(
            href.split(/[?#]/)[0] ?? ""
          );
          nodes.push(
            <React.Fragment key={`${keyPrefix}-gno-${idx}`}>
              <a
                className="md-link"
                href={fullUrl}
                target="_blank"
                rel="noreferrer"
              >
                {renderInline(label, `${keyPrefix}-lbl-${idx}`, onInspectPath, false)}
              </a>
              {allowInspectTrigger && onInspectPath && cleanPkgSub?.[1] ? (
                <>
                  {" "}
                  <button
                    type="button"
                    className="md-inspect-btn"
                    onClick={() => onInspectPath(`gno.land/${cleanPkgSub[1]}`)}
                    title={`Inspect gno.land/${cleanPkgSub[1]}`}
                  >
                    <span className="md-inspect-tag">Inspect</span>
                  </button>
                </>
              ) : null}
            </React.Fragment>
          );
        } else {
          const safeHref =
            href.startsWith("https://") || href.startsWith("http://")
              ? href
              : `${GNOWEB_ORIGIN}/${href.replace(/^\/+/, "")}`;
          nodes.push(
            <a
              key={`${keyPrefix}-ext-${idx}`}
              className="md-link"
              href={safeHref}
              target="_blank"
              rel="noreferrer"
            >
              {renderInline(label, `${keyPrefix}-lbl-${idx}`, onInspectPath, false)}
            </a>
          );
        }
      }
    } else if (token.startsWith("`")) {
      const inner = token.slice(1, -1);
      const exactPath = /^(gno\.land\/(?:r|p)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*)$/.exec(
        inner.trim()
      );
      if (exactPath?.[1] && allowInspectTrigger && onInspectPath) {
        const pkgPath = exactPath[1];
        nodes.push(
          <button
            key={`${keyPrefix}-codebtn-${idx}`}
            type="button"
            className="md-inspect-btn"
            onClick={() => onInspectPath(pkgPath)}
            title={`Inspect ${pkgPath}`}
          >
            <span>{pkgPath}</span>
            <span className="md-inspect-tag">Inspect</span>
          </button>
        );
      } else {
        nodes.push(
          <code key={`${keyPrefix}-code-${idx}`} className="md-code-inline">
            {inner}
          </code>
        );
      }
    } else if (token.startsWith("**")) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={`${keyPrefix}-b-${idx}`}>
          {renderInline(inner, `${keyPrefix}-bi-${idx}`, onInspectPath, allowInspectTrigger)}
        </strong>
      );
    } else if (token.startsWith("*")) {
      const inner = token.slice(1, -1);
      nodes.push(
        <em key={`${keyPrefix}-em-${idx}`}>
          {renderInline(inner, `${keyPrefix}-ei-${idx}`, onInspectPath, allowInspectTrigger)}
        </em>
      );
    }

    lastIndex = start + token.length;
    idx++;
  }

  if (lastIndex < text.length) {
    nodes.push(
      ...renderTextWithPaths(
        text.slice(lastIndex),
        `${keyPrefix}-tail-${idx}`,
        onInspectPath,
        allowInspectTrigger
      )
    );
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  const cells = splitTableRow(trimmed);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseAlignments(line: string): Array<"left" | "center" | "right"> {
  return splitTableRow(line).map((cell) => {
    if (cell.startsWith(":") && cell.endsWith(":")) return "center";
    if (cell.endsWith(":")) return "right";
    return "left";
  });
}

export function MarkdownRenderer({ source, onInspectPath }: MarkdownRendererProps) {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <div key={`b-${blockKey++}`} className="code-well">
          <pre className="code-well-body wrap">{codeLines.join("\n")}</pre>
        </div>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`b-${blockKey++}`} className="md-hr" />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const content = headingMatch[2] ?? "";
      const key = `b-${blockKey++}`;
      const rendered = renderInline(content, key, onInspectPath);
      if (level === 1) {
        blocks.push(<h3 key={key} className="md-h1">{rendered}</h3>);
      } else if (level === 2) {
        blocks.push(<h4 key={key} className="md-h2">{rendered}</h4>);
      } else {
        blocks.push(<h5 key={key} className="md-h3">{rendered}</h5>);
      }
      i++;
      continue;
    }

    // Markdown Table
    const nextLine = lines[i + 1];
    if (
      trimmed.includes("|") &&
      nextLine !== undefined &&
      isTableSeparator(nextLine)
    ) {
      const headers = splitTableRow(trimmed);
      const alignments = parseAlignments(nextLine);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = (lines[i] ?? "").trim();
        if (!rowLine || !rowLine.includes("|")) break;
        rows.push(splitTableRow(rowLine));
        i++;
      }

      const key = `b-${blockKey++}`;
      blocks.push(
        <div key={key} className="md-table-wrap">
          <table className="md-table">
            <thead>
              <tr>
                {headers.map((h, colIdx) => (
                  <th
                    key={`${key}-th-${colIdx}`}
                    style={{ textAlign: alignments[colIdx] ?? "left" }}
                  >
                    {renderInline(h, `${key}-th-${colIdx}`, onInspectPath)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, rowIdx) => (
                <tr key={`${key}-tr-${rowIdx}`}>
                  {headers.map((_, colIdx) => (
                    <td
                      key={`${key}-td-${rowIdx}-${colIdx}`}
                      className="md-td"
                      style={{ textAlign: alignments[colIdx] ?? "left" }}
                    >
                      {renderInline(
                        cells[colIdx] ?? "",
                        `${key}-td-${rowIdx}-${colIdx}`,
                        onInspectPath
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        quoteLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <blockquote key={key} className="md-blockquote">
          {renderInline(quoteLines.join(" "), key, onInspectPath)}
        </blockquote>
      );
      continue;
    }

    // Unordered List
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <ul key={key} className="md-list">
          {items.map((item, idx) => (
            <li key={`${key}-li-${idx}`} className="md-li">
              {renderInline(item, `${key}-li-${idx}`, onInspectPath)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered List
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <ol key={key} className="md-list">
          {items.map((item, idx) => (
            <li key={`${key}-li-${idx}`} className="md-li">
              {renderInline(item, `${key}-li-${idx}`, onInspectPath)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect contiguous non-structural lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        (cur.includes("|") &&
          lines[i + 1] !== undefined &&
          isTableSeparator(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    const key = `b-${blockKey++}`;
    blocks.push(
      <p key={key} className="md-p">
        {renderInline(paraLines.join(" "), key, onInspectPath)}
      </p>
    );
  }

  return <div className="md-root">{blocks}</div>;
}
