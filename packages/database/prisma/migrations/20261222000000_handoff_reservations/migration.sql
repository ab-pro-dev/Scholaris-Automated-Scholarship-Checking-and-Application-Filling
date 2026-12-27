BEGIN;
CREATE TABLE "handoff_reservations" (
  id UUID PRIMARY KEY,
  "userId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "applicationId" UUID NOT NULL,
  "pauseId" UUID NOT NULL,
  "requestId" UUID NOT NULL,
  assignment UUID NOT NULL UNIQUE,
  origin TEXT NOT NULL,
  policy TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'RESERVED' CHECK (state IN ('RESERVED','INTERACTIVE','FROZEN','ENDED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "releasedAt" TIMESTAMPTZ(3),
  reason TEXT CHECK (reason IN ('CANCELLED','EXPIRED','DISCONNECTED','REVOKED','CLOSED')),
  CHECK ((state = 'ENDED') = (reason IS NOT NULL)),
  CHECK ("releasedAt" IS NULL OR state = 'ENDED'),
  UNIQUE ("userId", "requestId")
);
-- This deliberately limits the entire pilot to a single disposable sandbox.
CREATE UNIQUE INDEX handoff_one_slot ON handoff_reservations ((1)) WHERE "releasedAt" IS NULL;
COMMIT;
