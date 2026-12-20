-- Nordflix Cassandra schema: watch history and playback progress (Part 1, sections 3.2-3.4).
-- The placeholder __DC__ is replaced with the datacenter name by init-schema.sh.

-- RF 2: every row is stored on both nodes, so one node can fail without losing data.
CREATE KEYSPACE IF NOT EXISTS nordflix
  WITH replication = {'class': 'NetworkTopologyStrategy', '__DC__': 2};

USE nordflix;

-- Full playback log. Partition = one profile in one month (Part 1, 3.3):
-- "what did this profile watch this month" reads exactly one partition,
-- and years of history never pile up in a single partition.
CREATE TABLE IF NOT EXISTS watch_history_by_profile_month (
  profile_id    uuid,
  month         text,        -- 'YYYY-MM'
  watched_at    timestamp,
  title_id      text,        -- MongoDB titles._id
  episode_id    text,        -- '' for movies
  position_sec  int,
  duration_sec  int,
  device        text,
  country       text,
  PRIMARY KEY ((profile_id, month), watched_at, title_id, episode_id)
) WITH CLUSTERING ORDER BY (watched_at DESC, title_id ASC, episode_id ASC);

-- Latest position per title/episode, for "Continue watching" and "Resume".
-- Overwritten every few seconds by the player; Cassandra keeps the newest write
-- (last-write-wins by timestamp, Part 1, 4.3).
CREATE TABLE IF NOT EXISTS progress_by_profile (
  profile_id    uuid,
  title_id      text,
  episode_id    text,        -- '' for movies
  position_sec  int,
  duration_sec  int,
  completed     boolean,
  device        text,
  updated_at    timestamp,
  PRIMARY KEY ((profile_id), title_id, episode_id)
);
