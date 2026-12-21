/**
 * Edge Function Security Tests
 *
 * Static analysis of all edge function source files.
 * Verifies security invariants: auth enforcement, CORS allowlists,
 * error sanitisation, and prompt sanitizer usage.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const FUNCTIONS_DIR = resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Explicit function list — adding a function without updating here = failure
// ---------------------------------------------------------------------------
const EDGE_FUNCTIONS = [
  'backfill-tracker-images',
  'check-ambiguity',
  'create-default-tracker',
  'datamuse-lookup',
  'delete-account',
  'generate-tracker-config',
  'generate-tracker-fields',
  'generate-tracker-image',
  'suggest-note-chips',
  'validate-tracker-fields',
] as const;

// Functions that call Gemini / AI APIs
const AI_FUNCTIONS = [
  'check-ambiguity',
  'generate-tracker-config',
  'generate-tracker-fields',
  'generate-tracker-image',
  'backfill-tracker-images',
  'suggest-note-chips',
] as const;

/** Read the index.ts for a given function name. */
function readFn(name: string): string {
  const path = resolve(FUNCTIONS_DIR, name, 'index.ts');
  return readFileSync(path, 'utf-8');
}

// ---------------------------------------------------------------------------
// 0. Function list integrity
// ---------------------------------------------------------------------------
describe('function list integrity', () => {
  it('all listed functions exist on disk', () => {
    for (const fn of EDGE_FUNCTIONS) {
      const path = resolve(FUNCTIONS_DIR, fn, 'index.ts');
      expect(existsSync(path), `${fn}/index.ts should exist`).toBe(true);
    }
  });

  it('no unlisted functions exist (excluding _shared and __tests__)', () => {
    const dirs = readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_') && d.name !== '__tests__')
      .map((d) => d.name);

    const listed = new Set<string>(EDGE_FUNCTIONS);
    const unlisted = dirs.filter((d) => !listed.has(d));
    expect(
      unlisted,
      'Unlisted edge functions found: ' + unlisted.join(', ') + '. Add them to EDGE_FUNCTIONS in this test.',
    ).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 1. Auth enforcement — every function checks auth header + returns 401
// ---------------------------------------------------------------------------
describe('auth enforcement', () => {
  it.each([...EDGE_FUNCTIONS])('%s checks authorization header', (fn) => {
    const source = readFn(fn);
    expect(source).toMatch(/headers\.get\s*\(\s*['"]authorization['"]\s*\)/i);
  });

  it.each([...EDGE_FUNCTIONS])('%s returns 401 for missing/invalid auth', (fn) => {
    const source = readFn(fn);
    // Strengthened: a bare '401' substring (e.g. in a comment or error map) is
    // NOT sufficient. Require an actual 401 HTTP status returned from a Response,
    // co-located with the auth check, so the invariant ("missing/invalid auth =>
    // 401 response") is genuinely verified rather than incidentally satisfied.
    expect(source).toMatch(/new\s+Response\b[\s\S]{0,400}?status:\s*401\b/);
  });
});

// ---------------------------------------------------------------------------
// 2. CORS — no wildcard origin; uses allowedOrigins allowlist
// ---------------------------------------------------------------------------
describe('CORS configuration', () => {
  it.each([...EDGE_FUNCTIONS])('%s uses allowedOrigins allowlist (no wildcard ACAO)', (fn) => {
    const source = readFn(fn);
    expect(source).toMatch(/allowedOrigins/);
    // Must NOT have a bare '*' as Access-Control-Allow-Origin value
    expect(source).not.toMatch(/['"]Access-Control-Allow-Origin['"]\s*:\s*['"]\*['"]/);
  });
});

// ---------------------------------------------------------------------------
// 3. Error sanitisation — no external API error text in responses
// ---------------------------------------------------------------------------
describe('error sanitisation', () => {
  it.each([...AI_FUNCTIONS])(
    '%s does not expose external API error text in thrown errors or responses',
    (fn) => {
      const source = readFn(fn);

      // Find EVERY variable that captures external response body text via .text(),
      // regardless of the variable name (errorText, text, errBody, detail, ...).
      // Scanning the whole file (not a fixed 3-line window) and matching the
      // captured name (not a hard-coded literal) closes the gaps the old test had.
      const assignRe = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+[\w.$]+\.text\(\)/g;
      const captured = new Set<string>();
      let m: RegExpExecArray | null;
      while ((m = assignRe.exec(source)) !== null) {
        captured.add(m[1]);
      }

      for (const varName of captured) {
        const v = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // (1) Thrown into an Error message
        expect(
          source,
          `${fn}: external error text "${varName}" must not be thrown in an Error`,
        ).not.toMatch(new RegExp(`throw\\s+new\\s+Error\\s*\\([^)]*\\b${v}\\b`));
        // (2) Serialized into a JSON body
        expect(
          source,
          `${fn}: external error text "${varName}" must not be JSON.stringify'd into a response`,
        ).not.toMatch(new RegExp(`JSON\\.stringify\\s*\\([^)]*\\b${v}\\b`));
        // (3) Returned directly as a Response body
        expect(
          source,
          `${fn}: external error text "${varName}" must not be returned in a Response body`,
        ).not.toMatch(new RegExp(`new\\s+Response\\s*\\(\\s*${v}\\b`));
      }
    },
  );
});

// ---------------------------------------------------------------------------
// 4. AI functions use prompt sanitizer
// ---------------------------------------------------------------------------
describe('prompt sanitizer usage', () => {
  it.each([...AI_FUNCTIONS])('%s imports from prompt-sanitizer', (fn) => {
    const source = readFn(fn);
    expect(source).toMatch(/from\s+['"]\.\.\/(_shared\/)?prompt-sanitizer/);
  });
});

// ---------------------------------------------------------------------------
// 5. SECURITY DEFINER + search_path in migrations
// ---------------------------------------------------------------------------
describe('SECURITY DEFINER paired with search_path', () => {
  // Old migrations that created SECURITY DEFINER functions without search_path.
  // These were fixed in subsequent migrations (20251221144612, 20251226083009, 20261220223000).
  // Only the final state matters, but migrations are append-only so old files remain.
  const FIXED_IN_LATER_MIGRATION = new Set([
    '20251221144519_add_user_id_and_rls.sql',       // Fixed in 20251221144612
    '20251225120656_migrate_existing_users_to_trackers.sql', // Fixed in 20251226083009
    '20251225120714_create_tracker_triggers.sql',    // Fixed in 20251226083009
    '20251229195732_add_service_fn_create_default_tracker.sql', // Fixed in 20261220223000
  ]);

  it('every SECURITY DEFINER function in migrations has SET search_path (or is fixed later)', () => {
    const migrationsDir = resolve(FUNCTIONS_DIR, '..', 'migrations');
    if (!existsSync(migrationsDir)) return;

    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql'));

    for (const file of files) {
      if (FIXED_IN_LATER_MIGRATION.has(file)) continue;

      const content = readFileSync(resolve(migrationsDir, file), 'utf-8');
      if (/SECURITY\s+DEFINER/i.test(content)) {
        const blocks = content.split(/(?=CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION)/i);
        for (const block of blocks) {
          // Only check blocks that actually define a function (skip preamble/comments)
          if (
            /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION/i.test(block.trim()) &&
            /SECURITY\s+DEFINER/i.test(block)
          ) {
            expect(
              block,
              'SECURITY DEFINER without search_path in: ' + file,
            ).toMatch(/search_path/i);
          }
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 6. Wave 1 security regressions: tenant scoping, GDPR erasure, RPC & cache lockdown
// ---------------------------------------------------------------------------
describe('Wave 1 security invariants', () => {
  const migrationsDir = resolve(FUNCTIONS_DIR, '..', 'migrations');

  it('backfill-tracker-images scopes SELECT and UPDATE to user_id, clamps batchSize, and uses distributed rate limiting', () => {
    const source = readFn('backfill-tracker-images');
    expect(source).toMatch(/checkDistributedRateLimit/);
    expect(source).toMatch(/parseBackfillBatchSize/);
    expect(source).toMatch(/\.from\s*\(\s*['"]trackers['"]\s*\)[\s\S]*?\.select\b[\s\S]*?\.eq\s*\(\s*['"]user_id['"]\s*,\s*userId\s*\)/);
    expect(source).toMatch(/\.from\s*\(\s*['"]trackers['"]\s*\)[\s\S]*?\.update\b[\s\S]*?\.eq\s*\(\s*['"]id['"]\s*,\s*trackerId\s*\)[\s\S]*?\.eq\s*\(\s*['"]user_id['"]\s*,\s*userId\s*\)/);
    expect(source).not.toMatch(/progress\.errors\.push\s*\([^)]*tracker\.name/);
  });

  it('generate-tracker-image validates trackerId UUID, verifies ownership, and builds user-scoped storage path', () => {
    const source = readFn('generate-tracker-image');
    expect(source).toMatch(/isValidUuid\s*\(\s*trackerId\s*\)/);
    expect(source).toMatch(/\.from\s*\(\s*['"]trackers['"]\s*\)[\s\S]*?\.eq\s*\(\s*['"]id['"]\s*,\s*trackerId\s*\)[\s\S]*?\.eq\s*\(\s*['"]user_id['"]\s*,\s*userId\s*\)/);
    expect(source).toMatch(/buildTrackerImageStoragePath\s*\(\s*userId\s*,\s*trackerId\s*,/);
  });

  it('delete-account cleans up tracker-images storage objects and purges audit_log after user-table deletes', () => {
    const source = readFn('delete-account');
    expect(source).toMatch(/deleteUserTrackerImages/);
    expect(source).toMatch(/purgeUserAuditData/);
    expect(source).toMatch(/purge_user_audit_data/);

    const deleteTrackersIdx = source.indexOf(".from('trackers')");
    const deleteProfilesIdx = source.indexOf(".from('profiles')");
    const purgeCallIdx = source.indexOf('await purgeUserAuditData(');
    const deleteAuthUserIdx = source.indexOf('supabase.auth.admin.deleteUser');

    expect(deleteTrackersIdx).toBeGreaterThan(-1);
    expect(deleteProfilesIdx).toBeGreaterThan(deleteTrackersIdx);
    expect(purgeCallIdx).toBeGreaterThan(deleteProfilesIdx);
    expect(deleteAuthUserIdx).toBeGreaterThan(purgeCallIdx);
  });

  it('create_default_tracker RPC migration sets search_path and restricts EXECUTE to service_role', () => {
    const sql = readFileSync(
      resolve(migrationsDir, '20261220223000_harden_create_default_tracker_rpc.sql'),
      'utf-8',
    );
    expect(sql).toMatch(/SET\s+search_path\s*=\s*''/i);
    expect(sql).toMatch(/INSERT\s+INTO\s+public\.trackers/i);
    expect(sql).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.create_default_tracker\s*\(\s*UUID\s*\)\s+FROM\s+PUBLIC\s*,\s*anon\s*,\s*authenticated/i);
    expect(sql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.create_default_tracker\s*\(\s*UUID\s*\)\s+TO\s+service_role/i);
  });

  it('dictionary_cache lockdown migration drops client INSERT policy and revokes write privileges', () => {
    const sql = readFileSync(
      resolve(migrationsDir, '20261220223200_lockdown_dictionary_cache_writes.sql'),
      'utf-8',
    );
    expect(sql).toMatch(/DROP\s+POLICY\s+IF\s+EXISTS\s+"Authenticated users can insert cache"\s+ON\s+public\.dictionary_cache/i);
    expect(sql).toMatch(/REVOKE\s+INSERT\s*,\s*UPDATE\s*,\s*DELETE[\s\S]*?ON\s+public\.dictionary_cache\s+FROM\s+PUBLIC\s*,\s*anon\s*,\s*authenticated/i);
  });
});
