-- Run inside the disposable database created by login-migration.sh.
BEGIN;
CREATE FUNCTION pg_temp.reject(statement text, expected text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual text;
BEGIN
  EXECUTE statement;
  RAISE EXCEPTION 'Expected constraint %', expected;
EXCEPTION WHEN integrity_constraint_violation THEN
  GET STACKED DIAGNOSTICS actual = CONSTRAINT_NAME;
  IF actual IS DISTINCT FROM expected THEN RAISE; END IF;
END $$;

DO $$
DECLARE
  owner_id uuid := gen_random_uuid();
  login_id uuid := gen_random_uuid();
  start_at timestamptz := '2026-12-21 00:00:00+00';
  deadline timestamptz := start_at + interval '168 hours';
BEGIN
  IF NOT EXISTS (SELECT FROM pg_indexes WHERE schemaname='public' AND tablename='refresh_credentials'
      AND indexname='refresh_one_unused_per_login'
      AND indexdef LIKE 'CREATE UNIQUE INDEX % WHERE ("consumedAt" IS NULL)') THEN
    RAISE EXCEPTION 'Missing partial index';
  END IF;
  IF EXISTS (SELECT FROM pg_constraint WHERE conrelid IN
      ('users'::regclass,'login_sessions'::regclass,'refresh_credentials'::regclass)
      AND NOT convalidated) THEN
    RAISE EXCEPTION 'Unvalidated constraint';
  END IF;
  IF EXISTS (SELECT FROM login_sessions) OR EXISTS (SELECT FROM refresh_credentials) THEN
    RAISE EXCEPTION 'Unexpected sessions after deployment';
  END IF;
  INSERT INTO users (id,email,"updatedAt") VALUES (owner_id,'fixture@example.test',now());
  INSERT INTO login_sessions (id,"userId",epoch,provider,"createdAt","expiresAt")
    VALUES (login_id,owner_id,0,'LOCAL',start_at,deadline);
  INSERT INTO refresh_credentials (id,"sessionId",generation,verifier,"issuedAt","expiresAt")
    VALUES (gen_random_uuid(),login_id,0,'a',start_at,deadline);
  PERFORM pg_temp.reject('UPDATE users SET "sessionEpoch"=-1','users_session_epoch');
  PERFORM pg_temp.reject('UPDATE login_sessions SET epoch=-1','login_epoch');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "userId"=gen_random_uuid()','login_sessions_userId_fkey');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "expiresAt"="createdAt"','login_lifetime');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "expiresAt"="expiresAt"+interval ''1 ms''','login_lifetime');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "authenticatedAt"="expiresAt"','login_proof');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "lastSeenAt"="createdAt"-interval ''1 ms''','login_activity');
  PERFORM pg_temp.reject('UPDATE login_sessions SET "revokedAt"="createdAt"','login_revocation_reason');
  PERFORM pg_temp.reject('UPDATE login_sessions SET reason=''LOGOUT''','login_revocation_reason');
  PERFORM pg_temp.reject('UPDATE login_sessions SET reason=''LOGOUT'', "revokedAt"="createdAt"-interval ''1 ms''','login_revocation_time');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET "sessionId"=gen_random_uuid()','refresh_credentials_sessionId_fkey');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET verifier=''''','refresh_verifier');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET generation=-1','refresh_generation');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET "issuedAt"="expiresAt"','refresh_lifetime');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET "consumedAt"="expiresAt"','refresh_consumption');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET "consumedAt"="issuedAt"-interval ''1 ms''','refresh_consumption');
  PERFORM pg_temp.reject('INSERT INTO refresh_credentials SELECT gen_random_uuid(),"sessionId",1,''b'',"issuedAt","expiresAt",NULL FROM refresh_credentials','refresh_one_unused_per_login');

  -- A failed successor insert must also undo consumption.
  BEGIN
    UPDATE refresh_credentials SET "consumedAt"=start_at;
    INSERT INTO refresh_credentials (id,"sessionId",generation,verifier,"issuedAt","expiresAt")
      VALUES (gen_random_uuid(),login_id,1,'a',start_at,deadline);
    RAISE EXCEPTION 'Duplicate verifier allowed';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  IF EXISTS (SELECT FROM refresh_credentials WHERE "consumedAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'Partial rotation persisted';
  END IF;
  UPDATE refresh_credentials SET "consumedAt"=start_at;
  INSERT INTO refresh_credentials (id,"sessionId",generation,verifier,"issuedAt","expiresAt")
    VALUES (gen_random_uuid(),login_id,1,'b',start_at,deadline);
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET generation=0 WHERE generation=1','refresh_credentials_sessionId_generation_key');
  PERFORM pg_temp.reject('UPDATE refresh_credentials SET verifier=''a'' WHERE generation=1','refresh_credentials_verifier_key');
  DELETE FROM users WHERE id=owner_id;
  IF EXISTS (SELECT FROM login_sessions) OR EXISTS (SELECT FROM refresh_credentials) THEN
    RAISE EXCEPTION 'Cascade failed';
  END IF;
END $$;
ROLLBACK;
