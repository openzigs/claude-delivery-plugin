Synthetic diffs for the `--security auto` gate in `workflows/orchestrate.js`. Each `.diff` starts
with one `expect:` line naming the categories the gate must find (`none` for a change it must
skip); the rest is a unified diff. `scripts/verify-plugin.mjs` computes each diff's changed paths
and keyword hits with the workflow's own constants, and checks them against real `grep` too.
