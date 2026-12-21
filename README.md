# Plaudit

**Community quests, judged fairly and paid instantly.** A project posts a quest ("write a thread explaining our bridge", "make a meme about our launch") with clear rules and a reward pool. Members submit public links. GenLayer validators check each submission, combining deterministic code checks for the hard rules with an LLM judgment for quality, and pay the ones that pass.

> Project 3 of 6 · GenLayer Intelligent Contract · GenVM v0.4 · Studio v0.123+

---

## The problem

Quest platforms (Zealy, Galxe, Layer3 and their clones) automate the easy part, "follow us" and "join Discord", but anything with real content goes to a **manual review queue**:

- Community managers spend hours a week reading low-effort threads.
- Decisions are inconsistent between reviewers and between days.
- Members accuse the team of favouritism, and payouts are batched and late.
- Bots spam the queue because a rejection costs them nothing.

Plaudit is built for community managers who are tired of being the bottleneck and the bad guy.

## The idea

A quest is a small on-chain contract between the project and the community:

- **Rules, in two layers:**
  - **Hard rules** that are objective and checkable by code: must mention `@project`, must include `#hashtag`, at most 280 characters per post, at least 5 posts in the thread, must link the docs, must be posted after the quest start.
  - **Quality rules**, which are subjective: technically accurate, original rather than paraphrased from the docs, clear enough for a beginner, not misleading.
- **Reward:** a fixed amount per accepted submission, capped at N winners, with an optional "featured" bonus for the top band.
- **Submission:** a public URL to the content plus the submitter's payout address, with a tiny anti-spam bond.

Validators judge each submission. Hard rules are verified by **code generated from the rule text and run deterministically in a sandbox**, so the model cannot hallucinate a character count. The LLM then judges quality, with the hard-rule results given as ground truth.

## Actors

| Actor | Role |
|---|---|
| **Project / community manager** | Creates the quest, funds the pool, writes the rules |
| **Member** | Submits a link and posts the bond |
| **Validators** | Run the rule checks and agree on accept or reject (and on the band) |

## How it works

1. `create_quest(hard_rules, quality_rules, reward_per_win, max_winners, featured_bonus, starts_at, ends_at, allowed_domains_json)` is payable. The deposit must cover the worst case.
2. `submit(quest_id, content_url)` is payable and carries the bond. Each address can submit once per quest, and each URL can only be submitted once (no recycling).
3. `judge(submission_id)` runs inside `gl.vm.run_nondet` and returns `{"passed": bool, "band": "reject|ok|featured", "violations": [...]}`:
   1. Fetch the content with `gl.nondet.web.render(url, mode="text")`, restricted to the allow-listed domains.
   2. The LLM turns the hard rules into Python expressions over `text`.
   3. `gl.vm.spawn_sandbox` evaluates them with a minimal builtins whitelist. The result is a list of `SATISFIED` / `VIOLATED`.
   4. The LLM scores quality, given the sandbox results as ground truth it must not override.
4. Settlement:
   - **Passed:** reward sent with `emit_transfer`, plus the bonus for the featured band, and the bond is refunded.
   - **Rejected:** the bond goes to the pool and the violations are stored as feedback.
5. `close_quest(quest_id)` after `ends_at` returns the unused pool.

## Why GenLayer (the boundary)

| Owner | Responsibilities |
|---|---|
| **Frontend / bot** | Quest board, submit form, Discord/Telegram notifications, member stats |
| **Plaudit contract** | Pool custody, frozen rules, verdict, band, payout, the winners cap |
| **External sources** | The public post itself, which validators fetch independently |

The rules are public and frozen, the reviewer is a validator set rather than one tired moderator, and payment is atomic with the verdict.

## Consensus design

- **Hard-rule layer:** the agentic pattern from the `write-contract` skill. The LLM writes the checks, but `eval` inside `spawn_sandbox` decides, so validators can only disagree when the content itself changed between fetches.
- **Quality layer:** comparative validation. The validator reruns the whole pipeline and requires:
  - `passed` to match exactly;
  - the same set of hard-rule violations;
  - `band` to match exactly (there are only three bands, so exact match is realistic).
