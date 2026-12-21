import { useEffect, useState } from "react";
import type { Wallet } from "../lib/genlayer";
import { addTestGen, GEN, getBalance, getTime, listQuests } from "../lib/genlayer";
import { gen } from "../lib/format";
import { STAGE_TEXT, useWrite } from "../lib/useWrite";
import { href } from "../lib/route";
import Connect from "../components/Connect";

const DAY = 86400;
const toWei = (v: string) => {
  const [w, f = ""] = v.trim().split(".");
  return BigInt(w || "0") * GEN + BigInt((f + "0".repeat(18)).slice(0, 18));
};
const list = (v: string) => v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);

export default function NewQuest({ wallet, onWallet }: { wallet: Wallet | null; onWallet: (w: Wallet) => void }) {
  const [f, setF] = useState({
    title: "", brief: "", quality: "Accurate and specific.\nWritten in your own words.", featured: "",
    reward: "1", bonus: "1", bond: "0.05", winners: "5", days: "14",
    minPosts: "1", maxPosts: "5", minChars: "200", tags: "", domains: "", mentions: "",
  });
  const [balance, setBalance] = useState<bigint | null>(null);
  const w = useWrite(wallet, async () => { if (wallet) setBalance(await getBalance(wallet.address)); });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => { if (wallet) getBalance(wallet.address).then(setBalance).catch(() => {}); }, [wallet]);

  let pool = 0n;
  try { pool = BigInt(Number(f.winners) || 0) * (toWei(f.reward) + toWei(f.bonus)); } catch { /* typing */ }
  const quality = f.quality.split("\n").map((x) => x.trim()).filter(Boolean);
  const ready = f.title.trim() && f.brief.trim() && quality.length > 0 && quality.length <= 5 && pool > 0n;

  async function create() {
    const now = await getTime();
    const submitEnds = now + Math.max(1, Number(f.days)) * DAY;
    const cfg = {
      title: f.title.trim(), brief: f.brief.trim(), quality, featured_bar: f.featured.trim(),
      rules: { min_posts: Number(f.minPosts), max_posts: Number(f.maxPosts), min_chars: Number(f.minChars),
               tags: list(f.tags), domains: list(f.domains), mentions: list(f.mentions) },
      reward: toWei(f.reward).toString(), featured_bonus: toWei(f.bonus).toString(), bond: toWei(f.bond).toString(),
      max_winners: Number(f.winners), submit_ends: submitEnds, judge_ends: submitEnds + 2 * DAY,
    };
    const ok = await w.run("Quest opened.", "create_quest", [JSON.stringify(cfg)], pool);
    if (ok) {
      const [latest] = await listQuests(0, 1);
      if (latest) window.location.hash = href.quest(latest.id);
    }
  }

  return (
    <main className="new-quest">
      <a className="back" href={href.home}>← All quests</a>
      <h1>Open a quest</h1>
      <p className="lede">The pool you send covers every reward being featured, so a promised payout never bounces. Whatever is not paid comes back to you when the quest closes.</p>
      <div className="form card">
        <label className="field"><span>Title</span><input value={f.title} onChange={set("title")} maxLength={100} placeholder="Explain our new feature" /></label>
        <label className="field"><span>Brief (validators read it)</span><textarea value={f.brief} onChange={set("brief")} maxLength={1000} rows={3} /></label>
        <label className="field"><span>Quality rules, one per line (1 to 5)</span><textarea value={f.quality} onChange={set("quality")} rows={4} /></label>
        <label className="field"><span>What makes it featured (optional)</span><input value={f.featured} onChange={set("featured")} maxLength={300} /></label>
        <fieldset>
          <legend>Hard rules, checked by code</legend>
          <div className="grid3">
            <label className="field"><span>Min posts</span><input type="number" min={1} max={15} value={f.minPosts} onChange={set("minPosts")} /></label>
            <label className="field"><span>Max posts</span><input type="number" min={1} max={15} value={f.maxPosts} onChange={set("maxPosts")} /></label>
            <label className="field"><span>Min characters</span><input type="number" min={0} value={f.minChars} onChange={set("minChars")} /></label>
          </div>
          <div className="grid3">
            <label className="field"><span>Hashtags</span><input value={f.tags} onChange={set("tags")} placeholder="#genlayer" /></label>
            <label className="field"><span>Link domains</span><input value={f.domains} onChange={set("domains")} placeholder="genlayer.com" /></label>
            <label className="field"><span>Mentions</span><input value={f.mentions} onChange={set("mentions")} placeholder="@handle.bsky.social" /></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>Money (GEN)</legend>
          <div className="grid3">
            <label className="field"><span>Reward</span><input value={f.reward} onChange={set("reward")} inputMode="decimal" /></label>
            <label className="field"><span>Featured bonus</span><input value={f.bonus} onChange={set("bonus")} inputMode="decimal" /></label>
            <label className="field"><span>Bond</span><input value={f.bond} onChange={set("bond")} inputMode="decimal" /></label>
            <label className="field"><span>Paid slots</span><input type="number" min={1} max={200} value={f.winners} onChange={set("winners")} /></label>
            <label className="field"><span>Open for (days)</span><input type="number" min={1} max={180} value={f.days} onChange={set("days")} /></label>
          </div>
        </fieldset>
        <p className="pool">Pool to send: <b>{gen(pool)}</b></p>
        {!wallet ? <Connect onWallet={onWallet} why="Connect a wallet to fund the quest." /> : (
          balance !== null && balance < pool + GEN / 10n
            ? <button type="button" className="btn" onClick={async () => { await addTestGen(wallet.address, pool + GEN); setBalance(await getBalance(wallet.address)); }}>Add {gen(pool + GEN)} of test GEN</button>
            : <button type="button" className="btn btn-ink" disabled={!ready || w.busy} onClick={create}>Open quest and lock {gen(pool)}</button>
        )}
        {w.stage && <p className="working">{STAGE_TEXT[w.stage]}…</p>}
        {w.error && <p className="error" role="alert">{w.error}</p>}
      </div>
    </main>
  );
}
