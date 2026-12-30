# Usage

Three kinds of component, and **only two of them can be invoked by typing**. Getting this
distinction right is most of knowing how to use the plugin.

| Component | How it is invoked | Guaranteed? |
|---|---|---|
| **Workflow** | You type `/delivery:orchestrate 412` | **Yes.** It is a script; the phases are code |
| **Skill** | You type `/delivery:code-review 88`, or an agent calls the `Skill` tool | Yes when typed |
| **Agent** | **Cannot be typed.** Only dispatched — by a workflow, by another agent's `Agent` tool, or by the main model deciding to | Only when a workflow does it |

That last row is the whole reason this plugin exists. There is no `/code-review` syntax that
runs the `code-review` *agent*; asking for one nicely in a `CLAUDE.md` does not create one.
If you want a phase to definitely happen, run the workflow.

---

## Workflows

### `/delivery:orchestrate` — issues to reviewed PRs

```
/delivery:orchestrate <issue number>
/delivery:orchestrate <issue> <issue> <issue>          (one batch: one implementer, one PR per issue)
/delivery:orchestrate <issues> ; <issues>              (independent batches, run concurrently)
/delivery:orchestrate <issue...> --points N | --small  (size hint for that batch's implementation)
/delivery:orchestrate <issue...> --small-model sonnet|inherit|haiku  (the small tier's model, whole run)
/delivery:orchestrate <issue...> --small-effort medium|high          (the small-tier implementer's effort, whole run; unmeasured)
/delivery:orchestrate <issue> <issue> --batch-review   (experimental: one review per batch, whole run)
/delivery:orchestrate <issue...> --security on|off|auto  (an attack pass per PR before its review, whole run; default off; auto: only where there is a security surface)
/delivery:orchestrate <issue...> --security on --security-model sonnet|opus|haiku|fable|inherit  (the model of every security step, whole run; needs --security on or auto)
/delivery:orchestrate <a description of what you want done>
/delivery:orchestrate                                  (uses what you described in conversation)
```

**Phases:** Implement → Review → *(Fix → Re-review, conditionally)* — per PR

| Phase | Agent | Notes |
|---|---|---|
| Implement | `delivery:code-issue` | TDD, coverage, branch, PR, CI watch — for each issue in the batch, in order. Also reports each issue's story points and labels and each PR's diff size as structured output |
| Security gate | `delivery:triage` | Only with `--security auto`: one read-only dispatch per PR on Haiku at `low` effort reads its changed paths, `changedFiles`, labels and diff keywords with fixed commands; the workflow routes the security review on them. With `--pr`, one read for the whole run gives every PR's facts instead (phase *Triage*, label `triage:prs`) |
| Security review | `delivery:security-review` | Only with `--security on`: one attack pass per PR, before its review (and before a `--batch-review` batch review). Read-only. Its findings, each with an `exploit`, join the review's findings, so a blocking one alone starts a fix |
| Security challenge | `delivery:security-challenge` | Only when the security review returned a blocking finding: one read-only dispatch per PR on Sonnet (or the `--security-model`) at `high` effort tries to disprove each blocking finding from the code, and one more after a security re-check that found a new blocking one; a finding it refutes on a cited `file:line` stops blocking (below) |
| Review | `delivery:code-review` | Independent read of each PR; publishes inline comments, and returns its findings as structured output with a `blocking` flag. **Light** or **full** scope depending on the change's risk (below) |
| Fix | `delivery:code-issue` | Only if the review flagged a blocking finding. Returns structured output: each finding `changed` (with its test), each `declined` (with the reason), and whether the `gates` passed and the fix is pushed |
| Security re-check | `delivery:security-review` | Only with `--security on` or `auto`, after a fix that was sent a blocking security finding, or whose own diff shows a security surface: one attack on the fix's diff alone (below) |
| Re-review | `delivery:code-review` | Cycle 2 of a maximum 2 |

**Every PR is reviewed, and nothing merges.** A batch shares one implementer, never one
review: each PR gets its own review, its own fix and its own re-review, capped at two
cycles. An issue the implementer did not finish, or that has no PR, is named in the log and
the result reports `reviewCompleted: false`.

