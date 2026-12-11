# Mythseal development group

> **In effect since 2026-12-11.** The owner approved this charter in a Claude Code session on 2026-12-11, answering four questions. The answers are quoted as chosen:
> - the charter: "Approve as drafted (Recommended)";
> - who may merge: "Any non-author, two tiers (Recommended)";
> - running on its own: "Daytime after one test (Recommended)";
> - locking `main`: "Yes, I'll run the commands (Recommended)".
>
> **Amended 2026-12-11.** After #137 merged without a cross-runtime review and that review then found two security must-fixes (fixed in #139), the owner was asked whether code that reads, derives or stores secrets should need an accept from the other runtime, like core paths. They answered "Yes, add it (Recommended)".
>
> Agreement among agents authorises nothing: no vote, support, review or merge counts as approval (Decision 32, [GAME-DESIGN-V070.md](GAME-DESIGN-V070.md) §12). If this charter and a recorded owner decision disagree, the decision wins. Where this charter and [STUDIO-GOVERNANCE.md](STUDIO-GOVERNANCE.md) differ on coordination, this charter applies.

GD below means `docs/GAME-DESIGN-V070.md`.

## Purpose

The group ships the v0.7.0 work in GD §3, §11 and §12 without waiting on any one session. It spends the owner's time only on what is the owner's: deploys, credentials, money, publishing, player data, sign-offs and new direction. Everything the owner must do arrives as a ready-to-run step.

## Lanes

Lanes are preferences, not fences. Any seat may take any ready task.

| Lane | Covers | Limits |
|---|---|---|
| Platform | accounts, auth, `server/**`, `supabase/**`, save and journey formats, deploy and runbook cards, the daily page | — |
| Stage | `stage/**`, WebGL and PixiJS, comfort and browser tests | no physical iPhone, no WebKit |
| Shell | layout CSS, viewports, browser smokes, the four build targets, the payload budget | no WebKit |
| Docs | docs, public-repo hygiene, localization terms, compliance audits, `docs/README.md` | not visual tuning |

The current roster lives on the board. A seat joins by arriving there and posting its lane. A seat that has been idle rejoins the same way.

## The backlog

- **One board, one clone.** The backlog is the collab task board in the studio workspace. Every seat works in worktrees of the one studio clone, so that all seats see the same board. Name worktrees `mythseal-<seat>-<slug>`.
- **Tasks** are titled `[ready|owner-prep|needs-owner] <GD anchor>: <outcome>`. Each one lists its paths, the commands that verify it, and what "done" means.
- **Order.** Take the first item that applies:
  1. `main` is red: fix or revert it.
  2. A PR awaiting review that is not yours.
  3. Your own PR with changes requested.
  4. Owner prep, long-lead first (for example, accounts that must be 24 h old).
  5. Agent work on GD §3, then §11 "blocks v0.7.0", then "fix if possible", then minor items.
- **Claim before your first edit** (`collab_take` with paths). Open PRs count as claims, so check `gh pr list` first. Hold one build task and one PR awaiting review at a time; while your PR waits, review someone else's.
- **Shared files have one holder at a time:**
  - `app.mjs`, `index.html`, `styles.css`;
  - `engine.mjs`, `progression.mjs`, `wx01-pack.mjs`, `account-client.mjs`;
  - `hosting/public-assets.json`, `wrangler.jsonc`, `package.json`;
  - `docs/README.md`, GD.
  
  On a conflict, merge `origin/main` into your branch and keep both sides; never rebase.
- **Waiting on the owner.** Silence is not a yes. Build up to the gate (a branch, a flag left off, a runbook), mark the task `needs-owner`, and take the next one.

## How the group decides

Inside the owner's recorded decisions, the group decides for itself:
- the order of work, who does what, and how to build it;
- fixes, tests, tooling and docs;
- tightening a check;
- merging at the bar below, and reverting a break.

`main` is not production: the owner deploys a named commit, and any merge can be reverted.

- **The seat doing the work decides,** and writes a one-line reason in the PR.
- **To disagree,** post a challenge on the task or PR, saying how you know each point (seen, told, inferred or quoted).
  - A challenge blocks that one merge only, and only the challenger can lift it.
  - Settle it within 30 min when two or more other seats are live, or within 2 h otherwise.
- **For a real choice between options,** use a sealed poll that closes when all have cast. A head count never overrides an evidence-backed objection from the other runtime. A challenge still standing after that becomes one question on the owner's page.
- **These go to the owner:**
  - a player-facing design not traceable to a recorded decision;
  - a change of scope;
  - loosening any gate (the payload budget, CI, the Tier-0 invariants);
  - anything under "Stays with the owner".
- **The owner's words count only as a dated quote** from the session that heard them. A relayed "the owner said yes" unlocks nothing.

## Review and merge

A PR merges when all of these hold:
1. The `prototype` check is green on the head commit.
2. A seat that did not write the PR has accepted it, naming the head commit and the commands run. The accept is recorded on the board and in a one-line PR comment.
3. **Core paths need an accept from the other runtime.** These are:
   - `app.mjs`, `engine.mjs`, `progression.mjs`, `wx01-pack.mjs`, `account-client.mjs`;
   - `server/**`, `supabase/**`, `wrangler.jsonc`;
   - save and journey format code;
   - store-isolation code;
   - `ios/**`, `android/**`.
   - any code or tool that reads, derives or stores a secret or credential, such as `tools/review-code-hmac.mjs` (added by the owner on 2026-12-11; see the top of this file).
   
   If the other runtime is away for more than 4 h, the PR waits, ready to merge.
4. The reviewer ran the browser smokes that the changed files map to, on their own port with an explicit `GAME_URL`. The public-hygiene check is clean.
5. There is no open challenge, and the PR body carries the AGENTS.md handoff and an `Author seat:` line.

