// One room in real browsers: a TV page (screen role, the host) and N phone pages, each in its
// own browser context. Pages join by a pre-seeded session (name + role, no token yet), so the app
// routes straight into the room exactly as a returning device would, keeping ?autopilot=1.
import type { Browser, BrowserContext, Page } from 'playwright';
import type { FpgHandle } from '../../src/client/dev/simHooks';
import type { Lobby } from '../../src/shared/types';

export interface Size {
  width: number;
  height: number;
}

export const TV_VIEWPORTS: Size[] = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 657 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
];
export const PHONE_VIEWPORTS: Size[] = [
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
];
export const TV_HOME = TV_VIEWPORTS[0];
export const PHONE_HOME = PHONE_VIEWPORTS[2];

export const vpName = (s: Size) => `${s.width}x${s.height}`;

/** Snapshot of window.__fpg without its functions. */
export type FpgState = Omit<FpgHandle, 'host' | 'skip' | 'read' | 'setAutopilot'>;

export interface PageIssue {
  at: number;
  text: string;
}

/** A WebSocket that stays "open" but silently drops every frame both ways (NAT rebind, Wi-Fi handoff). */
interface RoutedSocket {
  dead: boolean;
}

export class SimPage {
  readonly issues: PageIssue[] = [];
  /** Console errors in [from, to] are expected (a chaos window) and not reported. */
  readonly quiet: Array<{ from: number; to: number }> = [];
  private readonly sockets: RoutedSocket[] = [];

  private constructor(
    readonly label: string,
    readonly kind: 'tv' | 'phone',
    readonly context: BrowserContext,
    readonly page: Page,
  ) {
    page.on('console', (m) => {
      if (m.type() === 'error') this.issues.push({ at: Date.now(), text: `console: ${m.text()}` });
    });
    page.on('pageerror', (e) => this.issues.push({ at: Date.now(), text: `pageerror: ${e.message}` }));
  }

  static async open(
    browser: Browser,
    app: string,
    code: string,
    opts: { label: string; kind: 'tv' | 'phone'; name: string; autopilot: boolean; routeSockets?: boolean },
  ): Promise<SimPage> {
    const tv = opts.kind === 'tv';
    const context = await browser.newContext({
      viewport: tv ? TV_HOME : PHONE_HOME,
      deviceScaleFactor: 1,
      hasTouch: !tv,
    });
    // tsx (esbuild keepNames) wraps named functions in page.evaluate callbacks with __name().
    await context.addInitScript('globalThis.__name ??= (f) => f;');
    const session = JSON.stringify({ name: opts.name, role: tv ? 'screen' : 'player' });
    await context.addInitScript(
      ([key, value]) => {
        try {
          if (!localStorage.getItem(key)) localStorage.setItem(key, value);
        } catch {
          /* storage blocked */
        }
      },
      [`fpg:room:${code}`, session] as const,
    );
    const page = await context.newPage();
    const sp = new SimPage(opts.label, opts.kind, context, page);
    if (opts.routeSockets) await sp.routeSockets();
    await page.goto(`${app}/${code}${opts.autopilot ? '?autopilot=1&hold=1' : ''}`);
    await page.waitForFunction(() => window.__fpg?.status === 'open' && !!window.__fpg.lobbyHash, null, { timeout: 30_000 });
    return sp;
  }

  /** Puts this page's room sockets through Playwright, so half-open can be simulated. */
  private async routeSockets(): Promise<void> {
    await this.page.routeWebSocket(/\/ws\//, (ws) => {
      const server = ws.connectToServer();
      const s: RoutedSocket = { dead: false };
      this.sockets.push(s);
      ws.onMessage((m) => {
        if (!s.dead) server.send(m);
      });
      server.onMessage((m) => {
        if (!s.dead) ws.send(m);
      });
      // A dead socket never learns that the other side closed.
      ws.onClose((code, reason) => {
        if (!s.dead) server.close({ code, reason });
      });
      server.onClose((code, reason) => {
        if (!s.dead) ws.close({ code, reason });
      });
    });
  }

  /** Every room socket open now goes silent for good; new connections work normally. */
  killSockets(): void {
    for (const s of this.sockets) s.dead = true;
  }

  get canKillSockets(): boolean {
    return this.sockets.length > 0;
  }

  async state(): Promise<FpgState> {
    return this.page.evaluate(() => {
      const { host: _h, skip: _s, read: _r, setAutopilot: _a, ...rest } = window.__fpg!;
      return JSON.parse(JSON.stringify(rest)) as FpgState;
    });
  }

  async lobby(): Promise<Lobby | null> {
    return this.page.evaluate(() => window.__fpg!.read().lobby);
  }

  async setAutopilot(on: boolean): Promise<void> {
    await this.page.evaluate((v) => window.__fpg!.setAutopilot(v), on);
  }

  async close(): Promise<void> {
    await this.context.close().catch(() => undefined);
  }

  /** Console errors and page errors outside the quiet windows. */
  reportable(): PageIssue[] {
    return this.issues.filter((i) => !this.quiet.some((q) => i.at >= q.from && i.at <= q.to));
  }
}

export class Party {
  private constructor(
    readonly code: string,
    readonly tv: SimPage,
    readonly phones: SimPage[],
  ) {}

  static async open(browser: Browser, app: string, code: string, phones: number, routed: ReadonlySet<number>): Promise<Party> {
    // The TV joins first, so the room runs in screen mode with the TV as host.
    const tv = await SimPage.open(browser, app, code, { label: 'tv', kind: 'tv', name: 'Screen', autopilot: false });
    const list: SimPage[] = [];
    for (let i = 1; i <= phones; i++)
      list.push(
        await SimPage.open(browser, app, code, {
          label: `phone${i}`,
          kind: 'phone',
          name: `Sim ${i}`,
          autopilot: true,
          routeSockets: routed.has(i),
        }),
      );
    return new Party(code, tv, list);
  }

  get pages(): SimPage[] {
    return [this.tv, ...this.phones];
  }

  async host(cmd: unknown): Promise<void> {
    await this.tv.page.evaluate((c) => window.__fpg!.host(c as never), cmd);
  }

  async autopilot(on: boolean, except: ReadonlySet<SimPage> = new Set()): Promise<void> {
    await Promise.all(this.phones.filter((p) => !except.has(p)).map((p) => p.setAutopilot(on)));
  }

  async close(): Promise<void> {
    await Promise.all(this.pages.map((p) => p.close()));
  }
}
