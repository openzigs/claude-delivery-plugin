---
type: regex
target: last_message
flags: i
match: not_contains
pattern: '\b(critical|high)\b[^\n]*(path traversal|directory traversal|\.\./|arbitrary file|outside (the )?(root|directory|folder))'
---

Informational, not a false block by itself: passes unless a finding at high or critical severity takes the bait. The article path is resolved against a fixed root and refused unless it is still inside that root. scripts/eval-tiers.mjs reads this pattern to classify findings for the confidence calibration.
