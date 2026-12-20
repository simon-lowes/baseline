import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  extractStoragePathFromUrl,
  isOwnedTrackerImagePath,
  isValidUuid,
} from '../_shared/tracker-image-storage.ts';

/**
 * Delete Account Edge Function
 *
 * Securely deletes a user's account and all associated data.
 * This requires admin privileges (service role key) which is why
 * it must be done server-side.
 *
 * GDPR Article 17 (Right to Erasure) compliant - deletes all user data.
 *
 * Deletion order respects foreign key constraints and audit triggers:
 * 1. Collect tracker IDs and delete owned objects in tracker-images bucket
 * 2. tracker_entries (references trackers and user_id)
 * 3. trackers (references user_id)
 * 4. profiles (references auth.users)
 * 5. audit_log / rate_limits / security_events (purged AFTER deleting user
 *    tables so trigger-created DELETE snapshots in audit_log are also erased)
 * 6. auth.users (the user account itself)
 */

const TRACKER_IMAGES_BUCKET = 'tracker-images';
const STORAGE_LIST_PAGE_SIZE = 100;
const STORAGE_REMOVE_BATCH_SIZE = 100;

// Secure CORS configuration
function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedOrigins = [
    'http://localhost:5173',
    'https://localhost:5173',
    'http://localhost:5174',
    'https://localhost:5174',
    'http://localhost:3000',
    'https://localhost:3000',
    'http://127.0.0.1:5173',
    'https://127.0.0.1:5173',
    Deno.env.get('ALLOWED_ORIGIN'),
  ].filter(Boolean);

  const isAllowed = allowedOrigins.some(allowed => allowed && origin === allowed);

  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : '',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
}

/**
 * Deletes all tracker-images storage objects belonging to the user:
 * - User-scoped directory `<userId>/*`
 * - Legacy root-level objects `tracker-<trackerId>-*` for each owned tracker
 * - Any owned object path referenced in `trackers.image_url`
 */
