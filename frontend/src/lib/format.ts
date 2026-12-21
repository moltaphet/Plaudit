import { GEN } from "./genlayer";
import type { Status } from "./genlayer";

export function gen(amount: bigint, digits = 2): string {
  const whole = amount / GEN;
  const frac = Number(amount % GEN) / 1e18;
  return `${(Number(whole) + frac).toLocaleString("en-US", { maximumFractionDigits: digits })} GEN`;
}

export function short(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function until(target: number, now: number): string {
  const s = target - now;
  if (s <= 0) return "closed";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"}`;
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(m, 1)} min`;
}

export function date(ts: number): string {
  return new Date(ts * 1000).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  }) + " UTC";
}

export type Phase = "open" | "judging" | "closable" | "closed";

export function phaseOf(q: { submit_ends: number; judge_ends: number; closed: boolean }, now: number): Phase {
  if (q.closed) return "closed";
  if (now <= q.submit_ends) return "open";
  if (now <= q.judge_ends) return "judging";
  return "closable";
}

export const PHASE_LABEL: Record<Phase, string> = {
  open: "Open",
  judging: "Last judging",
  closable: "Ready to close",
  closed: "Closed",
};

export const STAMP: Record<Status, { word: string; tone: string }> = {
  PENDING: { word: "Waiting", tone: "pending" },
  FEATURED: { word: "Featured", tone: "featured" },
  ACCEPTED: { word: "Accepted", tone: "accepted" },
  ACCEPTED_NO_SLOT: { word: "Passed", tone: "accepted" },
  REJECTED: { word: "Rejected", tone: "rejected" },
  REFUNDED: { word: "Refunded", tone: "pending" },
};

/** A bsky.app link for an at:// URI or a stored link. */
export function postLink(actorOrDid: string, rkey: string): string {
  return `https://bsky.app/profile/${actorOrDid}/post/${rkey}`;
}

export function ruleLabel(id: string): string {
  if (id === "claim") return "Claim code";
  if (id === "posts") return "Thread length";
  if (id === "length") return "Characters";
  if (id.startsWith("mention:")) return "Mention";
  if (id.startsWith("tag:")) return "Hashtag";
  if (id.startsWith("link:")) return "Link";
  return id;
}
