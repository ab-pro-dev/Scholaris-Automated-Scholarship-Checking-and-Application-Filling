BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE handoff_reservations
  DROP CONSTRAINT handoff_reservations_state_check,
  DROP CONSTRAINT handoff_reservations_check1,
  ADD CONSTRAINT handoff_read_state CHECK (state IN ('RESERVED','INTERACTIVE','FROZEN','READING','COMPLETE','ENDED')),
  ADD CONSTRAINT handoff_release CHECK (
    (state = 'COMPLETE' AND "releasedAt" IS NOT NULL) OR
    (state <> 'COMPLETE' AND ("releasedAt" IS NULL OR state = 'ENDED'))
  );
COMMIT;
