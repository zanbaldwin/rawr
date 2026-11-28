import { useEffect, useMemo, useRef, useState } from "react";
import { ReadControls } from "../components/ReadControls";
import type { ReadSummary } from "../data/reads";
import { formatBytes, formatChapters, formatDay, formatNumber, formatWords } from "../format";
import { useReads, useSyncState } from "../hooks/useSync";
import type { Library } from "../types";
import type { ApiError } from "../types/generated/ApiError";
import type { ExportResponse } from "../types/generated/ExportResponse";
import type { WorkDetail } from "../types/generated/WorkDetail";

interface Props {
  library: Library;
  id: number;
}

/** Renders immediately and completely from the index — this IS the
 * offline experience, never blank. The detail endpoint adds the
 * versions/files table when the server answers. */
export function WorkScreen({ library, id }: Props) {
  const row = useMemo(() => {
    for (let i = 0; i < library.count; i++) {
      if (library.id[i] === id) return i;
    }
    return -1;
  }, [library, id]);

  const [detail, setDetail] = useState<WorkDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const online = useSyncState().online;
  const readSummary = useReads().byWork.get(id);
  const [exportPending, setExportPending] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  useEffect(() => {
    setExportMessage(null);
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    setDetail(null);
    setDetailError(null);
    fetch(`/api/v1/works/${id}`)
      .then((res) => {
        if (!res.ok) throw new Error(`server answered ${res.status}`);
        return res.json() as Promise<WorkDetail>;
      })
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) setDetailError(String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (row === -1) {
    return <p className="empty-state">Work {id} isn’t in the synced library. Try refreshing.</p>;
  }

  const authors = spans(library.authors, row).map((a) => {
    const author = library.dict.authors[a]!;
    return author.p ? `${author.p} (${author.u})` : author.u;
  });
  const fandoms = spans(library.fandoms, row).map((f) => library.dict.fandoms[f]!);
  const tags = spans(library.tags, row);
  const rating = library.enums.ratings.find((r) => r.code === library.rating[row]);
  const warnings = library.enums.warnings.filter((w) => (library.warnings[row]! & w.code) !== 0);
  const summary = library.summary[row];
  const downloadUrl = `/api/v1/versions/${library.cid[row]}/download.epub`;

  const exportToTarget = async () => {
    setExportPending(true);
    setExportMessage(null);
    try {
      const res = await fetch(`/api/v1/versions/${library.cid[row]}/export`, { method: "POST" });
      // Every API response is JSON, always — including errors.
      const body = (await res.json()) as ExportResponse | ApiError;
      if (!res.ok || !("path" in body)) {
        throw new Error("message" in body ? body.message : `server answered ${res.status}`);
      }
      setExportMessage(
        body.dry_run
          ? `Dry run: would export to ${body.target}: ${body.path}`
          : `Exported to ${body.target}: ${body.path}`,
      );
    } catch (e) {
      setExportMessage(`Couldn’t export: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExportPending(false);
    }
  };

  return (
    <article className="work-detail">
      <header>
        <h1>{library.title[row]}</h1>
        <p className="work-byline">
          by {authors.length > 0 ? authors.join(", ") : "Anonymous"} · {fandoms.join(" · ")}
        </p>
      </header>

      <div className="detail-actions">
        {online ? (
          <a className="button-primary" href={downloadUrl} target="_blank" rel="noopener">
            Download EPUB
          </a>
        ) : (
          <button type="button" className="button-primary" disabled>
            Download EPUB (needs the library server)
          </button>
        )}
        <button
          type="button"
          className="button-secondary"
          disabled={!online || exportPending}
          onClick={() => void exportToTarget()}
        >
          {online ? "Export to Target" : "Export to Target (needs the library server)"}
        </button>
        <a className="button-secondary" href={`https://archiveofourown.org/works/${id}`} target="_blank" rel="noopener">
          Open on AO3
        </a>
      </div>
      {online && <p className="hint">Downloads open outside the app; send the file to Books from the Share sheet.</p>}
      {exportMessage && <p className="hint">{exportMessage}</p>}
      <ReadControls workId={id} />

      <dl className="meta-table">
        <dt>Rating</dt>
        <dd>{rating?.label ?? "Unknown"}</dd>
        <dt>Warnings</dt>
        <dd>{warnings.length > 0 ? warnings.map((w) => w.label).join(", ") : "None"}</dd>
        <dt>Words</dt>
        <dd>{formatWords(library.words[row]!)}</dd>
        <dt>Chapters</dt>
        <dd>
          {formatChapters(library.chapters[row]!, library.chaptersTotal[row]!)}
          {library.complete[row] === 1 ? " (complete)" : ""}
        </dd>
        <dt>Published</dt>
        <dd>{formatDay(library.published[row]!)}</dd>
        <dt>Updated</dt>
        <dd>{formatDay(library.updated[row]!)}</dd>
        <dt>Language</dt>
        <dd>{library.dict.languages[library.language[row]!]?.name ?? "?"}</dd>
        <dt>Read</dt>
        <dd>{readSummary ? describeReads(readSummary) : "Not yet"}</dd>
      </dl>

      {summary !== null && summary !== undefined && (
        <section className="work-summary">
          <h2>Summary</h2>
          {/* The server stores summaries as XHTML restricted to AO3's own
              allowlist (rawr-xhtml): no scripts, event handlers, styles or
              non-HTML namespaces, and only http(s)/ftp/mailto/relative links. */}
          <SummaryHtml html={summary} />
        </section>
      )}

      {tags.length > 0 && (
        <section>
          <h2>Tags</h2>
          <ul className="tag-list">
            {tags.map((tag) => (
              <li key={tag} className={`tag-kind-${library.dict.tagKinds[tag]}`}>
                {library.dict.tags[tag]}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Versions</h2>
        {detail ? (
          <table className="versions-table">
            <thead>
              <tr>
                <th>id</th>
                <th>words</th>
                <th>size</th>
                <th>file</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {detail.versions.map((version) => (
                <tr key={version.content_hash} className={version.is_best ? "is-best" : ""}>
                  <td>
                    <code>{version.id}</code>
                    {version.is_best ? " ★" : ""}
                  </td>
                  <td>{formatWords(version.metadata.words)}</td>
                  <td>{formatBytes(version.length)}</td>
                  <td className="path-cell">
                    {/* (target, path) is the files table's primary key —
                        the path alone repeats when a version lives on
                        several targets. */}
                    {version.files.map((file) => (
                      <code key={`${file.target}:${file.path}`}>
                        <span className="file-target">{file.target}</span>
                        {file.path}
                      </code>
                    ))}
                  </td>
                  <td>
                    {online && (
                      <a href={version.epub_url} target="_blank" rel="noopener">
                        EPUB
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : detailError ? (
          <p className="hint">Version details need the library server ({detailError}).</p>
        ) : (
          <p className="hint">Loading version details…</p>
        )}
      </section>
    </article>
  );
}

/** "2×, 5 chapter updates · last 12 Oct 2026". */
function describeReads({ full, updates, last }: ReadSummary): string {
  const parts: string[] = [];
  if (full > 0) parts.push(`${formatNumber(full)}×`);
  if (updates > 0) parts.push(`${formatNumber(updates)} chapter update${updates === 1 ? "" : "s"}`);
  return `${parts.join(", ")} · last ${formatDay(last)}`;
}

function spans(csr: { offsets: Uint32Array; values: Uint32Array }, row: number): number[] {
  const out: number[] = [];
  for (let cursor = csr.offsets[row]!; cursor < csr.offsets[row + 1]!; cursor++) {
    out.push(csr.values[cursor]!);
  }
  return out;
}

/** Summary XHTML, with every link opening outside the app. */
function SummaryHtml({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const link of ref.current?.querySelectorAll("a[href]") ?? []) {
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
  }, [html]);
  return <div ref={ref} className="summary-html" dangerouslySetInnerHTML={{ __html: html }} />;
}