- **Mutable content:** posts can be edited. The leader stores a hash of the normalized text it judged, and the validator compares hashes first. If they differ, the validator returns `[TRANSIENT]` and the submission is retried later rather than judged on two different texts.
- **Prompt injection:** content is passed as quoted data, and the system prompt tells the model to ignore instructions inside the submission. Independent re-judgment means an injection has to fool every validator.
- **Error classes:**
  - `[EXPECTED]`: quest closed, cap reached, duplicate URL or submitter, domain not allowed;
  - `[EXTERNAL]`: the post was deleted (404), so the submission is rejected;
  - `[TRANSIENT]`: 5xx or a content hash mismatch;
  - `[LLM_ERROR]`: malformed checks or score.

## Known limitation, and the plan

`genlayer-test` 0.30 direct mode does not support `gl.vm.spawn_sandbox`. The hard-rule path is therefore covered by **integration tests** on Studio. Direct tests cover everything around it: caps, bonds, duplicates, payout maths, and parsing with mocked LLM output.

## Contract sketch

```python
# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }

import genlayer as gl
from genlayer.types import *
from genlayer.storage import DynArray, TreeMap

class Plaudit(gl.contract.Contract):
    quests: TreeMap[u256, Quest]           # owner, rules, rewards, cap, window, domains, pool, winners
    submissions: TreeMap[u256, Submission] # quest, member, url, bond, status, band, violations JSON, text hash
    seen_url: TreeMap[str, u256]           # normalized url -> submission id
    seen_member: TreeMap[str, u256]        # f"{quest}:{address}" -> submission id
    next_quest_id: u256
    next_submission_id: u256

    @gl.public.write.payable
    def create_quest(self, hard_rules: str, quality_rules: str, reward_per_win: u256,
                     max_winners: u256, featured_bonus: u256, starts_at: str, ends_at: str,
                     allowed_domains_json: str) -> u256: ...

    @gl.public.write.payable
    def submit(self, quest_id: u256, content_url: str) -> u256: ...

    @gl.public.write
    def judge(self, submission_id: u256) -> None: ...

    @gl.public.write
    def close_quest(self, quest_id: u256) -> None: ...
```

## MVP scope

- One quest type (a written thread or post), allow-listed to sources that render publicly without login. For the demo, these are mirror pages in this repo; reading X/Twitter needs a public mirror or an API.
- A demo quest with five submissions (spam, off-topic, a rule violation, a good one, a featured one) to show the bands.
- A Discord webhook bot (stretch), triggered from indexed verdicts.

## Stretch

- Image quests (memes), using `exec_prompt(..., images=[...])` with a vision-capable validator model.
- Seasonal leaderboards and a soulbound "Plaudit" badge for featured members.
- Multi-project quests co-funded by partners.

## Open questions

- Which platforms can validators reliably read without auth? This decides the launch scope.
- Should edits after judging matter? Probably not: the judged text hash is the record.

---

## Build baseline (applies to every project in this series)

- **Contract header (GenVM v0.4):**
  ```python
  # v0.4.0
  # { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
  ```
- **API:** `import genlayer as gl`, `gl.contract.Contract`, and `from genlayer.storage import DynArray, TreeMap`.
  - Storage dataclasses use `@gl.storage.allow`.
  - Value is sent with `gl.chain.Account(addr).emit_transfer(v)`.
  - Methods that receive value use `@gl.public.write.payable`.
  - `__receive__` does not exist on v0.4.
- **Tooling:** genlayer CLI 0.40.x, genlayer-js 2.x, genlayer-py 0.19.x, genlayer-test 0.30.x, genvm-linter ≥ 0.11.1 (`pip install -U --pre`).
- **Fees:** every deploy and write carries fees. Estimate them first (`estimateTransactionFees` / `estimate_transaction_fees` / `genlayer estimate-fees`); otherwise the transaction fails with `FeesDistributionMissing`. Commit a `fee-profile.json` generated with `gltest --fee-profile`.
- **Success check:** a transaction succeeded only if its status is `ACCEPTED` or `FINALIZED` **and** its execution result is `FINISHED_WITH_RETURN`.
- **Workflow:**
  1. architecture note;
  2. `genvm-lint check`;
  3. direct tests;
  4. a free dry-run on the target network (`gen_getContractSchemaForCode` on Studio);
  5. integration tests;
  6. deploy.
