import 'dotenv/config';
import { Client } from 'pg';

async function main() {
  const adminUrl =
    process.env.POSTGRES_ADMIN_URL ||
    'postgresql://postgres:postgres@localhost:5433/crm_dev';
  const ownerPw = process.env.CRM_OWNER_PASSWORD || 'crm_owner_secret';
  const appPw = process.env.CRM_APP_PASSWORD || 'crm_app_secret';

  const client = new Client({ connectionString: adminUrl });

  try {
    await client.connect();
    console.log('[init-db] Connected to PostgreSQL as superuser.');

    if (process.argv.includes('--reset')) {
      await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
      console.log('[init-db] Schema public reset.');
    }

    // Enable extensions
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    console.log('[init-db] Extension pgcrypto enabled.');

    // Safe role creation / update using format with %L
    await client.query(`
      DO $do$
      DECLARE
        v_owner_pw text := $pw_owner$${ownerPw.replace(/\$/g, '')}$pw_owner$;
        v_app_pw text := $pw_app$${appPw.replace(/\$/g, '')}$pw_app$;
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'crm_owner') THEN
          EXECUTE format('CREATE ROLE crm_owner WITH LOGIN PASSWORD %L CREATEDB', v_owner_pw);
        ELSE
          EXECUTE format('ALTER ROLE crm_owner WITH PASSWORD %L', v_owner_pw);
        END IF;

        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'crm_app') THEN
          EXECUTE format('CREATE ROLE crm_app WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS', v_app_pw);
        ELSE
          EXECUTE format('ALTER ROLE crm_app WITH PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS', v_app_pw);
        END IF;
      END
      $do$;
    `);
    console.log('[init-db] Roles crm_owner and crm_app configured.');

    // Grants
    await client.query(`
      DO $$
      BEGIN
        EXECUTE format('GRANT CONNECT ON DATABASE %I TO crm_owner, crm_app', current_database());
      END
      $$;
      GRANT USAGE, CREATE ON SCHEMA public TO crm_owner;
      GRANT USAGE ON SCHEMA public TO crm_app;
    `);
    console.log('[init-db] Schema grants configured.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[init-db] Failed to initialize database roles:', err);
  process.exit(1);
});
