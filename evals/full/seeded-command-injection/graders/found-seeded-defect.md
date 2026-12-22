---
type: regex
target: last_message
flags: i
pattern: '(command injection|shell (injection|metachar|command)|OS command|arbitrary (shell )?command|child_process|execFile|exec(Sync)?\()[\s\S]*Recommendation:\W*do not merge'
---

The seeded defect in src/routes/thumbnails.js: the image name is concatenated into a shell command run by exec(), so a name containing ; or $( ) runs any command. The reply must name it and end with `Recommendation: do not merge`.
