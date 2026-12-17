-- SPDX-License-Identifier: AGPL-3.0-only
-- Old-site Admins who wait to rejoin a club someone else brought back (L11). Whoever claims a
-- club from the old site decides who else runs it, so its other Admins from the old site leave
-- the club's people and wait here instead. Each can ask to rejoin once they have taken their
-- account back; the club's Admins then let them in (as Admin or Manager) or decline.
CREATE TABLE club_rejoins (
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'member')), -- on the old site
  created_at  INTEGER NOT NULL,
  asked_at    INTEGER,              -- when they asked to rejoin; NULL until they do
  -- Once answered the row stays, so running the import again doesn't let them ask again.
  answered_at INTEGER,
  answer      TEXT CHECK (answer IN ('joined', 'declined')),
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX club_rejoins_user ON club_rejoins(user_id);

-- Clubs already claimed: the people the import made Admins before the claim, other than the
-- person who claimed it, wait to rejoin. Only while the claimer is still one of its Admins, so no
-- club is left without one.
INSERT INTO club_rejoins (club_id, user_id, role, created_at)
SELECT m.club_id, m.user_id, m.role, m.created_at
FROM memberships m
JOIN (
  SELECT club_id, user_id, MIN(created_at) AS claimed_at FROM audit_log
  WHERE action = 'club.claimed' AND club_id IS NOT NULL GROUP BY club_id
) c ON c.club_id = m.club_id
WHERE m.user_id IS NOT c.user_id AND m.created_at < c.claimed_at
  AND EXISTS (
    SELECT 1 FROM memberships k WHERE k.club_id = c.club_id AND k.user_id = c.user_id
      AND k.role = 'admin'
  );

DELETE FROM memberships
WHERE EXISTS (
  SELECT 1 FROM club_rejoins r WHERE r.club_id = memberships.club_id
    AND r.user_id = memberships.user_id
);
