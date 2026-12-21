import { useEffect, useState } from "react";
import type { QuestSummary, Submission } from "../lib/genlayer";
import { explain, getTime, listQuests, listSubmissions } from "../lib/genlayer";
import { gen, PHASE_LABEL, phaseOf, until } from "../lib/format";
import { href } from "../lib/route";
import Stamp from "../components/Stamp";
import { codeSummary } from "../components/Verdict";

export default function Home() {
  const [quests, setQuests] = useState<QuestSummary[] | null>(null);
  const [now, setNow] = useState(0);
  const [wall, setWall] = useState<Submission[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [t, qs] = await Promise.all([getTime(), listQuests()]);
        if (!live) return;
        setNow(t);
        setQuests(qs);
        // The wall of verdicts: judged entries from the busiest quest.
        const busiest = [...qs].sort((a, b) => b.submission_count - a.submission_count)[0];
        if (busiest?.submission_count) {
          const subs = await listSubmissions(busiest.id);
          if (live) setWall(subs.filter((s) => s.status !== "PENDING").slice(0, 6));
        }
      } catch (e) {
        if (live) setError(explain(e));
      }
    })();
    return () => { live = false; };
  }, []);

  return (
    <main>
      <section className="hero">
        <p className="kicker">Community quests on GenLayer</p>
        <h1>Get paid for posts that are <em>actually good.</em></h1>
        <p className="lede">
          A project writes the rules and funds the pool. You post a Bluesky thread with your claim code. Validators read it,
          check the hard rules in code, judge the quality together, and pay you in the same transaction.
          Nobody picks favourites, and nobody can quietly pay a friend.
        </p>
        <ol className="steps">
          <li><b>Pick a quest</b> and get your claim code.</li>
          <li><b>Post</b> a thread on Bluesky that includes it.</li>
          <li><b>Submit</b> the link with a small bond. Anyone can trigger the verdict.</li>
        </ol>
      </section>

      {wall.length > 0 && (
        <section className="wall" aria-label="Recent verdicts">
          {wall.map((s) => (
            <a key={s.id} className="wall-card" href={href.quest(s.quest_id)}>
              <Stamp status={s.status} id={s.id} />
              <span className="handle">@{s.actor}</span>
              <span className="wall-reason">{codeSummary(s) ?? s.reason}</span>
            </a>
          ))}
        </section>
      )}

      <section className="quests">
        <div className="section-head">
          <h2>Quests</h2>
          <a className="btn" href={href.open}>Open a quest</a>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {!quests && !error && <p className="muted">Reading quests from GenLayer…</p>}
        {quests && quests.length === 0 && <p className="muted">No quests yet. Open the first one.</p>}
        <div className="quest-grid">
          {quests?.map((q) => {
            const phase = phaseOf(q, now);
            const left = q.max_winners - q.winners;
            return (
              <a key={q.id} className={`quest-card phase-${phase}`} href={href.quest(q.id)}>
                <span className="quest-num">Quest {q.id}</span>
                <h3>{q.title}</h3>
                <p className="reward">
                  <b>{gen(q.reward)}</b>{q.featured_bonus > 0n && <> · featured +{gen(q.featured_bonus)}</>}
                </p>
                <p className="slots">
                  <span className="meter" aria-hidden="true"><i style={{ width: `${(q.winners / q.max_winners) * 100}%` }} /></span>
                  {left > 0 ? `${left} of ${q.max_winners} rewards left` : "every reward claimed"}
                </p>
                <p className="muted">
                  {PHASE_LABEL[phase]}{phase === "open" && ` · ${until(q.submit_ends, now)} left`} · {q.submission_count} entr{q.submission_count === 1 ? "y" : "ies"}
                </p>
              </a>
            );
          })}
        </div>
      </section>
    </main>
  );
}
