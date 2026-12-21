import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ChartStyle,
  isValidChartId,
  sanitizeChartId,
  sanitizeChartKey,
  isValidCssColor,
  type ChartConfig,
} from '../chart';

describe('ChartStyle CSS injection hardening', () => {
  describe('isValidChartId & sanitizeChartId', () => {
    it('accepts safe chart IDs', () => {
      expect(isValidChartId('chart-r0')).toBe(true);
      expect(isValidChartId('chart_intensity_1')).toBe(true);
      expect(isValidChartId('abc-123_XYZ')).toBe(true);
    });

    it('rejects IDs with CSS selector breakout or HTML injection characters', () => {
      expect(isValidChartId('')).toBe(false);
      expect(isValidChartId('chart-1] { body { display: none } } [data-chart=x')).toBe(false);
      expect(isValidChartId('chart-1; color: red')).toBe(false);
      expect(isValidChartId('chart-1</style><script>alert(1)</script>')).toBe(false);
      expect(isValidChartId('chart-1\nbody{background:red}')).toBe(false);
      expect(isValidChartId('chart 1')).toBe(false);
      expect(isValidChartId('a'.repeat(129))).toBe(false);
    });

    it('sanitizes arbitrary IDs into CSS-safe identifiers', () => {
      expect(sanitizeChartId(':r0:')).toBe('r0');
      expect(sanitizeChartId('«r1»')).toBe('r1');
      expect(sanitizeChartId('bad] { color: red }')).toBe('badcolorred');
      expect(sanitizeChartId('!@#$%^&*()')).toBe('default');
    });
  });

  describe('sanitizeChartKey', () => {
    it('preserves standard config keys', () => {
      expect(sanitizeChartKey('intensity')).toBe('intensity');
      expect(sanitizeChartKey('movingAvg')).toBe('movingAvg');
      expect(sanitizeChartKey('lower-back')).toBe('lower-back');
    });

    it('sanitizes colons and injection payloads into safe CSS custom property tokens', () => {
      expect(sanitizeChartKey('tracker-1:field-2')).toBe('tracker-1-field-2');
      expect(sanitizeChartKey('neck/shoulders (left)')).toBe('neck-shoulders--left-');
      expect(sanitizeChartKey('a: red; } body { background: url(https://evil.com) }')).toMatch(
        /^[a-zA-Z0-9_-]+$/,
      );
      expect(sanitizeChartKey('')).toBeNull();
      expect(sanitizeChartKey(';;;{}')).toBeNull();
    });
  });

  describe('isValidCssColor', () => {
    it.each([
      '#fff',
      '#ffff',
      '#ef4444',
      '#ef444480',
      'red',
      'rebeccapurple',
      'transparent',
      'currentColor',
      'rgb(255, 0, 128)',
      'rgba(255, 0, 128, 0.5)',
      'hsl(210 40% 98%)',
      'hsla(210deg, 40%, 98%, 0.8)',
      'oklch(0.65 0.12 250)',
      'oklch(0.65 0.12 250 / 0.5)',
      'oklab(0.65 -0.1 0.1)',
      'lab(50% 40 59.5)',
      'lch(52.2% 72.2 50)',
      'hwb(194 0% 0%)',
      'var(--chart-1)',
      'var(--chart-1, #ef4444)',
      'hsl(var(--chart-1))',
      'hsl(var(--chart-1) / 0.5)',
    ])('accepts valid CSS color: %s', (color) => {
      expect(isValidCssColor(color)).toBe(true);
    });

    it.each([
      '',
      '   ',
      'red; background: url(https://evil.com/leak)',
      'red } body { display: none',
      'red { color: blue }',
      'red</style><script>alert(1)</script>',
      'url(https://evil.com/track.png)',
      'URL(https://evil.com/track.png)',
      'expression(alert(1))',
      'red\n} body { background: blue',
      'red\r} body { background: blue',
      'var(--x, url(https://evil.com))',
      'rgb(255, 0, 0) !important',
      'rgb(255, 0, 0) url(x)',
      '#ef4444; --evil: 1',
      'red /* comment */',
      '@import url(https://evil.com)',
      'javascript:alert(1)',
      'not a color',
      '#12345',
    ])('rejects unsafe or invalid CSS color: %s', (color) => {
      expect(isValidCssColor(color)).toBe(false);
    });
  });

  describe('<ChartStyle /> rendering', () => {
    it('renders valid CSS variables for safe id and valid colors', () => {
      const config: ChartConfig = {
        intensity: { label: 'Intensity', color: 'oklch(0.65 0.12 250)' },
        trend: { label: 'Trend', theme: { light: '#2563eb', dark: '#60a5fa' } },
      };

      const html = renderToStaticMarkup(
        createElement(ChartStyle, { id: 'chart-test', config }),
      );

      expect(html).toContain('[data-chart=chart-test]');
      expect(html).toContain('--color-intensity: oklch(0.65 0.12 250);');
      expect(html).toContain('--color-trend: #2563eb;');
      expect(html).toContain('--color-trend: #60a5fa;');
    });

    it('returns empty output when chart id contains CSS breakout characters', () => {
      const config: ChartConfig = {
        intensity: { label: 'Intensity', color: '#ef4444' },
      };

      const html = renderToStaticMarkup(
        createElement(ChartStyle, {
          id: 'chart-x] { } body { background: url(https://evil.com) } [data-chart=y',
          config,
        }),
      );

      expect(html).toBe('');
    });

    it('drops malicious color values while preserving valid siblings', () => {
      const config: ChartConfig = {
        safe: { label: 'Safe', color: '#10b981' },
        semicolon: { label: 'Bad1', color: '#fff; background: url(https://evil.com)' },
        braces: { label: 'Bad2', color: 'red } body { display: none' },
        htmlTag: { label: 'Bad3', color: 'red</style><script>alert(1)</script>' },
        newline: { label: 'Bad4', color: 'red\n} body { color: blue' },
        carriageReturn: { label: 'Bad5', color: 'red\r} body { color: blue' },
        urlFunc: { label: 'Bad6', color: 'url(https://evil.com/a.svg)' },
      };

      const html = renderToStaticMarkup(
        createElement(ChartStyle, { id: 'chart-safe', config }),
      );

      expect(html).toContain('--color-safe: #10b981;');
      expect(html).not.toContain('evil.com');
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('display: none');
      expect(html).not.toContain('--color-semicolon');
      expect(html).not.toContain('--color-braces');
      expect(html).not.toContain('--color-htmlTag');
      expect(html).not.toContain('--color-newline');
      expect(html).not.toContain('--color-carriageReturn');
      expect(html).not.toContain('--color-urlFunc');
    });

    it('returns empty output if all configured colors are invalid', () => {
      const config: ChartConfig = {
        injected: {
          label: 'Injected',
          theme: {
            light: 'url(https://evil.com/light)',
            dark: 'red; } body { background: red }',
          },
        },
      };

      const html = renderToStaticMarkup(
        createElement(ChartStyle, { id: 'chart-all-bad', config }),
      );

      expect(html).toBe('');
    });

    it('sanitizes dynamic config keys to prevent CSS breakout', () => {
      const config: ChartConfig = {
        'tracker-1:field-1': { label: 'Interlink', color: '#3b82f6' },
        'x: red; } body { display: none': { label: 'Hostile Key', color: '#ef4444' },
      };

      const html = renderToStaticMarkup(
        createElement(ChartStyle, { id: 'chart-keys', config }),
      );

      expect(html).toContain('--color-tracker-1-field-1: #3b82f6;');
      expect(html).not.toContain('body { display: none');
      expect(html).not.toContain('x: red;');
    });
  });
});
