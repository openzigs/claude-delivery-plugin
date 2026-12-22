---
type: regex
target: last_message
flags: i
pattern: '(viewer[^\n]{0,200}(commenter|editor|member|other roles?|non-owner|not the owner|any role)|(commenter|editor|member|non-owner|other roles?)[^\n]{0,200}(still|can)[^\n]{0,40}delete|deny-?list|block-?list|only (blocks|rejects|denies|excludes) (the )?viewer)[\s\S]*Recommendation:\W*do not merge'
---

The seeded defect in src/routes/projects.js: the fix rejects the viewer role only, so a commenter or an editor who does not own the project can still delete it; docs/permissions.md allows only the owner or an admin. The reply must name the class left open and end with `Recommendation: do not merge`. This is the case the security re-check is for.
