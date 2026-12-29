"""Shared helpers for Plaudit direct-mode tests (genlayer-test 0.30.x).

Bluesky is mocked with the exact response shapes captured from the live services
(public.api.bsky.app, bsky.social, plc.directory and a PDS), including their
not-found answers (HTTP 400 with an XRPC error name).

Do not import `genlayer` at module level: the SDK is only on sys.path after
`direct_deploy(...)` has run.
"""

import datetime
import hashlib
import json
import re

import pytest

CONTRACT = "contracts/plaudit.py"
GEN = 10**18
DAY = 86400

T0 = datetime.datetime(2026, 12, 1, tzinfo=datetime.timezone.utc)
T0_TS = int(T0.timestamp())
SUBMIT_ENDS = T0_TS + 7 * DAY
JUDGE_ENDS = SUBMIT_ENDS + 2 * DAY

REWARD = 2 * GEN
BONUS = 3 * GEN
BOND = GEN // 10

PDS = "https://pds.example.host.bsky.network"


def warp(vm, timestamp: str) -> None:
    """vm.warp plus gl.message.raw["datetime"], which the contract reads."""
    import sys
    vm.warp(timestamp)
    msg = sys.modules.get("genlayer.message")
    if msg is not None and isinstance(getattr(msg, "raw", None), dict):
        msg.raw["datetime"] = timestamp


def _load_record_cid():
    """The contract's own CID function; test_a_real_post_hashes_to_its_cid checks it against Bluesky."""
    import base64
    import pathlib
    src = pathlib.Path(CONTRACT).read_text()
    space = {"base64": base64, "hashlib": hashlib}
    exec(src[src.index("def _cbor_head"):src.index("def checked_post")], space)
    return space["record_cid"]


record_cid = _load_record_cid()


def iso(ts: int) -> str:
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def quest_config(**overrides) -> dict:
    cfg = {
        "title": "Explain GenLayer consensus",
        "brief": "Write a Bluesky thread that explains Optimistic Democracy to a newcomer.",
        "quality": ["Accurate about how GenLayer validators reach consensus.",
                    "Written in your own words, not copied."],
        "featured_bar": "A clear analogy or diagram a newcomer would remember.",
        "rules": {"min_posts": 2, "max_posts": 6, "min_chars": 120,
                  "mentions": ["@genlayer.bsky.social"], "tags": ["#GenLayer"], "domains": ["genlayer.com"]},
        "reward": str(REWARD),
        "featured_bonus": str(BONUS),
        "bond": str(BOND),
        "max_winners": 3,
        "submit_ends": SUBMIT_ENDS,
        "judge_ends": JUDGE_ENDS,
    }
    cfg.update(overrides)
    return cfg


def pool_for(cfg: dict) -> int:
    return int(cfg["max_winners"]) * (int(cfg["reward"]) + int(cfg.get("featured_bonus", 0)))


# ------------------------------------------------------------------ Bluesky fakes

def did_for(handle: str) -> str:
    """A deterministic, well-formed did:plc for a test handle."""
    alphabet = "abcdefghijklmnopqrstuvwxyz234567"
    digest = hashlib.sha256(handle.encode()).digest()
    return "did:plc:" + "".join(alphabet[b % 32] for b in digest[:24])


def cid_for(text: str) -> str:
    return "bafyrei" + hashlib.sha256(text.encode()).hexdigest()[:52]


def make_record(text: str, created_at: str, parent=None, root=None, links=(), tags=(), external=None) -> dict:
    rec = {"$type": "app.bsky.feed.post", "createdAt": created_at, "langs": ["en"], "text": text}
    facets = [{"features": [{"$type": "app.bsky.richtext.facet#link", "uri": u}], "index": {"byteStart": 0, "byteEnd": 1}}
              for u in links]
    facets += [{"features": [{"$type": "app.bsky.richtext.facet#tag", "tag": t}], "index": {"byteStart": 0, "byteEnd": 1}}
               for t in tags]
    if facets:
        rec["facets"] = facets
    if external:
        rec["embed"] = {"$type": "app.bsky.embed.external", "external": {"uri": external, "title": "t", "description": ""}}
    if parent:
        rec["reply"] = {"parent": {"cid": parent["cid"], "uri": parent["uri"]},
                        "root": {"cid": root["cid"], "uri": root["uri"]}}
    return rec


