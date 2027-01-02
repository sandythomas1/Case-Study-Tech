// Side-by-side reference | implementation composites for the #60 comparison (scratch tool).
// Usage: node compose.mjs <refDir> <implDir> <outDir>
import { chromium } from '@playwright/test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const [refDir, implDir, outDir] = process.argv.slice(2);
const map = { web: 'web', m390: 'ios', m412: 'android' };
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
for (const file of readdirSync(implDir).filter((f) => f.startsWith('impl-') && f.endsWith('.png'))) {
  const [, size, num] = file.match(/^impl-(web|m390|m412)-(\d\d)/) ?? [];
  if (!size) continue;
  const ref = readdirSync(refDir).find((f) => f.startsWith(`${map[size]}-${num}-`));
  if (!ref) continue;
  const uri = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
  const w = size === 'web' ? 780 : 420;
  await page.setContent(`<body style="margin:0;background:#888;display:flex;gap:12px;padding:12px;align-items:flex-start;font:14px sans-serif">
    <figure style="margin:0"><figcaption>REF ${ref}</figcaption><img style="width:${w}px" src="${uri(join(refDir, ref))}"></figure>
    <figure style="margin:0"><figcaption>IMPL ${file}</figcaption><img style="width:${w}px" src="${uri(join(implDir, file))}"></figure></body>`);
  await page.waitForLoadState('load');
  await page.screenshot({ path: join(outDir, `cmp-${file.slice(5)}`), fullPage: true });
}
await browser.close();
