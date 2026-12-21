import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockInsert = vi.fn();
const mockUpdate = vi.fn();
const mockSingle = vi.fn();

vi.mock('@/adapters/supabase/supabaseClient', () => ({
  supabaseClient: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          limit: vi.fn(() => ({
            single: mockSingle,
          })),
        })),
      })),
      insert: mockInsert,
      update: mockUpdate,
    })),
  },
}));

import { lookupWord, clearSessionDictionaryCache } from '../dictionaryService';

describe('dictionaryService', () => {
  beforeEach(() => {
    clearSessionDictionaryCache();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns cached definitions from read-only dictionary_cache without calling external API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    mockSingle.mockResolvedValueOnce({
      data: {
        word: 'migraine',
        definition: 'A recurrent throbbing headache.',
        part_of_speech: 'noun',
        examples: ['She suffers from migraines.'],
        synonyms: ['headache'],
      },
      error: null,
    });

    const result = await lookupWord('  Migraine  ');

    expect(result).toEqual({
      word: 'migraine',
      definition: 'A recurrent throbbing headache.',
      partOfSpeech: 'noun',
      examples: ['She suffers from migraines.'],
      synonyms: ['headache'],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('fetches from external API on cache miss, caches in memory, and never writes to shared dictionary_cache', async () => {
    mockSingle.mockResolvedValue({ data: null, error: { code: 'PGRST116' } });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        {
          word: 'fatigue',
          meanings: [
            {
              partOfSpeech: 'noun',
              definitions: [
                { definition: 'Extreme tiredness.', example: 'He was weak from fatigue.' },
              ],
              synonyms: ['exhaustion'],
            },
          ],
        },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await lookupWord('fatigue');
    const second = await lookupWord('FATIGUE');

    expect(first?.definition).toBe('Extreme tiredness.');
    expect(first?.allDefinitions).toEqual(['(noun) Extreme tiredness.']);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('returns null for blank input without querying Supabase or network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await lookupWord('   ')).toBeNull();
    expect(mockSingle).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
