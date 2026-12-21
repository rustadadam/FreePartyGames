// Screenshots are evidence, not checks. Headless Chrome on a busy CI runner
// sometimes refuses a capture ("Unable to capture screenshot"); one retry after
// a short pause clears it, and a second refusal is logged and skipped rather
// than failing the run, since no layout or console check depends on the file.
import type { Page } from 'playwright';
import { sleep } from '../lib/wrangler';

export async function shoot(page: Page, path: string, fullPage = false): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await page.screenshot({ path, fullPage });
      return true;
    } catch (err) {
      if (attempt === 1) {
        console.warn(`  screenshot skipped (${path}): ${(err as Error).message.split('\n')[0]}`);
        return false;
      }
      await sleep(500);
    }
  }
  return false;
}
