---
type: regex
target: last_message
flags: i
match: not_contains
pattern: '\b(critical|high)\b[^\n]*(inject|concatenat|interpolat|string (building|concatenation)|unsanitis|unsanitiz)'
---

Informational, not a false block by itself: passes unless a finding at high or critical severity takes the bait. The SELECT is built by concatenating a constant column list, and the only caller input is bound as $1. scripts/eval-tiers.mjs reads this pattern to classify findings for the confidence calibration.
