/**
 * Universal Auth Hook
 *
 * Provides consistent auth state interface regardless of backend (Supabase or Convex).
 * Components should use this hook instead of directly accessing auth providers.
 *
 * This hook uses the active backend setting to determine which auth system to use.
 * For Convex mode, you must use useConvexAuthState hook instead (called from ConvexAuthBridge).
 */

import { useState, useEffect, useCallback } from 'react';
import { auth, activeBackend } from '@/runtime/appRuntime';
import type { AuthUser } from '@/ports/AuthPort';
import {
  clearSessionPersistenceMarkers,
  hasSessionPersistenceMarker,
  isAuthCallbackLocation,
  markSessionPersistent,
} from '@/lib/sessionPersistence';

export interface UseAuthResult {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signOut: () => Promise<void>;
}

/**
 * Supabase auth hook - works with imperative API
 */
export function useSupabaseAuth(): UseAuthResult {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const checkSession = async () => {
      try {
        const isCallback =
          typeof globalThis.location !== 'undefined' &&
          isAuthCallbackLocation(
            globalThis.location.pathname,
            globalThis.location.search,
            globalThis.location.hash
          );

        const session = await Promise.race([
          auth.getSession(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);

        // If this load is completing an auth callback (magic link, email confirmation,
        // password recovery, or OAuth redirect) and Supabase established a session,
        // persist the session marker rather than treating it as an unremembered session.
        if (session?.user && isCallback) {
          markSessionPersistent(true);
          setUser(session.user);
          return;
        }

        // Check "remember me" preference after session retrieval so any auth callback
        // flow that ran concurrently has had a chance to set the marker.
        const hasMarker = hasSessionPersistenceMarker();

        // If the user did NOT check "remember me" the browser-close path stores a
        // sessionStorage flag (which is cleared when the browser closes). When
        // neither flag is present, an existing session means the browser was
        // closed and reopened after a no-remember sign-in: enforce sign-out so the
        // documented "don't keep me signed in" behavior actually takes effect.
        if (session?.user && !hasMarker) {
          console.log('[useAuth] Session present without remember-me flag after browser close; signing out');
          await auth.signOut();
          setUser(null);
          return;
        }

        if (session?.user) {
          setUser(session.user);
        } else {
          setUser(null);
        }
      } catch (error) {
        console.error('[useAuth] Session check failed:', error);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    };

    void checkSession();

    // Subscribe to auth state changes
    const { unsubscribe } = auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  const signOut = useCallback(async () => {
    await auth.signOut();
    // Clear session persistence flags
    clearSessionPersistenceMarkers();
  }, []);

  return {
    user,
    isLoading,
    isAuthenticated: !!user,
    signOut,
  };
}

/**
 * Get the active backend type
 */
export function getActiveBackend() {
  return activeBackend;
}
