import type { LogEntry } from "@wikihub/storage";
import type { DiffLine, DiffLineType } from "../lib/diff";

interface HistoryViewProps {
  /** Kept for API compatibility; the route renders the page title now. */
  title?: string;
  /** Commit entries, newest first. */
  entries: LogEntry[];
  /** Present when a from/to pair was requested (FR-12). */
  diff: DiffLine[] | null;
}

const PREFIX: Record<DiffLineType, string> = { add: "+ ", remove: "- ", same: "" };

/** Up to two initial capitals for the commit avatar. */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  const initials = parts.map((part) => part.charAt(0).toUpperCase()).join("");
  return initials === "" ? "?" : initials;
}

function firstLine(message: string): string {
  return message.split("\n")[0] ?? message;
}

/** Commits made by an agent skill are tagged in the message (M29). */
function isAgent(message: string): boolean {
  return message.includes("Agent: wikihub-skill");
}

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
export function HistoryView({ entries, diff }: HistoryViewProps) {
  return (
    <section>
      <ul className="commits">
        {entries.map((entry) => (
          <li key={entry.sha} className="commit">
            <span className="avatar" aria-hidden="true">
              {initialsOf(entry.author.name)}
            </span>
            <div>
              <div className="commit__msg">
                {firstLine(entry.message)}
                {isAgent(entry.message) && <span className="badge agent-tag">Agent</span>}
              </div>
              <div className="commit__meta">
                <span>{entry.author.name}</span>
                {" · "}
                <span>{entry.date}</span>
              </div>
            </div>
            <span className="commit__sha">{entry.sha.slice(0, 7)}</span>
          </li>
        ))}
      </ul>
      {diff !== null && (
        <div className="diff">
          {diff.map((line, index) => (
            <div
              key={index}
              className={
                "diff__line" +
                (line.type === "add"
                  ? " diff__line--add"
                  : line.type === "remove"
                    ? " diff__line--del"
                    : "")
              }
            >
              <span className="diff__no">{index + 1}</span>
              <span>
                {PREFIX[line.type]}
                {line.text}
              </span>
            </div>
          ))}
        </div>
      )}
      {entries.length >= 2 && (
        <form className="compare-form" method="get">
          <label className="field">
            <span className="field__label">From</span>
            <select id="compare-from" className="select" name="from" defaultValue={entries[1]!.sha}>
              <CommitOptions entries={entries} />
            </select>
          </label>
          <label className="field">
            <span className="field__label">To</span>
            <select id="compare-to" className="select" name="to" defaultValue={entries[0]!.sha}>
              <CommitOptions entries={entries} />
            </select>
          </label>
          <button type="submit" className="btn">
            Compare
          </button>
        </form>
      )}
    </section>
  );
}
