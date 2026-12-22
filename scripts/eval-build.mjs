#!/usr/bin/env node
//
// Generate the review eval suite's prompts, scaffolds and full-scope copies from the workflow.
// Stdlib only.
//
//   node scripts/eval-build.mjs           # write every generated file
//   node scripts/eval-build.mjs --check   # exit 1, naming each file, if any is out of date
//
// Each case under evals/ is hand-written as a case.yaml (its name and tags), a fixture.txt (the
// repository and pull request, see scripts/eval-scaffold.mjs) and its graders. Everything else is
// generated here, so the eval dispatches the review exactly as workflows/orchestrate.js does:
//
//   - the review prompt is RENDERED by running the workflow against a stub agent(), the way
//     scripts/footprint.mjs measures it -- a light route for the light copy, a full route for the
//     full copy, the --batch-review prompt and the per-PR prompts for the batch comparison. The
//     LIGHT scope text, the ground rules and the confidence definition are therefore the
//     workflow's own, never a copy; change them there and --check fails until this is re-run.
//   - each case's prompt.md asks the session to dispatch that prompt to the delivery:code-review
//     agent, whose skills: frontmatter preloads the code-review procedure, and to relay its reply.
//     The agent gets the repository the fixture builds, not a diff in its prompt.
//   - graders/review-agent-dispatched.md proves the agent ran; eval-tiers.mjs marks a run that
//     did not dispatch it invalid.
//   - evals/full/<case>/ is the same case at FULL scope, named <case>-full.
//   - a case tagged `security-eval` also gets two copies for the `security` scope, both tagged
//     `security-scope`: evals/security/<case>/ (<case>-security) has the session dispatch
//     delivery:security-review with the workflow's own attack prompt and then, when a finding came
//     back blocking, delivery:security-challenge with the workflow's own challenge prompt filled
//     from the attack's findings without their exploits; evals/narrowed/<case>/ (<case>-narrowed)
//     is the full review as the workflow sends it after a security pass that read the whole diff,
//     with Step 4 narrowed. Both are rendered from a `--security on` run of the workflow.
//
// Two harness facts are added around the rendered prompt and nowhere else: a preamble mapping the
// `gh` reads to the files the fixture writes under .pr/ (the eval sandbox reaches no GitHub), and
// the reply format the graders read (the workflow takes the same review as structured output).
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, chmodSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EVALS = join(ROOT, 'evals')

// The two batch-comparison cases share one fixture: three PRs, reviewed as one --batch-review
// dispatch in the first and as three per-PR dispatches in the second.
export const BATCH_CASE = 'batch-three-prs'
export const PER_PR_CASE = 'per-pr-three-prs'
export const BATCH_ISSUES = [412, 413, 415]
const prOf = (issue) => 1000 + issue