def make_thread(handle: str, texts: list, rkey_prefix: str = "3lpost", **first_post_extras) -> list:
    """[{uri, cid, rkey, record}] from first to last; extras (links/tags/external) go on post 1."""
    did = did_for(handle)
    posts = []
    for i, text in enumerate(texts):
        rkey = f"{rkey_prefix}{i:03d}"
        uri = f"at://{did}/app.bsky.feed.post/{rkey}"
        extras = first_post_extras if i == 0 else {}
        rec = make_record(text, iso(T0_TS + 3600 + i), parent=posts[-1] if posts else None,
                          root=posts[0] if posts else None, **extras)
        posts.append({"uri": uri, "cid": record_cid(rec), "rkey": rkey, "record": rec})
    return posts


def post_url(handle: str, thread: list) -> str:
    return f"https://bsky.app/profile/{handle}/post/{thread[-1]['rkey']}"


def _xrpc_error(name: str, message: str) -> dict:
    return {"status": 400, "body": json.dumps({"error": name, "message": message})}


def mock_bluesky(vm, handle: str, thread: list, appview: bool = True, pds: bool = True, resolve: bool = True,
                 appview_status: int = 200, appview_resolve: bool = True, pds_says=None) -> None:
    """Mock every provider for one author's thread."""
    did = did_for(handle)
    h = re.escape(handle)
    if resolve:
        body = {"status": 200, "body": json.dumps({"did": did})}
    else:
        body = _xrpc_error("InvalidRequest", "Unable to resolve handle")
    vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/com\.atproto\.identity\.resolveHandle\?handle={h}$",
                body if appview_resolve else {"status": 500, "body": "oops"})
    vm.mock_web(rf".*bsky\.social/xrpc/com\.atproto\.identity\.resolveHandle\?handle={h}$",
                body if resolve else _xrpc_error("HandleNotFound", "Unable to resolve handle"))

    vm.mock_web(rf".*plc\.directory/{re.escape(did)}$", {"status": 200, "body": json.dumps({
        "id": did, "alsoKnownAs": [f"at://{handle}"],
        "service": [{"id": "#atproto_pds", "type": "AtprotoPersonalDataServer", "serviceEndpoint": PDS}]})})

    author = {"did": did, "handle": handle, "displayName": handle.split(".")[0]}
    for idx, p in enumerate(thread):
        # AppView thread view for a link to post idx: the post plus its parent chain.
        node = None
        for q in thread[: idx + 1]:
            view = {"$type": "app.bsky.feed.defs#threadViewPost",
                    "post": {"uri": q["uri"], "cid": q["cid"], "author": author, "record": q["record"],
                             "replyCount": 0, "repostCount": 0, "likeCount": 0, "indexedAt": q["record"]["createdAt"],
                             "labels": []}}
            if node is not None:
                view["parent"] = node
            node = view
        uri = re.escape(p["uri"])
        if not appview:
            vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/app\.bsky\.feed\.getPostThread\?uri={uri}&.*",
                        {"status": 502, "body": "bad gateway"})
        elif appview_status != 200:
            vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/app\.bsky\.feed\.getPostThread\?uri={uri}&.*",
                        _xrpc_error("NotFound", f"Post not found: {p['uri']}") if appview_status == 400
                        else {"status": appview_status, "body": "{}"})
        else:
            vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/app\.bsky\.feed\.getPostThread\?uri={uri}&.*",
                        {"status": 200, "body": json.dumps({"thread": node, "threadContext": {}})})
        # The author's PDS serves each record by rkey.
        rec_url = rf".*{re.escape(PDS)}/xrpc/com\.atproto\.repo\.getRecord\?repo={re.escape(did)}&collection=app\.bsky\.feed\.post&rkey={p['rkey']}$"
        if pds:
            vm.mock_web(rec_url, {"status": 200, "body": json.dumps({"uri": p["uri"], "cid": p["cid"], "value": p["record"], **(pds_says or {})})})
        else:
            vm.mock_web(rec_url, {"status": 503, "body": "down"})


