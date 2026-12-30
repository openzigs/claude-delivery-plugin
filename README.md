# delivery — a Claude Code plugin

```bash
claude plugin marketplace add openzigs/claude-delivery-plugin
claude plugin install delivery@claude-delivery-plugin
```

Then, in any GitHub repository, `/delivery:orchestrate <issue number>` takes that issue to a
reviewed pull request. **Website: [openzigs.com/claude-delivery-plugin](https://openzigs.com/claude-delivery-plugin/)**

A project-agnostic delivery pipeline for Claude Code: three workflows, eleven agents and
twelve skills that take a GitHub issue from implementation through **independent review**,
fix and re-review — or turn a topic into a filed epic with sub-issues — plus a read-only
report of what each run cost.

It hardcodes nothing about any project. Every dispatched prompt reads the repository's own
`CLAUDE.md` for its hard rules, so the same plugin works in a Go service, a React app, a
Rust CLI or a polyglot monorepo.

This README is the user guide: you can install, run and read the results of every command
from it alone. [`docs/`](docs/) holds the detailed reference, linked from each section.

**Contents:** [Why this exists](#why-this-exists-claude-code-cannot-invoke-an-agent-directly) ·
[Install and update](#install-and-update) · [The commands](#the-commands) ·
[A typical loop](#a-typical-loop) · [What a result contains](#what-a-result-contains) ·
[Agents and skills](#agents-and-skills) · [Verifying it loaded](#verifying-it-loaded) ·
[MCP servers](#mcp-servers-what-this-plugin-needs-and-what-it-merely-uses) ·
[Many issues, one short session at a time](#many-issues-without-one-endless-session) ·
[Per-project configuration](#per-project-configuration) ·
[Precedence and gotchas](#precedence-and-gotchas) · [Releases](#releases) ·
[Contributing](#contributing)

---

## Why this exists: Claude Code cannot invoke an agent directly

**There is no `/agent-name` syntax.** You cannot type a subagent's name to run it. No
setting, no hook, no convention, no line in a `CLAUDE.md` influences which agent gets
dispatched. Dispatch is *purely* the main model reading the `description` field of each
available agent and choosing one — or choosing none and doing the work itself.

The consequence is uncomfortable and easy to miss:

> **A pipeline written as a convention is only ever a request.**

If your `CLAUDE.md` describes a nine-phase delivery process, nine phases do not happen.
Some subset happens — the subset the model felt like doing on that turn. And the phases
that go missing are systematically the ones that produce no artifact anyone is waiting for:
**review** and **security audit**. A phase nobody remembers to invoke is indistinguishable
from a phase that passed. The build is green either way.

**A workflow is different. A workflow is a command.** You type `/delivery:orchestrate 412`
and a JavaScript file runs. Its phase sequence is code, not intention:

```js
const built = await agent(/* ... */, { phase: 'Implement', agentType: 'delivery:code-issue' })
for (const it of built.issues.filter((i) => i.pr))
  await agent(/* ... */, { phase: 'Review', agentType: 'delivery:code-review' })
```

The review phase cannot be skipped, because skipping it would require the script not to
execute a line. One opt-in flag weakens the *per-PR* part of that guarantee:
**`--batch-review`** (experimental, off by default) reviews a batch of PRs in one review
instead of one each. It is cheaper, but one reviewer's attention is spread over several
changes, so a defect is likelier to be missed; it is ignored for a batch with a risk label,
and a PR it blocks still gets its own fix and re-review. That is why this plugin is packaged as workflows that dispatch agents: the
agents are the workers the workflows dispatch, and the skills are the procedures those
workers follow.

---

## Install and update

### Install from the marketplace

This repository is both the plugin and a single-plugin marketplace that serves it. From a
terminal:

```bash
claude plugin marketplace add openzigs/claude-delivery-plugin
claude plugin install delivery@claude-delivery-plugin
```

or, inside an interactive session:

```
/plugin marketplace add openzigs/claude-delivery-plugin
/plugin install delivery@claude-delivery-plugin
```

Add `--scope project` to the CLI install to declare it in the repository's committed
settings, so everyone working in that repository gets it.

### Update

Updating changes the copy on disk; a session that is already open keeps the version it loaded
until you reload it. No restart is needed.

**From a terminal**, refresh the marketplace and then update the plugin. The first command alone
only refreshes the listing and leaves the installed plugin where it was:

```bash
claude plugin marketplace update claude-delivery-plugin
claude plugin update delivery@claude-delivery-plugin
```

**Inside a session**, run `/plugin`, open the **Marketplaces** tab, select
`claude-delivery-plugin` and choose **Update marketplace**, which refreshes the listing and
updates the plugin. Closing the panel reloads plugins for you.

**Then, in each session that is already open**, type this at the very start of the line (a slash
command with a space before the `/` is sent as an ordinary message and does nothing):

```
/reload-plugins
```

If it warns that the reload would invalidate the prompt cache and leaves the update pending,
`/reload-plugins --force` applies it at the cost of one uncached request. New sessions load the
new version without any of this. Let a running `/delivery:*` workflow finish before you reload.

Auto-update is off by default for this marketplace. To have new versions arrive on their own,
turn it on in `/plugin` → **Marketplaces** → `claude-delivery-plugin`; a session then shows
`Plugin updated: delivery · Run /reload-plugins to apply` when one lands.

### Try it without installing

```bash
claude --plugin-dir /path/to/claude-delivery-plugin
```

That loads the plugin from a checkout for that one session. The directory is read at session
start, so restart after editing anything in it.

IDE extensions, private-repository access and scopes are covered in
[`docs/installation.md`](docs/installation.md).

---

## The commands

Three commands are typed: two workflows and one reporting skill. Arguments go after the
command on the same line.

| Command | What it does | Ends at |
|---|---|---|
| `/delivery:orchestrate` | Implement → Review → *(Fix → Re-review, only on a blocking finding)*, per PR | One open, reviewed PR per issue, **never merged** |
| `/delivery:plan-epic` | Research → Plan | A filed epic with sub-issues, **no code written** |
| `/delivery:cost-report` | Reads saved run results and tabulates tokens, effort, model and findings per phase | A table on screen; reads files only |

### `/delivery:orchestrate` — issues to reviewed pull requests

```
/delivery:orchestrate 412                     one issue
/delivery:orchestrate 412 413 415             one batch: one implementer, one PR per issue
/delivery:orchestrate 412 413 ; 500 501       two batches, run concurrently in separate worktrees
/delivery:orchestrate 412 --points 2          size hint for that batch (or --small)
/delivery:orchestrate 412 --small-model haiku the small tier's model: sonnet (default), inherit or haiku
/delivery:orchestrate 412 --small --small-effort medium
                                              the small-tier implementer's effort: high (default) or medium; unmeasured
/delivery:orchestrate 412 413 --batch-review  experimental cheap mode: one review for the whole batch
/delivery:orchestrate --pr 88 89              pull requests that already exist: review, fix, re-review; no implement
/delivery:orchestrate --epic 47               the epic's open sub-issues, batched by their dependencies
/delivery:orchestrate 412 413 --triage        read each issue's story points first, so size routing needs no hint; unmeasured
/delivery:orchestrate 412 413 --per-issue     a fresh implementer per issue instead of one for the batch; unmeasured
/delivery:orchestrate 412 --e2e               Playwright specs for a UI-labelled PR, before its review
/delivery:orchestrate 412 --security on       an attack pass on each PR's diff before its review; opt-in (default off)
/delivery:orchestrate 412 --security auto     the same pass, only for a PR with a security surface; unknown means run
/delivery:orchestrate 412 --security on --security-model opus
                                              one model for every security step; a stronger model costs more
/delivery:orchestrate make the audit filter honour a date range
                                              a description: the implementer files the issue first
```

`#412` is the same as `412`. With no argument it uses what you described in the
conversation.

**Phases, per pull request:**

1. **Implement** — `delivery:code-issue` works each issue in the batch in turn: TDD with
   tests shown to fail, the project's coverage and lint gates, a branch, a PR with
   `Closes #N`, and CI watched to green. It reports each issue's story points and labels and
   each PR's size, which the later phases route on.
2. **Review** — `delivery:code-review` reads each PR independently and publishes inline
   comments. It is **light** (requirements, correctness, tests and security of the changed
   lines) only for a small, low-risk change: the issue's `Story Points` line ≤ 2, no risky
   label, and the PR at most 5 files and 150 changed lines. Anything else, or anything
   unknown, gets the **full** review. A label is risky when it *contains*, case-insensitively,
   any of `secur`, `auth`, `migrat`, `breaking`, `payment`, `billing`, `privacy`, `infra` or
   `data-loss`, so `Security`, `authentication`, `db-migration` and `infrastructure` all
   count. The match errs towards a full review: `author-feedback` counts too.
3. **Fix** — only when the review flags a blocking finding. `delivery:code-issue`, in the
   skill's *Fix mode*, fixes or declines each finding with a reason, re-runs the gates and
   pushes to the PR's existing branch. It opens no new branch or PR.
4. **Re-review** — `delivery:code-review` checks the fix. That is cycle 2 of a **maximum
   of 2**; anything still blocking after it is left for you, not a third automated pass.

**Who can clear a blocker.** Each blocking finding says whether the author can clear it, or only
the owner (an approval, a check on a real device), or only time (CI still running, an outage).
A fix pass starts only when something is the author's: a PR blocked solely on you or on a wait
gets no fix and no re-review, and is listed in the result's `awaitingOwner`. The fix agent is
given the blocking findings and the non-blocking ones at `medium` or above; `low` and `nit`
stay on the PR as inline comments for you (`withheldFromFix` counts them). A fix larger than the
light-review limit (5 files, 150 lines) is re-reviewed as new code, on the session model at
`high`, instead of by a confirming pass.

**Entry points and opt-in phases.**

- **`--pr 88 89`** takes pull requests that already exist through review, fix and re-review,
  with no implement phase: a PR an earlier run left blocking, or one a person opened. The
  numbers are PR numbers; `;` still separates concurrent batches.
- **`--epic 47`** has `delivery:triage` read the epic's sub-issues and builds the batches for
  you: issues that depend on each other share a batch, in dependency order; unrelated ones run
  concurrently, folded into at most four batches. Closed issues and issues with an open PR are
  left out and named in the log.
- **`--triage`** is one `delivery:triage` dispatch on Haiku before anything is implemented. It
  reads each issue's `Story Points` line, so a batch whose every issue is ≤ 2 points is
  implemented on the small tier without `--points`. It also leaves out closed issues, tells the
  implementer about a PR already open, and logs an acceptance criterion only you can meet.
  **Unmeasured**: an earlier sizing agent cost more than it saved, so it is off by default.
- **`--per-issue`** gives each issue of a batch its own implementer, in turn, each told which
  branches the earlier ones produced. **Unmeasured**: on real runs an implementer's context
  reaches a median 385k tokens by the end of one issue and every later turn re-reads it, which
  suggests a shared context costs more than a fresh start, but no replay has compared them.
- **`--e2e`** dispatches `delivery:e2e-test` for each PR whose issue carries a UI label (`ui`,
  `ux`, `frontend`, `client`, `web` or `design` as a whole word), before the review, so the specs
  are reviewed with the change. A PR that gained specs takes the full review.
- **`--security on`** (opt-in, default off) dispatches `delivery:security-review` for each PR
  before its review, and before a `--batch-review` batch review. It attacks the diff and reports
  only what the diff introduces, each finding with an exploit. Its findings join the review's,
  so a blocking security finding alone starts a fix, and the fix agent sees the exploit. A pass
  that returns nothing is logged as *NOT security-reviewed* and the review still runs.
  `--security off` is the same as no flag, and a second `--security` with a different mode stops the
  run before anything is dispatched. Measured on seeded cases
  ([Security pass](docs/benchmarks.md#security-pass)): on Sonnet and the session model the pass tied with the
  full code review (100% recall, no false blocks) at roughly double the review cost, so it stays
  opt-in and off by default.
- **`--security auto`** (opt-in): the attack pass runs only for a PR with a security surface. Its
  keyword and path lists are unmeasured on real PRs. The workflow decides it from facts
  read by a gate of its own, never by the implementer whose diff the pass attacks: one
  `delivery:triage` dispatch per PR on Haiku at `low` effort (phase *Security gate*, label
  `gate:<issue>`) runs fixed commands only. They give the PR's changed paths, paged through the
  API so no list is cut at 100, its `changedFiles` and labels, and the security keywords on its
  added and removed lines (one `gh pr diff | grep` pipeline; removing a permission check counts).
  The gate reads the PR's labels and, for an issue, the issue's labels itself, so a label on either
  runs the pass; the implementer's report of the issue's labels can only add a run, never skip one.
  In order: a label containing `secur`, `auth`, `privacy`, `payment` or `billing` runs it; facts that
  could not be read run it, a gate that returned nothing, a diff `gh` could not return, an empty
  list of changed files and fewer paths than `changedFiles` (or no count) included
  (`security surface unknown`: **unknown means run**); a path or keyword in
  any category runs it (`surface: <categories>`); anything else skips the attack pass, at the cost
of the haiku gate read alone
  (`no security surface in <n> changed files`). The categories are `access-control` (auth, session
  and token paths, and request handlers, routes and controllers, because a missing authorisation
  check has no keyword of its own), `injection`, `ssrf`, `path-traversal`, `secrets`, `crypto`,
  `deserialization`, `unsafe-default` (CORS, CSP, Dockerfiles, CI workflows, infrastructure as code)
  and `dependency` (a changed manifest; a lockfile alone is not a surface). Documentation, images
  and lockfiles contribute nothing, so a change made only of them is skipped whatever words it adds.
  An `.svg` (it can carry script) or `.mdx` (executable JSX) file is not documentation here: its
  keywords count.
  The result records `security.why` and `security.surface` for every PR, skipped or not, and the
  attack prompt lists the matched paths first. `--pr` gets the same gate, so it routes on the same facts:
  with `auto`, `--pr` adds one small triage dispatch per run: one `delivery:triage` read on
  Haiku at `low` effort (phase *Triage*, label `triage:prs`) gives every PR's facts at once, in
  place of a gate per PR. A PR it leaves out, or a read that returns nothing, is unknown, so its
  pass runs. Its tokens are the run's `triage.outputTokens`.
  With `off` or `on` no gate is dispatched, and with any mode the implementer's prompt and schema are
  the ones with no flag.
- **Who publishes the security findings.** The security agents write nothing to GitHub, so the
  code review publishes the security findings: its prompt lists each one (severity, location,
  summary, and `blocking`, `non-blocking` or `refuted: <evidence>`, never the exploit), and the
  reviewer puts them under a `### Security pass` heading in its review without re-verifying them
  or returning them as its own. When the pass returned and reported `coverage: diff`, the review
  narrows its Step 4: it skips the OWASP category sweep and reports only a security problem it
  notices during the other steps (the protected and ignored path checks still apply). If the pass
  did not return or read only part of the diff, Step 4 runs in full. With no pass routed the
  review prompt is unchanged. A review finding at the location of a security finding that is
  counted (not refuted, not below the confidence floor) is counted once, as the security pass's,
  unless it is more severe, or blocks where the security finding does not, or blocks and only an
  owner or time can clear it: then the review's own finding stays too. The eval found no saving:
  the narrowed review cost slightly more than the full one, and lost no recall.
- **The security re-check** (with `--security on` or `auto`, after a fix): the fix's own diff,
  `git diff <base>..HEAD`, is attacked again by `delivery:security-review` (phase *Security
  re-check*, label `recheck:<issue>`, the session model, or the one `--security-model` names, at `high` effort) when a blocking security
  finding was sent to the fix, or when the fix's own diff shows a security surface. That second
  trigger is read by a haiku gate of its own on the fix's diff (`fixgate:<issue>`), never from the
  fix agent, whose prompt and schema are unchanged. The base is the commit the review read, else
  the one the first security pass read; with neither, no re-check runs and the reason is recorded.
  The gate's commands stop at the first failure, so a failed fetch never reads a stale head, and a
  fix whose own diff changed no files (0 of 0) gets no re-check.
  It reports whether each security finding sent to the fix is closed, by re-trying its exploit, and
  any new vulnerability the fix introduced; new blocking ones go to the challenge. The re-review
  publishes its results and does not re-verify what it covered. `stillBlocking` is also `true` when
  a blocking finding sent to the fix is still open or a new one survived. There is no third cycle.
  The result records `security.recheck` and `outputTokens.securityRecheck`.
  The re-check is unmeasured.
- **`--security-model sonnet|opus|haiku|fable|inherit`** (only with `--security on` or `auto`) runs
  the security review, the security re-check and the security challenge on one model. `inherit` is
  the session model. The challenge follows it, so a smaller model cannot refute a finding of the
  model you chose. Without the flag the review and the re-check run on the session model and the
  challenge on Sonnet. The haiku gates, the code review and the fix do not change. With no
  `--security`, with `--security off`, or with an unknown or missing value, the run stops before
  anything is dispatched. **A stronger model costs more**, on every PR the pass runs for. A weaker
  one also weakens the code review, which leaves out its own security sweep when the pass read the
  whole diff.
- **The security challenge** (with `--security on` or `auto`): when the attack pass returns a
  blocking finding, `delivery:security-challenge` tries to disprove each blocking finding (phase
  *Security challenge*, one dispatch per PR for the attack pass, and one more, `rechallenge:<issue>`,
  for new blocking findings of a security re-check; on Sonnet, or the model
  `--security-model` names, at `high` effort whatever `--small-model` says), given its location, severity, category and summary only, never the
  exploit. It reads files at the commit the attack pass read, not at a head that may have moved. A
  finding is refuted only when the verdict is `refuted` and its evidence cites a `file:line` other
  than the finding's own location (the same file by path suffix, with lines that overlap, is its own
  location, and so is its whole file when the finding gives no line that can be read; a URL's host or
  an address and port is not a `file:line`): it then becomes
  `blocking: false` and `refuted: true`, is never sent to the fix, and stays in `security.findings`
  so it is still visible. `stands`, `unsure`, a missing index or no answer at all leave it blocking.
  With no blocking security finding nothing is dispatched. The result records `security.challenge`
  and `outputTokens.challenge`. The challenge's value is unmeasured: in the eval it had no false
  block to remove, and it refuted no real finding.

**Model and effort per phase:**

| Phase | Model | Effort |
|---|---|---|
| Implement | Sonnet with `--small` or `--points N` ≤ 2; otherwise the session model | `high`; a small-tier implementer follows `--small-effort` (default `high`) |
| Review | Sonnet when light; the session model when full | `high` |
| Fix | Sonnet (the session model if Sonnet did the implementing) | `medium` |
| Re-review | Sonnet; escalated to the session model at full scope if the first review was light and still blocked, or if the fix is over 5 files / 150 lines | `medium`, or `high` when escalated |
| Triage (`--triage`, `--epic`) | Haiku | `low` |
| E2E tests (`--e2e`) | The batch's implement model | The batch's implement effort |
| Security gate (`--security auto`) | Haiku | `low` |
| Security review (`--security on`) | The session model, or the one `--security-model` names | `high` |
| Security challenge (a blocking security finding) | Sonnet, or the one `--security-model` names; whatever `--small-model` says | `high` |
| Security re-check (after a fix, `--security on` or `auto`) | The session model, or the one `--security-model` names; its gate on Haiku | `high`; the gate `low` |

**Batches.** Space-separated issues are one batch for one implementer — use it for related
issues that touch the same code. Each issue still gets its own branch and PR, and its own
review — unless you pass `--batch-review`, which reviews a batch with no risk label once.
The result then records `cheapMode: true` and each batch's `reviewMode` (`batch` or
`per-pr`, with the reason). Separate batches with `;` and they run **concurrently**, every agent in its own git
worktree. A size hint belongs to the batch it is written in.

**`--small-effort medium|high`** sets the effort of the small tier's implementer only (a batch
sized `--small` or `--points N` ≤ 2), for the whole run. The default, `high`, is unchanged
behaviour. `medium` is **unmeasured**: it exists so a replay can compare the two
(`bench-run.mjs --orchestrate-args "--small-effort medium"`, see
[benchmarks](docs/benchmarks.md)) before any default changes. Reviews, fixes, re-reviews and
every non-small implementer keep the effort in the table above. Each batch records
`implementEffort` and `implementEffortWhy`, and the cost-report shows both on its Implement row.

**Stacked PRs and merge order.** When an issue in a batch depends on an earlier one that is
not merged yet, its branch is stacked on that issue's branch instead of the default branch,
and the PR body says so. Merge in dependency order: the base PR first, then the stacked one,
once GitHub has retargeted it (or you have rebased it) onto the default branch.

**It stops before merging.** Merging is your decision. The run ends with a result object
(see [What a result contains](#what-a-result-contains)) and a note that nothing was merged.

Details: [`docs/usage.md`](docs/usage.md#deliveryorchestrate--issues-to-reviewed-prs).

### `/delivery:land` — reviewed pull requests to merged

```
/delivery:land 88 91 92                  bring each up to date, resolve conflicts, verify; merge nothing
/delivery:land 88 91 92 --merge          the same, then merge each one that is ready
/delivery:land 88 --merge --method squash
```

`/delivery:orchestrate` stops before merging. This is the step after it, for PRs you have decided
to land, in the order you list them (a PR stacked on another goes after it).

1. **Prepare** — `delivery:land` checks the PR is open, was through the delivery review, and that
   its last `Recommendation:` is not `do not merge`. It merges the base branch into the PR's
   branch, resolves conflicts keeping the intent of both sides, re-runs the project's gates, pushes
   and waits for CI. A conflict it would have to guess at is aborted and reported, not resolved.
2. **Review** — only when a conflict resolution changed code. `delivery:code-review` reads exactly
   that diff and judges one thing: whether both sides' intent survived. A blocking answer stops
   the merge.
3. **Merge** — only with `--merge`, and only a PR that is ready. The merge is pinned to the commit
   that was checked (`--match-head-commit`), so a push that lands in between is not merged
   unreviewed. Open PRs stacked on the merged branch are retargeted to the default branch.

**It will not** force-push, pass `--admin`, skip a required check, delete a branch, or merge a PR
that was never reviewed, whose review said `do not merge`, or whose CI is not passing. The script
re-checks those itself rather than trusting the agent's word that a PR is ready. Without
`--merge` the result's `ready` list is what you can merge by hand; with it, `merged` and `blocked`
say what happened, and each blocked PR names what would clear it.

### `/delivery:plan-epic` — a topic to filed issues

```
/delivery:plan-epic add SSO with SAML and SCIM provisioning
/delivery:plan-epic ~/Documents/product-requirements/q3-retention
/delivery:plan-epic https://example.com/rfc/audit-retention
```

The argument is a topic, a path to documents, or a URL. **Research**
(`delivery:research`) gathers the local files, web pages, library docs and the repository
itself, including its open backlog so the plan does not duplicate filed work. **Plan**
(`delivery:code-planner`) reads the existing labels, then files an epic and sub-issues with
acceptance criteria, story points, Mermaid diagrams and a phase order.

It **writes no code and opens no pull request**. It returns the research summary, the plan
(with the issue numbers it filed) and the output tokens of each phase. Take the sub-issues
forward with `/delivery:orchestrate`.

### `/delivery:cost-report` — what each run cost

```
/delivery:cost-report <path from the completion notice>/tasks/<task-id>.output
/delivery:cost-report runs/2026-10-22-orchestrate.json
/delivery:cost-report runs/
/delivery:cost-report --discover --last 5
/delivery:cost-report --discover --since 2026-10-01 --include-concurrent
```

It reads finished `/delivery:orchestrate` and `/delivery:plan-epic` runs and prints, per run
and per phase, output tokens, effort, model and finding counts, then totals across runs and a
per-phase trend. It is read-only and does every sum in a script, so no model adds the numbers.

**Inputs:**

- a saved result object (`.json`);
- a finished run's task output, `<task-id>.output` — its path is in the workflow's
  completion notice, and the report reads the result inside the wrapper;
- a directory: every `*.json` and `*.output` directly inside it.

**Flags:**

| Flag | Effect |
|---|---|
| `--discover` | Instead of paths, read the runs Claude Code saved for the current directory's project (under `$CLAUDE_CONFIG_DIR` or `~/.claude`). That layout is undocumented and may change |
| `--last N` | With `--discover`: keep the newest N runs |
| `--since DATE` | With `--discover`: keep runs started on or after DATE, such as `2026-10-01` |
| `--include-concurrent` | Put concurrent runs into the per-phase trend (they are left out by default) |
| `--verbose` | List every skipped file rather than only counting them |
| `--json` | Print the report as JSON instead of tables |

**Reading the output:**

- a number is measured output tokens;
- `not measured` — the runtime gave no budget for that phase. It is not zero;
- `n/a` — the workflow never records that field for that phase;
- `CONCURRENT` — the run had batches running at once, so its token figures include the other
  batches' spend. It is excluded from the trend unless you pass `--include-concurrent`;
- `REVIEW DID NOT RETURN` — that PR was not reviewed, and its findings are not counted;
- the `skipped` line counts files that were not JSON, were not a delivery result (another
  workflow's run, for example), or — with `--since` — a run with no start time, which cannot be
  shown to have started after the date. `--verbose` lists them;
- runs are ordered by start time when every run has one. Under `--discover`, a run with no start
  time is placed first, and the trend header says so, so `--last N` always keeps the newest
  timed runs;
- `no runs found under <dir>` means nothing was found there; `no runs match --since <date>`
  means runs were found but none started on or after that date.

**The proxy caveat**, printed under every report: severity counts are a proxy. A drop in
findings after a routing or effort change does not show whether findings were lost; read the
reviews before concluding a cheaper review is as good.

Details: [`docs/usage.md`](docs/usage.md#reading-the-cost-of-a-run).

---

## A typical loop

```
> /delivery:plan-epic add audit-log retention with a configurable window
  ... Research -> Plan ...   Filed an epic with three sub-issues: 531, 532, 533.

> /delivery:orchestrate 531 532 ; 533
  ... two batches at once; 531 and 532 share an implementer ...
  Three PRs opened and reviewed; one review found a blocking finding, fixed and re-reviewed.
  Nothing was merged.
```

1. **Plan** with `/delivery:plan-epic`.
2. **Orchestrate** the sub-issues. Batch related ones (space-separated) so one implementer
   carries the context; split independent ones with `;` to run them concurrently.
3. **Review and merge** the PRs yourself, base PRs before stacked ones.
   `/delivery:resolve-pr-comments <pr>` works through review threads you or a teammate left.
4. **Update and reload** when the plugin itself changed: `claude plugin update
   delivery@claude-delivery-plugin` after refreshing the marketplace (see [Update](#update)),
   then `/reload-plugins` in any open session.
5. **Check the cost** with `/delivery:cost-report --discover --last 5`: tokens and findings per
   phase, to judge a routing or effort change by measurement rather than impression.

---

## Many issues, without one endless session

Keeping one session open for weeks does not preserve memory and costs more per step. On real
projects the longest sessions were compacted 12 to 108 times each (about once every 170 model
calls), every call re-read a context of 179k to 617k tokens, each return after more than an hour
re-wrote all of it, and about a third of the calls were status checks on workflows that would
have notified the session anyway. Keep the memory outside the conversation instead:

| What | Where it lives | Who reads it |
|---|---|---|
| What was done and why | GitHub: the issue, the PR body, the published review | Any session, any agent |
| Lessons about the codebase | `.claude/delivery.md` | Every dispatched agent |
| Where the work stands now | `.claude/handoff.md`, written by `/delivery:handoff` | The next main session |

```
/delivery:handoff resume                 start of a session: what the note said, what changed since, the next step
/delivery:orchestrate --epic 47          one command per epic; it notifies when done, so do not poll
/delivery:orchestrate --pr 88 91         send PRs back through review once what was yours is cleared
/delivery:land 88 91 --merge             land the ones you have approved, in order
/delivery:handoff                        before /clear, switching epics, or more than an hour away
/delivery:handoff connect                the same, one note per workstream when several share a checkout
/delivery:retro --discover --last 50     weekly: what reviews keep finding, and lines for .claude/delivery.md
```

**One session per workstream.** A session doing three unrelated things carries all three in
every call. Give each workstream its own session and its own named note (`/delivery:handoff
connect`, later `/delivery:handoff resume connect`), so notes in one checkout do not overwrite
each other.

**Several agents in one session are fine; the handoff just has to come after them.** A session
can run several workflow batches at once. Three things to know:

- **Workflow agents are recorded; agents you dispatch by hand are not.** The handoff reads each
  workflow run's saved result, so those PRs appear in the note as clean, waiting on you or still
  blocking. An agent you dispatch yourself leaves no saved result: its work reaches the note
  only if it opened a PR, and anything else it found exists only in the conversation. For
  follow-up work prefer `/delivery:orchestrate --pr` and `/delivery:land`, which are recorded.
- **Write the note after the agents report back**, not while they run. A note written mid-run can
  only list them as in flight.
- **Do not `/clear` or close while any agent is still running.** A workflow is a background task
  of its session and ends with it; treat a hand-dispatched background agent the same way.

**To adopt it in a project**, nothing is required, and three things help: add
`.claude/handoff*.md` to `.gitignore` (it is working state); create `.claude/delivery.md` from the
[template](docs/templates/delivery.md) and list the criteria only the owner can meet; and give
issues a `Story Points` line. `/delivery:doctor` reports what a repository is missing.

**When to reset:** after an epic's run is dealt with, when switching epics, before more than an
hour away, and once a session has been compacted. Not while a workflow or background agent is
still running. A rule
of thumb is one session per epic or per working day, whichever is shorter.

The measurements, a worked epic from idea to merged, the full setup table, an example note and the
optional one-line `CLAUDE.md` pointer are in [`docs/long-sessions.md`](docs/long-sessions.md).

---

## What a result contains

`/delivery:orchestrate` returns `{ batches, reviewCompleted, securityCompleted, merged: false, awaitingOwner, triage, suggestedProjectNotes, note }`.
`securityCompleted` is `true` when every `--security` pass and security re-check that was routed
returned, `false` when one did not or a batch failed before it finished, and `null` when none ran.
`awaitingOwner` lists the PRs blocked only on a person or on time, for which no fix ran; `triage`
holds what `--triage`, `--epic`, or `--pr` with `--security auto` read, and is `null` without them.
`suggestedProjectNotes` lists the reviews' durable findings, deduplicated across the run — lessons
to copy into your notes or `CLAUDE.md` if you want them; the plugin never writes them there. When there
are any, `note` ends with a line saying how many and pointing to `/delivery:retro`. Each batch
records its `issues`, `implementModel` and `outputTokens.implement`, and a `prs` list. Each PR
entry records:

| Field | What it holds |
|---|---|
| `models` | The model of each phase that ran (`session model` when inherited) |
| `effort` | The effort passed to each phase that ran (`high` or `medium`, and `low` for the security gates; runs from before 0.8.0 show `inherit`) |
| `outputTokens` | Output tokens of `review`, and of `gate` / `security` / `challenge` / `fix` / `recheckGate` / `securityRecheck` / `recheckChallenge` / `rereview` when they ran; `null` when the runtime gave no budget |
| `findingCounts` | `{ review, rereview }`, each a count per severity: `critical`, `high`, `medium`, `low`, `nit`; plus `security` when that pass ran (`null` if it did not return), counted after the confidence filter like the review's, and `securityRecheck` when a re-check ran |
| `security` | `{ mode, ran, why, surface, completed, coverage, findings, challenge }` of the `--security` pass (`why` is `no --security flag` when none was given); `surface` is the `auto` gate's sorted categories (`[]` for none, `null` when unknown or not asked); `completed: false` means the PR has not been security-reviewed. `security.challenge` is `{ ran, completed, challenged, refuted }`; a refuted finding has `refuted: true` and `blocking: false` and stays in `security.findings`. After a fix, `security.recheck` is `{ ran, why, base, completed, coverage, closed, findings, challenge }` of the security re-check |
| `suppressedFindings` | Non-blocking findings dropped for a confidence below 50; blocking findings are never dropped |
| `stillBlocking` | After a re-review: `true` if blocking findings remain, or the security re-check left a blocking finding open or found a new one that survived; `false` if not; `null` when no re-review ran |
| `awaiting` | Who else must act on a blocker: `owner`, `wait`, both, or `[]` |
| `withheldFromFix` | `low` and `nit` non-blocking findings left on the PR and not given to the fix agent |
| `fixSize`, `reviewedSha` | The fix's own `{ files, lines }`, and the commit the first review read; `null` when not reported |

Also present: `reviewScope` (`light` or `full`) with its `reviewRouting` reason, the review,
fix and re-review outputs, and `reviewCompleted: false` with a note when a review never
returned. `/delivery:plan-epic` returns its `research`, its `plan` (the epic, each filed issue with
its story points and blockers, and what was not filed), `filedIssues`, `missingStoryPoints`,
`next` (the `/delivery:orchestrate` command that takes it forward) and
`outputTokens: { research, plan }`.

The full field table, and why concurrent runs overlap, are in
[What the result measures](docs/usage.md#what-the-result-measures).

---

## Agents and skills

### Agents — the workers

You cannot type an agent. The workflows dispatch them; you can also ask for one in plain
words ("review PR 88"), but then the main model decides whether to use it.

| Agent | What it does | Used |
|---|---|---|
| `delivery:orchestrator` | Points you at `/delivery:orchestrate`; runs the same implement → review → fix → re-review only when the command cannot be used | Directly, when you say "work on issue N" without naming agents |
| `delivery:code-issue` | Implements one issue end to end: TDD, coverage, branch, PR, CI watch | By `/delivery:orchestrate` (Implement, Fix); or directly for a one-off |
| `delivery:code-review` | Reviews a PR against its requirements, OWASP, design, performance and tests; publishes inline comments. No write tools | By `/delivery:orchestrate` (Review, Re-review); or directly before a merge |
| `delivery:code-planner` | Files an epic and sub-issues with diagrams, story points and phase order | By `/delivery:plan-epic` (Plan) |
| `delivery:research` | Turns local files, web pages and library docs into a research summary. Read-only | By `/delivery:plan-epic` (Research) |
| `delivery:e2e-test` | Writes Playwright specs mapped to acceptance criteria | By `/delivery:orchestrate --e2e`; directly; or by `delivery:code-issue` for UI work |
| `delivery:ui-vision` | Drives a real headed browser through a running app and files what it finds. Writes no tests | Directly ("walk through the settings page") |
| `delivery:land` | Brings one reviewed PR up to date with its base, resolves conflicts, re-runs gates and CI; merges only in Merge mode. Never force-pushes or bypasses a check | By `/delivery:land` |
| `delivery:triage` | Reads issues and reports their state, story points, labels, open PR, dependencies and owner-only criteria, exactly as written; for the security gate, a PR's changed paths, labels and diff keywords. Read-only | By `/delivery:orchestrate` with `--triage`, `--epic` or `--security auto` |
| `delivery:security-review` | Attacks one PR's diff and reports only what the diff introduces, each finding with an exploit. Read-only: never runs the project's code, publishes or edits | Only by the workflow, never directly: `/delivery:orchestrate --security on` or `auto` |
| `delivery:security-challenge` | Given security findings without their reasoning, tries to disprove each from the code; refutes only on a cited `file:line`. Read-only, like the attack agent | Only by the workflow, never directly: `/delivery:orchestrate` when the attack pass returns a blocking finding |

### Skills

`code-issue`, `code-review`, `cost-report`, `doctor`, `e2e-test`, `epic-planner`, `handoff`,
`repo-scaffold`, `research-gather`, `resolve-pr-comments`, `retro`, `ui-vision`.

Each is typed namespaced, as `/delivery:<name>`, to run its procedure in the current session,
and is also loaded by the agents that follow it.

| Skill | What it does | Used |
|---|---|---|
| `/delivery:code-issue` | The implement-an-issue procedure: plan, branch, TDD, security scan, CI, PR | Preloaded by `delivery:code-issue`; type it to run the procedure in your session |
| `/delivery:code-review` | The review procedure: requirements, design, OWASP, quality, performance, tests, publish | Preloaded by `delivery:code-review`; type it as `/delivery:code-review 88` |
| `/delivery:cost-report` | The per-run, per-phase cost report above | Typed only |
| `/delivery:doctor` | Is this repository ready for the pipeline: instruction-file size, `.claude/delivery.md`, permission allow rules, shadowed agents, CI on pull requests and its duration, story-point coverage. Read-only | Typed before the first run, or when runs are slow or expensive |
| `/delivery:e2e-test` | Acceptance criteria to Playwright specs, Page Object Model, accessible locators | By `delivery:e2e-test`; or typed as `/delivery:e2e-test 412` |
| `/delivery:epic-planner` | Epic and sub-issue structure, Mermaid diagrams, story points, phase order | By `delivery:code-planner` in `/delivery:plan-epic` |
| `/delivery:handoff` | Writes `.claude/handoff.md` (open PRs, open epics, what the last runs left unfinished, your decisions and the next step) so work continues in a fresh session; `resume` reads it back and reports what changed. A name (`/delivery:handoff connect`) keeps one note per workstream | Typed before `/clear` or the end of a day; `/delivery:handoff resume` at the start of the next |
| `/delivery:repo-scaffold` | A new repository from nothing: stack, scaffolding, CI, and the `CLAUDE.md` this pipeline reads | Typed on an empty repository, or by `delivery:code-planner` |
| `/delivery:research-gather` | Collects and converts research material from files, the web and library docs | By `delivery:research` in `/delivery:plan-epic` |
| `/delivery:resolve-pr-comments` | Triages unresolved review threads, fixes the valid ones, replies and resolves them | Typed after a review: `/delivery:resolve-pr-comments 88` |
| `/delivery:retro` | What the reviews found across saved runs: fix and still-blocking rates, blocking findings by class and area, routes that never fired, and the notes the reviews suggested. Read-only; proposes `.claude/delivery.md` lines and writes none | Typed: `/delivery:retro --discover` |
| `/delivery:ui-vision` | A structured browser walkthrough with screenshots, console capture and bug filing | By `delivery:ui-vision`; or typed with the app running |

The reviewer and the QA agent hold `disallowedTools: Write, Edit` on purpose: removing the
write tools from a reviewer's schema is a stronger guarantee than trusting it not to reach
for them. More in [`docs/usage.md`](docs/usage.md#agents).

**Cost.** Every dispatched agent pays for the project's `CLAUDE.md` before it starts, so the
pipeline keeps the agent count low: no sizing agent unless you pass `--triage`, one implementer
per batch unless you pass `--per-issue`, and a clean issue costs two agents. Output tokens are a
few percent of a run: on real runs an implementer's cost is almost all re-reading its own growing
context, and a third of it was cache re-writes after a wait longer than five minutes, which is why
one CI wait is capped at 270 seconds. The biggest lever is yours: keep `CLAUDE.md` a small index — see
[per-project configuration](docs/per-project-configuration.md#keep-claudemd-small--it-is-the-biggest-cost-lever).

---

## Verifying it loaded

**The failure mode is silence.** A plugin that does not load produces no error; a
misnamed agent simply never appears. Check, do not assume:

```bash
claude plugin list
claude plugin details delivery
# or, from a checkout:
claude --plugin-dir /path/to/claude-delivery-plugin plugin details delivery
```

You should see `Skills (12)` and `Agents (11)`.

`claude plugin details` does **not** list workflows — true of every plugin. To confirm them,
type `/` in a session and look for `/delivery:orchestrate` and `/delivery:plan-epic`. More
checks in [`docs/installation.md`](docs/installation.md#verifying-it-loaded).

---

## What it runs, reads and sends

Everything the plugin does happens through Claude Code's own tools and your own `git` and `gh`
logins. It bundles no hooks and no MCP servers, reads no credentials, and makes no network call of
its own.

- **On GitHub, as you:** the agents create branches, commit and push, open pull requests, post
  reviews and comments, and create issues and labels (`/delivery:plan-epic`). Only
  `/delivery:land --merge` merges, and only a PR whose last review said merge. `gh` uses its own
  login; no token is read or sent anywhere else.
- **On the web:** `delivery:research`, `delivery:code-planner`, the implementer and
  `delivery:e2e-test` may use `WebFetch` (all but `delivery:e2e-test` also `WebSearch`), and the
  Tavily and Context7 MCP servers if you have them (below).
- **Security pass (`--security on` or `auto`):** `delivery:security-review` reads each PR's diff and
  the code around it with your `gh` login, and writes nothing: no review, comment or file. To read
  a file at the PR head it runs `git fetch origin pull/<n>/head`, which updates your clone's
  `FETCH_HEAD` and objects and nothing else. It never runs the project's code.
- **Security gate (`--security auto`, and after a fix):** `delivery:triage` reads each PR's changed
  files, labels and diff (and the issue's labels) with your `gh` login, and writes nothing but that
  same fetch. It runs on Haiku and reads file names the PR's author chose (with `--pr`, possibly a
  fork's). Its mitigations are fixed commands, a prompt that calls the names data, not
  instructions, and a fail-safe route: a gate that returns nothing or malformed facts means the
  pass runs.
- **Security challenge (a blocking security finding only):** `delivery:security-challenge` reads
  the PR's diff and the code each finding names, and writes nothing but the same fetch.
- **In a browser:** `delivery:e2e-test` and `delivery:ui-vision` drive a browser through the
  Playwright MCP server, against the app you point them at.
- **On your machine:** the bundled scripts (`scripts/*.mjs`) are plain Node with no dependencies.
  The ones the skills run read local files and make read-only `gh` queries. `/delivery:handoff`
  writes `.claude/handoff.md`. Nothing writes to your `CLAUDE.md`, `AGENTS.md`,
  `.claude/delivery.md` or permission settings; `/delivery:doctor` only reads them.
- **Maintainer tools, never run by a skill:** `scripts/bench-run.mjs` and `scripts/eval-run.mjs`
  start `claude` sessions (they cost model calls), and `bench-run.mjs` creates issues and labels
  in a scratch repository you name.
- **Test data:** `evals/` and `bench/` hold small code samples used to measure the reviewer. The plugin never runs them.

## MCP servers: what this plugin needs, and what it merely uses

**Nothing here requires an MCP server** except for the two browser agents. Every other step
works with the built-in tools plus the `gh` CLI.

| Server | Used by | Required? |
|---|---|---|
| **Playwright** (`mcp__playwright__*`) | `delivery:e2e-test`, `delivery:ui-vision` | **Yes, for those two** |
| **Tavily** (`mcp__tavily__*`) | `delivery:research`, `delivery:code-planner` | No — an accelerator over `WebSearch` |
| **Context7** (`mcp__context7__*`) | `delivery:research`, `delivery:code-planner` | No — an accelerator over `WebFetch` |
| **GitHub** | *nobody* | No — every agent uses the `gh` CLI |

**A `tools:` allowlist naming `mcp__tavily__*` is a permission, not a promise.** It cannot
conjure a server you have not configured. The two agents that name those patterns are told
to check rather than assume, and to treat them as faster paths rather than dependencies, so
the plugin behaves the same whether or not you have them, only slower.

Registration commands for macOS, Linux and Windows are in
[`docs/mcp-servers.md`](docs/mcp-servers.md).

---

## Per-project configuration

> **Every dispatched agent obeys the project's `CLAUDE.md` (or `AGENTS.md`) exactly**,
> because that is where a project states its own hard rules.

| File | Purpose | If missing |
|---|---|---|
| `CLAUDE.md` or `AGENTS.md` (repo root) | Commands, coverage floors, protected paths, conventions | Gates are inferred from CI config and manifests, and the report says so |
| `.claude/delivery.md` | **Opt-in.** Delivery constraints carried into every dispatched prompt, kept out of the always-loaded `CLAUDE.md` | Nothing happens |

Template: [`docs/templates/delivery.md`](docs/templates/delivery.md). Full explanation:
[`docs/per-project-configuration.md`](docs/per-project-configuration.md).

---

## Precedence and gotchas

Every item here fails **silently**. Read
[`docs/precedence-and-gotchas.md`](docs/precedence-and-gotchas.md) before debugging:

- A project's `.claude/agents/<name>.md` **silently overrides** a plugin agent of the same name.
- **Workflows cannot be symlinked.** Copy them.
- An agent is named by its `name:`, not its file: a mismatch **silently renames** it, so every
  reference written from the filename points at nothing. Keep them equal.
- An orchestrator whose `tools:` omits `Agent` narrates a pipeline and **delegates nothing**.
- Agent references must be namespaced: `Agent(delivery:code-issue)`.
- An explicit `model: inherit` **overrides** `CLAUDE_CODE_SUBAGENT_MODEL`; a model blocked by
  `availableModels` is **substituted**, not refused; plugin agents **ignore** `hooks`,
  `mcpServers` and `permissionMode`.

To fork an agent, override one for a single project or add your own workflow, see
[`docs/customising.md`](docs/customising.md).

---

## Releases

**Bump `version` in `.claude-plugin/plugin.json` for any change in behaviour.** An update can
refresh the same version in place, so without a bump two machines can report one version
while running different code, and nobody can tell which copy produced a result.

### What changed in 0.21.0

- **`--security-model sonnet|opus|haiku|fable|inherit`** picks one model for every security step of a
  `/delivery:orchestrate` run: the security review, the re-check after a fix, and the challenge, so a
  smaller model cannot refute a finding of the model you chose. It needs `--security on` or `auto`:
  without one, or with an unknown or missing value, the run stops before anything is dispatched. The
  log, each PR's `models` and the cost-report name the model. A stronger model costs more. Without the
  flag nothing changes.
- **A flag beside a `;` or `,` is no longer lost.** `412;--security on` was run as a description, with
  no security pass. `--security`, `--security-model`, `--small-model` and `--small-effort` are now read
  with a `;` or `,` directly before the flag or after its value. Any other flag beside a `;` or `,`
  on a line of nothing but numbers, as in `412;--triage`, stops the run with a message. So does a
  misspelt security option there (`412 --securty on`); in a description it stays text. A description that
  names one of the four next to a comma (`--security, and`) now stops the run too, as it already did
  next to a space.

### What changed in 0.20.2

- **More echoes of a finding's own location no longer refute it.** The security challenge's evidence
  is recognised as the finding's own location when the path has a `+`, a `$`, a space or a non-ASCII
  letter (`src/routes/+page.svelte:10`), and when the location is a list of lines or files, is in
  backticks, or writes the line as `L10`. A guard at another line of such a file still refutes. Words
  after the line that may widen it (`src/a.js:10 onwards`) leave it with no readable line.
- **A finding with no readable line is located at its whole file.** Only a citation of another file
  refutes it, so a guard in the same file cannot. This errs towards blocking.
- **`--security` is no longer called unmeasured.** On Sonnet and the session model the pass tied
  with the full code review (100% recall, no false blocks) at roughly double the review cost, and
  narrowing the review saved nothing: see [Security pass](docs/benchmarks.md#security-pass). It stays
  opt-in and off by default. The re-check, the challenge's value and the `auto` gate's lists on real
  PRs are still unmeasured.

### What changed in 0.20.1

- **A refutation cannot cite the finding back in another form.** The security challenge's evidence
  is compared with the finding's own location by path suffix and line range, not as a string. For a
  finding at `src/a.js:10-20`, `a.js:10` and `src/a.js:15` are its own location and no longer
  refute it.
- **A root file named like `Dockerfile` can be cited.** `Dockerfile:3` or `Makefile:12` now counts
  as a `file:line`, so a refutation that rests on one is accepted. Any other bare name with no
  extension still is not one.

### What changed in 0.20.0

Follow-ups to the security pass, from its reviews:

- **The gate reads more for itself.** With `--security auto`, the gate also reads the issue's
  labels (`gh issue view <issue> --json labels`), so an implementer that leaves out a security label
  can no longer skip the pass. An `.svg` or `.mdx` file is no longer treated as documentation: its
  keywords count. After a fix, the fix gate's commands stop at the first failure (a failed fetch
  never reads a stale `FETCH_HEAD`, and prints the unread marker, so the
  re-check runs), and a fix whose own diff changed no files gets no re-check.
- **The challenge is stricter about evidence.** A refutation must cite a `file:line` other than the
  finding's own location, and a URL's host or an address and port is not a citation. The challenge
  reads files at the commit the attack pass read, not at a head that may have moved, and the agent
  returns each verdict by `index`, as the schema always required.
- **The record says what happened.** `findingCounts.security` counts after the confidence filter;
  a refuted finding below the floor stays visible to the re-review; a re-check's open verdict keeps
  its own evidence; `securityCompleted` is `false` when a re-check did not return or a batch failed
  before it finished; `security.why` says `no --security flag` when none was given; and a second
  `--security` with a different mode stops the run.
- **Reports.** `/delivery:cost-report` shows the run's `Triage` dispatch as a row of its own and
  no longer prints `effort: n/a` for a batch with no recorded reason (an older result's text
  report changes only there). The footprint script no longer hides a broken render as a missing
  dispatch.
- **Agent checks.** The verifier now fails a security agent whose body contradicts its rules
  ("run the test suite to confirm each exploit"), a challenger with no rule against reading
  reviews, and an attack agent that does not say how to report an injected instruction.

### What changed in 0.19.0

- **One gate read for a `--pr` run.** With `--pr` and `--security auto`, one `delivery:triage`
  dispatch on Haiku at `low` effort (phase *Triage*, label `triage:prs`) reads every PR's changed
  paths, `changedFiles`, labels and diff keywords for the whole run, before any review, in place of
  one `gate:pr<n>` dispatch per PR. A PR it leaves out, or a read that returns nothing, is unknown, so
  its pass runs. Its tokens are recorded in the run's `triage.outputTokens` (`null` without a
  budget), not per PR. With `off` or `on`, or outside `--pr`, nothing changes.

### What changed in 0.18.0

- **The security phases in `/delivery:cost-report` and `/delivery:retro`.** A security pass that
  was routed and returned nothing prints `SECURITY REVIEW DID NOT RETURN` (or `SECURITY RE-CHECK
  DID NOT RETURN`) with findings `n/a`, and the totals gain `findings security` and
  `findings recheck` lines. The retro report gains a *security pass* block: PRs gated in and out
  with the reasons counted, surfaces by category, blocking security findings raised, refuted and
  surviving, findings still open at the re-check, and passes that did not return. It also has two
  suggestion lines, one for a gate wider than the project needs and one for a challenge that
  refutes most findings. `--json` carries the same fields. A result saved before these fields
  existed reports byte for byte as before.

### What changed in 0.16.0

- **The security re-check.** With `--security on` or `auto`, after a fix, `delivery:security-review`
  attacks the fix's own diff (`git diff <base>..HEAD`, phase *Security re-check*) when a blocking
  security finding was sent to the fix, or when the fix's own diff shows a security surface, read by
  a haiku gate of its own (never from the fix agent, whose prompt and schema are unchanged). It
  reports whether each finding sent to the fix is closed and any new vulnerability; new blocking
  ones go to the challenge, and the re-review publishes the results. `stillBlocking` also counts a
  blocking finding still open and a new one that survived. Records `security.recheck`,
  `outputTokens.securityRecheck` / `recheckGate` / `recheckChallenge` and
  `findingCounts.securityRecheck`; the cost-report shows their rows. Unmeasured.

### What changed in 0.15.0

- **The code review publishes the security findings.** With `--security on` or `auto`, the review
  prompt (per PR, and per PR inside a `--batch-review` prompt) lists the security pass's findings
  with their status, refuted ones with the challenge's evidence, and the reviewer publishes them
  under `### Security pass`. When the pass returned with `coverage: diff`, the review narrows its
  Step 4 instead of repeating the OWASP sweep; otherwise Step 4 runs in full. A review finding at
  a security finding's location is counted once. Without a security pass the review prompt is
  unchanged. The saving is unmeasured.

### What changed in 0.14.0

- **The security challenge.** With `--security on` or `auto`, a PR whose attack pass returns a
  blocking finding gets one `delivery:security-challenge` dispatch (phase *Security challenge*, on
  Sonnet at `high` effort, whatever `--small-model` says). It sees each blocking finding's
  location, severity, category and summary, never the exploit, and a finding it refutes with
  evidence that cites a `file:line` becomes `blocking: false`, `refuted: true`: it is not sent to
  the fix and stays in `security.findings`. Anything else, a challenge that returns nothing
  included, leaves the finding blocking. With no blocking security finding nothing is dispatched.
  Each PR records `security.challenge`, `outputTokens.challenge`, `models.challenge` and
  `effort.challenge`, and the cost-report shows a *Security challenge* row. Unmeasured.

### What changed in 0.13.1

- **`--security auto` reads its own facts.** The changed paths, `changedFiles`, the PR's labels and
  the diff keywords now come from one read-only `delivery:triage` dispatch per PR on Haiku
  (`gate:<issue>`, phase *Security gate*), not from the implementer whose diff the pass attacks. The
  implementer's prompt and schema are now the same in every mode. `--pr` gets the same gate instead
  of always running. A gate that returns nothing, fewer paths than `changedFiles`, or no count means
  unknown, so the pass runs: a PR over 100 files is no longer judged on its first 100. The PR's
  labels join the issue's. Each PR records `outputTokens.gate`, `models.gate` and `effort.gate`,
  and the cost-report shows a *Security gate* row.
- The verifier's check that the challenge agent never reads reviews now also catches the -ing form
  ("start by reading the review comments").

### What changed in 0.13.0

- **`/delivery:orchestrate --security auto`** (opt-in, unmeasured): the attack pass from 0.12.0,
  run only for a PR whose labels, changed paths or added or removed lines show a security surface, and
  otherwise skipped at no token cost with the reason logged. Unknown means run. With `auto`, the
  implementer also reports `changedPaths` and `diffSignals` from fixed `gh` commands. With `off`
  or `on`, its prompt and schema are unchanged. Each PR's `security` record gains `surface`.

### What changed in 0.12.0

- **`/delivery:orchestrate --security on|off`** (opt-in, default off, unmeasured). With `on`, each
  PR gets one attack pass from `delivery:security-review` before its review, in per-PR, `--pr`
  and `--batch-review` runs alike. Its findings, each with an exploit, join the review's in the
  fix loop under the same blocking and confidence rules. The result records a `security` entry
  per PR, `outputTokens.security`, `findingCounts.security` and a run-level
  `securityCompleted`. A pass that returns nothing is reported as not security-reviewed, never
  as clean. The cost report shows a Security review row. A run without the flag dispatches
  exactly what it did before.

### What changed in 0.11.1

- **Two read-only security agents ship, not yet dispatched.** `delivery:security-review` attacks a
  pull request's diff and reports only defects the diff introduces, each with an exploit;
  `delivery:security-challenge` tries to disprove findings it is handed from the code alone. Both
  hold no write tools, never run the project's code and never publish to GitHub. No workflow
  dispatches them in this release, so no run changes.

### What changed in 0.11.0

- **`/delivery:orchestrate` says when a run suggested project notes.** The notes were only in the
  result's `suggestedProjectNotes`, which nobody reads, so `/delivery:retro` went unrun and the
  lessons were lost. When there are any, the run's note now ends with how many and a pointer to
  `/delivery:retro`. Nothing is written to `CLAUDE.md` or `.claude/delivery.md`.
- **`/delivery:doctor` reports a permission allowlist.** It counts the `permissions.allow` rules in
  `.claude/settings.json` and `.claude/settings.local.json`. With none, every gate, `git` and `gh`
  command an agent runs prompts or waits on auto mode's check. It cannot see user-level settings,
  so none is INFO, not a warning; `/fewer-permission-prompts` builds a list.
- **`/delivery:doctor` accepts `.claude/CLAUDE.md`**, the other place Claude Code loads project
  instructions from, instead of reporting no instruction file. A plugin repository needs it: a
  `CLAUDE.md` at a plugin's root fails `claude plugin validate --strict`.
- **This repository has a `.claude/CLAUDE.md`**, so the pipeline's own agents stop inferring its
  gate from the CI file.

### What changed in 0.10.1

- **`/delivery:handoff` accounts for agents dispatched outside a workflow.** Its facts script sees
  only workflow runs and pull requests, so an agent dispatched by hand reached the note only if it
  opened a PR. Writing a note now goes through this session's agent results: what a finished
  agent found or ruled out goes under "Decisions" or "Do not redo", and one still running is
  listed under "In flight" with a warning not to `/clear` until it reports back. Taken from one
  real day in which 27 agents were dispatched by hand from one session.

### What changed in 0.10.0

Driven by 630 real orchestrate runs (1,589 PRs) and about 9,000 subagent transcripts. The
central finding: output tokens, which the pipeline metered, are a few percent of a run. An
implementer's cost is almost all re-reading its own growing context, and a third of it was
cache re-writes after a wait longer than the 5-minute prompt cache.

- **One CI wait is at most 270 s, repeated up to 8 times** (was one call of up to 600 s). About
  two thirds of the gaps over five minutes followed a CI wait, each paid for with a full
  re-write of the implementer's context.
- **A fix pass runs only for a blocker the author can clear.** Findings carry `resolvableBy`
  (`author`, `owner`, `wait`); a PR blocked only on its owner or on a wait gets no fix and no
  re-review, and is listed in `awaitingOwner`.
- **The fix agent is given blocking findings and non-blocking ones at `medium` or above.** `low`
  and `nit` stay on the PR as comments.
- **A fix over 5 files / 150 lines is re-reviewed as new code**, on the session model at `high`.
- **Two issues in one PR are reviewed once.**
- **New entry points:** `--pr` (existing pull requests: review, fix, re-review) and `--epic`
  (batches built from an epic's sub-issues and their dependencies).
- **New opt-in, unmeasured flags:** `--triage`, `--per-issue`, `--e2e`.
- **New agent `delivery:triage`**, new read-only skills **`/delivery:retro`** and
  **`/delivery:doctor`**, and **`/delivery:handoff`**, which writes a short note so work continues
  in a fresh session instead of one endless one ([why](docs/long-sessions.md)); a name keeps one
  note per workstream.
- **New workflow `/delivery:land`** and agent **`delivery:land`**: reviewed PRs are brought up to
  date, conflicts resolved and reviewed, CI re-verified, and merged only with `--merge`, pinned
  to the commit that was checked. On one real day, 13 of 27 hand-dispatched background agents
  were doing this by hand.
- **The implementer** greps the consumers of every contract it changes, and lists each
  acceptance criterion with its test (or as the owner's) in the PR body. **The reviewer** leaves
  a clean tree after its mutation checks and reports the commit it read.
- **`/delivery:plan-epic` returns structure**: the epic, each filed issue's story points, the
  issues filed without a points line, and the next command.
- **The orchestrator agent is a fallback** behind `/delivery:orchestrate`, no longer described as
  the default for "work on issue N". Dispatched by hand it idled for a median 110 minutes holding
  a large context.
- **`resolve-pr-comments`** stages explicit paths, as `code-issue` does, and shares its shell rules.

### What changed in 0.9.1

- **`code-review` `maxTurns` 30 → 130.** 0.9.0 set it from the benchmark fixture, where reviews
  took at most 7 turns. On real repositories completed reviews take up to 64 (p95 38), so the
  cap cut off about 1 review in 7. A review stopped by the cap returns nothing, and the workflow
  reports that it never returned. 130 is twice the highest observed.

### What changed in 0.9.0

One default changed, for every run:

- **`maxTurns` set from replay data.** `code-review` drops from 50 to 30 and `research` from 60
  to 30. The highest observed over the benchmark replays was 7 and 8, on a small fixture, so 30
  leaves headroom for real repositories. `ui-vision` keeps 80 until there is data for it.

New, off by default:

- **`--small-effort medium|high`** sets the effort of the small-tier implementer. The default
  stays `high`: a replay measured `medium` at about 5% (~$0.02) cheaper per small issue, inside
  run-to-run noise, so it is not worth the quality risk by default.

Also in 0.9.0, all maintainer tooling with no effect on a run:
- **Replay isolation.** `bench-run.mjs` deletes the scratch repository's issues and branches,
  and closes its PRs, before every step.
- **Scenario answers stay hidden.** The replay exports the plugin with `git archive`, leaving
  out the benchmark files the agents under test must not read.
- **New scenario and report.** A fourth scenario, `caller`, targets the review of a changed
  function's existing callers. The report gains a token-type table and per-scenario rates of
  blocking reviews and of reviews that found the scenario's target.
- **`--orchestrate-args`** lets one ref be replayed under two settings.
- **Harder review evals.** The suite now has 21 seeded cases and an `eval-run.mjs` matrix runner.
  Results are in [docs/benchmarks.md](docs/benchmarks.md).

### What changed in 0.8.0

Four defaults changed. Each is a behaviour change for a run that passes no new flag:

- **Effort is explicit.** The implementer, the first review and an escalated re-review pass
  `effort: 'high'`; the fix and the confirming re-review pass `medium`. Nothing inherits the
  session's effort any more, because on Opus 5.5 that default is `medium`. A result's `effort`
  now reads `high`/`medium`, never `inherit`.
- **Agents no longer pin `model: inherit`.** No agent sets `model:` at all, so a
  `CLAUDE_CODE_SUBAGENT_MODEL` you set now applies to them (an explicit `inherit` outranked it
  since Claude Code v2.1.251). The workflow's per-call routing is unchanged.
- **`--small-model sonnet|inherit|haiku`** chooses the model of the small tier (small
  implementations, light reviews, fixes, confirming re-reviews). The default, `sonnet`, is the
  0.7.x behaviour. It is a flag, not a plugin `userConfig` option, because a workflow script
  cannot read plugin options. Useful where `sonnet` resolves to Sonnet 4.5 (Bedrock, Agent
  Platform, Foundry).
- **One security threshold.** `critical` and `high` block; `medium` is a follow-up unless it
  is exploitable in the changed code; audits run at `--audit-level=high`. The implementer and
  the reviewer now apply the same rule, so a medium finding no longer costs a fix cycle.

Also in 0.8.0: the fix runs in the implementer's *Fix mode* on the PR's existing branch;
dispatched agents never stop to ask; the preloaded `code-issue` and `code-review` skills are
about 30–43% shorter, with detail in reference files read on demand; the light review reads
only the files it needs; the `orchestrator` agent points at `/delivery:orchestrate`;
`research`, `ui-vision` and `code-review` carry provisional `maxTurns` ceilings; and `evals/`
holds a small `claude plugin eval` suite for comparing model tiers.

---

## Repository layout

```
.claude-plugin/
  plugin.json          # the plugin manifest (name, version, description, author)
  marketplace.json     # makes this repo a single-plugin marketplace of itself
agents/                # flat files, YAML frontmatter, name == filename stem
skills/<name>/SKILL.md # one directory per skill
workflows/
  orchestrate.js       # each exports `meta` as a PURE literal
  plan-epic.js
scripts/
  verify-plugin.mjs    # stdlib-only structural checks; run it before every PR
  check-commit-identity.mjs # CI runs it first: private terms in commits or the PR title (locally: PRIVATE_TERMS_FILE)
  cost-report.mjs      # the report /delivery:cost-report runs
  eval-run.mjs         # opt-in review eval matrix: tiers x scopes x N runs (costs model calls; never in CI)
  eval-tiers.mjs       # tier table over `claude plugin eval` results: recall spread, batch review, confidence
  eval-build.mjs       # generates the eval prompts from workflows/orchestrate.js, plus scaffolds and full copies
  eval-scaffold.mjs    # builds one eval case's fixture repository
  footprint.mjs        # fixed prompt bytes per dispatch, for any git ref
  bench-run.mjs        # opt-in, expensive pipeline replay of a plugin ref on bench/ (never in CI)
  bench-report.mjs     # tokens, findings and behaviour checks from bench-run's results
  fixtures/            # synthetic inputs for the verifier
evals/                 # review eval cases (fixture repo, graders), light scope; full/ holds the full-scope copies
bench/                 # fixture repo, canned issues and a plan-epic topic for bench-run.mjs
docs/                  # installation, usage, configuration, gotchas, customising, benchmarks, templates
```

## Contributing

1. Branch from `main`.
2. Make the change. Keep an agent's `name:` equal to its filename stem, and a workflow's
   `meta` a **pure literal** — no variables, calls or template interpolation.
3. Validate:
   ```bash
   node scripts/verify-plugin.mjs              # structure, frontmatter, meta purity, phase order
   claude plugin validate . --strict           # manifest schema, warnings as errors
   claude --plugin-dir . plugin details delivery   # expect Skills (12), Agents (11)
   ```
4. Keep it project-agnostic. This is the one rule that matters: no project names, no
   organisation names, no domain vocabulary, no toolchain assumptions, and no bare issue
   references, including this repository's own. Plugin text is read in other repositories,
   where `#412` means nothing. If a war story makes the point, keep its *shape* and drop the
   citation.
5. Bump the version (see [Releases](#releases)) and open a PR.

## License

MIT — see [LICENSE](LICENSE).