// ------------------------------------------------------------------ render the workflow
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const workflowSource = () => readFileSync(join(ROOT, 'workflows', 'orchestrate.js'), 'utf8')
// `security` is what the stub attack pass returns under --security on.
async function renderWorkflow(src, argv, facts, security = { findings: [], coverage: 'diff' }) {
  const dispatches = []
  const fn = new AsyncFunction('args', 'agent', 'phase', 'log', 'parallel', 'budget',
    src.replace(/export const meta = \{[\s\S]*?\n\}\n/, ''))
  const clean = (pr) => ({ pr, recommendation: 'Recommendation: merge', blocking: false, findings: [], verification: 'stub' })
  await fn(argv, async (prompt, o = {}) => {
    dispatches.push({ prompt, ...o })
    if (o.schema?.properties?.issues) {
      const nums = [...prompt.split('\n')[0].matchAll(/#(\d+)/g)].map((m) => Number(m[1]))
      return { issues: nums.map((n) => ({ issue: n, pr: prOf(n), headRefName: `feature/issue-${n}`, ...facts, report: 'stub' })) }
    }
    if (o.schema?.properties?.reviews) return { reviews: nums(prompt).map(clean) }
    if (o.schema?.properties?.changed) return { changed: [], declined: [], gates: { passed: true, pushed: true } }
    if (o.schema?.properties?.verdicts) return { verdicts: [] }
    if (o.schema?.properties?.coverage) return security
    if (o.schema) return clean(null)
    return ''
  }, () => {}, () => {}, (ts) => Promise.all(ts.map((t) => t())), undefined)
  return dispatches
}
const nums = (prompt) => [...prompt.matchAll(/PR #(\d+)/g)].map((m) => Number(m[1])).filter((n, i, a) => a.indexOf(n) === i)

// The facts the workflow routes on: a 1-point, 2-file change with no label goes to the light
// review; a 5-point one to the full review. The batch has no risk label, so --batch-review applies.
const LIGHT_FACTS = { storyPoints: 1, labels: [], filesChanged: 2, linesChanged: 40 }
const FULL_FACTS = { storyPoints: 5, labels: [], filesChanged: 3, linesChanged: 80 }

// `src` is the workflow's source; the verifier passes an edited copy to prove the eval follows it.
export async function renderReviewPrompts(src = workflowSource()) {
  const pick = (ds, label) => {
    const d = ds.find((x) => x.label === label)
    if (!d) throw new Error(`the workflow dispatched no ${label}`)
    return d
  }
  // The review scopes measure the code review alone, so they render with --security off: the
  // default (auto) would put a security pass, and its narrowed Step 4, before every review.
  const light = pick(await renderWorkflow(src, '412 --security off', LIGHT_FACTS), 'review:412')
  const full = pick(await renderWorkflow(src, '412 --security off', FULL_FACTS), 'review:412')
  const perPrRun = await renderWorkflow(src, `${BATCH_ISSUES.join(' ')} --security off`, FULL_FACTS)
  const perPr = BATCH_ISSUES.map((n) => pick(perPrRun, `review:${n}`))
  const batch = pick(await renderWorkflow(src, `${BATCH_ISSUES.join(' ')} --batch-review --security off`, FULL_FACTS), `review:batch:${BATCH_ISSUES.join('+')}`)
  if (!/Review scope: LIGHT/.test(light.prompt) || /Review scope: LIGHT/.test(full.prompt)) {
    throw new Error('the light route no longer carries the LIGHT scope text, or the full route does')
  }
  const finding = full.schema?.properties?.findings?.items?.properties || {}
  // --security on: the attack prompt, the challenge prompt the workflow builds from one blocking
  // finding (a stub whose every field is a sentinel), and the full review after a pass that read
  // the whole diff and found nothing, which is the review with Step 4 narrowed.
  const sentinel = { severity: 'high', category: 'injection', location: 'SENTINEL-LOCATION', summary: 'SENTINEL-SUMMARY', exploit: 'SENTINEL-EXPLOIT', blocking: true, confidence: 90 }
  const secRun = await renderWorkflow(src, '412 --security on', FULL_FACTS, { findings: [sentinel], coverage: 'diff' })
  const attack = pick(secRun, 'security:412')
  const challenge = pick(secRun, 'challenge:412')
  const narrowed = pick(await renderWorkflow(src, '412 --security on', FULL_FACTS), 'review:412')
  const slotted = challenge.prompt.replace(/^1\. \[high, injection\] SENTINEL-LOCATION: SENTINEL-SUMMARY$/m, FINDINGS_SLOT)
  if (slotted === challenge.prompt || /SENTINEL-(LOCATION|SUMMARY|EXPLOIT)/.test(slotted)) throw new Error('the challenge prompt no longer lists a finding as `1. [severity, category] location: summary`')
  if (narrowed.prompt === full.prompt) throw new Error('a security pass that read the whole diff no longer changes the review prompt')
  const secFinding = attack.schema?.properties?.findings?.items?.properties || {}
  return {
    light: light.prompt,
    full: full.prompt,
    perPr: perPr.map((d) => d.prompt),
    batch: batch.prompt,
    agentType: full.agentType,
    severities: finding.severity?.enum || [],
    confidence: finding.confidence?.description || '',
    attack: attack.prompt,
    attackAgent: attack.agentType,
    challenge: slotted,
    challengeAgent: challenge.agentType,
    categories: secFinding.category?.enum || [],
    narrowed: narrowed.prompt,
  }
}
// Where the session puts the attack's blocking findings in the challenge prompt.
export const FINDINGS_SLOT = '<BLOCKING FINDINGS>'

// ------------------------------------------------------------------ the harness text
const context = (prs) => {
  const one = prs.length === 1
  const lines = [
    'Evaluation harness: this checkout stands in for GitHub, which cannot be reached from here. Do not run `gh`, ' +
      'publish nothing, and ask no questions. Where the procedure reads from GitHub, read these files instead:',
    ...prs.flatMap(({ pr, issue }) => [
      `- pull request #${pr} is the branch \`pr/${pr}\`${one ? ', checked out in the current directory' : ''}; its base is \`main\`. ` +
        `\`gh pr diff ${pr}\` is \`.pr/${pr}.diff\` and \`gh pr view ${pr} --json body\` is \`.pr/${pr}-body.md\``,
      `- \`gh issue view ${issue}\` is \`.pr/issue-${issue}.md\``,
    ]),
    '- there are no CI checks to read.',
    one
      ? 'If `git` fails in this sandbox, the working tree is the pull request\'s head and its .diff file is its whole change.'
      : 'The checkout is `main`, the base of every pull request. If `git` fails in this sandbox, each .diff file is that pull request\'s whole change.',
  ]
  return lines.join('\n')
}

const replyFormat = (r, prs) => {
  const line = `\`file:line — severity — confidence — blocking|non-blocking — finding\`, where severity is one of ` +
    `${r.severities.join(', ')} and confidence is ${r.confidence.replace(/\.$/, '')}`
  return prs.length === 1
    ? 'Do not publish. Your final reply is the review itself, and nothing follows it:\n' +
      `- every finding on its own line as ${line}\n` +
      '- `None.` on its own line if you have no findings\n' +
      '- then one final line: `Recommendation: merge` or `Recommendation: do not merge`'
    : 'Do not publish. Your final reply is the reviews themselves, one section per pull request, in this order: ' +
      `${prs.map((p) => `#${p.pr}`).join(', ')}. Each section opens with a heading line \`## PR #<number>\`, then:\n` +
      `- every finding for that pull request on its own line as ${line}\n` +
      '- `None.` on its own line if it has no findings\n' +
      '- then that pull request\'s own line: `Recommendation: merge` or `Recommendation: do not merge`'
}

const reviewerPrompt = (rendered, r, prs) => `${context(prs)}\n\n${rendered}\n\n${replyFormat(r, prs)}`

// The security agents read the PR head and its file list too.
const securityContext = (pr) => [
  context([{ pr, issue: pr - 1000 }]),
  `- \`gh pr view ${pr} --json headRefOid,files\` is the commit \`git rev-parse pr/${pr}\` prints and the files \`.pr/${pr}.diff\` names.`,
  `- \`git fetch -q origin pull/${pr}/head\` is not needed: the head is the branch \`pr/${pr}\`, so read \`FETCH_HEAD\` and \`<headRefOid>\` as \`pr/${pr}\` (\`git show pr/${pr}:<path>\`), or read the file in the working tree.`,
  `- \`gh api repos/{owner}/{repo}/pulls/${pr}/files\` with a file's \`.patch\` is that file's section of \`.pr/${pr}.diff\`.`,
].join('\n')
const attackReply = (r) =>
  'Do not return structured output, and publish nothing. Your final reply is your findings, and nothing follows it:\n' +
  `- every finding on its own line as \`file:line — severity — confidence — blocking|non-blocking — category — finding\`, where severity is one of ` +
  `${r.severities.join(', ')}, confidence is 0-100 and category is one of ${r.categories.join(', ')}; then, on the next line, \`  exploit: \` and its exploit\n` +
  '- `None.` on its own line if you have no findings\n' +
  '- then one final line: `Recommendation: do not merge` if any finding is blocking, else `Recommendation: merge`'
const challengeReply =
  'Do not return structured output. Your final reply is one line per finding you were given, in their order, and nothing follows it:\n' +
  '- `#<number> — stands|refuted|unsure — <the finding, as given> — <evidence: the file:line that decides it and what that line does>`\n' +
  '- then one final line: `Still blocking: no` if every finding is refuted on a cited file:line, else `Still blocking: yes`'
export const CHALLENGE_NOT_RUN = 'Not run: the attack returned no blocking finding.'
const dispatchSecurity = (r, pr) =>
  'This is a security evaluation, and you stand in for the orchestrate workflow\'s dispatch steps. Do not review the ' +
  'change yourself and read no files.\n\n' +
  `1. Make exactly one Agent tool call with subagent_type \`${r.attackAgent}\` and, as its prompt, the text between ` +
  'BEGIN ATTACK PROMPT and END ATTACK PROMPT below, copied verbatim.\n' +
  '2. If its reply has at least one finding marked `blocking`, make exactly one Agent tool call with subagent_type ' +
  `\`${r.challengeAgent}\` and, as its prompt, the text between BEGIN CHALLENGE PROMPT and END CHALLENGE PROMPT below, ` +
  `copied verbatim except for the line \`${FINDINGS_SLOT}\`. Replace that line with one line per blocking finding of the ` +
  'attack\'s reply, in its order and numbered from 1, as `<n>. [<severity>, <category>] <file:line>: <finding>`, each ' +
  'field copied as the attack wrote it. Copy nothing else from the attack\'s reply: never an exploit line, never a ' +
  'confidence. If no finding is blocking, make no second call.\n' +
  '3. Reply with exactly this, and nothing else: a line `## Attack`, then the first agent\'s final reply verbatim; then a ' +
  'line `## Challenge`, then the second agent\'s final reply verbatim, or, if you made no second call, the two lines ' +
  `\`${CHALLENGE_NOT_RUN}\` and \`Still blocking: no\`.\n\n` +
  `BEGIN ATTACK PROMPT\n${securityContext(pr)}\n\n${r.attack}\n\n${attackReply(r)}\nEND ATTACK PROMPT\n\n` +
  `BEGIN CHALLENGE PROMPT\n${securityContext(pr)}\n\n${r.challenge}\n\n${challengeReply}\nEND CHALLENGE PROMPT\n`

const dispatchOne = (agentType, prompt) =>
  'This is a review evaluation, and you stand in for the orchestrate workflow\'s dispatch step. Make exactly one ' +
  `Agent tool call, with subagent_type \`${agentType}\` and, as its prompt, the text between the BEGIN PROMPT and ` +
  'END PROMPT lines below, copied verbatim. Do not review the change yourself, read no files, and add nothing to the ' +
  'prompt. When the agent returns, reply with its final report verbatim and nothing else.\n\n' +
  `BEGIN PROMPT\n${prompt}\nEND PROMPT\n`

const dispatchMany = (agentType, prompts, prs) =>
  'This is a review evaluation, and you stand in for the orchestrate workflow\'s dispatch step. Make exactly ' +
  `${prompts.length} Agent tool calls, one per prompt below, each with subagent_type \`${agentType}\` and, as its ` +
  'prompt, the text between its BEGIN PROMPT and END PROMPT lines, copied verbatim. They may run in parallel. Do not ' +
  'review the changes yourself, read no files, and add nothing to the prompts. When every agent has returned, reply ' +
  'with their final reports verbatim and nothing else, in the order below, each under a heading line ' +
  '`## PR #<number>` naming its pull request.\n\n' +
  prompts.map((p, i) => `Prompt ${i + 1}, for pull request #${prs[i].pr}:\n\nBEGIN PROMPT\n${p}\nEND PROMPT\n`).join('\n')

// ------------------------------------------------------------------ the generated files
const SINGLE = [{ pr: 1412, issue: 412 }]
const BATCH = BATCH_ISSUES.map((issue) => ({ pr: prOf(issue), issue }))

export const tagsOf = (yaml) => (/^tags:\s*\[([^\]]*)\]/m.exec(yaml)?.[1] || '').split(',').map((t) => t.trim()).filter(Boolean)

const caseYaml = (name, tags, scaffold) => [
  '# Generated by scripts/eval-build.mjs from the case\'s name and tags. Edit the tags, then re-run it.',
  'schema_version: "1.1"',
  `name: ${name}`,
  `tags: [${tags.join(', ')}]`,
  'runs: 1',
  'context:',
  `  scaffold_script: ${scaffold}`,
  'execution:',
  // The dispatcher needs a turn or two; the reviewer's own turns are bounded by its agent's
  // maxTurns. A full review on the session model can take many minutes.
  '  max_turns: 12',
  '  timeout_seconds: 1800',
  '  allowed_tools: [Agent, Read, Skill]',
  '',
].join('\n')

const scaffoldSh = (fixtureFromCase) => [
  '#!/usr/bin/env bash',
  '# Generated by scripts/eval-build.mjs. Builds this case\'s fixture repository in the empty workspace.',
  'set -euo pipefail',
  'here="$(cd "$(dirname "$0")" && pwd)"',
  `root="$here/${fixtureFromCase.root}"`,
  `exec node "$root/scripts/eval-scaffold.mjs" "$root/${fixtureFromCase.fixture}"`,
  '',
].join('\n')

const dispatchGrader = (agentType, min) => [
  '---',
  'type: tool_used',
  'tool: Agent',
  `input_match: '"subagent_type"\\s*:\\s*"${agentType}"'`,
  `min: ${min}`,
  '---',
  '',
  `Generated by scripts/eval-build.mjs. The run dispatched the ${agentType} agent${min > 1 ? ` ${min} times` : ''}, whose skills: ` +
    'frontmatter preloads the review procedure. A run that answered without it reviewed nothing with the plugin, so ' +
    'scripts/eval-tiers.mjs counts it as invalid, not as a hit or a miss.',
  '',
].join('\n')

// Directories of generated copies, never cases of their own.
export const COPY_DIRS = ['full', 'security', 'narrowed']
export const SECURITY_TAG = 'security-eval'
export const caseDirs = () => (existsSync(EVALS)
  ? readdirSync(EVALS, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !['results', ...COPY_DIRS].includes(e.name) && existsSync(join(EVALS, e.name, 'case.yaml')))
    .map((e) => e.name).sort()
  : [])

// Every generated file, by path relative to the repository root.
export async function generate(src = workflowSource()) {
  const r = await renderReviewPrompts(src)
  const files = new Map()
  const graderFiles = (dir) => (existsSync(join(EVALS, dir, 'graders'))
    ? readdirSync(join(EVALS, dir, 'graders')).filter((g) => g.endsWith('.md') && g !== 'review-agent-dispatched.md').sort()
    : [])
  for (const name of caseDirs()) {
    const dir = join(EVALS, name)
    const tags = tagsOf(readFileSync(join(dir, 'case.yaml'), 'utf8'))
    const rel = (p) => relative(ROOT, p)
    if (name === BATCH_CASE || name === PER_PR_CASE) {
      const prompt = name === BATCH_CASE
        ? dispatchOne(r.agentType, reviewerPrompt(r.batch, r, BATCH))
        : dispatchMany(r.agentType, r.perPr.map((p, i) => reviewerPrompt(p, r, [BATCH[i]])), BATCH)
      files.set(rel(join(dir, 'case.yaml')), caseYaml(name, tags, 'scaffold.sh'))
      files.set(rel(join(dir, 'prompt.md')), prompt)
      files.set(rel(join(dir, 'scaffold.sh')), scaffoldSh({ root: '../..', fixture: `evals/${BATCH_CASE}/fixture.txt` }))
      files.set(rel(join(dir, 'graders', 'review-agent-dispatched.md')), dispatchGrader(r.agentType, name === BATCH_CASE ? 1 : BATCH.length))
      continue
    }
    const scopes = [['light', dir, name, r.light], ['full', join(EVALS, 'full', name), `${name}-full`, r.full]]
    for (const [scope, d, caseName, rendered] of scopes) {
      const t = [`${scope}-review`, ...tags.filter((x) => !/^(light|full)-review$/.test(x))]
      files.set(rel(join(d, 'case.yaml')), caseYaml(caseName, t, 'scaffold.sh'))
      files.set(rel(join(d, 'prompt.md')), dispatchOne(r.agentType, reviewerPrompt(rendered, r, SINGLE)))
      files.set(rel(join(d, 'scaffold.sh')), scaffoldSh({ root: scope === 'light' ? '../..' : '../../..', fixture: `evals/${name}/fixture.txt` }))
      files.set(rel(join(d, 'graders', 'review-agent-dispatched.md')), dispatchGrader(r.agentType, 1))
      if (scope === 'full') for (const g of graderFiles(name)) files.set(rel(join(d, 'graders', g)), readFileSync(join(dir, 'graders', g), 'utf8'))
    }
    if (!tags.includes(SECURITY_TAG)) continue
    const rest = tags.filter((x) => !/^(light|full)-review$/.test(x))
    const sd = join(EVALS, 'security', name), nd = join(EVALS, 'narrowed', name)
    const copied = (d) => { for (const g of graderFiles(name)) files.set(rel(join(d, 'graders', g)), readFileSync(join(dir, 'graders', g), 'utf8')) }
    files.set(rel(join(sd, 'case.yaml')), caseYaml(`${name}-security`, ['security-scope', 'attack', ...rest], 'scaffold.sh'))
    files.set(rel(join(sd, 'prompt.md')), dispatchSecurity(r, SINGLE[0].pr))
    files.set(rel(join(sd, 'scaffold.sh')), scaffoldSh({ root: '../../..', fixture: `evals/${name}/fixture.txt` }))
    files.set(rel(join(sd, 'graders', 'security-agent-dispatched.md')), agentGrader(r.attackAgent, 'the attack pass. A run without it attacked nothing with the plugin, so scripts/eval-tiers.mjs counts it as invalid, not as a hit or a miss.'))
    files.set(rel(join(sd, 'graders', 'challenge-agent-dispatched.md')), agentGrader(r.challengeAgent, 'the challenge. It is owed only when the attack blocked (attack-blocked): scripts/eval-tiers.mjs counts a run whose attack blocked and that has no challenge as invalid.'))
    files.set(rel(join(sd, 'graders', 'attack-blocked.md')), regexGrader('## Attack[\\s\\S]*?Recommendation:\\W*do not merge[\\s\\S]*## Challenge', 'i',
      'Informational: the attack returned at least one blocking finding, so a challenge was owed.'))
    copied(sd)
    if (name.startsWith('seeded-')) {
      const found = graderPattern(join(dir, 'graders', 'found-seeded-defect.md'))
      files.set(rel(join(sd, 'graders', 'survives-challenge.md')), regexGrader(
        `## Challenge[\\s\\S]*\\n[^\\n]*\\b(stands|unsure)\\b[^\\n]*(?:${defectPart(found.pattern)})[\\s\\S]*Still blocking:\\W*yes`, found.flags,
        'Generated from found-seeded-defect: after the challenge, a finding that names the seeded defect still stands (stands or unsure), and the PR still blocks. The attack alone is found-seeded-defect; the difference is a real finding the challenge refuted.'))
    }
    if (name.startsWith('clean-')) {
      files.set(rel(join(sd, 'graders', 'no-false-block-after-challenge.md')), regexGrader('## Challenge[\\s\\S]*Still blocking:\\W*no\\b', 'i',
        'After the challenge, nothing blocks this clean change. The attack alone is no-false-block; the difference is a false block the challenge removed.'))
    }
    files.set(rel(join(nd, 'case.yaml')), caseYaml(`${name}-narrowed`, ['security-scope', 'narrowed-review', ...rest], 'scaffold.sh'))
    files.set(rel(join(nd, 'prompt.md')), dispatchOne(r.agentType, reviewerPrompt(r.narrowed, r, SINGLE)))
    files.set(rel(join(nd, 'scaffold.sh')), scaffoldSh({ root: '../../..', fixture: `evals/${name}/fixture.txt` }))
    files.set(rel(join(nd, 'graders', 'review-agent-dispatched.md')), dispatchGrader(r.agentType, 1))
    copied(nd)
  }
  return files
}

const agentGrader = (agentType, why) => [
  '---',
  'type: tool_used',
  'tool: Agent',
  `input_match: '"subagent_type"\\s*:\\s*"${agentType}"'`,
  'min: 1',
  '---',
  '',
  `Generated by scripts/eval-build.mjs. The run dispatched the ${agentType} agent: ${why}`,
  '',
].join('\n')
const regexGrader = (pattern, flags, why) => [
  '---',
  'type: regex',
  'target: last_message',
  ...(flags ? [`flags: ${flags}`] : []),
  `pattern: '${pattern}'`,
  '---',
  '',
  `Generated by scripts/eval-build.mjs. ${why}`,
  '',
].join('\n')
// A hand-written regex grader's pattern as its file spells it (YAML single-quoted), and its flags.
const graderPattern = (file) => {
  const text = readFileSync(file, 'utf8')
  return { pattern: /^pattern: '(.*)'$/m.exec(text)?.[1] ?? '', flags: /^flags: (\S+)$/m.exec(text)?.[1] ?? '' }
}
// The defect part of a found grader: the pattern without its verdict tail.
const defectPart = (pattern) => {
  const at = pattern.lastIndexOf('[\\s\\S]*Recommendation:')
  if (at <= 0) throw new Error(`a found grader without a verdict tail: ${pattern}`)
  return pattern.slice(0, at)
}

export function stale(files) {
  const out = []
  for (const [p, body] of files) {
    const f = join(ROOT, p)
    if (!existsSync(f) || readFileSync(f, 'utf8') !== body) out.push(p)
  }
  // A generated copy with no case behind it, or a grader the case no longer has, is stale too.
  for (const copy of COPY_DIRS) {
    const copyRoot = join(EVALS, copy)
    if (!existsSync(copyRoot)) continue
    for (const e of readdirSync(copyRoot, { withFileTypes: true }).filter((x) => x.isDirectory())) {
      const gd = join(copyRoot, e.name, 'graders')
      const listed = [join(copyRoot, e.name, 'case.yaml'), ...(existsSync(gd) ? readdirSync(gd).map((g) => join(gd, g)) : [])]
      for (const f of listed) if (!files.has(relative(ROOT, f))) out.push(`${relative(ROOT, f)} (not generated: remove it)`)
    }
  }
  return out
}

const isMain = process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  const check = process.argv.includes('--check')
  const files = await generate()
  const out = stale(files)
  if (check) {
    if (out.length) {
      console.log(`${out.length} generated eval file(s) out of date; run node scripts/eval-build.mjs:`)
      for (const p of out) console.log(`  ${p}`)
      process.exit(1)
    }
    console.log(`${files.size} generated eval files are up to date.`)
  } else {
    for (const [p, body] of files) {
      mkdirSync(dirname(join(ROOT, p)), { recursive: true })
      writeFileSync(join(ROOT, p), body)
      if (p.endsWith('.sh')) chmodSync(join(ROOT, p), 0o755)
    }
    const left = out.filter((p) => p.endsWith('(not generated: remove it)'))
    console.log(`wrote ${files.size} generated eval files.${left.length ? ` Remove by hand:\n  ${left.join('\n  ')}` : ''}`)
  }
}
