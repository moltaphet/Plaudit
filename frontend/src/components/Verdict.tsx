import type { Submission } from "../lib/genlayer";
import { date, gen, postLink, ruleLabel, short } from "../lib/format";
import Stamp from "./Stamp";

const BAND = ["reject", "accepted", "featured"];

/** For a code rejection the failed rules are listed right above, so say it in one line instead. */
export function codeSummary(s: Submission): string | null {
  const failed = s.rules.filter((r) => !r.ok).length;
  if (!failed || !s.reason.startsWith("failed:")) return null;
  return `${failed} hard rule${failed === 1 ? "" : "s"} failed, so no model was asked.`;
}

/** One submission: the stamp, every hard rule as code checked it, the reviewer's sentence and the money. */
export default function Verdict({ s, onJudge, busy, canJudge }: {
  s: Submission; onJudge?: () => void; busy?: boolean; canJudge?: boolean;
}) {
  const link = postLink(s.actor, s.rkey);
  const llm = s.status !== "PENDING" && s.rules.length > 0 && s.rules.every((r) => r.ok);
  return (
    <article className={`verdict verdict-${s.status.toLowerCase()}`}>
      <header className="verdict-head">
        <div>
          <a className="handle" href={link} target="_blank" rel="noreferrer">@{s.actor.startsWith("did:") ? short(s.actor) : s.actor}</a>
          <span className="muted"> · entry #{s.id} · wallet {short(s.member)}</span>
        </div>
        <Stamp status={s.status} id={s.id} />
      </header>

      {s.status === "PENDING" ? (
        <div className="pending">
          <p>Submitted {date(s.submitted_at)}. Not judged yet: anyone can ask the validators now.</p>
          {canJudge && onJudge && (
            <button type="button" className="btn btn-ink" disabled={busy} onClick={onJudge}>Judge this entry</button>
          )}
        </div>
      ) : (
        <>
          {s.rules.length > 0 && (
            <ul className="rules" aria-label="Hard rules, checked by code">
              {s.rules.map((r) => (
                <li key={r.id} className={r.ok ? "ok" : "no"}>
                  <span className="tick" aria-hidden="true">{r.ok ? "✓" : "✗"}</span>
                  <span className="rule-name">{ruleLabel(r.id)}</span>
                  <span className="rule-detail">{r.detail}</span>
                </li>
              ))}
            </ul>
          )}
          {s.reason && (
            <blockquote className="reason">
              <span className="who">{llm ? `Validators, band ${s.band} (${BAND[s.band]})` : "Checked by code"}</span>
              {codeSummary(s) ?? s.reason}
            </blockquote>
          )}
          <footer className="verdict-foot">
            {s.payout > 0n && <span className="paid">Paid {gen(s.payout)} + bond back</span>}
            {s.status === "ACCEPTED_NO_SLOT" && <span className="muted">Passed after every paid slot was taken: bond returned.</span>}
            {s.status === "REJECTED" && <span className="muted">Bond kept in the pool.</span>}
            {s.status === "REFUNDED" && <span className="muted">Quest closed before judging: bond returned.</span>}
            {s.post_count > 0 && <span className="muted">{s.post_count} post{s.post_count === 1 ? "" : "s"} read · content {s.content_id.slice(0, 10)}…</span>}
            {s.providers.thread && <span className="muted">via {s.providers.thread}</span>}
          </footer>
        </>
      )}
    </article>
  );
}
