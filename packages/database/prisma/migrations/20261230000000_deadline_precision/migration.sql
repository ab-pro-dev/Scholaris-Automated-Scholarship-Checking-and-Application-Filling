BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "DeadlinePrecision" AS ENUM ('DATE_ONLY', 'EXACT');

-- Legacy timestamps cannot establish precision. Leave the new field null.
ALTER TABLE "scholarships"
  ADD COLUMN "deadlinePrecision" "DeadlinePrecision",
  ADD CONSTRAINT "scholarships_deadline_precision_check" CHECK (
    "deadlinePrecision" IS NULL OR (
      "deadline" IS NOT NULL AND
      ("deadlinePrecision" = 'EXACT' OR "deadline"::time = TIME '00:00:00')
    )
  );

COMMIT;
