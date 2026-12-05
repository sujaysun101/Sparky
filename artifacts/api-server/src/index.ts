import app from "./app";
import { logger } from "./lib/logger";
import { query } from "./lib/store";

async function ensureAdminTables() {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS site_settings (
        id text PRIMARY KEY,
        maintenance_mode boolean NOT NULL DEFAULT false,
        ai_enabled boolean NOT NULL DEFAULT true,
        guest_access_enabled boolean NOT NULL DEFAULT true,
        max_projects_per_workspace integer NOT NULL DEFAULT 10,
        max_runs_per_10min integer NOT NULL DEFAULT 15,
        announcement_banner text,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO site_settings (id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

      CREATE TABLE IF NOT EXISTS activity_logs (
        id text PRIMARY KEY,
        actor_hash text NOT NULL,
        actor_kind text NOT NULL,
        event_type text NOT NULL,
        status text NOT NULL DEFAULT 'ok',
        metadata jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS activity_logs_created_idx ON activity_logs (created_at);
      CREATE INDEX IF NOT EXISTS activity_logs_actor_idx ON activity_logs (actor_hash);
      CREATE INDEX IF NOT EXISTS activity_logs_event_idx ON activity_logs (event_type);

      CREATE TABLE IF NOT EXISTS suspended_actors (
        actor_hash text PRIMARY KEY,
        reason text NOT NULL DEFAULT 'Suspended by administrator',
        suspended_at timestamptz NOT NULL DEFAULT now()
      );

      -- drizzle-kit push cannot diff a CHECK constraint, so widen the ledger
      -- action set here. This keeps admin demo rows writable on a database that
      -- was created before admin_free existed.
      -- Project rows created before tutor model selection existed need the
      -- columns added. drizzle-kit push handles fresh databases; this keeps an
      -- already-deployed database readable on startup.
      DO $$
      BEGIN
        IF to_regclass('public.projects') IS NOT NULL THEN
          ALTER TABLE projects ADD COLUMN IF NOT EXISTS ai_provider text;
          ALTER TABLE projects ADD COLUMN IF NOT EXISTS ai_model text;
        END IF;
      END $$;

      DO $$
      BEGIN
        IF to_regclass('public.assist_ledger') IS NOT NULL THEN
          ALTER TABLE assist_ledger DROP CONSTRAINT IF EXISTS assist_ledger_action_check;
          ALTER TABLE assist_ledger ADD CONSTRAINT assist_ledger_action_check
            CHECK (action IN ('hint','explain','solution','generate','hint_free','earn','refund','grant','admin_free'));
        END IF;
      END $$;
    `);
    logger.info("Admin and telemetry tables verified");
  } catch (err) {
    logger.warn({ err }, "Failed to auto-verify admin tables on startup");
  }
}

void ensureAdminTables();

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
