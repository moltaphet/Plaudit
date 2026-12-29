"""Plaudit live run on studio-dev: the end-to-end test and the public demo in one.

Phases (state in runs/live.json, git-ignored; the owner key lives in .env as PLAUDIT_DEMO_KEY):

  setup             deploy, open three quests, fund member wallets, print their claim codes
  public            judge real public Bluesky threads that break the hard rules, and a missing post
  posts URL...      submit and judge threads published with the printed claim codes
  close             wait for quest 3's judging deadline, close it, check every wei

Real validators fetch Bluesky (AppView or the author's PDS), check the hard rules in code and
agree on the LLM band exactly. Every payout is checked against on-chain balances.
"""
import json
import pathlib
import sys
import time

from genlayer_py import create_account

from studio import GEN, Studio

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "runs" / "live.json"
ENV = ROOT / ".env"
NETWORK = "studio-dev"
DAY = 86400

EXPLAIN = {
    "title": "Explain Optimistic Democracy",
    "brief": "Write a Bluesky thread that explains to a newcomer how GenLayer validators agree on the result "
             "of a non-deterministic task (Optimistic Democracy and the Equivalence Principle).",
    "quality": ["Accurate about how GenLayer validators reach consensus.",
                "Written for a newcomer, in your own words.",
                "Explains why this matters for apps that need judgment or web data."],
    "featured_bar": "A memorable analogy or concrete example that would make a newcomer get it at once.",
    "rules": {"min_posts": 2, "max_posts": 6, "min_chars": 280, "tags": ["genlayer"], "domains": ["genlayer.com"]},
    "reward": str(1 * GEN), "featured_bonus": str(1 * GEN), "bond": str(GEN // 20), "max_winners": 5,
}
BUILT = {
    "title": "Show what you built on GenLayer",
    "brief": "Post about an Intelligent Contract you built: what it decides, why it needs validators that can "
             "reason, and where people can see it.",
    "quality": ["Describes a real project and what its contract decides.",
                "Explains why GenLayer is needed rather than a normal smart contract.",
                "Links to the code or a live demo."],
    "featured_bar": "A project others would want to try, explained so well that they could.",
    "rules": {"min_posts": 1, "max_posts": 4, "min_chars": 200, "tags": ["genlayer"], "domains": ["github.com"]},
    "reward": str(GEN), "featured_bonus": str(GEN // 2), "bond": str(GEN // 20), "max_winners": 10,
}
LAUNCH = {
    "title": "Launch week shout-out",
    "brief": "Tell your followers about GenLayer's launch week in a short thread.",
    "quality": ["Says something true and specific about GenLayer."],
    "featured_bar": "",
    "rules": {"min_posts": 2, "max_posts": 15, "min_chars": 160, "tags": ["genlayer"], "domains": ["genlayer.com"]},
    "reward": str(GEN // 2), "featured_bonus": "0", "bond": str(GEN // 10), "max_winners": 2,
}
# Real public posts that are not quest entries: they must fail the hard rules.
PUBLIC_THREAD = "https://bsky.app/profile/pfrazee.com/post/3n4vrpn7gys2i"     # a 2-post thread, no code
# One 32-post thread by the Bluesky team, linked at its 15th and at its 16th post: the cap, and one past it.
CAP_THREAD = "https://bsky.app/profile/bsky.app/post/3mv43pt7gd22r"
OVER_CAP_THREAD = "https://bsky.app/profile/bsky.app/post/3mv43t4exlk2r"
MISSING_POST = "https://bsky.app/profile/pfrazee.com/post/3zzzzzzzzzzzz"

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print("CHECK", name, "PASS" if ok else "FAIL", detail, flush=True)


def load_state() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save_state(state: dict) -> None:
    STATE.parent.mkdir(exist_ok=True)
    STATE.write_text(json.dumps(state, indent=2))


def owner_key() -> str:
    lines = ENV.read_text().splitlines() if ENV.exists() else []
    for line in lines:
        if line.startswith("PLAUDIT_DEMO_KEY="):
            return line.split("=", 1)[1].strip()
    key = create_account().key.hex()
    ENV.write_text("\n".join([*lines, f"PLAUDIT_DEMO_KEY={key}"]) + "\n")
    return key


owner = create_account(owner_key())
state = load_state()
s = Studio(NETWORK, owner, state.get("contract"))


def member(name: str):
    return create_account(state["members"][name])


def open_quest(cfg: dict, submit_ends: int, judge_ends: int) -> int:
    cfg = {**cfg, "submit_ends": submit_ends, "judge_ends": judge_ends}
    pool = int(cfg["max_winners"]) * (int(cfg["reward"]) + int(cfg["featured_bonus"]))
    n = s.view("quest_count") + 1
    assert s.send(owner, "create_quest", [json.dumps(cfg)], pool, landed=lambda: s.view("quest_count") >= n), cfg["title"]
    return n


def enter(name: str, quest_id: int, url: str) -> int:
    m = member(name)
    q = s.view("get_quest", quest_id)
    assert s.send(m, "submit", [quest_id, url], int(q["bond"]),
                  landed=lambda: s.view("get_submission_of", quest_id, m.address.lower()) > 0), f"submit {name}"
    return s.view("get_submission_of", quest_id, m.address.lower())


def judge(sid: int, tries: int = 4) -> dict:
    """Judge and wait for finalization: the payout is an external message that only settles then."""
    sub = s.view("get_submission", sid)
    m = sub["member"]
    for attempt in range(tries):
        s.send(owner, "judge", [sid], fees=lambda: s.fees_transfer([m]), wait="finalized")
        sub = s.view("get_submission", sid)
        if sub["status"] != "PENDING":
            break
        print("judge", sid, "no verdict yet (consensus or a transient error), retrying in 60 s", flush=True)
        time.sleep(60)
    print("VERDICT", sid, sub["status"], "band", sub["band"], "posts", sub["post_count"], "|", sub["reason"],
          "|", json.dumps([(r["id"], r["ok"]) for r in sub["rules"]]), sub["providers"], flush=True)
    return sub


def write_frontend_env():
    for name in (".env.local", ".env.production"):
        p = ROOT / "frontend" / name
        if p.parent.exists():
            p.write_text(f"VITE_PLAUDIT_ADDRESS={s.address}\nVITE_PLAUDIT_NETWORK={NETWORK}\n")


def phase_setup():
    s.fund(owner.address, 60 * GEN)
    addr = s.deploy((ROOT / "contracts" / "plaudit.py").read_text())
    print("contract", addr, flush=True)
    state.clear()
    state.update({"contract": addr, "network": NETWORK, "members": {}, "quests": {}, "submissions": {}})
    save_state(state)
    now = s.view("get_time")
    state["quests"]["explain"] = open_quest(EXPLAIN, now + 30 * DAY, now + 32 * DAY)
    state["quests"]["built"] = open_quest(BUILT, now + 30 * DAY, now + 32 * DAY)
    state["quests"]["launch"] = open_quest(LAUNCH, now + 1200, now + 2100)
    state["launch_judge_ends"] = now + 2100
    for name in ("public", "missing", "cap", "over", "pending", "good", "spam", "built"):
        acct = create_account()
        state["members"][name] = acct.key.hex()
        s.fund(acct.address, 2 * GEN)
    save_state(state)
    write_frontend_env()
    q = state["quests"]
    for name, quest in (("good", q["explain"]), ("spam", q["explain"]), ("built", q["built"])):
        print("CODE", name, "quest", quest, s.view("get_claim_code", quest, member(name).address.lower()), flush=True)
    check("pool locked", s.balance(addr) == sum(
        int(c["max_winners"]) * (int(c["reward"]) + int(c["featured_bonus"])) for c in (EXPLAIN, BUILT, LAUNCH)))


def phase_public():
    q = state["quests"]
    sid = enter("public", q["launch"], PUBLIC_THREAD)
    sub = judge(sid)
    rules = {r["id"]: r["ok"] for r in sub["rules"]}
    check("real thread fetched", sub["post_count"] == 2 and sub["author_did"].startswith("did:plc:"))
    check("hard rules decided by code", sub["status"] == "REJECTED" and rules.get("claim") is False
          and rules.get("posts") is True and sub["reason"].startswith("failed:"))
    missing, cap, over = (enter(n, q["launch"], link) for n, link in
                          (("missing", MISSING_POST), ("cap", CAP_THREAD), ("over", OVER_CAP_THREAD)))
    state["submissions"]["pending"] = enter("pending", q["launch"], PUBLIC_THREAD)   # never judged
    save_state(state)
    sid = missing
    sub = judge(sid)
    check("missing post rejected", sub["status"] == "REJECTED" and sub["reason"] == "post not found")
    for sid, posts, ok in ((cap, 15, True), (over, 16, False)):
        sub = judge(sid)
        rule = next(r for r in sub["rules"] if r["id"] == "posts")
        check(f"thread of {posts}: post-count rule {'holds' if ok else 'fails'}",
              sub["post_count"] == posts and rule["ok"] is ok, rule["detail"])


def phase_posts(urls: list):
    q = state["quests"]
    names = [("good", q["explain"]), ("spam", q["explain"]), ("built", q["built"])]
    for (name, quest), url in zip(names, urls):
        m = member(name)
        sid = enter(name, quest, url)
        # Measure the contract, not the member: the member's balance also moves with fee refunds.
        held = s.balance(s.address)
        sub = judge(sid)
        state["submissions"][name] = sid
        save_state(state)
        out = held - s.balance(s.address)
        bond = int(s.view("get_quest", quest)["bond"])
        if sub["status"] in ("ACCEPTED", "FEATURED"):
            check(f"{name}: contract paid reward + bond to the wei", out == int(sub["payout"]) + bond, f"{out}")
        else:
            check(f"{name}: bond kept, nothing paid", out == 0, sub["reason"])
        print(name, "member balance", s.balance(m.address), flush=True)
    good = s.view("get_submission", state["submissions"]["good"]) if "good" in state["submissions"] else None
    spam = s.view("get_submission", state["submissions"]["spam"]) if "spam" in state["submissions"] else None
    if good:
        check("good thread accepted", good["status"] in ("ACCEPTED", "FEATURED") and good["band"] >= 1)
    if spam:
        check("low-effort thread rejected by the LLM", spam["status"] == "REJECTED"
              and all(r["ok"] for r in spam["rules"]) and spam["band"] == 0)


def phase_close():
    qid = state["quests"]["launch"]
    s.until(state["launch_judge_ends"])
    plan = s.view("close_plan", qid)
    pending = member("pending")
    before_contract, before_member = s.balance(s.address), s.balance(pending.address)
    recipients = [r["to"] for r in plan["recipients"]]
    assert s.send(owner, "close_quest", [qid], fees=lambda: s.fees_transfer(recipients),
                  landed=lambda: s.view("get_quest", qid)["closed"], wait="finalized")
    q = s.view("get_quest", qid)
    bond = int(q["bond"])
    expected_left = int(LAUNCH["max_winners"]) * int(LAUNCH["reward"]) + 4 * bond   # four forfeited bonds
    check("leftover is pool plus forfeited bonds", int(plan["leftover"]) == expected_left, plan["leftover"])
    check("pending bond refunded to the wei", s.balance(pending.address) - before_member == bond)
    check("contract paid out exactly", before_contract - s.balance(s.address) == expected_left + bond)
    check("pending marked refunded", s.view("get_submission", state["submissions"]["pending"])["status"] == "REFUNDED")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "help"
    {"setup": phase_setup, "public": phase_public, "close": phase_close,
     "posts": lambda: phase_posts(sys.argv[2:])}.get(cmd, lambda: print(__doc__))()
    failed = [n for n, ok in results if not ok]
    print("SUMMARY", f"{len(results) - len(failed)}/{len(results)} checks passed", ("FAILED: " + ", ".join(failed)) if failed else "")