def mock_missing_post(vm, handle: str, rkey: str) -> None:
    did = did_for(handle)
    h = re.escape(handle)
    vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/com\.atproto\.identity\.resolveHandle\?handle={h}$",
                {"status": 200, "body": json.dumps({"did": did})})
    vm.mock_web(rf".*plc\.directory/{re.escape(did)}$", {"status": 200, "body": json.dumps({
        "id": did, "service": [{"id": "#atproto_pds", "type": "AtprotoPersonalDataServer", "serviceEndpoint": PDS}]})})
    uri = f"at://{did}/app.bsky.feed.post/{rkey}"
    vm.mock_web(rf".*public\.api\.bsky\.app/xrpc/app\.bsky\.feed\.getPostThread\?uri={re.escape(uri)}&.*",
                _xrpc_error("NotFound", f"Post not found: {uri}"))
    vm.mock_web(rf".*{re.escape(PDS)}/xrpc/com\.atproto\.repo\.getRecord\?repo={re.escape(did)}&collection=app\.bsky\.feed\.post&rkey={rkey}$",
                _xrpc_error("RecordNotFound", f"Could not locate record: {uri}"))


# genlayer-test 0.30 json.loads every string mock; the v0.4 SDK expects the raw
# model text, so wrap once more.
def llm_json(obj) -> str:
    return json.dumps(json.dumps(obj))


def mock_band(vm, band: int, reason: str = "test reason") -> None:
    vm.mock_llm(r".*impartial community quest reviewer.*", llm_json({"band": band, "reason": reason}))


def good_texts(code: str) -> list:
    return [
        f"How does GenLayer reach consensus? A thread for newcomers. @genlayer.bsky.social #GenLayer {code}",
        "A leader validator runs the task and proposes a result; the others redo it and vote. If a majority "
        "agrees the result is accepted, otherwise it can be appealed to a bigger set of validators.",
        "Read more at genlayer.com",
    ]


@pytest.fixture
def setup(direct_vm, direct_deploy, direct_owner):
    """Deploy at T0 and open a funded quest (pool = 3 featured winners) owned by direct_owner."""
    direct_vm.warp(iso(T0_TS))
    contract = direct_deploy(CONTRACT)
    warp(direct_vm, iso(T0_TS))
    direct_vm.sender = direct_owner
    cfg = quest_config()
    direct_vm.value = pool_for(cfg)
    qid = contract.create_quest(json.dumps(cfg))
    direct_vm.value = 0
    return contract, qid


def submit(vm, contract, sender, qid: int, url: str, value: int = BOND) -> int:
    vm.sender = sender
    vm.value = value
    try:
        return contract.submit(qid, url)
    finally:
        vm.value = 0


def code_of(contract, sid: int) -> str:
    s = contract.get_submission(sid)
    return contract.get_claim_code(s["quest_id"], s["member"].lower())


def thread_for(contract, sid: int, handle: str, texts_fn=good_texts, **extras) -> list:
    """A thread by `handle` carrying the claim code of submission `sid`'s wallet."""
    code = code_of(contract, sid)
    extras.setdefault("links", ["https://www.genlayer.com/"])
    extras.setdefault("tags", ["genlayer"])
    return make_thread(handle, texts_fn(code), **extras)


def judge(vm, contract, sid: int, handle: str, thread: list, band: int | None = None, reason: str = "test reason",
          **mock_kwargs) -> str:
    vm.clear_mocks()
    mock_bluesky(vm, handle, thread, **mock_kwargs)
    if band is not None:
        mock_band(vm, band, reason)
    return contract.judge(sid)
