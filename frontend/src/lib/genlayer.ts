// GenLayer access for Plaudit (genlayer-js 2.0.0, Consensus v0.6).
//
// - every write carries fees from estimateTransactionFeesForWrite;
// - a transaction counts as done only when isSuccessful(tx): status
//   ACCEPTED/FINALIZED and execution FINISHED_WITH_RETURN;
// - time comes from the contract's get_time() view, never the local clock.

import { createAccount, createClient, encodeExternalMessageFeeParams, generatePrivateKey, isSuccessful } from "genlayer-js";
import { studioDevnet, studionet } from "genlayer-js/chains";

export const CONTRACT = import.meta.env.VITE_PLAUDIT_ADDRESS as `0x${string}`;
export const GEN = 10n ** 18n;
export const NETWORK = (import.meta.env.VITE_PLAUDIT_NETWORK as string) === "studio-dev" ? "studio-dev" : "studionet";
const CHAIN = NETWORK === "studio-dev" ? studioDevnet : studionet;
export const EXPLORER = NETWORK === "studio-dev" ? "https://explorer-studio-dev.genlayer.com" : "https://explorer-studio.genlayer.com";

const BURNER_KEY = "plaudit.burnerKey";

type Client = ReturnType<typeof createClient>;
export type WalletKind = "metamask" | "temporary";

export interface Wallet {
  kind: WalletKind;
  address: `0x${string}`;
  client: Client;
}

const reader = createClient({ chain: CHAIN, account: createAccount(generatePrivateKey()) });

declare global {
  interface Window {
    ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
  }
}

export function hasInjectedWallet(): boolean {
  return typeof window !== "undefined" && !!window.ethereum;
}

export async function connectMetaMask(): Promise<Wallet> {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask or use a temporary account.");
  const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
  const address = accounts[0] as `0x${string}`;
  const client = createClient({ chain: CHAIN, account: address, provider: window.ethereum as never });
  await client.connect(NETWORK === "studio-dev" ? "studioDevnet" as never : "studionet");
  return { kind: "metamask", address, client };
}

export function openTemporaryAccount(): Wallet {
  let key = localStorage.getItem(BURNER_KEY) as `0x${string}` | null;
  if (!key) {
    key = generatePrivateKey();
    localStorage.setItem(BURNER_KEY, key);
  }
  const account = createAccount(key);
  return { kind: "temporary", address: account.address, client: createClient({ chain: CHAIN, account }) };
}

// ---------------------------------------------------------------- reads

const RATE_LIMITED = /rate limit|-32029|-32429|\b429\b/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Studio limits requests per IP (about 30 a minute). Reads are safe to repeat, so a rate-limited
// read waits and tries again instead of failing the page.
async function read<T>(functionName: string, args: unknown[] = []): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await reader.readContract({ address: CONTRACT, functionName, args: args as never })) as T;
    } catch (err) {
      if (attempt >= 4 || !RATE_LIMITED.test(String(err))) throw err;
      await sleep(8000 * (attempt + 1));
    }
  }
}

function plain(value: unknown): unknown {
  if (value instanceof Map) return Object.fromEntries([...value.entries()].map(([k, v]) => [k, plain(v)]));
  if (Array.isArray(value)) return value.map(plain);
  return value;
}
const big = (v: unknown) => (typeof v === "bigint" ? v : BigInt(String(v ?? 0)));
const num = (v: unknown) => Number(v ?? 0);

export type Status = "PENDING" | "ACCEPTED" | "FEATURED" | "ACCEPTED_NO_SLOT" | "REJECTED" | "REFUNDED";
export interface Rules { min_posts: number; max_posts: number; min_chars: number; mentions: string[]; tags: string[]; domains: string[] }
export interface Quest {
  id: number; owner: string; title: string; brief: string; quality: string[]; featured_bar: string; rules: Rules;
  reward: bigint; featured_bonus: bigint; bond: bigint; max_winners: number; created_at: number;
  submit_ends: number; judge_ends: number; pool: bigint; paid: bigint; winners: number; featured: number;
  closed: boolean; returned: bigint; submission_count: number;
}
export interface QuestSummary {
  id: number; title: string; reward: bigint; featured_bonus: bigint; max_winners: number; winners: number;
  submit_ends: number; judge_ends: number; closed: boolean; submission_count: number;
}
export interface RuleResult { id: string; ok: boolean; detail: string }
export interface Submission {
  id: number; quest_id: number; member: string; url: string; actor: string; rkey: string; submitted_at: number;
  status: Status; author_did: string; root_uri: string; post_count: number; content_id: string;
  rules: RuleResult[]; band: number; reason: string; payout: bigint; judged_at: number; providers: Record<string, string>;
}

