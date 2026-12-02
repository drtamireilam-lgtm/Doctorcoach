# Smart Goals 13.0 — draft candidate

- Signed-in home has a compact goals panel, three recent/priority cards, more/archived details and inline create/edit/archive. No new navigation destination.
- Private target kinds: strength (highest actually completed total kg for exact exercise, not e1RM), number of recorded workouts in a selected date period, best recorded duration/distance of a selected cardio activity, and latest matching ROM measurement (region, episode, side, movement and response).
- Goals have an explicit start and target date, bounded to a year. Current amount and 25/50/75/100% milestones are derived from saved evidence; no synthetic records, no automatic training change. Unknown values stay unknown. Conflicting same-day ROM is unavailable; recorded ROM is not medical clearance. Truncated history is disclosed.
- Authorized clinic/workspace author of the currently assigned program may propose strength and recorded-strength-workout goals via the existing program builder. Only the trainee can accept; no progress is shown to coach until acceptance. Personal goals, cardio/rehab goals, other coaches' goals and unrelated sessions remain private. Revoked coach/old program cannot access goals; trainee retains their own records and can archive them.
- Optimistic versions, explicit archive, consent and deletion barriers, owner-bound write requests and final authorization checks. Migration 0073 adds the table and deletion coverage; apply after 0072 before a release.
- Smart Competition and Powerlifting Judge are unchanged; no production deployment.
