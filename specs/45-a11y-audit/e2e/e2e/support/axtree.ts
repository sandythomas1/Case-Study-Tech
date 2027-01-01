import type { Page } from '@playwright/test';

// The browser's own accessibility tree (Chromium, through CDP): what a screen reader is given. It
// honours `inert`, which Playwright's ariaSnapshot does not, so the inactive tab screens React
// Navigation keeps mounted behind the current one are left out here, as they are for a screen reader.

type AXValue = { value?: unknown };
type AXNode = {
  nodeId: string;
  ignored: boolean;
  role?: AXValue;
  name?: AXValue;
  properties?: { name: string; value: AXValue }[];
  childIds?: string[];
  parentId?: string;
};

const SKIP = new Set(['generic', 'none', 'LineBreak', 'InlineTextBox', 'GenericContainer', 'paragraph']);
const SHOWN_PROPS = ['focusable', 'focused', 'expanded', 'disabled', 'busy', 'live', 'level', 'modal', 'selected', 'checked', 'required', 'invalid', 'readonly'];

export type AxSummary = { tree: string; unnamedControls: string[]; liveRegions: string[] };

export async function axTree(page: Page): Promise<AxSummary> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: AXNode[] };
  await cdp.detach();
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const root = nodes.find((n) => !n.parentId) ?? nodes[0];
  const lines: string[] = [];
  const unnamedControls: string[] = [];
  const liveRegions: string[] = [];
  const controlRoles = new Set(['button', 'link', 'textbox', 'tab', 'checkbox', 'combobox', 'menuitem', 'switch', 'radio', 'slider']);

  const walk = (node: AXNode, depth: number) => {
    const role = String(node.role?.value ?? '');
    const name = String(node.name?.value ?? '').replace(/\s+/g, ' ').trim();
    const props = (node.properties ?? [])
      .filter((p) => SHOWN_PROPS.includes(p.name) && p.value.value !== false && p.value.value !== 'off' && p.value.value !== undefined)
      .map((p) => (p.value.value === true ? p.name : `${p.name}=${String(p.value.value)}`));
    const shown = !node.ignored && !SKIP.has(role) && !(role === 'StaticText' && name === '');
    let next = depth;
    if (shown) {
      const label = role === 'StaticText' ? `text: ${name}` : `${role}${name ? ` "${name}"` : ''}${props.length ? ` [${props.join(', ')}]` : ''}`;
      lines.push(`${'  '.repeat(depth)}- ${label.slice(0, 220)}`);
      next = depth + 1;
      if (controlRoles.has(role) && !name) unnamedControls.push(`${role} (no accessible name)`);
      const live = (node.properties ?? []).find((p) => p.name === 'live')?.value.value;
      if (['alert', 'status', 'log', 'timer'].includes(role) || (live && live !== 'off')) liveRegions.push(`${role}${name ? ` "${name}"` : ''} live=${String(live ?? 'implicit')}`);
    }
    for (const id of node.childIds ?? []) {
      const child = byId.get(id);
      if (child) walk(child, next);
    }
  };
  walk(root, 0);
  return { tree: lines.join('\n'), unnamedControls, liveRegions };
}