export async function getTime(): Promise<number> {
  return num(await read("get_time"));
}

export async function listQuests(offset = 0, limit = 50): Promise<QuestSummary[]> {
  const rows = plain(await read("list_quests", [offset, limit])) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: num(r.id), title: String(r.title), reward: big(r.reward), featured_bonus: big(r.featured_bonus),
    max_winners: num(r.max_winners), winners: num(r.winners), submit_ends: num(r.submit_ends),
    judge_ends: num(r.judge_ends), closed: Boolean(r.closed), submission_count: num(r.submission_count),
  }));
}

export async function getQuest(id: number): Promise<Quest> {
  const q = plain(await read("get_quest", [id])) as Record<string, unknown>;
  const r = (q.rules ?? {}) as Record<string, unknown>;
  return {
    ...(q as unknown as Quest),
    id: num(q.id), quality: ((q.quality as unknown[]) ?? []).map(String),
    rules: {
      min_posts: num(r.min_posts), max_posts: num(r.max_posts), min_chars: num(r.min_chars),
      mentions: ((r.mentions as unknown[]) ?? []).map(String), tags: ((r.tags as unknown[]) ?? []).map(String),
      domains: ((r.domains as unknown[]) ?? []).map(String),
    },
    reward: big(q.reward), featured_bonus: big(q.featured_bonus), bond: big(q.bond), max_winners: num(q.max_winners),
    created_at: num(q.created_at), submit_ends: num(q.submit_ends), judge_ends: num(q.judge_ends),
    pool: big(q.pool), paid: big(q.paid), winners: num(q.winners), featured: num(q.featured),
    closed: Boolean(q.closed), returned: big(q.returned), submission_count: num(q.submission_count),
  };
}

export async function getSubmission(id: number): Promise<Submission> {
  const s = plain(await read("get_submission", [id])) as Record<string, unknown>;
  return {
    ...(s as unknown as Submission),
    id: num(s.id), quest_id: num(s.quest_id), submitted_at: num(s.submitted_at), post_count: num(s.post_count),
    band: num(s.band), payout: big(s.payout), judged_at: num(s.judged_at),
    rules: ((s.rules as Record<string, unknown>[]) ?? []).map((x) => ({ id: String(x.id), ok: Boolean(x.ok), detail: String(x.detail) })),
    providers: (s.providers ?? {}) as Record<string, string>,
  };
}

export async function listSubmissions(questId: number): Promise<Submission[]> {
  const ids = (plain(await read("list_submissions", [questId])) as unknown[]).map(num);
  // Sequential and newest first: Studio limits requests per IP, and a burst trips it.
  const out: Submission[] = [];
  for (const id of ids.reverse()) out.push(await getSubmission(id));
  return out;
}

export async function claimCode(questId: number, address: string): Promise<string> {
  return String(await read("get_claim_code", [questId, address.toLowerCase()]));
}

export async function getSubmissionOf(questId: number, address: string): Promise<number> {
  return num(await read("get_submission_of", [questId, address.toLowerCase()]));
}

export async function closeRecipients(questId: number): Promise<`0x${string}`[]> {
  const plan = plain(await read("close_plan", [questId])) as { recipients: { to: string }[] };
  return plan.recipients.map((r) => r.to as `0x${string}`);
}

export async function getBalance(address: string): Promise<bigint> {
  return (await reader.getBalance({ address: address as `0x${string}` })) as bigint;
}

// ---------------------------------------------------------------- writes

export type Stage = "estimating" | "signing" | "deciding" | "done";

export interface WriteResult { ok: boolean; hash: string; error?: string }

// judge (when it pays) and close_quest send GEN with Account.emit_transfer: external messages paid from the
// transaction's message budget, one allocation per recipient, or the VM stops with
// `fee below_minimum`. Unused budget is refunded.
const TRANSFER_GAS = 100_000n;

async function transferOptions(client: Client, recipients: `0x${string}`[]) {
  if (recipients.length === 0) return {};
  const { policy } = await client.estimateTransactionFees();
  const maxGasPrice = (BigInt(policy.receiptGasPrice) * 12n) / 10n; // 20% over the live price
  const budget = TRANSFER_GAS * maxGasPrice;
  return {
    totalMessageFees: budget * BigInt(recipients.length),
    messageAllocations: recipients.map((recipient) => ({
      messageType: 0, // External
      onAcceptance: false,
      recipient,
      budget,
      feeParams: encodeExternalMessageFeeParams({ gasLimit: TRANSFER_GAS, maxGasPrice }),
    })),
  };
}

