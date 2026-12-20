/**
 * Unit tests for auth hash preservation in useInvisibleRouter (M-3).
 *
 * Verifies that Supabase auth fragments (access_token, refresh_token,
 * type=recovery, type=magiclink, error_description, etc.) are preserved
 * on initial mount so App.tsx and Supabase auth handlers can process them
 * before the URL is cleaned.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getInitialRouterUrl, hasAuthHashParams } from '@/hooks/useInvisibleRouter';
import { encodeState } from '@/lib/stateEncoder';

describe('useInvisibleRouter auth hash helpers (M-3)', () => {
  it('preserves Supabase auth callback hashes', () => {
    const authHashes = [
      '#access_token=jwt123&refresh_token=ref456&type=magiclink',
      '#access_token=jwt123&type=recovery',
      '#access_token=jwt123&type=signup',
      '#refresh_token=ref456',
      '#type=recovery',
      '#type=magiclink',
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
      '#token_hash=abc123&type=magiclink',
    ];

    for (const hash of authHashes) {
      expect(hasAuthHashParams(hash), `expected auth hash to be detected: ${hash}`).toBe(true);
      expect(getInitialRouterUrl(hash)).toBe(`/${hash}`);
    }
  });

  it('strips non-auth hashes to clean / URL', () => {
    for (const hash of ['', '#', '#top', '#section-2', '#foo=bar']) {
      expect(hasAuthHashParams(hash), `expected non-auth hash to be ignored: ${hash}`).toBe(false);
      expect(getInitialRouterUrl(hash)).toBe('/');
    }
  });
});

describe('useInvisibleRouter hook behavior', () => {
  let replaceStateSpy: ReturnType<typeof vi.fn>;
  let pushStateSpy: ReturnType<typeof vi.fn>;
  let addEventListenerSpy: ReturnType<typeof vi.fn>;
  let removeEventListenerSpy: ReturnType<typeof vi.fn>;

  function createWindowMock(opts: { search?: string; hash?: string; state?: unknown } = {}) {
    replaceStateSpy = vi.fn((state: unknown, _unused: string, url?: string) => {
      mockWindow.history.state = state;
      if (typeof url === 'string') {
        const hashIdx = url.indexOf('#');
        mockWindow.location.hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
      }
    });
    pushStateSpy = vi.fn((state: unknown) => {
      mockWindow.history.state = state;
    });
    addEventListenerSpy = vi.fn();
    removeEventListenerSpy = vi.fn();

    const mockWindow: {
      location: { pathname: string; search: string; hash: string };
      history: {
        state: unknown;
        replaceState: ReturnType<typeof vi.fn>;
        pushState: ReturnType<typeof vi.fn>;
        back: ReturnType<typeof vi.fn>;
      };
      addEventListener: ReturnType<typeof vi.fn>;
      removeEventListener: ReturnType<typeof vi.fn>;
    } = {
      location: {
        pathname: '/',
        search: opts.search ?? '',
        hash: opts.hash ?? '',
      },
      history: {
        state: opts.state ?? null,
        replaceState: replaceStateSpy,
        pushState: pushStateSpy,
        back: vi.fn(),
      },
      addEventListener: addEventListenerSpy,
      removeEventListener: removeEventListenerSpy,
    };

    vi.stubGlobal('window', mockWindow);
    return mockWindow;
  }

  function createHookRunner() {
    const states: unknown[] = [];
    const refs: Array<{ current: unknown }> = [];
    const effects: Array<{
      fn: () => void | (() => void);
      deps?: unknown[];
      prevDeps?: unknown[];
      cleanup?: void | (() => void);
    }> = [];

    let stateIdx = 0;
    let refIdx = 0;
    let effectIdx = 0;

    const reactMock = {
      useState: (init: unknown) => {
        const idx = stateIdx++;
        if (!(idx in states)) {
          states[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
        }
        const setter = (next: unknown) => {
          states[idx] =
            typeof next === 'function'
              ? (next as (prev: unknown) => unknown)(states[idx])
              : next;
        };
        return [states[idx], setter];
      },
      useRef: (init: unknown) => {
        const idx = refIdx++;
        if (!(idx in refs)) {
          refs[idx] = { current: init };
        }
        return refs[idx];
      },
      useEffect: (fn: () => void | (() => void), deps?: unknown[]) => {
        const idx = effectIdx++;
        const existing = effects[idx];
        effects[idx] = {
          fn,
          deps,
          prevDeps: existing?.prevDeps,
          cleanup: existing?.cleanup,
        };
      },
      useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
    };

    function depsChanged(prev?: unknown[], next?: unknown[]): boolean {
      if (!prev || !next) return true;
      if (prev.length !== next.length) return true;
      return next.some((item, i) => !Object.is(item, prev[i]));
    }

    function render<T>(hookFn: () => T): T {
      stateIdx = 0;
      refIdx = 0;
      effectIdx = 0;
      const result = hookFn();
      for (const effect of effects) {
        if (depsChanged(effect.prevDeps, effect.deps)) {
          if (typeof effect.cleanup === 'function') {
            effect.cleanup();
          }
          effect.cleanup = effect.fn();
          effect.prevDeps = effect.deps;
        }
      }
      return result;
    }

    return { reactMock, render };
  }

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock('react');
    vi.unstubAllGlobals();
  });

  it('preserves window.location.hash on mount when Supabase error_description is present', async () => {
    const authHash = '#error=access_denied&error_code=403&error_description=Email+link+is+invalid+or+has+expired';
    const mockWindow = createWindowMock({ hash: authHash });

    const runner = createHookRunner();
    vi.doMock('react', () => runner.reactMock);

    const { useInvisibleRouter } = await import('@/hooks/useInvisibleRouter');
    runner.render(useInvisibleRouter);

    expect(replaceStateSpy).toHaveBeenCalledWith({ view: 'dashboard' }, '', `/${authHash}`);
    expect(mockWindow.location.hash).toBe(authHash);
  });

  it('preserves window.location.hash on mount when access_token / type=recovery is present', async () => {
    const authHash = '#access_token=abc&refresh_token=def&type=recovery';
    const mockWindow = createWindowMock({ hash: authHash });

    const runner = createHookRunner();
    vi.doMock('react', () => runner.reactMock);

    const { useInvisibleRouter } = await import('@/hooks/useInvisibleRouter');
    runner.render(useInvisibleRouter);

    expect(replaceStateSpy).toHaveBeenCalledWith({ view: 'dashboard' }, '', `/${authHash}`);
    expect(mockWindow.location.hash).toBe(authHash);
  });

  it('preserves auth hash even when decoding a shared ?s= link on load', async () => {
    const authHash = '#access_token=abc&type=magiclink';
    const encoded = encodeState({ view: 'analytics' });
    const mockWindow = createWindowMock({ search: `?s=${encoded}`, hash: authHash });

    const runner = createHookRunner();
    vi.doMock('react', () => runner.reactMock);

    const { useInvisibleRouter } = await import('@/hooks/useInvisibleRouter');
    const router = runner.render(useInvisibleRouter);

    expect(router.currentView).toBe('analytics');
    expect(mockWindow.location.hash).toBe(authHash);
  });

  it('cleans non-auth URLs to / and registers popstate listener only once across navigations', async () => {
    const mockWindow = createWindowMock({ hash: '#ignored-section' });

    const runner = createHookRunner();
    vi.doMock('react', () => runner.reactMock);

    const { useInvisibleRouter } = await import('@/hooks/useInvisibleRouter');
    let router = runner.render(useInvisibleRouter);

    expect(replaceStateSpy).toHaveBeenCalledWith({ view: 'dashboard' }, '', '/');
    expect(mockWindow.location.hash).toBe('');
    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);

    // Navigating should not tear down and re-register popstate
    router.navigate({ view: 'analytics' });
    router = runner.render(useInvisibleRouter);
    expect(router.currentView).toBe('analytics');
    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(removeEventListenerSpy).toHaveBeenCalledTimes(0);
  });
});
