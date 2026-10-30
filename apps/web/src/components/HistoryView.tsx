import type { LogEntry } from "@wikihub/storage";
import type { DiffLine, DiffLineType } from "../lib/diff";

interface HistoryViewProps {
  title: string;
  /** Commit entries, newest first. */
  entries: LogEntry[];
  /** Present when a from/to pair was requested (FR-12). */
  diff: DiffLine[] | null;
}

const PREFIX: Record<DiffLineType, string> = { add: "+", remove: "-", same: " " };

function CommitOptions({ entries }: { entries: LogEntry[] }) {
  return (
    <>
      {entries.map((entry) => (
        <option key={entry.sha} value={entry.sha}>
          {entry.message} ({entry.sha.slice(0, 7)})
        </option>
      ))}
    </>
  );
}

/** History tab for one page: commit list, compare form, highlighted diff. */
export function HistoryView({ title, entries, diff }: HistoryViewProps) {
  return (
    <section className="wikihub-history">
      <h1 className="wikihub-history-title">{`History of ${title}`}</h1>
      {diff !== null ? (
        <div className="wikihub-diff">
          {diff.map((line, index) => (
            <div key={index} className={`wikihub-diff-line wikihub-diff-${line.type}`}>
              {PREFIX[line.type]} {line.text}
            </div>
          ))}
        </div>
      ) : (
        <ol className="wikihub-history-list">
          {entries.map((entry) => (
            <li key={entry.sha} className="wikihub-history-entry">
              <span className="wikihub-history-message">{entry.message}</span>{" "}
              <span className="wikihub-history-author">{entry.author.name}</span>{" "}
              <span className="wikihub-history-date">{entry.date}</span>
            </li>
          ))}
        </ol>
      )}
      {entries.length >= 2 && (
        <form className="wikihub-history-compare" method="get">
          <label>
            From
            <select name="from" defaultValue={entries[1]!.sha}>
              <CommitOptions entries={entries} />
            </select>
          </label>
          <label>
            To
            <select name="to" defaultValue={entries[0]!.sha}>
              <CommitOptions entries={entries} />
            </select>
          </label>
          <button type="submit" className="wikihub-button">
            Compare
          </button>
        </form>
      )}
    </section>
  );
}
