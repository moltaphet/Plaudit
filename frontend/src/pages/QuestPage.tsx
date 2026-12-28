import { useCallback, useEffect, useRef, useState } from "react";
import type { Quest, Submission, Wallet } from "../lib/genlayer";
import { addTestGen, claimCode, closeRecipients, explain, getBalance, getQuest, getSubmissionOf, getTime, listSubmissions } from "../lib/genlayer";
import { date, gen, PHASE_LABEL, phaseOf, until } from "../lib/format";
import { STAGE_TEXT, useWrite } from "../lib/useWrite";
import { href } from "../lib/route";
import Connect from "../components/Connect";
import Verdict from "../components/Verdict";

const REFRESH_MS = 60_000;
const REFRESH_FOR_MS = 20 * 60_000; // stop polling after 20 minutes: Studio counts every request
const POST_LINK = /^(https:\/\/(www\.)?bsky\.app\/profile\/[^/]+\/post\/[A-Za-z0-9._:~-]+\/?|at:\/\/[^/]+\/app\.bsky\.feed\.post\/[A-Za-z0-9._:~-]+)$/;

export default function QuestPage({ id, wallet, onWallet }: { id: number; wallet: Wallet | null; onWallet: (w: Wallet) => void }) {
  const [quest, setQuest] = useState<Quest | null>(null);
  const [subs, setSubs] = useState<Submission[]>([]);
  const [subsLoaded, setSubsLoaded] = useState(false);
  const [now, setNow] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const started = useRef(Date.now());

  const load = useCallback(async () => {
    try {
      const [t, q] = await Promise.all([getTime(), getQuest(id)]);
      setNow(t);
      setQuest(q);
      setSubs(await listSubmissions(id));
      setSubsLoaded(true);
      setLoadError(null);
    } catch (e) {
      setLoadError(explain(e));
    }
  }, [id]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - started.current > REFRESH_FOR_MS) return;
      load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const w = useWrite(wallet, load);

  if (loadError && !quest) return <main><p className="error" role="alert">{loadError}</p><a href={href.home}>Back to quests</a></main>;
  if (!quest) return <main><p className="muted">Reading quest {id} from GenLayer…</p></main>;

  const phase = phaseOf(quest, now);
  const judged = subs.filter((s) => s.status !== "PENDING");
  const left = quest.max_winners - quest.winners;

  async function judge(s: Submission) {
    await w.run(`Entry #${s.id} has its verdict.`, "judge", [s.id], 0n, [s.member as `0x${string}`]);
  }

  async function close() {
    const recipients = await closeRecipients(id);
    await w.run("Quest closed: pending bonds refunded and the rest of the pool returned.", "close_quest", [id], 0n, recipients);
  }

  return (
    <main className="quest-page">
      <a className="back" href={href.home}>← All quests</a>
      <header className="quest-head">
        <p className="kicker">Quest {quest.id} · {PHASE_LABEL[phase]}{phase === "open" && ` · ${until(quest.submit_ends, now)} left`}</p>
        <h1>{quest.title}</h1>
        <p className="lede">{quest.brief}</p>
      </header>

      <section className="ledger" aria-label="Rewards">
        <div><span className="k">Reward</span><span className="v">{gen(quest.reward)}</span></div>
        <div><span className="k">Featured bonus</span><span className="v">+{gen(quest.featured_bonus)}</span></div>
        <div><span className="k">Rewards left</span><span className="v">{left} / {quest.max_winners}</span></div>
        <div><span className="k">Bond</span><span className="v">{gen(quest.bond, 3)}</span></div>
        <div><span className="k">Paid so far</span><span className="v">{gen(quest.paid)}</span></div>
      </section>

      <div className="two-col">
        <section className="card">
          <h2>What validators judge</h2>
          <ol className="quality">{quest.quality.map((q, i) => <li key={i}>{q}</li>)}</ol>
          {quest.featured_bar && <p className="featured-bar"><b>Featured</b> when: {quest.featured_bar}</p>}
          <h3>Hard rules, checked by code first</h3>
          <ul className="hard">
            <li>Your claim code appears in the thread</li>
            <li>{quest.rules.min_posts === quest.rules.max_posts ? `${quest.rules.min_posts}` : `${quest.rules.min_posts} to ${quest.rules.max_posts}`} post{quest.rules.max_posts === 1 ? "" : "s"}</li>
            {quest.rules.min_chars > 0 && <li>At least {quest.rules.min_chars} characters in total</li>}
            {quest.rules.mentions.map((m) => <li key={m}>Mentions @{m}</li>)}
            {quest.rules.tags.map((t) => <li key={t}>Uses #{t}</li>)}
            {quest.rules.domains.map((d) => <li key={d}>Links to {d}</li>)}
          </ul>
          <p className="hint">If a hard rule fails, no model is asked: the verdict says exactly which rule.</p>
        </section>

        <TakePart quest={quest} phase={phase} wallet={wallet} onWallet={onWallet} subs={subs} write={w} onJudge={judge} />
      </div>

      {(w.error || w.notice || w.stage) && (
        <div className="status" role="status">
          {w.stage && <p className="working">{STAGE_TEXT[w.stage]}…{w.stage === "deciding" && " (validators read Bluesky and judge: about a minute)"}</p>}
          {w.notice && <p className="notice">{w.notice}</p>}
          {w.error && <p className="error" role="alert">{w.error}</p>}
        </div>
      )}

      <section className="entries">
        <div className="section-head">
          <h2>Entries {subsLoaded && <span className="muted">({subs.length}, {judged.length} judged)</span>}</h2>
          {phase === "closable" && (wallet
            ? <button type="button" className="btn btn-ink" disabled={w.busy} onClick={close}>Close quest and settle</button>
            : <span className="muted">Judging is over: connect to close the quest.</span>)}
        </div>
        {subs.length === 0 && <p className="muted">{subsLoaded ? "No entries yet." : loadError ?? "Reading entries from GenLayer…"}</p>}
        <div className="verdicts">
          {subs.map((s) => (
            <Verdict key={s.id} s={s} busy={w.busy} canJudge={!!wallet && phase !== "closable" && phase !== "closed"} onJudge={() => judge(s)} />
          ))}
        </div>
        {phase === "closed" && <p className="muted">Closed. {gen(quest.returned)} went back to the quest owner.</p>}
        <p className="hint">Submissions close {date(quest.submit_ends)}; judging ends {date(quest.judge_ends)}.</p>
      </section>
    </main>
  );
}

function TakePart({ quest, phase, wallet, onWallet, subs, write, onJudge }: {
  quest: Quest; phase: string; wallet: Wallet | null; onWallet: (w: Wallet) => void; subs: Submission[];
  write: ReturnType<typeof useWrite>; onJudge: (s: Submission) => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [mine, setMine] = useState(0);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!wallet) return;
    let live = true;
    (async () => {
      try {
        const [c, m, b] = await Promise.all([claimCode(quest.id, wallet.address), getSubmissionOf(quest.id, wallet.address), getBalance(wallet.address)]);
        if (!live) return;
        setCode(c); setMine(m); setBalance(b);
      } catch (e) {
        write.setError(explain(e));
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet, quest.id, subs.length]);

  if (phase !== "open" && !mine) {
    return <section className="card take"><h2>Take part</h2><p className="muted">Submissions are closed for this quest.</p></section>;
  }
  if (!wallet) {
    return (
      <section className="card take">
        <h2>Take part</h2>
        <Connect onWallet={onWallet} why="Connect a wallet to get your claim code. It ties your post to your wallet, so nobody else can claim it." />
      </section>
    );
  }

  const myEntry = subs.find((s) => s.id === mine);
  if (myEntry) {
    return (
      <section className="card take">
        <h2>Your entry</h2>
        {myEntry.status === "PENDING"
          ? <><p>Submitted. Ask the validators for a verdict whenever you like.</p>
              <button type="button" className="btn btn-ink" disabled={write.busy} onClick={() => onJudge(myEntry)}>Judge my entry</button></>
          : <p>Judged: see your verdict below.</p>}
      </section>
    );
  }

  const tags = quest.rules.tags.map((t) => `#${t}`).join(" ");
  const draft = [code ?? "", tags, ...quest.rules.mentions.map((m) => `@${m}`), ...quest.rules.domains].filter(Boolean).join(" ");
  const compose = `https://bsky.app/intent/compose?text=${encodeURIComponent(draft)}`;
  const valid = POST_LINK.test(link.trim());
  const needGen = balance !== null && balance < quest.bond + 10n ** 17n;

  async function submit() {
    const ok = await write.run("Entry submitted. Now ask the validators for a verdict.", "submit", [quest.id, link.trim()], quest.bond);
    if (ok) setLink("");
  }

  return (
    <section className="card take">
      <h2>Take part</h2>
      <p className="step"><span>1</span>Your claim code for this quest</p>
      <div className="code-row">
        <code className="claim">{code ?? "…"}</code>
        <button type="button" className="btn btn-small" disabled={!code}
          onClick={() => { navigator.clipboard.writeText(code ?? ""); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="step"><span>2</span>Write your thread on Bluesky with the code in it</p>
      <a className="btn" href={compose} target="_blank" rel="noreferrer">Start a post on Bluesky ↗</a>
      <p className="hint">Prefilled: {draft}</p>
      <p className="step"><span>3</span>Paste the link to the <b>last</b> post of your thread</p>
      <label className="field">
        <span className="sr">Bluesky post link</span>
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://bsky.app/profile/you.bsky.social/post/3l…" spellCheck={false} />
      </label>
      {link && !valid && <p className="hint warn">That does not look like a Bluesky post link.</p>}
      {needGen
        ? <button type="button" className="btn" onClick={async () => { await addTestGen(wallet.address); setBalance(await getBalance(wallet.address)); }}>Add test GEN to this wallet</button>
        : <button type="button" className="btn btn-ink" disabled={!valid || write.busy} onClick={submit}>Submit with {gen(quest.bond, 3)} bond</button>}
      <p className="hint">The bond comes back with any passing verdict. A rejected entry leaves it in the pool.</p>
    </section>
  );
}
