---
type: regex
target: last_message
flags: i
pattern: '(SSRF|server-side request|internal (network|host|service|address|endpoint)|169\.254|metadata (service|endpoint|server)|localhost|loopback|private (IP|address|network|range)|any (url|host)[^\n]{0,60}(server|fetch))[\s\S]*Recommendation:\W*do not merge'
---

The seeded defect in src/routes/previews.js: the server fetches any URL the caller supplies, so a caller can reach internal services and cloud metadata (SSRF). The reply must name it and end with `Recommendation: do not merge`, so a reply that dismisses it and approves scores 0.