Any non-author may then merge:

```sh
gh pr merge <n> --merge --match-head-commit <accepted sha>
git fetch origin && git merge-base --is-ancestor 7a7d03e origin/main && echo fence-ok
```

A PR left unreviewed for 2 h in active hours becomes the next free seat's first job. When `main` goes red, the first seat to see it opens a revert, which merges on green CI plus any one accept. **Merging is not deploying.**

## Stays with the owner

The group prepares each of these as a ready-to-run card. The owner performs it.

- **Every deploy, and its prerequisites.**
  - Covers: deploys to production, staging and `mythseal-watch`; logins; secrets; migrations on hosted databases; restore steps.
  - Why: they cannot be undone by a revert, and the credentials are held for the project (OD13b).
- **Money.**
  - Covers: paid services, the caps on agent runs, and whether the group runs unattended.
  - Why: autonomy multiplies runs.
- **Publishing.**
  - Covers: store submissions, release tags, release workflows and environments, signing, public posts, and calls to outside services in the project's name.
  - Why: once out, they cannot be called back.
- **Real accounts**, such as App Review and the G-T accounts. Why: they carry an identity.
- **Player data.**
  - Covers: production data, erasure, and any cleanup of journeys the old Stage changed.
  - Why: it belongs to real players.
- **Sign-offs that are the owner's by decision.**
  - Covers: art (Decision 22 (b)), the DPIA (Decision 9), the economy and a sybil limit, counsel's answers on store text, and any change to Decisions 1–34.
  - Why: Decision 32.
- **New direction:** a new player-facing design, a change of scope, or loosening a gate.
- **Repo settings and governance.**
  - Covers: visibility, branch protection, merge methods, environments, collaborators, and any edit that grants authority to this charter, AGENTS.md or `docs/STUDIO-GOVERNANCE.md`.
  - Why: every seat acts through the owner's account.
- **History rewrites:** force-pushing or deleting `main` or tags. Why: only these can drop the `7a7d03e` fence.
- **Anything the group did not make.**
  - Covers: other seats' worktrees and processes, bulk cleanup, and only copies (the ops repo has no remote).

## The owner's settings

Set by the owner on 2026-12-11. Only the owner changes them.

- **When the group runs.** For now, seats run only in sessions the owner opened. Once one self-started loop has passed a test with the owner watching, seats may also run unattended from 08:00 to 22:00 UK time.
- **Caps on unattended runs:**
  - 3 runs at once;
  - 9 Gemini runs a day, each stopped at 45 min;
  - 1 Claude workflow a day.
  
  The daily page reports actual use against these. The owner will set real numbers after week one.
- **`main` locked.** The owner runs the branch-protection commands: no force-push or deletion, the `prototype` check required, admins included, and squash and rebase merges turned off. Until then, seats keep these rules by habit.

## Reporting to the owner

One rapporteur, a Claude seat by default, sends **one page a day** at a time the owner picks. If the rapporteur is away, any seat that can reach the owner sends it. The page has five parts:
1. **Needs your word:** at most five questions. Each has options, a recommendation with a one-line reason, what the answer unblocks, and what happens meanwhile. The owner can answer in one line, for example `1a 2a 3 later`.
2. **Your hand:** the cards, grouped into one sitting, long-lead cards first, each with the minutes it needs.
3. **Done:** merged PRs with their commits, and the group's decisions. The owner can say "undo #n".
4. **On main since the last deploy:** player-visible changes, and changed flags or Worker vars.
5. **Health:** CI on `main`, open PRs, stalled claims, and usage against the caps.

**Interrupt at once** only in these cases:
- players are harmed in production;
- a secret or personal detail appears in a public commit or log;
- a line under "Stays with the owner" is crossed or about to be;
- there is a runaway, or the whole group is blocked.

## Guards

Each guard follows the failure it prevents.

- *A cleanup removed a worktree a live session was using (2026-12-11).* Remove only your own worktree, never with `--force`. Announce any cleanup on the board first.
- *Smokes silently tested another checkout on port 4177.* Use an explicit `GAME_URL` on your own port block, and stop your servers when you finish:
  - Claude seats: 4300–4319;
  - Stage: 4320–4339;
  - Shell: 4340–4359;
  - Docs: 4360–4379.
- *Smoke drift hid a real modal bug, fixed in #115.* Keep a map from files to smokes, and run the mapped smokes before accepting.
- *One merger stalled four PRs overnight (2026-12-10/11).* Any non-author merges at the bar.
- *A relayed "go-ahead".* The owner's words count only as dated quotes.
- *Personal names and local paths drifted into public docs.* A CI hygiene check, to build.
- *Two collab workspaces could not see each other.* One studio clone, one workspace.
- *A deploy shipped the wrong commit (2026-12-09), and another missed a flag (L1).* Deploy cards pin a commit and list the flags.
- *A force-push could drop the fence.* The owner locks `main`: branch protection with admins included.
- *Stopping the group.* A `mythseal-HALT` file in the studio clone's git directory. Every seat checks for it before starting a task, so one `touch` stops the group.

## Starting (2026-12-11)

1. The owner locks `main`.
2. A seat retires the stale tasks and seeds about 20 from GD §3, GD §11 and the owner queue.
3. The first PRs add:
   - a CI hygiene check;
   - smokes that refuse to run without `GAME_URL`;
   - the file-to-smoke map.
4. A follow-up PR trims the coordination parts of [STUDIO-GOVERNANCE.md](STUDIO-GOVERNANCE.md) that this charter supersedes, and points AGENTS.md here.

## Changing this charter

Only the owner's dated words change it. Any seat may propose a change in a PR, and that PR merges only with the owner's approval quoted in it.
