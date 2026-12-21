/**
 * Session Persistence & Auth Callback Helpers
 *
 * Centralizes management of the "remember me" / active-session storage markers
 * so every auth completion flow (password sign-in, direct sign-up, magic-link
 * confirm, password reset, and hash/OAuth callbacks) persists the session
 * consistently and is not immediately signed out on redirect to `/`.
 */

export const REMEMBER_SESSION_KEY = 'baseline-remember-session';
export const ACTIVE_SESSION_KEY = 'baseline-active-session';

const AUTH_HASH_KEYS = [
  'access_token',
  'refresh_token',
  'token_hash',
  'error_description',
  'error_code',
] as const;

const AUTH_HASH_TYPES = new Set([
  'recovery',
  'magiclink',
  'signup',
  'invite',
  'email_change',
  'email',
]);

const AUTH_COMPLETION_PATHS = new Set(['/auth/confirm', '/reset-password']);

/**
 * Mark the current browser session as intentionally authenticated.
 *
 * - `remember = true` (default): persists across browser restarts via `localStorage`
 *   and marks the current tab active via `sessionStorage`.
 * - `remember = false`: keeps the session alive only for the current browser tab
 *   via `sessionStorage` and removes the persistent `localStorage` marker.
 */
export function markSessionPersistent(remember = true): void {
  try {
    if (remember) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(REMEMBER_SESSION_KEY, 'true');
      }
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_SESSION_KEY, 'true');
      }
    } else {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(REMEMBER_SESSION_KEY);
      }
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(ACTIVE_SESSION_KEY, 'true');
      }
    }
  } catch (error) {
    console.warn('[sessionPersistence] Unable to write session markers:', error);
  }
}

/**
 * Returns true if either the persistent "remember me" marker or the current-tab
 * active-session marker is present.
 */
export function hasSessionPersistenceMarker(): boolean {
  try {
    const rememberSession =
      typeof localStorage !== 'undefined' ? localStorage.getItem(REMEMBER_SESSION_KEY) : null;
    const activeSession =
      typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ACTIVE_SESSION_KEY) : null;
    return Boolean(rememberSession || activeSession);
  } catch {
    return false;
  }
}

/**
 * Clear all session persistence markers (e.g. on explicit sign-out).
 */
export function clearSessionPersistenceMarkers(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(REMEMBER_SESSION_KEY);
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch (error) {
    console.warn('[sessionPersistence] Unable to clear session markers:', error);
  }
}

/**
 * Check whether a URL hash fragment contains Supabase auth parameters
 * (access/refresh tokens, magic link / recovery / signup callbacks, or auth errors).
 */
export function hasAuthHashParams(hash: string): boolean {
  if (!hash || hash === '#') return false;
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);

  for (const key of AUTH_HASH_KEYS) {
    if (params.has(key)) return true;
  }

  const type = params.get('type');
  return type !== null && AUTH_HASH_TYPES.has(type);
}

/**
 * Check whether the current URL is an in-progress auth completion or callback route
 * (e.g. `/auth/confirm`, `/reset-password`, implicit auth hash, or PKCE `?code=`).
 */
export function isAuthCallbackLocation(
  pathname: string,
  search = '',
  hash = ''
): boolean {
  if (AUTH_COMPLETION_PATHS.has(pathname)) return true;
  if (hasAuthHashParams(hash)) return true;

  if (search) {
    const params = new URLSearchParams(search);
    if (params.has('code') || params.has('token_hash')) return true;
  }

  return false;
}
