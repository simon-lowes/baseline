// What the browser measurement renders. Each case is one element (marked data-t) on one
// surface, optionally hovered or focused, measured in every theme.
//
// Fields:
//   id       shown in the report
//   surface  class for the stage behind the element: bg-background, bg-card, bg-popover, bg-muted
//   html     markup; exactly one element carries data-t (the one that is measured)
//   act      'hover' or 'focus' (real pointer / real focus), or omitted
//   kind     'text' (default): text colour against the composited background, needs 4.5
//            'placeholder': the ::placeholder colour, needs 4.5
//            'border': the element's border against its own fill, needs 3
//            'nontext': fill of the element marked data-fg against what is behind it, needs 3
//   info     true = reported but never fails the run (known, accepted design choices)
//
// Class strings for shared components are read from src/components/ui at run time, so the
// audit follows the real components. Classes written by hand here must already exist
// somewhere in src/: Tailwind only generates a utility that the app itself uses.
import { read } from './lib.mjs';

const literals = (file) => [...read(`src/components/${file}`).matchAll(/"([^"\n]{12,})"/g)].map((m) => m[1]);

/** The class string in `file` that contains `marker` (or starts with it, when prefixed with ^). */
function cls(file, marker) {
  const all = literals(file);
  const hit = marker.startsWith('^') ? all.find((s) => s.startsWith(marker.slice(1))) : all.find((s) => s.includes(marker));
  if (!hit) throw new Error(`contrast-audit: no class string matching "${marker}" in src/components/${file}. The component changed; update cases.mjs.`);
  return hit;
}