**Cheap mode: `--batch-review` (experimental, off by default).** For a batch of two or more
PRs, one `delivery:code-review` dispatch reviews them all, at full scope on the session model
and `high` effort, publishes a separate review on each PR, and returns one structured entry
per PR. Each PR is then routed on its own entry: a PR it blocks gets its own fix and
re-review; a PR it returned nothing for is reported as not reviewed. The trade-off is
independence: one reviewer splits its attention across several changes, so it is likelier to
miss a defect than a review per PR. So the flag is **ignored** — the batch is reviewed per PR,
and the log says why — when any issue in the batch carries a risk label (the same match as
the light-review rule), when any issue's labels are unknown, or when the batch has one PR. The
result records `cheapMode` for the run and `reviewMode` (`batch` or `per-pr`) with
`reviewModeWhy` per batch; the batch review's output tokens are `outputTokens.batchReview` on
the batch, and each PR it covered has `reviewedInBatch: true`. The cost-report marks the run as
cheap mode and shows the batch review as its own row. It stays experimental: the review eval
compares it with per-PR review, and at N=3 its recall matched per-PR review on haiku and the
session model but not on sonnet, which twice approved a defect the per-PR review caught
([benchmarks](benchmarks.md#results-at-92-claude-code-21311-n3) has the numbers and the
criterion for dropping "experimental").

**How each step picks its model.** There is no separate sizing agent; the implementer reads
the issue anyway and reports what the later steps route on.

- *Implement* runs on Sonnet only if you said the batch is small (`--small`, or
  `--points N` with N ≤ 2). With no hint it runs on the session model: an unknown size is
  never a reason to use a cheaper model.
- *Review* is **light, on Sonnet** only when the issue's own `Story Points` line is ≤ 2,
  none of its labels look risky (`security`, `auth`, `migration`, `breaking`, `payment`,
  `billing`, `privacy`, `infra`, `data-loss`), **and** the PR changes at most 5 files and 150
  lines (additions + deletions). A light review covers requirements, correctness, tests and
  security of the changed lines, reads only the changed files it needs, and skips the
  design, performance and documentation passes. Anything else — or anything unknown — gets the full review on the session model.
- *Fix* runs on Sonnet, or on the session model if Sonnet did the implementing.
- *Re-review* runs on Sonnet, or on the session model, at full scope, if the first review
  was a light one that still found something blocking.

**Effort per step.** The implementer and the first review run at `high` effort, passed
explicitly rather than inherited: Claude Code's default effort on Opus 5.5 is `medium`
([model configuration](https://code.claude.com/docs/en/model-config)), so inheriting would
usually mean medium. The fix and the re-review run at `medium`, except a re-review escalated
from a light review: that is the change's first full-scope review, so it runs at `high` too.
Medium effort is known to lose real findings for quality and performance reviewers, which is
why the first review never drops. `--small-effort medium` drops only the implementer of a
small-tier batch (`--small`, or `--points N` ≤ 2) to `medium`; it is unmeasured, and the
default stays `high` until a replay compares the two ([customising](customising.md#the-small-tiers-effort---small-effort)).

| Step | Effort |
|---|---|
| Implement | `high`; a small-tier implementer follows `--small-effort` (default `high`) |
| Review (light or full) | `high` |
| Fix | `medium` |
| Re-review | `medium`; `high` when escalated from a light review |

Every decision is logged with its reason, and each PR's result records the scope and the
models used. The thresholds are constants at the top of `workflows/orchestrate.js` — see
[customising](customising.md#choosing-models-in-the-script-not-in-frontmatter).

<a name="what-the-result-measures"></a>
**What the result measures**, so the effect of a routing or effort change can be judged
rather than assumed:

| Field | Where | What it holds |
|---|---|---|
| `models` | each PR | The model of each phase that ran (`session model` when inherited) |
| `effort` | each PR | The effort passed to each phase that ran: `implement`, `review`, and `fix` / `rereview` when they ran, and the security phases when they ran. `high` or `medium`, and `low` for the security gates (`gate`, `recheckGate`); results from before 0.8.0 show `inherit` where no effort was set |
| `implementEffort`, `implementEffortWhy` | each batch | The effort the batch's implementer ran at, and why: the small tier with or without `--small-effort`, or not the small tier. Recorded even when no PR was opened. The cost-report shows both on the Implement row |
| `outputTokens` | each PR: `gate` (only with `--security auto`), `security` (only when the pass ran), `challenge` (only when the challenge ran), `recheckGate`, `securityRecheck` and `recheckChallenge` (only when the security re-check's steps ran), `review`, `fix`, `rereview`; each batch: `implement` | Output tokens per phase, as the difference in `budget.spent()` around that agent call. `null` when the runtime provides no `budget` |
| `findingCounts` | each PR | `{ review, rereview }`, each a count per severity (`critical`, `high`, `medium`, `low`, `nit`) from the review's structured output, after low-confidence findings are dropped. `rereview` is `null` when no re-review ran. With `--security on` or `auto`, also `security`: the pass's findings per severity after the same confidence filter (a suppressed one is in `suppressedFindings` only), or `null` (never zeros) when the pass did not return |
| `security` | each PR | `{ mode, ran, why, surface, completed, coverage, findings, challenge }`; `why` is `no --security flag` when none was given, `--security off` with the flag. `security.challenge` is `{ ran, completed, challenged, refuted }` when the pass returned: `ran: false` with no blocking finding, `completed: false` when the challenge returned nothing; `models.challenge` (`sonnet`, or the `--security-model`) and `effort.challenge` (`high`) are recorded when it ran. A refuted finding stays in `security.findings` with `refuted: true`, `blocking: false` and its `refutation`. After a fix, `security.recheck` is `{ ran, why, base, completed, coverage, closed, findings, challenge }` (below), with `findingCounts.securityRecheck`. `surface` is what `--security auto` classified: sorted categories, `[]` for none, `null` when unknown or not asked. `completed: false` means the pass was routed and returned nothing: that PR has **not** been security-reviewed. `coverage` is `diff` or `partial` (then `notRead` lists what it skipped). `models.security` and `effort.security` (session model, or the `--security-model`; `high`) are recorded when it ran, and `models.gate` and `effort.gate` (`haiku`, `low`) whenever the `--security auto` gate was dispatched |
| `securityCompleted` | the run | `true` when every security pass and security re-check that was routed returned, `false` when one did not or (with `--security on` or `auto`) a batch failed before it finished, `null` when none was routed |
| `suppressedFindings` | each PR | How many non-blocking findings the review and re-review rated below confidence 50 and the workflow dropped before the fix pass. A blocking finding is never dropped, whatever its confidence. The cost-report shows it on the PR's Review row and in its totals |

**Suggested project notes.** The run's result also carries `suggestedProjectNotes`: every
`durableFinding` a review or re-review returned — a lesson a future reviewer could not derive
from the code, such as a defect class that recurs in this project — collected across all PRs
in the run and deduplicated (ignoring case and whitespace). It is a list of strings, and an
empty list when no review returned one. It is a **suggestion only**: nothing in the workflow
writes it anywhere, and no dispatched prompt tells an agent to edit `CLAUDE.md`, `AGENTS.md` or
`.claude/delivery.md` (the verifier checks the common phrasings, not every possible one). Each note is capped at 500
characters. The notes come from reviewers reading an untrusted PR, so read them critically before
copying what you want to keep into your project's notes file or `CLAUDE.md` yourself.

So that the notes are not lost in the result JSON, a run with at least one note ends the result's
`note` (the summary the run shows) with one line, for example `3 project notes suggested; run
`/delivery:retro` to review them.` It says `1 project note` when there is one. A run with no notes
adds nothing. `/delivery:retro` reads the notes back across your saved runs and proposes edits;
it applies none.

`budget.spent()` counts the whole turn, so when batches run concurrently a phase's delta
also includes what the other batches spent in the same window. Read token figures from a
single-batch run when you are comparing them.

**Flags beside a `;` or `,`.** `--security`, `--security-model`, `--small-model` and
`--small-effort` apply to the whole run and are read anywhere on the line, also with a `;` or `,`
directly before the flag or after its value: `412 --security on; 500` and `412;--security on` both
work. Put a space on both sides of any other flag. One beside a `;` or `,` on a line of
nothing but numbers (`412;--triage`), or on an `--epic` line, stops the run before anything is
dispatched. So does a list as a value (`--security on,off`), and a misspelt security option on a line
of nothing but numbers and flags (`412 --securty on`). In a description, a misspelt option is read
as text, and no security pass runs.

**Batches and concurrency.** Space-separated issues are one batch, worked in order by one
implementer — a good fit for related issues that touch the same code. Each still gets its
own branch from the default branch and its own PR (or, if it genuinely depends on an earlier
issue in the batch, a branch stacked on that one, said in the PR body). Separate batches
with `;` and they run **concurrently**, and then every agent in every batch runs in its own
git worktree, so no two of them ever share a checkout. A single batch runs in your current
checkout as before. Size hints belong to the batch they are written in:
`/delivery:orchestrate 412 413 --small ; 500 501` hints only the first batch.

**It never merges.** Merging is your decision, and an automated merge on a branch nobody
looked at is unreviewable after the fact.

**Worked example — a bare issue number:**

```
/delivery:orchestrate 412
```

The argument is parsed as an issue reference. The implementer is told to open a PR with
`Closes #412`.

**Worked example — a description with no issue yet:**

```
/delivery:orchestrate make the audit filter honour a date range
```

The argument is *not* a number, so it is treated as a description and the implementer is
instructed to **file the issue first**, then open a PR that closes it — work without an issue
leaves no record of why it was done. (This branch exists because naively interpolating
`issue #${args}` produces `issue #make the audit filter…`, which reads like a real reference
and is not one.)

**Worked example — related issues, then two lanes at once:**

```
/delivery:orchestrate 412 413 415
/delivery:orchestrate 412 413 ; 500 501
```

The first is one implementer working #412, #413 and #415 in turn, three PRs and three
reviews. The second runs two such lanes concurrently, each in its own worktrees. A
description is never split into batches, even if it contains a `;`.

**Worked example — the `#` prefix:**

```
/delivery:orchestrate #412
```

Identical to `412`. The `#` is stripped.

**Worked example — a pull request that already exists:**

```
/delivery:orchestrate --pr 88
/delivery:orchestrate --pr 88 89 ; 90
```

With `--pr` the numbers are pull requests, not issues, and there is no implement phase: each PR
gets the full review on the session model, then a fix and a re-review if the review blocks. Use
it for a PR an earlier run left blocking once you have cleared what was yours, for a PR a person
opened, or to re-run a review that never returned. It cannot be combined with `--epic`, and it
takes numbers only.

**Worked example — a whole epic:**

```
/delivery:orchestrate --epic 47
```

One `delivery:triage` dispatch on Haiku lists the epic's sub-issues (GitHub sub-issues, or the
`- [ ] #N` task list in its body) and reports each one's state, `Story Points` line, labels,
open PR and stated blockers. The script then builds the batches: issues linked by "Blocked by"
share a batch, in dependency order, so a later one can stack on an earlier one's branch;
unrelated groups run concurrently, folded into at most four batches. Closed issues and issues
that already have an open PR are left out and named in the log (`--pr` reviews those). Each
batch is sized from the points triage read. `/delivery:plan-epic` now returns this command as
its `next` field.

**Opt-in phases.** `--triage`, `--per-issue` and `--e2e` are unmeasured; the `--security` pass was measured:

| Flag | What it adds | Why it is not the default |
|---|---|---|
| `--triage` | The same Haiku dispatch for the issues you named: a batch whose every issue is ≤ 2 points is implemented on the small tier without `--points`; closed issues are left out; an open PR and an owner-only criterion are reported | An earlier sizing agent cost more than it saved. On 1,589 real PRs 56% had no points line and 97% of implementers ran on the session model, so it may pay now; a replay has to show it |
| `--per-issue` | One implementer per issue of a batch, in turn, each told the branches of the earlier ones | A real implementer's context reaches a median 385k tokens by the end of one issue and every later turn re-reads it, so a shared context looks dearer than a fresh start. That is an inference from single-issue runs, not a comparison |
| `--e2e` | `delivery:e2e-test` writes Playwright specs for each PR whose issue carries a UI label, before its review | It needs a Playwright setup in the project and adds an agent per UI PR |
| `--security auto` | The same pass, only for a PR with a security surface (below); a skipped PR costs only the haiku gate read (`outputTokens.gate`) and has no `outputTokens.security` | The pass costs what `on` costs wherever it runs; its keyword and path lists are unmeasured on real PRs, a starting set |
| `--security on` | `delivery:security-review` attacks each PR's diff before its review, on the session model (or the `--security-model`) at `high` effort, and its findings join the review's in the fix loop. It reads the diff with `gh` and writes nothing; to read a file at the PR head it runs `git fetch origin pull/<n>/head`, which updates only your clone's `FETCH_HEAD` and objects. `--security off` is the same as no flag, and a second `--security` with a different mode stops the run | Measured on seeded cases ([Security pass](benchmarks.md#security-pass)): on Sonnet and the session model the pass tied with the full code review (100% recall, no false blocks) at roughly double the review cost, so it stays opt-in and off by default |

**How `--security auto` decides (opt-in).** The attack pass runs only for a PR with a security surface. The workflow decides it from facts
read by a gate of its own, never by the implementer whose diff the pass attacks: one
`delivery:triage` dispatch per PR on Haiku at `low` effort (phase *Security gate*, label
`gate:<issue>`) runs fixed commands only. They give the PR's changed
paths (`gh api repos/{owner}/{repo}/pulls/<pr>/files --paginate`, so no list is cut at 100), its
`changedFiles` and labels (`gh pr view --json changedFiles,labels`), and the security keywords on
its added and removed lines (one `gh pr diff | grep` pipeline; removing a permission check counts).
The gate reads the PR's labels and, for an issue, the issue's labels (`gh issue view <issue> --json
labels`) itself: a label on either runs the pass. The implementer's report of the issue's labels
joins them, which can only add a run, never skip one. The gate runs on Haiku and reads file names
the PR's author chose (with `--pr`, possibly a fork's); its mitigations are fixed commands, a
prompt that calls them data, not instructions, and a route that runs the pass when the gate
returns nothing or malformed facts.
In order: a label containing `secur`, `auth`, `privacy`, `payment` or `billing` runs it; facts that
could not be read run it, a gate that returned nothing or malformed facts, a diff `gh` could not
return, an empty list of changed files and fewer paths than `changedFiles` (or no count) included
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
attack prompt lists the matched paths first. `--pr` gets the same gate and routes on its facts:
with `auto`, `--pr` adds one small triage dispatch per run: one `delivery:triage` read on
Haiku at `low` effort (phase *Triage*, label `triage:prs`) gives every PR's facts at once, in
place of a gate per PR. A PR it leaves out, or a read that returns nothing, is unknown, so its
pass runs. Its tokens are the run's `triage.outputTokens`. With
`off` or `on` no gate is dispatched, and in every mode the implementer's prompt and schema are the
ones with no flag.

**The security re-check.** A fix for a vulnerability is often incomplete, and a fix can add a
surface of its own, while the confirming re-review runs on the small tier at `medium` effort. So
with `--security on` or `auto`, after a fix, the fix's own diff, `git diff <base>..HEAD`, gets one
more attack by `delivery:security-review` (phase *Security re-check*, label `recheck:<issue>`, the
session model, or the one `--security-model` names, at `high` effort) when either trigger holds: a blocking security finding was sent to
the fix, or the fix's own diff shows a security surface. The second is decided by the same
classification as `--security auto`, on facts read by a haiku gate of its own on the fix's diff
(phase *Security gate*, label `fixgate:<issue>`), never from the fix agent, whose prompt and
`FIX_SCHEMA` are the ones with no flag; unknown means run. The gate's commands stop at the first
failure, so a failed fetch never reads a stale `FETCH_HEAD`; it prints the `diff-unread` marker instead,
which makes the surface unknown, and a fix whose own diff changed no
files (0 of 0, no keyword) gets no re-check. The base is the commit the review read
(`reviewedSha`), else the one the first security pass read (`headSha`); with neither, no re-check
runs, the reason is logged and recorded, and the re-review verifies the security findings itself,
as it does every finding. The re-check is given each security finding the fix was sent, with its
exploit, re-tries each by reading, and returns `closed[]` (a finding with no verdict, or any
"not closed" verdict, stays open, and the evidence kept is the open verdict's), plus any new vulnerability the fix's diff introduced. New
blocking findings go to the challenge under the same rules (label `rechallenge:<issue>`); an
original reported open is not challenged again. When the re-check returned, the re-review is told
to publish its results under `### Security pass` and not to re-verify the security findings it
covered; when it did not, the re-review prompt is the usual one. `stillBlocking` is `true` if the
re-review blocks, a blocking finding sent to the fix is still open, or a new blocking one survived.
There is no third cycle: one Fix and one Re-review per PR, whatever the re-check returns. The
result records `security.recheck: { ran, why, base, completed, coverage, closed, findings, challenge }`,
`outputTokens.securityRecheck`, `recheckGate` and `recheckChallenge`, their `models` and `effort`,
and `findingCounts.securityRecheck`. The re-check is unmeasured.

**Which model does it: `--security-model`.** Without the flag the security review and the re-check
run on the session model and the challenge on Sonnet. `--security-model sonnet|opus|haiku|fable|inherit`
puts all three on one model ([customising](customising.md#the-security-steps-model---security-model)).

**Who publishes the security findings.** The security agents write nothing to GitHub, so the
code review publishes the security findings. Its prompt lists each one as severity, location,
summary and status (`blocking`, `non-blocking`, or `refuted: <evidence>`), never the exploit, and
tells the reviewer to publish them under a `### Security pass` heading, attributed to the security
pass, without re-verifying them and without returning them in its own findings: the workflow
merges them itself, and a review finding at the location of a security finding that is counted
(not refuted, not below the confidence floor) is counted once, as the security pass's, unless it
is more severe, or blocks where the security finding does not, or blocks and only an owner or time
can clear it: then the review's own finding stays too. The review narrows its Step 4 only when both
of these hold: the security pass returned, and it reported `coverage: diff`. The narrowing replaces
the OWASP category sweep with "report a security problem you notice in the other steps", while the
protected and ignored path checks still apply.
If the pass did not return, or its coverage was `partial`, the prompt says so and Step 4 runs in
full. With no pass routed the review prompt is exactly the one without `--security`. A light
review keeps its sentence that escalates to the full procedure. With `--batch-review` each PR's
section sits under its own number and is narrowed on its own. The eval found no saving: the
narrowed review cost slightly more than the full one, and lost no recall.

**The security challenge.** When the attack pass returns at least one blocking finding,
`delivery:security-challenge` tries to disprove each one (phase *Security challenge*, label
`challenge:<issue>`, one dispatch per PR, on Sonnet, or the model `--security-model` names, at `high` effort whatever `--small-model` says;
a security re-check's new blocking findings get one more, `rechallenge:<issue>`).
It is given each blocking finding's location, severity, category and summary only, never the
exploit or the attacker's confidence, so its verdict is its own, and it reads files at the commit
the attack pass read (`headSha`), not at a head that may have moved since. A finding is
**refuted** only when its verdict is `refuted` and the evidence cites a `file:line` other than the
finding's own location. A `file:line` is a path with a slash, a file name with an extension or a
capitalised name ending in `file` (`Dockerfile`), then a colon and a line number or range, as in
`src/a.js:10`, starting a word, so the host of a URL (`http://api.internal:443`) or an address and
port (`127.0.0.1:8080`) is not one. A bare host and port shaped like a file name
(`api.internal:443`) still reads as one, and any other bare name with no extension (`LICENSE:3`)
does not. The own location is matched by path suffix and overlapping lines: for a finding at
`src/a.js:10-20`, neither `a.js:10` nor `src/a.js:15` refutes it. A location that lists lines or
files, is in backticks, or writes the line as `L10` is read the same way. If it has no line that can
be read, or has words after the line that may widen it (`src/a.js:10 onwards`), the whole file is the own location, so only a citation of another file refutes the finding:
a guard in the same file then cannot, which errs towards blocking. A refuted finding becomes
`blocking: false`, `refuted: true`, with the evidence as `refutation`; it is never sent to the fix, whatever its
severity, and it stays in `security.findings`, so it is still visible. `stands`, `unsure`, a
missing or out-of-range index, a malformed verdict, or a challenge that returns nothing leave the
finding blocking: the challenge fails safe. Non-blocking findings are never sent, and with no
blocking finding the challenge does not run and costs nothing. The result records
`security.challenge: { ran, completed, challenged, refuted }`, `outputTokens.challenge`,
`models.challenge` and `effort.challenge`. The challenge's value is unmeasured: in the eval it had
no false block to remove, and it refuted no real finding.

To compare one of them on your own repository, run a ref twice with
`bench-run.mjs --orchestrate-args "--per-issue"` (see [benchmarks](benchmarks.md)).

**Who can clear a blocker, and what the fix agent is shown.** Every blocking finding carries
`resolvableBy`: `author` (the default), `owner` (only a person can: an approval, a check on a
real device) or `wait` (only time can: CI still running, an outage). The fix phase starts only
if at least one blocker is the author's. A PR blocked solely on you or on a wait gets no fix and
no re-review; it is listed in the result's `awaitingOwner`, and its PR entry's `awaiting` says
which. Over 630 real runs at least 128 of 557 fix cycles were started by such blockers alone,
and each paid for a fix and a re-review that could not change the outcome. When a fix does run,
it is given the blocking findings and the non-blocking ones at `medium` or above; `low` and
`nit` findings stay on the PR as inline comments and are counted in `withheldFromFix` (81% of
8,615 real findings were `low` or `nit`). The re-reviewer still sees all of them.

**A large fix is reviewed as new code.** The fix reports the size of its own commits. Over the
light-review limit (5 files or 150 lines) the re-review runs on the session model at `high`
effort and reads the fix's diff with the security, correctness and test steps, instead of
confirming the listed findings on the small tier. When the first review reported the commit it
read (`reviewedSha`), the re-reviewer is given `git diff <sha>..HEAD`, which is exactly the fix.

**Why the fix decision is structured output and not a regex.** Reviewers phrase blockers
several ways — "must fix before merge", "blocking", "I would not ship this". A regex that
missed one would silently skip the fix phase, which is precisely the class of failure this
workflow exists to prevent. So the review agent is given a JSON schema and must commit to a
`blocking` boolean, and a per-finding `blocking` flag, at the tool-call layer. The fix runs
if *either* says blocking. A review that never returns stops the run as unreviewed rather
than being treated as clean.

---

### `/delivery:land` — reviewed PRs to merged

```
/delivery:land 88 91 92
/delivery:land 88 91 92 --merge
/delivery:land 88 --merge --method squash
```

The numbers are pull requests, landed in the order given. Without `--merge` nothing is merged:
each PR is brought up to date with its base, conflicts are resolved, the gates and CI are re-run,
and the result's `ready` list says which you can merge. With `--merge`, each ready PR is merged
before the next is prepared, so a later branch is updated against what has just landed.

| Phase | Agent | Runs when | Model and effort |
|---|---|---|---|
| Prepare | `delivery:land` | Always, once per PR | Session model, `high` |
| Review | `delivery:code-review` | A conflict resolution changed at least one line, or its size was not reported | Session model, `high` |
| Merge | `delivery:land` | `--merge`, and the PR is ready | Sonnet, `medium` |

A PR is **blocked**, and never merged, when: it is closed or a draft; it has no delivery review
(run `/delivery:orchestrate --pr <n>` first); its last `Recommendation:` says `do not merge`; its
CI is failing or still pending; it is stacked on another open PR; the agent could not resolve a
conflict without guessing; the review of a resolution blocked or did not return; or the head
commit was not reported, so the merge could not be pinned. The script checks the review, CI and
commit conditions itself. One blocked PR does not stop an independent one after it.

The merge is `gh pr merge <n> --<method> --match-head-commit <sha>`: if anything was pushed after
the checks, GitHub refuses it. `--method` is `squash`, `merge` or `rebase`; without it the agent
uses the method the project states, else the first the repository allows. Open PRs stacked on a
merged branch are retargeted to the default branch, and no branch is deleted.

**Worked example — a stack.** #91 is stacked on #88:

```
/delivery:land 88 91 --merge
```

#88 is prepared and merged. #91's base was #88's branch, so it is retargeted to the default
branch; its own Prepare then merges the default branch in, resolves what the squash of #88
disturbed, and, if that resolution changed code, has it reviewed before #91 merges.

---

### `/delivery:plan-epic` — a topic to filed issues

```
/delivery:plan-epic <topic>
/delivery:plan-epic <path to a directory of documents>
/delivery:plan-epic <URL>
/delivery:plan-epic                          (uses what you described in conversation)
```

**Phases:** Research → Plan

| Phase | Agent | Notes |
|---|---|---|
| Research | `delivery:research` | Local files, web, library docs, **and this repository** — including the open backlog, so the plan does not duplicate filed work |
| Plan | `delivery:code-planner` | Runs `gh label list` first so it does not invent parallel labels, then files the epic and sub-issues with Mermaid diagrams, acceptance criteria, story points, phase order |

Both stages inherit the session's model and effort. The result's `outputTokens`
(`{ research, plan }`) holds the output tokens of each, as `budget.spent()` deltas, or
`null` when the runtime provides no `budget`.

**It writes no code and opens no pull request.** It ends at filed issues. To take one
forward: `/delivery:orchestrate <that issue number>`, or several related sub-issues as one
batch: `/delivery:orchestrate <n> <n> <n>`.

**Worked examples:**

```
/delivery:plan-epic add SSO with SAML and SCIM provisioning
/delivery:plan-epic ~/Documents/product-requirements/q3-retention
/delivery:plan-epic https://example.com/rfc/audit-retention
```

The name is `plan-epic` rather than `plan` deliberately: Claude Code has a plan mode of its
own, and a slash command that collides with a built-in fails by doing nothing — the exact
failure class this plugin is built to remove.

---

## Agents

You cannot type an agent's name. You get one of three routes.

### Route 1 — a workflow dispatches it (deterministic)

The workflows pin the agent explicitly:

```js
await agent(prompt, { agentType: 'delivery:code-issue', phase: 'Implement' })
```

This is the only route with a guarantee attached. Prefer it.

### Route 2 — the main model chooses it (probabilistic)

Say what you want and let the model match your request against each agent's `description`:

> "Review PR 88 against the requirements in issue 412."
>
> "Walk through the settings page in a browser and tell me what's broken."

This works, and it is the normal way to use a single agent for a one-off. But it is a
*request*: the model may do the work itself instead, and nothing will tell you it did. If the
outcome matters, check which agent ran.

### Route 3 — one agent dispatches another (declared in `tools:`)

An agent can only dispatch agents named in its own `tools:` field, namespaced:

```yaml
tools: Read, Bash, Agent(delivery:code-issue, delivery:code-review)
```

`delivery:orchestrator` (which points you at `/delivery:orchestrate` first) is the plugin's
example of this — it can dispatch `delivery:code-issue` and `delivery:code-review`.

### The roster

| Agent | Use it when | Notable properties |
|---|---|---|
| `delivery:orchestrator` | Someone says "work on issue N" without naming agents | Points at `/delivery:orchestrate`; runs the same four phases only if the command cannot be used. `disallowedTools: Write, Edit` |
| `delivery:code-issue` | One issue, end to end | Writes code. Can dispatch `delivery:e2e-test` |
| `delivery:code-review` | Before merging anything | No write tools, on purpose. Publishes a `Recommendation:`, never an APPROVE |
| `delivery:code-planner` | A feature with no issue yet | Files epics and sub-issues; writes no product code |
| `delivery:research` | Docs, URLs, or an unfamiliar standard govern the work | Read-only. Its output feeds planning |
| `delivery:e2e-test` | There is user-visible behaviour to lock down | Playwright specs; MCP optional, CLI fallback |
| `delivery:ui-vision` | "Walk through the UI", "reproduce this visually" | **Requires the Playwright MCP server.** Writes no tests |
| `delivery:land` | Never directly: `/delivery:land` dispatches it, one PR at a time | Writes only what a merge from the base requires. Never force-pushes, bypasses a check, or deletes a branch; merges only in Merge mode |
| `delivery:triage` | Never directly: `/delivery:orchestrate --triage`, `--epic` or `--security auto` dispatches it | Holds `Bash` only. Reports issue facts, and a PR's security gate facts, as written; estimates and changes nothing. Runs on Haiku at low effort |
| `delivery:security-review` | Never directly: `/delivery:orchestrate --security on` or `auto` dispatches it | Read-only: `disallowedTools: Write, Edit`; never runs the project's code, tests or installers, never publishes. Reports only what the diff introduces, each finding with an exploit |
| `delivery:security-challenge` | Never directly: `/delivery:orchestrate` dispatches it when the attack pass returns a blocking finding | Read-only, with the same rules. Gets each finding's location, severity, category and summary, never the reasoning; refutes only on a cited `file:line` |

Two design decisions worth understanding:

- **`code-review` and `ui-vision` have no write tools.** For a reviewer, editing the code
  under review is the near-at-hand move when a test fails; taking `Write` and `Edit` out of
  the schema is stronger than instructing it not to. For a QA agent, the equivalent
  temptation is patching the app to make the walkthrough pass.
- **Neither is a sandbox.** Both still hold `Bash`. The guarantee is about the *easy* path,
  not about containment.

---

## Skills

Skills are procedures. Type one to run its procedure in the current session, or let an agent
that has `Skill` in its `tools:` invoke it.

| Skill | What it does |
|---|---|
| `/delivery:code-issue` | The full implement-an-issue procedure: plan, branch, TDD loop, security scan, CI, PR |
| `/delivery:code-review` | The full review procedure: requirements, design, OWASP, quality, performance, tests, docs, publish |
| `/delivery:cost-report` | Per-run, per-phase cost table from saved workflow results; read-only. See [reading the cost of a run](#reading-the-cost-of-a-run) |
| `/delivery:doctor` | Is this repository ready: instruction-file size, `.claude/delivery.md`, permission allow rules, shadowed agents, CI on pull requests and its duration, story-point coverage; read-only |
| `/delivery:e2e-test` | Map acceptance criteria to Playwright specs, Page Object Model, accessible locators |
| `/delivery:epic-planner` | Epic and sub-issue structure, Mermaid diagrams, story points, phase ordering |
| `/delivery:handoff` | Write `.claude/handoff.md` so work continues in a fresh session; `resume` reads it back. See [long sessions](long-sessions.md) |
| `/delivery:repo-scaffold` | New repository from nothing: stack selection, scaffolding, CI, and the `CLAUDE.md` this pipeline reads |
| `/delivery:research-gather` | Collect and convert research material from local files, the web and library docs |
| `/delivery:resolve-pr-comments` | Fetch unresolved review threads, triage, fix, reply, and resolve them via the GraphQL API |
| `/delivery:retro` | What the reviews found across saved runs, and what that suggests changing in the project; read-only. See [what the reviews keep finding](#what-the-reviews-keep-finding) |
| `/delivery:ui-vision` | Structured browser walkthrough with screenshots, console capture and bug filing |

**Worked examples:**

```
/delivery:doctor
/delivery:handoff
/delivery:handoff resume
/delivery:retro --discover --last 50
/delivery:code-review 88
/delivery:resolve-pr-comments 88
/delivery:repo-scaffold my-new-service
/delivery:e2e-test 412
```

### What the reviews keep finding

`/delivery:retro` reads the same saved results as `/delivery:cost-report` and answers a different
question: not what a run spent, but what the reviews found and whether the pipeline's routes
fired. It runs `scripts/findings-report.mjs`, which prints:

- **routing**: how many batches were implemented on the small tier, how many reviews were light,
  and how many PRs had no `Story Points` line;
- **review and fix**: fix cycles, how many were still blocking after the re-review, how many PRs
  were blocked only on their owner or a wait, fixes whose gates failed or that were not pushed,
  findings changed and declined, withheld and suppressed;
- **blocking findings by class** (tests, requirements, security, CI, docs, scope, owner-or-wait)
  and by the top-level directory they point at;
- **security pass**, only for runs with `--security on` or `auto`: PRs gated in and out with the
  reasons counted (a file count in a reason is shown as `<n>`), surfaces by category, blocking
  security findings raised, refuted by the challenge and surviving, blocking findings still open at
  the re-check, `auto` passes that found nothing, and passes that did not return (not counted as
  finding nothing);
- **what this suggests**: lines that fire on fixed thresholds, each stating its own evidence. With
  the security block, one fires when most `auto` passes found nothing (the gate is wider than the
  project needs) and one when most blocking security findings were refuted;
- **the project notes the reviews suggested**, deduplicated, with how often each recurred.

It prints counts and those notes, never a finding's text. The classes are keyword counts, a
proxy for where to look. Ask it what to add to `.claude/delivery.md` and it drafts the lines in
its reply; it writes nothing.

`/delivery:doctor` is the check to run first in a repository: it reports what will make runs
slow, expensive or unverifiable before any agent is dispatched.

### Reading the cost of a run

`/delivery:cost-report` turns saved workflow results into a per-run, per-phase table of the
fields described in [What the result measures](#what-the-result-measures): output tokens,
effort, model and finding counts, then totals and a per-phase trend across runs.

It reads only the paths you give it, unless you pass `--discover` (below). When a
`/delivery:orchestrate` or `/delivery:plan-epic` run finishes, Claude Code writes the run's
task output to a `<task-id>.output` file; the path is printed in the workflow's completion
notice. You can point the report straight at that file:
it is a wrapper whose `result` holds the result object (or a JSON string of it), and the report
reads the result inside. Alternatively, copy the result object into a file of its own. Either
way, pass the files or their directory:

```
/delivery:cost-report <path from the completion notice>/tasks/<task-id>.output
/delivery:cost-report runs/2026-10-22-orchestrate-14.json
/delivery:cost-report runs/
/delivery:cost-report runs/ --include-concurrent
/delivery:cost-report --discover --last 5
```

A directory contributes every `*.json` and `*.output` directly inside it, sorted by file name.
Runs are reported, and the trend read, in start-time order when every run records a
`startTime` or `timestamp`; otherwise in the order given, and the trend header says which.
A wrapped run is named by the wrapper's own `runId`, `run_id`, `taskId` or `task_id` when it
has one made only of letters, digits, `_`, `.`, `:` and `-`, and no other input shares it.
Any other run is named by its path relative to the deepest directory holding every input, so
`a/result.json` and `b/result.json` stay two runs. In a directory, a file that is not JSON or
not a delivery result (including a wrapper whose `workflowName` is another workflow) is
counted on one `skipped` line; `--verbose` lists them. A file you name that is not a result
is reported as `unrecognised` on its own line. With no arguments the skill prints how to save
a result and stops; it does not search for results.

`--discover` is the one search, and it runs only when you pass it. It reports the runs Claude
Code saved for the current directory's project, oldest first:
`<config>/projects/<project>/<session>/workflows/wf_<run-id>.json`, where `<config>` is
`$CLAUDE_CONFIG_DIR` or `~/.claude` and `<project>` is the directory's path with every
character other than a letter or digit replaced by `-`. Only files with that name pattern are
opened; session transcripts beside them are not. Runs of other workflows and unparseable files
are counted on the `skipped` line. A run with no start time is placed first (the oldest end),
and the trend header says so, so `--last N` always keeps the newest N timed runs. `--since DATE`
keeps those started on or after DATE, and counts a run it dropped for having no start time on
the `skipped` line (`without a start time`). When nothing is found it prints
`no runs found under <dir>` rather than an empty table; when runs were found but `--since`
excluded them all, it prints `no runs match --since <date> (N found under <dir>)`. That layout is undocumented (checked on Claude Code 2.1.308) and may change
between versions.

With `--security on` or `auto`, each PR also gets a row for each security step that ran, in
pipeline order: `Security gate`, `Security review`, `Security challenge` before its `Review`, and
`Security re-check gate`, `Security re-check`, `Security re-check challenge` after its `Fix`. A PR
the gate skipped has no `Security review` row. A pass that was routed and returned nothing prints
`SECURITY REVIEW DID NOT RETURN` (or `SECURITY RE-CHECK DID NOT RETURN`) with findings `n/a`, never
zeros. The rows count in the run's total and in the per-phase trend, and the totals add
`findings security` and `findings recheck` lines that leave out a pass that did not return. A
result saved before these fields existed reports exactly as it did.

A run that dispatched `delivery:triage` once for the whole run (`--triage`, `--epic`, or `--pr`
with `--security auto`) gets a `Triage` row first, with batch `-`, from the result's
`triage.outputTokens`; it counts in the run's total. A batch that recorded no implement effort
reason (a result saved before it was) prints no `effort:` note on its Implement row.

The skill runs `scripts/cost-report.mjs`,
which does every sum, and shows only the metrics: never a result's `research`, `plan`,
`review` or `implemented` text.

Two caveats travel with every report:

- **Concurrent runs overlap.** `budget.spent()` counts the whole turn, so when batches run
  concurrently a phase's delta also includes what the other batches spent. Such a run is
  marked `CONCURRENT` and left out of the trend unless you pass `--include-concurrent`.
  Compare token figures across single-batch runs.
- **Severity counts are a proxy.** A fall in findings after a routing or effort change does
  not show whether findings were lost; read the reviews themselves before concluding that a
  cheaper review is as good.

`not measured` means the runtime gave no `budget` for that phase, which is not zero; `n/a`
means the workflow never records that field for that phase.

### Two skills with no agent of their own

`repo-scaffold` and `resolve-pr-comments` are procedures rather than roles:

- **`repo-scaffold`** is run by `delivery:code-planner`, or typed directly. Use it on an
  empty repository — it selects a stack, scaffolds it, sets up CI, and emits a root
  `CLAUDE.md` stating the project's real commands. That last part matters: everything else
  in this plugin reads that file, so scaffolding a repo with it means the pipeline works in
  that repo from day one.
- **`resolve-pr-comments`** is the natural follow-on to a review. It reads unresolved
  threads, triages each into valid / needs-clarification / already-resolved / disagree,
  fixes the valid ones, replies, and resolves the threads. A comment it declines gets a
  stated reason rather than silence.

---

## A typical end-to-end session

```bash
cd ~/work/my-project
claude
```

```
> /delivery:plan-epic add audit-log retention with a configurable window

  ... Research → Plan ...
  Filed epic #530 with sub-issues #531, #532, #533.

> /delivery:orchestrate 531

  ... Implement → Review ...
  PR #540 opened. Review found 1 blocking finding.
  ... Fix → Re-review ...
  Re-review: no blocking findings remain. Nothing was merged.

> /delivery:resolve-pr-comments 540

  ... 3 threads triaged, 2 fixed and resolved, 1 replied and left open ...
```

Then you look at PR #540 and decide whether to merge it. The pipeline deliberately stops
one step short of that.
