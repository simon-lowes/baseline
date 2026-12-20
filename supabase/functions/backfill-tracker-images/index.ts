import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { generateImageWithRetry } from '../_shared/gemini-image.ts';
import { checkDistributedRateLimit, getDistributedRateLimitHeaders } from '../_shared/distributed-rate-limiter.ts';
import { sanitizeForPrompt } from '../_shared/prompt-sanitizer.ts';
import {
  buildTrackerImageStoragePath,
  getSafeImageExtension,
  isValidUuid,
  parseBackfillBatchSize,
} from '../_shared/tracker-image-storage.ts';

// Secure CORS configuration
function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedOrigins = [
    'http://localhost:5173',
    'https://localhost:5173',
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

// Per-image pacing configuration (keeps upstream Gemini requests evenly spaced)
const RATE_LIMIT_DELAY_MS = 6000; // 6 seconds between image generations

interface BackfillProgress {
  totalTrackers: number;
  processedCount: number;
  successCount: number;
  errorCount: number;
  errors: string[];
}

// Per-isolate pacing timestamp (supplemented by distributed rate limiting per user)
let lastGenerationTime = 0;

async function rateLimit(): Promise<void> {
  const now = Date.now();
  const timeSinceLastGeneration = now - lastGenerationTime;

  if (timeSinceLastGeneration < RATE_LIMIT_DELAY_MS) {
    const waitTime = RATE_LIMIT_DELAY_MS - timeSinceLastGeneration;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  lastGenerationTime = Date.now();
}

async function generateImageForTracker(
  userId: string,
  trackerId: string,
  trackerName: string,
  supabase: ReturnType<typeof createClient>,
  geminiApiKey: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isValidUuid(userId) || !isValidUuid(trackerId)) {
      return { success: false, error: 'Invalid tracker identifier' };
    }

    console.log(`Generating image for tracker ${trackerId}`);

    // Apply per-image pacing
    await rateLimit();

    const safeTrackerName = sanitizeForPrompt(trackerName, { maxLength: 50 }).value;

    // Generate image with safety block detection and progressive retry
    const geminiResult = await generateImageWithRetry(safeTrackerName, geminiApiKey);

    if (!geminiResult.success || !geminiResult.imageData) {
      return { success: false, error: 'Image generation failed' };
    }

    const imageData = geminiResult.imageData;
    const extension = getSafeImageExtension(imageData.mimeType);
    if (!extension) {
      console.error('Unsupported generated image MIME type for tracker:', trackerId);
      return { success: false, error: 'Unsupported image format' };
    }

    // Convert base64 to Uint8Array
    const imageBytes = Uint8Array.from(atob(imageData.data), c => c.charCodeAt(0));

    // Build user-scoped storage path from validated UUIDs
    const storagePath = buildTrackerImageStoragePath(userId, trackerId, extension);

    // Upload to Supabase Storage
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('tracker-images')
      .upload(storagePath, imageBytes, {
        contentType: imageData.mimeType,
        cacheControl: '31536000',
      });

    if (uploadError) {
      console.error('Storage upload error for tracker:', trackerId, uploadError.message);
      return { success: false, error: 'Upload failed' };
    }

    // Generate signed URL
    const { data: signedUrlData, error: urlError } = await supabase.storage
      .from('tracker-images')
      .createSignedUrl(uploadData.path, 31536000);

    if (urlError) {
      console.error('Signed URL error for tracker:', trackerId, urlError.message);
      return { success: false, error: 'URL generation failed' };
    }

    // Update tracker scoped strictly to the authenticated owner
    const { error: updateError } = await supabase
      .from('trackers')
      .update({
        image_url: signedUrlData.signedUrl,
        image_generated_at: new Date().toISOString(),
        image_model_name: 'gemini-2.5-flash-image',
        updated_at: new Date().toISOString(),
      })
      .eq('id', trackerId)
      .eq('user_id', userId);

    if (updateError) {
      console.error('Tracker update error for tracker:', trackerId, updateError.message);
      return { success: false, error: 'Update failed' };
    }

    console.log(`Successfully generated and stored image for tracker ${trackerId}`);
    return { success: true };

  } catch (error) {
    console.error('Image generation error for tracker:', trackerId, error);
    return {
      success: false,
      error: 'Image generation failed',
    };
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // JWT Authentication - Require valid user token
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !supabaseServiceKey) {
    console.error('Missing Supabase environment variables');
    return new Response(
      JSON.stringify({ error: 'Server configuration error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.*)$/i);

  if (!match) {
    console.error('Missing or invalid Authorization header');
    return new Response(
      JSON.stringify({ error: 'Missing or invalid Authorization header' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const userToken = match[1];

  // Verify token by fetching user from Supabase Auth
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

  const userData = await userResp.json();
  const userId = userData?.id;
  if (!isValidUuid(userId)) {
    return new Response(
      JSON.stringify({ error: 'Invalid user token' }),
      { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // Distributed rate limiting - 5 backfill invocations per hour per user
  const rateLimitConfig = { maxRequests: 5, windowSeconds: 3600 };
  const distributedLimit = await checkDistributedRateLimit(
    supabaseUrl,
    supabaseServiceKey,
    userId,
    'backfill-tracker-images',
    rateLimitConfig
  );
  const rateLimitHeaders = getDistributedRateLimitHeaders(distributedLimit, rateLimitConfig);

  if (!distributedLimit.allowed) {
    return new Response(
      JSON.stringify({
        error: 'Rate limit exceeded. Please try again later.',
        resetAt: distributedLimit.resetAt.toISOString(),
      }),
      { status: 429, headers: { ...corsHeaders, ...rateLimitHeaders, 'Content-Type': 'application/json' } }
    );
  }

  console.log('=== Backfill Tracker Images Start ===');

  try {
    let body: Record<string, unknown> = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON body' }),
        { status: 400, headers: { ...corsHeaders, ...rateLimitHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const dryRun = body.dryRun === true;
    const batchSize = parseBackfillBatchSize(body.batchSize);

    console.log('Backfill configuration:', { dryRun, batchSize });

    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY');
    if (!GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY not configured');
    }

    // Create Supabase client (reusing env vars from auth section)
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Find only the authenticated caller's trackers that need images
    console.log('Querying caller trackers without images...');
    const { data: trackers, error: queryError } = await supabase
      .from('trackers')
      .select('id, name, image_url')
      .eq('user_id', userId)
      .is('image_url', null)
      .limit(batchSize);

    if (queryError) {
      throw new Error(`Failed to query trackers: ${queryError.message}`);
    }

    if (!trackers || trackers.length === 0) {
      console.log('No trackers need images - backfill complete');
      return new Response(JSON.stringify({
        message: 'No trackers need images',
        progress: {
          totalTrackers: 0,
          processedCount: 0,
          successCount: 0,
          errorCount: 0,
          errors: [],
        },
      }), {
        headers: { ...corsHeaders, ...rateLimitHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log(`Found ${trackers.length} trackers that need images`);

    const progress: BackfillProgress = {
      totalTrackers: trackers.length,
      processedCount: 0,
      successCount: 0,
      errorCount: 0,
      errors: [],
    };

    // Process each of the caller's own trackers
    for (const tracker of trackers) {
      if (dryRun) {
        progress.successCount++;
      } else {
        const result = await generateImageForTracker(
          userId,
          tracker.id,
          tracker.name,
          supabase,
          GEMINI_API_KEY
        );

        if (result.success) {
          progress.successCount++;
        } else {
          progress.errorCount++;
          progress.errors.push(`Tracker ${tracker.id}: ${result.error ?? 'Image generation failed'}`);
        }
      }

      progress.processedCount++;

      // Log progress without tracker names
      const percentComplete = Math.round((progress.processedCount / progress.totalTrackers) * 100);
      console.log(`Progress: ${progress.processedCount}/${progress.totalTrackers} (${percentComplete}%)`);
    }

    console.log('Backfill completed:', {
      totalTrackers: progress.totalTrackers,
      processedCount: progress.processedCount,
      successCount: progress.successCount,
      errorCount: progress.errorCount,
    });

    return new Response(JSON.stringify({
      message: dryRun ? 'Dry run completed' : 'Backfill completed',
      progress,
    }), {
      headers: { ...corsHeaders, ...rateLimitHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('Backfill error:', error);
    return new Response(
      JSON.stringify({
        error: 'Failed to backfill tracker images',
        progress: null,
      }),
      { status: 500, headers: { ...corsHeaders, ...rateLimitHeaders, 'Content-Type': 'application/json' } }
    );
  }
});