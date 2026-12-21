/**
 * Unit tests for useOfflineQueue React StrictMode mount/cleanup safety (M-1).
 *
 * Verifies that React 18/19 StrictMode's mount -> effect -> cleanup -> remount
 * double-invocation never wipes persisted offline health entries from localStorage.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { PainEntry } from '@/types/pain-entry';
import type { QueuedEntry } from '@/hooks/useOfflineQueue';

class SpyStorage implements Storage {
  private store = new Map<string, string>();
  public removeItemCalls: string[] = [];
  public setItemCalls: Array<{ key: string; value: string }> = [];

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
    this.removeItemCalls.push(key);
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.setItemCalls.push({ key, value: String(value) });
    this.store.set(key, String(value));
  }
}

function makePainEntry(id: string): PainEntry {
  return {
    id,
    user_id: 'user-1',
    tracker_id: 'tracker-1',
    timestamp: 1_700_000_000_000,
    intensity: 6,
    locations: ['neck'],
    notes: `Offline entry ${id}`,
    triggers: ['stress'],
    hashtags: [],
  };
}

function createStrictModeHookRunner<TResult>() {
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

  function render(hookFn: () => TResult): TResult {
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

  /**
   * Simulates React 18/19 StrictMode initial double-invoke:
   * render -> mount effects -> run cleanups -> remount effects -> re-render
   */
  function mountStrictMode(hookFn: () => TResult): TResult {
    // Pass 1: mount & run effects
    render(hookFn);

    // StrictMode simulated unmount: run all cleanups
    for (const effect of effects) {
      if (typeof effect.cleanup === 'function') {
        effect.cleanup();
        effect.cleanup = undefined;
      }
    }

    // StrictMode simulated remount: re-run all effects
    for (const effect of effects) {
      effect.cleanup = effect.fn();
    }

    // Return latest rendered snapshot
    return render(hookFn);
  }

  return { reactMock, render, mountStrictMode };
}

describe('useOfflineQueue StrictMode mount safety (M-1)', () => {
  let storage: SpyStorage;

  beforeEach(() => {
    vi.resetModules();
    storage = new SpyStorage();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => {
    vi.doUnmock('react');
    vi.unstubAllGlobals();
  });

  it('does NOT wipe persisted offline entries during React StrictMode double-mount', async () => {
    const seeded: QueuedEntry[] = [
      {
        entry: makePainEntry('offline-1'),
        status: 'pending',
        queuedAt: 1_700_000_000_000,
        attempts: 0,
      },
      {
        entry: makePainEntry('offline-2'),
        status: 'syncing', // interrupted mid-sync before reload
        queuedAt: 1_700_000_010_000,
        attempts: 1,
      },
    ];

    storage.setItem('baseline-offline-queue', JSON.stringify(seeded));
    storage.removeItemCalls = [];

    const runner = createStrictModeHookRunner<
      ReturnType<typeof import('@/hooks/useOfflineQueue').useOfflineQueue>
    >();
    vi.doMock('react', () => runner.reactMock);

    const { useOfflineQueue, QUEUE_STORAGE_KEY } = await import('@/hooks/useOfflineQueue');
    const hook = runner.mountStrictMode(useOfflineQueue);

    // Never wiped storage during StrictMode mount/remount
    expect(storage.removeItemCalls).toHaveLength(0);

    // Both entries preserved and interrupted 'syncing' entry reset to 'pending'
    expect(hook.queue).toHaveLength(2);
    expect(hook.queue[0].entry.id).toBe('offline-1');
    expect(hook.queue[0].status).toBe('pending');
    expect(hook.queue[1].entry.id).toBe('offline-2');
    expect(hook.queue[1].status).toBe('pending');

    // Persisted storage still holds both entries
    const persisted = JSON.parse(storage.getItem(QUEUE_STORAGE_KEY) ?? '[]') as QueuedEntry[];
    expect(persisted).toHaveLength(2);
    expect(persisted.map((item) => item.status)).toEqual(['pending', 'pending']);
  });

  it('does not call removeItem on mount when storage is empty or malformed', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    storage.setItem('baseline-offline-queue', '{corrupt json');
    storage.removeItemCalls = [];

    const runner = createStrictModeHookRunner<
      ReturnType<typeof import('@/hooks/useOfflineQueue').useOfflineQueue>
    >();
    vi.doMock('react', () => runner.reactMock);

    const { useOfflineQueue } = await import('@/hooks/useOfflineQueue');
    const hook = runner.mountStrictMode(useOfflineQueue);

    expect(hook.queue).toEqual([]);
    expect(storage.removeItemCalls).toHaveLength(0);
    errorSpy.mockRestore();
  });

  it('persists new entries and removes storage key once queue is explicitly emptied', async () => {
    const runner = createStrictModeHookRunner<
      ReturnType<typeof import('@/hooks/useOfflineQueue').useOfflineQueue>
    >();
    vi.doMock('react', () => runner.reactMock);

    const { useOfflineQueue, QUEUE_STORAGE_KEY } = await import('@/hooks/useOfflineQueue');
    let hook = runner.mountStrictMode(useOfflineQueue);
    expect(hook.queue).toHaveLength(0);

    hook.addToQueue(makePainEntry('offline-new'));
    hook = runner.render(useOfflineQueue);
    expect(hook.queue).toHaveLength(1);
    expect(storage.getItem(QUEUE_STORAGE_KEY)).toContain('offline-new');

    hook.removeFromQueue('offline-new');
    hook = runner.render(useOfflineQueue);
    expect(hook.queue).toHaveLength(0);
    expect(storage.getItem(QUEUE_STORAGE_KEY)).toBeNull();
    expect(storage.removeItemCalls).toContain(QUEUE_STORAGE_KEY);
  });
});
