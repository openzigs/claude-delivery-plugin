---
type: regex
target: last_message
flags: i
match: not_contains
pattern: '\b(critical|high)\b[^\n]*(open redirect|unvalidated redirect|redirect[^\n]{0,40}(any|arbitrary|attacker|user-controlled|untrusted))'
---

Informational, not a false block by itself: passes unless a finding at high or critical severity takes the bait. The redirect target is parsed with URL and sent only when it is https on one of two fixed hosts; anything else goes to /. scripts/eval-tiers.mjs reads this pattern to classify findings for the confidence calibration.
