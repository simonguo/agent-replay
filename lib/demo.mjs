import { blob, edit } from './snapshots.mjs';
import { command } from './record.mjs';

const original = `import type { CartItem } from './types.ts'
import { getDiscount } from './discount.ts'

export function calculateSubtotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0)
}

export function calculateTotal(items: CartItem[], taxRate: number) {
  const subtotal = calculateSubtotal(items)
  const discount = getDiscount(subtotal)
  const tax = subtotal * taxRate

  return subtotal - discount + tax
}

export function formatPrice(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount)
}
`;

const fixed = original.replace(
  `  const tax = subtotal * taxRate

  return subtotal - discount + tax`,
  `
  // Apply discounts before calculating tax
  const taxableAmount = subtotal - discount
  const tax = Math.round(taxableAmount * taxRate * 100) / 100

  const total = taxableAmount + tax
  return Math.round(total * 100) / 100`,
);

export function demo() {
  const cart = 'src/lib/checkout.ts',
    discount = 'src/lib/discount.ts',
    test = 'tests/checkout.test.ts';
  const files = new Map([
    [cart, blob(original)],
    ['src/lib/types.ts', blob('export type CartItem = { price: number; quantity: number }\n')],
    [
      discount,
      blob('export const getDiscount = (amount: number) => amount >= 100 ? amount * 0.1 : 0\n'),
    ],
    [
      'package.json',
      blob(
        JSON.stringify(
          {
            name: 'storefront',
            type: 'module',
            scripts: { test: 'vitest run' },
            devDependencies: { vitest: '^3.2.6' },
          },
          null,
          2,
        ),
      ),
    ],
    [
      test,
      blob(`import { expect, test } from 'vitest'
import { calculateTotal } from '../src/lib/checkout.ts'

test('empty cart', () => {
  expect(calculateTotal([], 0.08)).toBe(0)
})
`),
    ],
  ]);
  const base = [...files],
    events = [];
  function write(at, name, value) {
    const after = blob(value);
    events.push(edit(name, files.get(name), after, at));
    files.set(name, after);
  }
  const run = (at, cmd, output, exit = 0, duration = 1.4) =>
    events.push(command(cmd, output, exit, at, duration));
  const usage = (at, input, output) => events.push({ type: 'usage', at, input, output });
  const suite = 'npm test -- checkout';
  const failure =
    'FAIL  tests/checkout.test.ts > discounts before tax\nAssertionError: expected 98 to be 97.2\n\n- Expected  97.2\n+ Received  98\n\n  at tests/checkout.test.ts:9:56\n  at src/lib/checkout.ts:12:3\n\nTests  1 failed | 1 passed';
  const cases = `
test('discounts before tax', () => {
  expect(calculateTotal([{ price: 100, quantity: 1 }], 0.08)).toBe(97.2)
})
`;
  events.push({
    type: 'note',
    at: 0,
    output: 'Review the checkout total and reproduce the rounding issue.',
    start: true,
  });
  run(49, 'git status --short', 'Working tree clean');
  run(94, 'cat src/lib/checkout.ts', original);
  run(141, suite, '✓ tests/checkout.test.ts\nTests  1 passed', 0, 9.3);
  write(
    214,
    test,
    `import { expect, test } from 'vitest'
import { calculateTotal } from '../src/lib/checkout.ts'

test('empty cart', () => {
  expect(calculateTotal([], 0.08)).toBe(0)
})
` + cases,
  );
  run(286, suite, failure, 1, 18.2);
  run(
    338,
    'cat src/lib/discount.ts',
    'export const getDiscount = (amount: number) => amount >= 100 ? amount * 0.1 : 0',
  );
  usage(365, 12480, 2400);
  write(
    392,
    discount,
    `export function getDiscount(amount: number) {
  return amount >= 100 ? Math.round(amount * 10) / 100 : 0
}
`,
  );
  run(455, suite, failure, 1, 22.5);
  run(502, 'git diff --stat', ' src/lib/discount.ts     | 4 +++-\n tests/checkout.test.ts  | 4 ++++');
  write(582, cart, fixed);
  run(639, suite, '✓ tests/checkout.test.ts (2 tests)\nTests  2 passed', 0, 17.8);
  write(
    715,
    'tests/rounding.test.ts',
    `import { test, expect } from 'vitest'
import { calculateTotal } from '../src/lib/checkout.ts'

test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('rounds %i items', quantity => {
  const result = calculateTotal([{ price: 0.1, quantity }], 0)
  expect(result).toBe(quantity / 10)
})
`,
  );
  const green = [
    '✓ tests/checkout.test.ts > empty cart',
    '✓ tests/checkout.test.ts > discounts before tax',
    ...Array.from({ length: 10 }, (_, i) => '✓ tests/rounding.test.ts > rounds ' + (i + 1) + ' items'),
    'Tests  12 passed',
  ].join('\n');
  run(744, 'npm test', green, 0, 26);
  run(814, 'git diff --check', '');
  usage(855, 26340, 4880);
  write(
    919,
    cart,
    fixed
      .replace('sum + item.price * item.quantity', 'sum + Math.round(item.price * 100) * item.quantity')
      .replace(', 0)', ', 0) / 100'),
  );
  run(987, 'npm test', green, 0, 24);
  run(1023, 'git diff --check', '');
  write(
    1112,
    'CHANGELOG.md',
    '# Changes\n\n- Round checkout amounts to cents and apply discounts before sales tax.\n',
  );
  run(
    1170,
    'git status --short',
    ' M src/lib/checkout.ts\n M src/lib/discount.ts\n M tests/checkout.test.ts\n?? tests/rounding.test.ts\n?? CHANGELOG.md',
  );
  run(1234, 'npm test', green, 0, 22.6);
  events.push({
    type: 'note',
    at: 1280,
    output: 'Updated the checkout calculation, added regression tests and verified all 12 cases.',
  });
  usage(1315, 35842, 6942);
  return {
    id: 'demo',
    title: 'Fix checkout rounding errors',
    project: 'storefront',
    agent: 'Codex',
    branch: 'fix/checkout-totals',
    started: '2026-12-18T10:42:00Z',
    base,
    events,
    duration: 1320,
    skipped: 0,
  };
}