export function buildCases() {
  const base = cls('ui/button.tsx', 'inline-flex items-center') + ' h-9 px-4 py-2 ';
  const button = (marker) => base + cls('ui/button.tsx', marker);
  const primary = button('^bg-primary');
  const destructive = button('bg-destructive text-white');
  const outline = button('^border bg-background');
  const ghost = button('^hover:bg-accent');
  const badge = cls('ui/badge.tsx', 'inline-flex items-center');
  const input = literals('ui/input.tsx').filter((s) => /border-input|focus-visible|aria-invalid/.test(s)).join(' ');
  const menuItem = cls('ui/dropdown-menu.tsx', 'data-[variant=destructive]:text-destructive');
  const tabsList = cls('ui/tabs.tsx', 'bg-muted text-muted-foreground');
  const tabsTrigger = cls('ui/tabs.tsx', 'data-[state=active]:bg-background');
  const switchTrack = cls('ui/switch.tsx', 'peer data-[state=checked]:bg-primary');
  const switchThumb = cls('ui/switch.tsx', 'pointer-events-none block size-4');
  const text = (classes, label = 'Text') => `<p data-t class="${classes}">${label}</p>`;

  return [
    // Buttons
    { id: 'primary button', surface: 'bg-card', html: `<button data-t class="${primary}">Save</button>` },
    { id: 'primary button :hover on card', surface: 'bg-card', act: 'hover', html: `<button data-t class="${primary}">Save</button>` },
    { id: 'primary button :hover on background', surface: 'bg-background', act: 'hover', html: `<button data-t class="${primary}">Save</button>` },
    { id: 'destructive button', surface: 'bg-card', html: `<button data-t class="${destructive}">Delete</button>` },
    { id: 'destructive button :hover', surface: 'bg-card', act: 'hover', html: `<button data-t class="${destructive}">Delete</button>` },
    { id: 'outline button', surface: 'bg-card', html: `<button data-t class="${outline}">Cancel</button>` },
    { id: 'outline button :hover', surface: 'bg-card', act: 'hover', html: `<button data-t class="${outline}">Cancel</button>` },
    { id: 'ghost button', surface: 'bg-card', html: `<button data-t class="${ghost}">More</button>` },
    { id: 'ghost button :hover', surface: 'bg-card', act: 'hover', html: `<button data-t class="${ghost}">More</button>` },
    { id: 'destructive badge', surface: 'bg-card', html: `<span data-t class="${badge} ${cls('ui/badge.tsx', 'bg-destructive text-white')}">Error</span>` },

    // Menus
    { id: 'menu item :focus', surface: 'bg-popover', act: 'focus', html: `<div data-t tabindex="0" data-variant="default" class="${menuItem}">Item</div>` },
    { id: 'destructive menu item', surface: 'bg-popover', html: `<div data-t tabindex="0" data-variant="destructive" class="${menuItem}">Delete</div>` },
    { id: 'destructive menu item :focus', surface: 'bg-popover', act: 'focus', html: `<div data-t tabindex="0" data-variant="destructive" class="${menuItem}">Delete</div>` },

    // Fields
    { id: 'input text', surface: 'bg-card', html: `<input data-t class="${input}" value="Hello">` },
    { id: 'input placeholder', surface: 'bg-card', kind: 'placeholder', html: `<input data-t class="${input}" placeholder="Hello">` },
    { id: 'input border', surface: 'bg-card', kind: 'border', info: true, html: `<input data-t class="${input}" value="Hello">` },

    // Tabs and switches
    { id: 'tab, inactive', surface: 'bg-background', html: `<div class="${tabsList}"><button data-t data-state="inactive" class="${tabsTrigger}">Tab</button></div>` },
    { id: 'tab, active', surface: 'bg-background', html: `<div class="${tabsList}"><button data-t data-state="active" class="${tabsTrigger}">Tab</button></div>` },
    { id: 'switch off: thumb against track', surface: 'bg-card', kind: 'nontext', html: `<button data-t data-state="unchecked" class="${switchTrack}"><span data-fg data-state="unchecked" class="${switchThumb}"></span></button>` },
    { id: 'switch on: thumb against track', surface: 'bg-card', kind: 'nontext', html: `<button data-t data-state="checked" class="${switchTrack}"><span data-fg data-state="checked" class="${switchThumb}"></span></button>` },

    // Body and muted text
    { id: 'body text on background', surface: 'bg-background', html: text('text-foreground') },
    { id: 'muted text on background', surface: 'bg-background', html: text('text-muted-foreground') },
    { id: 'muted text on card', surface: 'bg-card', html: text('text-muted-foreground') },
    { id: 'muted text on muted', surface: 'bg-muted', html: text('text-muted-foreground') },

    // Red text (errors, delete actions)
    { id: 'red text on background', surface: 'bg-background', html: text('text-destructive', 'Error') },
    { id: 'red text on card', surface: 'bg-card', html: text('text-destructive', 'Error') },
    { id: 'red text on muted', surface: 'bg-muted', html: text('text-destructive', 'Error') },
    { id: 'red text on its 10% tint over background', surface: 'bg-background', html: `<div class="bg-destructive/10">${text('text-destructive', 'Error')}</div>` },
    { id: 'red text on its 10% tint over card', surface: 'bg-card', html: `<div class="bg-destructive/10">${text('text-destructive', 'Error')}</div>` },

    // Brand colour as text (text-primary reads --primary-text, text-accent reads --accent-text)
    { id: 'brand text on background', surface: 'bg-background', html: text('text-primary', 'Link') },
    { id: 'brand text on card', surface: 'bg-card', html: text('text-primary', 'Link') },
    { id: 'brand text on muted', surface: 'bg-muted', html: text('text-primary', 'Link') },
    { id: 'brand text on its 10% tint over card', surface: 'bg-card', html: `<div class="bg-primary/10">${text('text-primary', 'Link')}</div>` },
    { id: 'brand text on its 10% tint over background', surface: 'bg-background', html: `<div class="bg-primary/10">${text('text-primary', 'Link')}</div>` },
    { id: 'accent text on background', surface: 'bg-background', html: text('text-accent', '*') },
    { id: 'accent text on muted', surface: 'bg-muted', html: text('text-accent', '*') },
    { id: 'accent bullet on half-muted panel in a card', surface: 'bg-card', html: `<div class="bg-muted/50">${text('text-accent', '*')}</div>` },
  ];
}
