BEGIN;
SET LOCAL lock_timeout = '5s';
-- CreateEnum
CREATE TYPE "SessionRevocationReason" AS ENUM ('LOGOUT', 'REMOTE_LOGOUT', 'LOGOUT_ALL', 'REPLACED', 'REUSE', 'DISABLED', 'PASSWORD_RESET', 'COMPROMISE');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "disabledAt" TIMESTAMPTZ(3),
ADD COLUMN     "sessionEpoch" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "login_sessions" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "epoch" BIGINT NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authenticatedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "reason" "SessionRevocationReason",

    CONSTRAINT "login_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_credentials" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "generation" INTEGER NOT NULL,
    "verifier" BYTEA NOT NULL,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "refresh_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "login_sessions_userId_createdAt_id_idx" ON "login_sessions"("userId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "login_sessions_expiresAt_id_idx" ON "login_sessions"("expiresAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_credentials_verifier_key" ON "refresh_credentials"("verifier");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_credentials_sessionId_generation_key" ON "refresh_credentials"("sessionId", "generation");

-- AddForeignKey
ALTER TABLE "login_sessions" ADD CONSTRAINT "login_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_credentials" ADD CONSTRAINT "refresh_credentials_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "login_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma does not model these checks or the partial unique index.
ALTER TABLE "users" ADD CONSTRAINT users_session_epoch CHECK ("sessionEpoch" >= 0);

ALTER TABLE "login_sessions"
  ADD CONSTRAINT login_epoch CHECK (epoch >= 0),
  ADD CONSTRAINT login_lifetime CHECK (
    "expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '168 hours'
  ),
  ADD CONSTRAINT login_proof CHECK ("authenticatedAt" <= "createdAt"),
  ADD CONSTRAINT login_activity CHECK ("lastSeenAt" >= "createdAt"),
  ADD CONSTRAINT login_revocation_time CHECK ("revokedAt" >= "createdAt"),
  ADD CONSTRAINT login_revocation_reason CHECK (("revokedAt" IS NULL) = (reason IS NULL));

ALTER TABLE "refresh_credentials"
  ADD CONSTRAINT refresh_generation CHECK (generation >= 0),
  ADD CONSTRAINT refresh_verifier CHECK (octet_length(verifier) > 0),
  ADD CONSTRAINT refresh_lifetime CHECK ("issuedAt" < "expiresAt"),
  ADD CONSTRAINT refresh_consumption CHECK (
    "consumedAt" >= "issuedAt" AND "consumedAt" < "expiresAt"
  );

CREATE UNIQUE INDEX refresh_one_unused_per_login
  ON "refresh_credentials" ("sessionId") WHERE "consumedAt" IS NULL;

COMMIT;
