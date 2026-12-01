import { createRequire } from 'node:module'

import type { Page } from '@playwright/test'

// Accessibility check in the real browser (CLAUDE.md: "Run axe in component and E2E tests"). It injects
// axe-core, which the component tests already use through vitest-axe, and returns the violations found
// under WCAG 2.0 to 2.2 level A and AA rules.
const axeSource = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

type Violation = { id: string; impact: string | null | undefined; help: string; nodes: Array<{ target: unknown[]; html: string; any: Array<{ message: string }> }> }

export async function axeViolations(page: Page, within?: string): Promise<string[]> {
  await page.addScriptTag({ path: axeSource })
  const violations = await page.evaluate(
    async ({ context }) => {
      const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: Violation[] }> } }).axe
      const result = await axe.run(context ?? document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
      return result.violations
    },
    { context: within ?? null },
  )
  // what failed, where, and axe's own words about it (for contrast: the two colours and the ratio)
  return violations.flatMap((v) => v.nodes.slice(0, 4).map((n) => `${v.id} (${v.impact ?? 'n/a'}) ${n.target.join(' ')}: ${n.any[0]?.message ?? v.help} | ${n.html.slice(0, 140)}`))
}
