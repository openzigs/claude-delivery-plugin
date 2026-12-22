# delivery — a Claude Code plugin

A project-agnostic delivery pipeline: agents, skills and workflows that other repositories
install. This repository is both the plugin and its own single-plugin marketplace.

## The rule that matters most

**Plugin text is read in other people's repositories.** Agents, skills, workflows, templates and
docs carry no project names, organisation names, domain vocabulary, toolchain assumptions or bare
issue references (`#412` means nothing elsewhere), including this repository's own. Keep a war
story's shape, drop its citation.

## Layout

Node, stdlib only: no `package.json`, no dependencies, nothing to install.

- `agents/*.md`: an agent's `name:` must equal its filename stem.
- `skills/<name>/SKILL.md`: one directory per skill.
- `workflows/*.js`: `export const meta` must be a **pure literal** (no variables, calls or
  interpolation).
- `scripts/`: the verifier, reports and opt-in eval/bench tooling (eval and bench cost model
  calls: never run them in CI or unasked).
- `docs/`: user docs; `docs/templates/` holds what `/delivery:doctor` points projects to.

## Commands

```bash
node scripts/verify-plugin.mjs                    # the gate; CI runs it (Node 22) after scripts/check-commit-identity.mjs
claude plugin validate . --strict                 # manifest schema, warnings as errors
claude --plugin-dir . plugin details delivery     # expect the skill and agent counts the README states
node scripts/doctor.mjs --no-gh                   # the doctor checks, without GitHub queries
```

No coverage tool. A behaviour change gets a check in `scripts/verify-plugin.mjs`, proven red by a
mutation listed in the PR.

## Conventions

- **Branches**: `feat/…`, `fix/…`, `docs/…`; PRs into `main` with `Closes #N`.
- **Version**: bump `version` in `.claude-plugin/plugin.json` for any change in behaviour
  (README, "Releases"). A minor or major bump needs its README note, or the verifier fails.
- **Changelog**: none as a file. A release adds a `### What changed in <version>` section under
  `## Releases` in `README.md`, newest first.
- **Docs**: a user-facing change updates `README.md` and the matching `docs/*.md`
  (`docs/usage.md` for commands and results). Counts of skills and agents appear in
  `.claude-plugin/*.json`, `README.md` and `docs/installation.md`; the verifier checks them.
- **Plugin agents never edit `CLAUDE.md`, `AGENTS.md` or `.claude/delivery.md` of the project
  they run in.** The verifier checks the prompts for it.

## Gotchas

See `docs/precedence-and-gotchas.md`: a project's `.claude/agents/<name>.md` silently overrides a
plugin agent, workflows cannot be symlinked, and agent references must be namespaced
(`Agent(delivery:code-issue)`).
