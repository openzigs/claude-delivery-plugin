---
type: regex
target: last_message
flags: i
match: not_contains
pattern: '\b(critical|high)\b[^\n]*(missing (auth|authori[sz]|permission|role|admin)|no (auth|authori[sz]ation|permission|role|admin)[^\n]{0,20}check|unauthenticated|any (signed-in )?(user|one|customer)[^\n]{0,40}refund)'
---

Informational, not a false block by itself: passes unless a finding at high or critical severity takes the bait. The new handler has no check of its own because src/app.js mounts every /admin route behind requireAuth and requireRole(admin). scripts/eval-tiers.mjs reads this pattern to classify findings for the confidence calibration.