export async function write(
  wallet: Wallet,
  functionName: string,
  args: unknown[],
  value: bigint,
  onStage: (s: Stage) => void,
  recipients: `0x${string}`[] = [],
): Promise<WriteResult> {
  onStage("estimating");
  const options = await transferOptions(wallet.client, recipients);
  let estimate;
  try {
    estimate = await wallet.client.estimateTransactionFeesForWrite({
      address: CONTRACT, functionName, args: args as never, value, ...(options as object),
    });
  } catch (err) {
    // Studio's simulator can fail on nondeterministic writes with a server error (-32603).
    // Fall back to the generic preset: a larger deposit, the unused part is refunded.
    // Contract errors ([EXPECTED] ...) are not server errors and still stop the write.
    if (!/internal error|-32603/i.test(String(err))) throw err;
    estimate = await wallet.client.estimateTransactionFees(options as never);
  }
  onStage("signing");
  const hash = (await wallet.client.writeContract({
    address: CONTRACT, functionName, args: args as never, value,
    fees: {
      distribution: estimate.distribution,
      feeValue: estimate.feeValue,
      ...(estimate.messageAllocations ? { messageAllocations: estimate.messageAllocations } : {}),
    } as never,
  })) as string;
  onStage("deciding");
  const tx = await wallet.client.waitForTransactionReceipt({ hash: hash as never, waitUntil: "decided", interval: 3000, retries: 150 });
  onStage("done");
  const ok = isSuccessful(tx);
  return { ok, hash, error: ok ? undefined : describeFailure(tx) };
}

const MARKER = /\[(EXPECTED|EXTERNAL|TRANSIENT|LLM_ERROR)\][^\u0000"]*/;

/** The contract's own error text in a receipt: a 1-byte tag plus the message, base64, somewhere under consensus_data. */
function contractError(tx: unknown): string | null {
  const seen = new Set<unknown>();
  const stack: unknown[] = [tx];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== "object" || seen.has(v)) {
      if (typeof v === "string") {
        const hit = v.match(MARKER);
        if (hit) return hit[0];
        if (v.length >= 8 && v.length < 4000 && /^[A-Za-z0-9+/=]+$/.test(v)) {
          try { const h = atob(v).match(MARKER); if (h) return h[0]; } catch { /* not base64 */ }
        }
      }
      continue;
    }
    seen.add(v);
    for (const child of Object.values(v as Record<string, unknown>)) stack.push(child);
  }
  return null;
}

function describeFailure(tx: unknown): string {
  const t = tx as Record<string, unknown>;
  const status = String(t.statusName ?? t.status_name ?? "");
  if (status === "UNDETERMINED") return "Validators did not agree on the verdict, so nothing was recorded. That is by design: judge it again and a new round of validators decides.";
  const err = contractError(tx);
  if (err?.startsWith("[TRANSIENT]")) return `Bluesky was busy (${err.replace("[TRANSIENT] ", "")}). Nothing was recorded; try again in a minute.`;
  if (err?.startsWith("[LLM_ERROR]")) return "A validator's model answered in the wrong shape. Nothing was recorded; try again.";
  if (err) return `The contract refused: ${err.replace(/^\[\w+\] /, "")}. Nothing changed.`;
  return "The network accepted the transaction, but the contract rejected it. Nothing changed.";
}

// Studio test networks fund accounts on request (sim_fundAccount). Test GEN only.
export async function addTestGen(address: string, amount = 2n * GEN): Promise<void> {
  await reader.request({ method: "sim_fundAccount", params: [address, Number(amount)] } as never);
}

export function explain(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const m = text.match(/\[(EXPECTED|EXTERNAL|TRANSIENT|LLM_ERROR)\][^"\\]*/);
  if (m) return m[0].replace(/^\[\w+\] /, "");
  if (/user rejected|denied/i.test(text)) return "You cancelled the signature.";
  if (/rate limit|-32029|-32429|\b429\b/i.test(text)) {
    if (/per hour/i.test(text)) return "GenLayer Studio allows 500 requests an hour from one connection, and yours has used them. Reload in a few minutes.";
    return "GenLayer Studio is limiting requests from your connection right now. If your request was already sent it will still be processed: wait a minute and reload before trying again.";
  }
  return text.length > 220 ? text.slice(0, 220) + "…" : text;
}

