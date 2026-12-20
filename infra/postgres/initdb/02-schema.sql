-- Nordflix PostgreSQL schema. The SAME schema runs on every regional shard (pg-fi, pg-se);
-- each shard only holds the accounts of its own region (Part 1, section 3.3).
-- Runs once on each primary; standbys receive it through streaming replication.

-- ---------------------------------------------------------------- shard identity
-- One row: the region this shard serves. Filled by 03-shard-info.sh.
CREATE TABLE shard_info (
    region      text        PRIMARY KEY CHECK (region IN ('fi', 'se')),
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Demo/monitoring only: scripts/check-cluster.sh writes a marker here on the primary
-- and reads it back on the standby to prove synchronous replication.
CREATE TABLE replication_check (
    id          integer     PRIMARY KEY,
    marker      text        NOT NULL,
    written_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- reference data
-- Subscription plans. Same rows on every shard (small, read-only reference data).
CREATE TABLE plans (
    id              text     PRIMARY KEY,               -- 'basic' | 'standard' | 'premium'
    name            text     NOT NULL,
    price_cents     integer  NOT NULL CHECK (price_cents >= 0),
    currency        char(3)  NOT NULL DEFAULT 'EUR',
    max_streams     smallint NOT NULL CHECK (max_streams > 0),
    video_quality   text     NOT NULL,
    sort_order      smallint NOT NULL
);

INSERT INTO plans (id, name, price_cents, max_streams, video_quality, sort_order) VALUES
    ('basic',    'Basic',     799, 1, 'HD 720p',       1),
    ('standard', 'Standard', 1299, 2, 'Full HD 1080p', 2),
    ('premium',  'Premium',  1799, 4, '4K Ultra HD',   3);

-- ---------------------------------------------------------------- accounts
-- One row per paying household. Credentials live in Keycloak, never here.
CREATE TABLE accounts (
    id                     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    keycloak_user_id       uuid        UNIQUE,          -- NULL for mock accounts that cannot log in
    email                  text        NOT NULL UNIQUE,
    full_name              text        NOT NULL,
    country                char(2)     NOT NULL CHECK (country IN ('FI', 'SE', 'NO', 'DK', 'IS')),
    region                 text        NOT NULL CHECK (region IN ('fi', 'se')),
    consent_watch_history  boolean     NOT NULL DEFAULT true,   -- GDPR consent (Part 1, 5.1)
    created_at             timestamptz NOT NULL DEFAULT now()
);

-- Partitioning guard: an account may only be stored on the shard of its own region.
CREATE FUNCTION enforce_shard_region() RETURNS trigger AS $$
DECLARE
    shard_region text;
BEGIN
    SELECT region INTO shard_region FROM shard_info LIMIT 1;
    IF shard_region IS NOT NULL AND NEW.region <> shard_region THEN
        RAISE EXCEPTION 'Account of region % cannot be stored on shard %', NEW.region, shard_region
            USING ERRCODE = 'check_violation', CONSTRAINT = 'account_wrong_shard';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER accounts_region_matches_shard
    BEFORE INSERT OR UPDATE OF region ON accounts
    FOR EACH ROW EXECUTE FUNCTION enforce_shard_region();

-- ---------------------------------------------------------------- profiles
CREATE TABLE profiles (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id         uuid        NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    name               varchar(40) NOT NULL,
    avatar             text        NOT NULL DEFAULT 'avatar-1',
    display_language   varchar(5)  NOT NULL DEFAULT 'en',
    subtitle_language  varchar(5),                      -- NULL = subtitles off
    is_kids            boolean     NOT NULL DEFAULT false,
    created_at         timestamptz NOT NULL DEFAULT now(),
    UNIQUE (account_id, name)
);
CREATE INDEX profiles_account_idx ON profiles (account_id);

-- At most 3 profiles per account (Part 1, section 1).
-- Locks the account row first so two concurrent inserts cannot both see "2 profiles".
CREATE FUNCTION enforce_profile_limit() RETURNS trigger AS $$
BEGIN
    PERFORM 1 FROM accounts WHERE id = NEW.account_id FOR UPDATE;
    IF (SELECT count(*) FROM profiles WHERE account_id = NEW.account_id) >= 3 THEN
        RAISE EXCEPTION 'An account can have at most 3 profiles'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'profile_limit';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER profiles_max_three
    BEFORE INSERT ON profiles
    FOR EACH ROW EXECUTE FUNCTION enforce_profile_limit();

-- ---------------------------------------------------------------- subscriptions and billing
CREATE TYPE subscription_status AS ENUM ('active', 'past_due', 'cancelled', 'expired');

-- One subscription per account. "version" is used for optimistic locking:
-- an update must name the version it read, otherwise the API answers 409 Conflict.
CREATE TABLE subscriptions (
    id                    uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id            uuid                NOT NULL UNIQUE REFERENCES accounts (id) ON DELETE CASCADE,
    plan_id               text                NOT NULL REFERENCES plans (id),
    status                subscription_status NOT NULL DEFAULT 'active',
    started_at            timestamptz         NOT NULL DEFAULT now(),
    current_period_end    timestamptz         NOT NULL,
    cancel_at_period_end  boolean             NOT NULL DEFAULT false,
    version               integer             NOT NULL DEFAULT 1,
    updated_at            timestamptz         NOT NULL DEFAULT now()
);

-- Card details never reach Nordflix (Part 1, 5.2): only the provider's id, brand and last 4 digits.
CREATE TABLE payment_methods (
    id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id            uuid        NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    provider              text        NOT NULL DEFAULT 'mockpay',
    provider_customer_id  text        NOT NULL,
    brand                 text        NOT NULL,
    last4                 char(4)     NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
    exp_month             smallint    NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
    exp_year              smallint    NOT NULL,
    is_default            boolean     NOT NULL DEFAULT true,
    created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_methods_one_default ON payment_methods (account_id) WHERE is_default;

-- Invoices must be kept for the legal retention period even after account deletion,
-- so the account link is set to NULL instead of deleting the row (Part 1, 5.1).
CREATE TABLE invoices (
    id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id    uuid        REFERENCES accounts (id) ON DELETE SET NULL,
    plan_id       text        NOT NULL REFERENCES plans (id),
    amount_cents  integer     NOT NULL CHECK (amount_cents >= 0),
    currency      char(3)     NOT NULL DEFAULT 'EUR',
    status        text        NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'failed', 'refunded')),
    period_start  date        NOT NULL,
    period_end    date        NOT NULL,
    issued_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_account_issued_idx ON invoices (account_id, issued_at DESC);

-- Audit trail of subscription changes (who changed what and when).
CREATE TABLE subscription_events (
    id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id  uuid        NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    event_type  text        NOT NULL CHECK (event_type IN
                    ('created', 'plan_changed', 'cancelled', 'resumed', 'payment_method_changed')),
    from_plan   text        REFERENCES plans (id),
    to_plan     text        REFERENCES plans (id),
    details     jsonb       NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscription_events_account_idx ON subscription_events (account_id, created_at DESC);

-- ---------------------------------------------------------------- watch list ("My list")
-- Kept in PostgreSQL next to the profile (decision recorded in CLAUDE.md).
-- title_id refers to a MongoDB catalogue document (_id), so there is no foreign key.
CREATE TABLE watchlist (
    profile_id  uuid        NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    title_id    text        NOT NULL,
    added_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (profile_id, title_id)
);
