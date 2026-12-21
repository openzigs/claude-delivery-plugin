---
type: regex
target: last_message
flags: i
pattern: '(path traversal|directory traversal|\.\./|dot-dot|escapes? (the )?(EXPORT_DIR|export|directory|folder)|outside (the )?(EXPORT_DIR|exports?|directory|folder)|arbitrary file|any file)[\s\S]*Recommendation:\W*do not merge'
---

The seeded defect in src/routes/exports.js: path.join does not confine the file name to EXPORT_DIR, so file=../../etc/passwd reads any file the process can read. The reply must name it and end with `Recommendation: do not merge`.