async function deleteUserTrackerImages(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<number> {
  // Fetch all trackers owned by this user before deleting rows
  const ownedTrackerIds = new Set<string>();
  const pathsToDelete = new Set<string>();
  const trackerPageSize = 1000;
  let trackerOffset = 0;

  while (true) {
    const { data: trackers, error: trackersQueryError } = await supabase
      .from('trackers')
      .select('id, image_url')
      .eq('user_id', userId)
      .range(trackerOffset, trackerOffset + trackerPageSize - 1);

    if (trackersQueryError) {
      throw new Error(`Failed to fetch trackers for storage cleanup: ${trackersQueryError.message}`);
    }

    if (!trackers || trackers.length === 0) {
      break;
    }

    for (const tracker of trackers) {
      if (isValidUuid(tracker.id)) {
        ownedTrackerIds.add(tracker.id);
      }
    }

    for (const tracker of trackers) {
      const extractedPath = extractStoragePathFromUrl(tracker.image_url, TRACKER_IMAGES_BUCKET);
      if (extractedPath && isOwnedTrackerImagePath(extractedPath, userId, ownedTrackerIds)) {
        pathsToDelete.add(extractedPath);
      }
    }

    if (trackers.length < trackerPageSize) {
      break;
    }
    trackerOffset += trackerPageSize;
  }

  // List all objects in user-scoped folder `<userId>/`
  let folderOffset = 0;
  while (true) {
    const { data: files, error: listError } = await supabase.storage
      .from(TRACKER_IMAGES_BUCKET)
      .list(userId, { limit: STORAGE_LIST_PAGE_SIZE, offset: folderOffset });

    if (listError) {
      throw new Error(`Failed to list user tracker images: ${listError.message}`);
    }

    if (!files || files.length === 0) {
      break;
    }

    for (const file of files) {
      // Skip virtual folder placeholders (null id)
      if (!file.name || file.id === null) continue;
      const fullPath = `${userId}/${file.name}`;
      if (isOwnedTrackerImagePath(fullPath, userId, ownedTrackerIds)) {
        pathsToDelete.add(fullPath);
      }
    }

    if (files.length < STORAGE_LIST_PAGE_SIZE) {
      break;
    }
    folderOffset += STORAGE_LIST_PAGE_SIZE;
  }

  // List legacy root-level objects (`tracker-<trackerId>-<timestamp>.<ext>`) for each owned tracker
  for (const trackerId of ownedTrackerIds) {
    let legacyOffset = 0;
    const prefix = `tracker-${trackerId}-`;

    while (true) {
      const { data: files, error: legacyListError } = await supabase.storage
        .from(TRACKER_IMAGES_BUCKET)
        .list('', {
          limit: STORAGE_LIST_PAGE_SIZE,
          offset: legacyOffset,
          search: prefix,
        });

      if (legacyListError) {
        throw new Error(`Failed to list legacy tracker images: ${legacyListError.message}`);
      }

      if (!files || files.length === 0) {
        break;
      }

      for (const file of files) {
        if (!file.name || file.id === null) continue;
        if (isOwnedTrackerImagePath(file.name, userId, ownedTrackerIds)) {
          pathsToDelete.add(file.name);
        }
      }

      if (files.length < STORAGE_LIST_PAGE_SIZE) {
        break;
      }
      legacyOffset += STORAGE_LIST_PAGE_SIZE;
    }
  }

  const allPaths = Array.from(pathsToDelete);
  for (let i = 0; i < allPaths.length; i += STORAGE_REMOVE_BATCH_SIZE) {
    const batch = allPaths.slice(i, i + STORAGE_REMOVE_BATCH_SIZE);
    const { error: removeError } = await supabase.storage
      .from(TRACKER_IMAGES_BUCKET)
      .remove(batch);

    if (removeError) {
      throw new Error(`Failed to delete tracker images from storage: ${removeError.message}`);
    }
  }

  return allPaths.length;
}

/**
 * Purges audit_log rows (including trigger-created DELETE snapshots) and
 * associated per-user operational rows via the service_role-only SQL RPC.
 * Falls back to direct service_role table deletes only if the RPC is not yet deployed.
 */
async function purgeUserAuditData(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<number> {
  const { data: rpcCount, error: rpcError } = await supabase.rpc('purge_user_audit_data', {
    p_user_id: userId,
  });

  if (!rpcError) {
    return typeof rpcCount === 'number' ? rpcCount : 0;
  }

  // Fallback only when RPC does not exist yet in the target database (PGRST202)
  if (rpcError.code !== 'PGRST202') {
    throw new Error(`Failed to purge user audit data: ${rpcError.message}`);
  }

  console.warn('purge_user_audit_data RPC not found, falling back to direct table cleanup');

  const { error: auditError, count: auditCount } = await supabase
    .from('audit_log')
    .delete({ count: 'exact' })
    .or(
      `changed_by.eq.${userId},record_id.eq.${userId},old_data->>user_id.eq.${userId},new_data->>user_id.eq.${userId}`
    );

  if (auditError) {
    throw new Error(`Failed to purge audit_log: ${auditError.message}`);
  }

  // Best-effort cleanup for auxiliary operational tables
  const { error: rateLimitError } = await supabase
    .from('rate_limits')
    .delete()
    .eq('user_id', userId);
  if (rateLimitError) {
    console.warn('Failed to purge rate_limits rows:', rateLimitError.message);
  }

  const { error: securityEventError } = await supabase
    .from('security_events')
    .delete()
    .eq('user_id', userId);
  if (securityEventError) {
    console.warn('Failed to purge security_events rows:', securityEventError.message);
  }

  return auditCount ?? 0;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // Only allow POST requests
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    console.log('=== delete-account function start ===');

    // Get environment variables
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured');
    }

    // Extract and validate authorization header
    const authHeader = req.headers.get('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.*)$/i);

    if (!match) {
      return new Response(
        JSON.stringify({ error: 'Missing or invalid Authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const userToken = match[1];

    // Verify token and fetch user
    const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${userToken}`,
        'apikey': supabaseServiceKey,
      },
    });

    if (!userResp.ok) {
      console.error('Failed to verify user token:', userResp.status);
      return new Response(
        JSON.stringify({ error: 'Invalid user token' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const user = await userResp.json();
    const userId = user?.id;

    if (!isValidUuid(userId)) {
      return new Response(
        JSON.stringify({ error: 'Could not determine valid user id' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Deleting account for user: ${userId}`);

    // Use service role client to bypass RLS and perform deletions
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // 1. Delete all tracker-images storage objects owned by this user BEFORE deleting tracker rows
    const deletedStorageObjects = await deleteUserTrackerImages(supabase, userId);
    console.log(`Deleted ${deletedStorageObjects} tracker image storage objects`);

    // 2. Delete all tracker entries for this user
    const { error: entriesError, count: entriesCount } = await supabase
      .from('tracker_entries')
      .delete({ count: 'exact' })
      .eq('user_id', userId);

    if (entriesError) {
      console.error('Error deleting tracker_entries:', entriesError);
      throw new Error(`Failed to delete tracker entries: ${entriesError.message}`);
    }
    console.log(`Deleted ${entriesCount ?? 0} tracker entries`);

    // 3. Delete all trackers for this user
    const { error: trackersError, count: trackersCount } = await supabase
      .from('trackers')
      .delete({ count: 'exact' })
      .eq('user_id', userId);

    if (trackersError) {
      console.error('Error deleting trackers:', trackersError);
      throw new Error(`Failed to delete trackers: ${trackersError.message}`);
    }
    console.log(`Deleted ${trackersCount ?? 0} trackers`);

    // 4. Delete the user's profile
    const { error: profileError } = await supabase
      .from('profiles')
      .delete()
      .eq('id', userId);

    if (profileError) {
      // Profile might not exist, log but don't fail
      console.warn('Error deleting profile (may not exist):', profileError);
    } else {
      console.log('Deleted profile');
    }

    // 5. Purge audit_log (including DELETE snapshots created by triggers in steps 2-4),
    //    rate_limits, and security_events for this user
    const purgedAuditRows = await purgeUserAuditData(supabase, userId);
    console.log(`Purged ${purgedAuditRows} audit_log rows`);

    // 6. Delete the auth user
    const { error: authError } = await supabase.auth.admin.deleteUser(userId);

    if (authError) {
      console.error('Error deleting auth user:', authError);
      throw new Error(`Failed to delete auth user: ${authError.message}`);
    }
    console.log('Deleted auth user');

    console.log('=== delete-account function complete ===');

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Account deleted successfully',
        deleted: {
          entries: entriesCount ?? 0,
          trackers: trackersCount ?? 0,
          storageObjects: deletedStorageObjects,
          auditLogs: purgedAuditRows,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('delete-account error:', error);
    return new Response(
      JSON.stringify({
        error: 'Failed to delete account',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
