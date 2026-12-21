/**
 * Unit tests for session persistence helpers and useSupabaseAuth session checks (H-3).
 *
 * Verifies that magic-link confirmation, password reset, direct sign-up, and
 * auth callback flows persist session markers so useSupabaseAuth does not
 * immediately force sign-out on redirect to `/`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ACTIVE_SESSION_KEY,
  REMEMBER_SESSION_KEY,
  clearSessionPersistenceMarkers,
  hasAuthHashParams,
  hasSessionPersistenceMarker,
  isAuthCallbackLocation,
  markSessionPersistent,
} from '@/lib/sessionPersistence';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

describe('sessionPersistence helpers', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.stubGlobal('sessionStorage', new MemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('markSessionPersistent(true) sets both localStorage and sessionStorage markers', () => {
    expect(hasSessionPersistenceMarker()).toBe(false);

    markSessionPersistent(true);

    expect(localStorage.getItem(REMEMBER_SESSION_KEY)).toBe('true');
    expect(sessionStorage.getItem(ACTIVE_SESSION_KEY)).toBe('true');
    expect(hasSessionPersistenceMarker()).toBe(true);
  });

  it('markSessionPersistent(false) sets sessionStorage only and clears localStorage remember flag', () => {
    localStorage.setItem(REMEMBER_SESSION_KEY, 'true');

    markSessionPersistent(false);

    expect(localStorage.getItem(REMEMBER_SESSION_KEY)).toBeNull();
    expect(sessionStorage.getItem(ACTIVE_SESSION_KEY)).toBe('true');
    expect(hasSessionPersistenceMarker()).toBe(true);
  });

  it('clearSessionPersistenceMarkers removes both markers', () => {
    markSessionPersistent(true);
    expect(hasSessionPersistenceMarker()).toBe(true);

    clearSessionPersistenceMarkers();

    expect(localStorage.getItem(REMEMBER_SESSION_KEY)).toBeNull();
    expect(sessionStorage.getItem(ACTIVE_SESSION_KEY)).toBeNull();
    expect(hasSessionPersistenceMarker()).toBe(false);
  });

  it('detects Supabase auth callback locations across routes, hashes, and PKCE params', () => {
    expect(isAuthCallbackLocation('/auth/confirm', '?token_hash=abc&type=magiclink', '')).toBe(true);
    expect(isAuthCallbackLocation('/reset-password', '?token_hash=abc&type=recovery', '')).toBe(true);
    expect(isAuthCallbackLocation('/', '', '#access_token=jwt&refresh_token=ref&type=magiclink')).toBe(true);
    expect(isAuthCallbackLocation('/', '', '#type=recovery')).toBe(true);
    expect(isAuthCallbackLocation('/', '?code=pkce-code-123', '')).toBe(true);
    expect(isAuthCallbackLocation('/', '', '#error_description=Link+expired')).toBe(true);

    expect(isAuthCallbackLocation('/', '', '')).toBe(false);
    expect(isAuthCallbackLocation('/', '?view=dashboard', '#section')).toBe(false);
  });

  it('hasAuthHashParams distinguishes Supabase auth fragments from ordinary hashes', () => {
    expect(hasAuthHashParams('#access_token=abc')).toBe(true);
    expect(hasAuthHashParams('#refresh_token=xyz')).toBe(true);
    expect(hasAuthHashParams('#type=recovery')).toBe(true);
    expect(hasAuthHashParams('#type=magiclink')).toBe(true);
    expect(hasAuthHashParams('#error_description=Expired')).toBe(true);
    expect(hasAuthHashParams('#heading-1')).toBe(false);
    expect(hasAuthHashParams('')).toBe(false);
  });
});

describe('useSupabaseAuth session marker enforcement', () => {
  const mockGetSession = vi.fn();
  const mockSignOut = vi.fn();
  const mockOnAuthStateChange = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.stubGlobal('sessionStorage', new MemoryStorage());
    vi.stubGlobal('location', { pathname: '/', search: '', hash: '' });
    mockGetSession.mockReset();
    mockSignOut.mockReset().mockResolvedValue({ error: null });
    mockOnAuthStateChange.mockReset().mockReturnValue({ unsubscribe: vi.fn() });
  });

  afterEach(() => {
    vi.doUnmock('react');
    vi.doUnmock('@/runtime/appRuntime');
    vi.unstubAllGlobals();
  });

  async function runUseSupabaseAuth() {
    const states: unknown[] = [];
    const setters: Array<(v: unknown) => void> = [];
    let effectFn: (() => void | (() => void)) | null = null;
    let stateIdx = 0;

    vi.doMock('react', () => ({
      useState: (init: unknown) => {
        const idx = stateIdx++;
        states[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
        const setter = (val: unknown) => {
          states[idx] = typeof val === 'function' ? (val as (p: unknown) => unknown)(states[idx]) : val;
        };
        setters[idx] = setter;
        return [states[idx], setter];
      },
      useEffect: (fn: () => void | (() => void)) => {
        effectFn = fn;
      },
      useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
    }));

    vi.doMock('@/runtime/appRuntime', () => ({
      activeBackend: 'supabase',
      auth: {
        getSession: mockGetSession,
        signOut: mockSignOut,
        onAuthStateChange: mockOnAuthStateChange,
      },
    }));

    const { useSupabaseAuth } = await import('@/hooks/useAuth');
    const result = useSupabaseAuth();
    const runEffect = effectFn as (() => void | (() => void)) | null;
    if (runEffect) {
      runEffect();
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));

    return {
      user: states[0],
      isLoading: states[1],
      signOut: result.signOut,
    };
  }

  it('keeps the user signed in after magic-link / password-reset / direct sign-up sets persistence marker', async () => {
    const fakeUser = { id: 'user-1', email: 'test@example.com' };
    markSessionPersistent(true);
    mockGetSession.mockResolvedValue({ user: fakeUser });

    const { user, isLoading } = await runUseSupabaseAuth();

    expect(mockSignOut).not.toHaveBeenCalled();
    expect(user).toEqual(fakeUser);
    expect(isLoading).toBe(false);
  });

  it('keeps the user signed in for non-remembered active tab session', async () => {
    const fakeUser = { id: 'user-2', email: 'tab@example.com' };
    markSessionPersistent(false);
    mockGetSession.mockResolvedValue({ user: fakeUser });

    const { user } = await runUseSupabaseAuth();

    expect(mockSignOut).not.toHaveBeenCalled();
    expect(user).toEqual(fakeUser);
  });

  it('signs out when a stale session exists with no persistence markers on a normal page load', async () => {
    const fakeUser = { id: 'user-3', email: 'stale@example.com' };
    mockGetSession.mockResolvedValue({ user: fakeUser });

    const { user } = await runUseSupabaseAuth();

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(user).toBeNull();
  });

  it('preserves and marks a freshly established auth callback session (e.g. magiclink hash)', async () => {
    const fakeUser = { id: 'user-4', email: 'magic@example.com' };
    vi.stubGlobal('location', {
      pathname: '/',
      search: '',
      hash: '#access_token=abc&refresh_token=xyz&type=magiclink',
    });
    mockGetSession.mockResolvedValue({ user: fakeUser });

    const { user } = await runUseSupabaseAuth();

    expect(mockSignOut).not.toHaveBeenCalled();
    expect(user).toEqual(fakeUser);
    expect(hasSessionPersistenceMarker()).toBe(true);
  });

  it('clears persistence markers on explicit signOut()', async () => {
    markSessionPersistent(true);
    mockGetSession.mockResolvedValue({ user: { id: 'user-5' } });

    const { signOut } = await runUseSupabaseAuth();
    await signOut();

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(hasSessionPersistenceMarker()).toBe(false);
  });
});

describe('auth completion components wire markSessionPersistent', () => {
  const ROOT = resolve(__dirname, '..', '..', '..');

  function readSrc(relPath: string): string {
    return readFileSync(resolve(ROOT, relPath), 'utf-8');
  }

  it('AuthConfirm sets session persistence after verifyOtp succeeds', () => {
    const content = readSrc('src/components/AuthConfirm.tsx');
    expect(content).toContain("from '@/lib/sessionPersistence'");
    expect(content).toContain('markSessionPersistent(true)');
  });

  it('ResetPassword sets session persistence on recovery verify and password update', () => {
    const content = readSrc('src/components/ResetPassword.tsx');
    expect(content).toContain("from '@/lib/sessionPersistence'");
    expect(content).toContain('markSessionPersistent(true)');
  });

  it('AuthForm sets session persistence for both sign-in and direct sign-up', () => {
    const content = readSrc('src/components/AuthForm.tsx');
    expect(content).toContain("from '@/lib/sessionPersistence'");
    expect(content).toContain('markSessionPersistent(rememberMe)');
    expect(content).toContain('markSessionPersistent(true)');
  });
});
