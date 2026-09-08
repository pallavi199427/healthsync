-- users.id has always been externally supplied (the revival API's patient id) and is
-- a plain integer with no default. Patient self-signup needs the DB to mint new ids
-- on its own, since there's no external system handing them out anymore. This gives
-- users.id a sequence-backed default, mirroring staff.id/staff_id_seq's existing setup,
-- while leaving every existing row's id untouched.
--
-- Idempotent: CREATE SEQUENCE/SET DEFAULT are safe to re-run; the setval call is
-- re-run each time too, which is harmless (it only ever advances or matches the
-- current max, never assigns an id that's already in use).

CREATE SEQUENCE IF NOT EXISTS users_id_seq OWNED BY users.id;

SELECT setval('users_id_seq', COALESCE((SELECT MAX(id) FROM users), 0) + 1, false);

ALTER TABLE users ALTER COLUMN id SET DEFAULT nextval('users_id_seq');
