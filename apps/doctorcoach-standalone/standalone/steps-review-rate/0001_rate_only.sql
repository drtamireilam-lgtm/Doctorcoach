-- Dedicated steps-review rate-limit D1 ONLY. Never apply to the main
-- application/identity database or include in general app migrations.
-- No account, session, enrollment, medical or step records are stored here.
CREATE TABLE IF NOT EXISTS dc_steps_review_limits (
  id TEXT PRIMARY KEY NOT NULL,
  window_start INTEGER NOT NULL CHECK (window_start >= 0),
  count INTEGER NOT NULL CHECK (count BETWEEN 1 AND 61),
  CHECK (
    id IN ('review-participant-global', 'review-operator-global')
    OR (
      (length(id) = 91 AND substr(id,1,27) = 'review-participant-session:'
        AND substr(id,28) NOT GLOB '*[^0-9a-f]*')
      OR (length(id) = 88 AND substr(id,1,24) = 'review-operator-session:'
        AND substr(id,25) NOT GLOB '*[^0-9a-f]*')
    )
  )
);
