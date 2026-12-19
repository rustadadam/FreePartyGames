// Lazy-loads a game's UI chunk through the client registry, once per page,
// with silent auto-retries on transient network blips and one-shot stale-deploy recovery.
import { useEffect, useRef, useState } from 'preact/hooks';
import { clientGames } from '../../games/registry.client';
import type { ClientGameModule } from '../gameModule';
import { useRoomClient } from '../net/context';

const AUTO_RETRY_MS = [400, 1000, 2000];
const RELOAD_GUARD_KEY = 'fpg:stale-chunk-reload';
const CURRENT_ENTRY_SRC =
  typeof document !== 'undefined' ? parseModuleEntrySrc(document.head?.innerHTML ?? '') : null;

const loaded = new Map<string, ClientGameModule>();
const loading = new Map<string, Promise<ClientGameModule>>();
let staleCheck: Promise<boolean> | null = null;

function parseModuleEntrySrc(html: string): string | null {
  for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = match[1];
    if (!/\btype=["']module["']/i.test(attrs)) continue;
    const src = attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1];
    if (src) return src;
  }
  return null;
}

/** True only when online and the server's index.html points at a newer entry bundle than ours. */
function isStaleBuild(): Promise<boolean> {
  if (!import.meta.env.PROD || !CURRENT_ENTRY_SRC?.startsWith('/assets/') || typeof fetch === 'undefined') {
    return Promise.resolve(false);
  }
  if (!staleCheck) {
    staleCheck = fetch('/', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return false;
        const nextSrc = parseModuleEntrySrc(await res.text());
        return !!nextSrc && nextSrc !== CURRENT_ENTRY_SRC;
      })
      .catch(() => false)
      .finally(() => {
        staleCheck = null;
      });
  }
  return staleCheck;
}

function claimAutoReload(): boolean {
  if (!CURRENT_ENTRY_SRC) return false;
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === CURRENT_ENTRY_SRC) return false;
    sessionStorage.setItem(RELOAD_GUARD_KEY, CURRENT_ENTRY_SRC);
    return true;
  } catch {
    return false;
  }
}

export function loadGameModule(id: string): Promise<ClientGameModule> | null {
  const importer = clientGames[id];
  if (!importer) return null;
  let p = loading.get(id);
  if (!p) {
    p = importer().then((m) => {
      loaded.set(id, m);
      return m;
    });
    p.catch(() => loading.delete(id)); // allow a retry after a failed chunk fetch
    loading.set(id, p);
  }
  return p;
}

export type GameModuleState = { mod: ClientGameModule | null; error: boolean; retry(): void };

export function useGameModule(id: string | null): GameModuleState {
  const room = useRoomClient();
  const [mod, setMod] = useState<ClientGameModule | null>(id ? (loaded.get(id) ?? null) : null);
  const [error, setError] = useState(false);
  const [tries, setTries] = useState(0);
  const autoAttempts = useRef(0);
  const prevId = useRef(id);
  if (prevId.current !== id) {
    prevId.current = id;
    autoAttempts.current = 0;
  }

  useEffect(() => {
    if (!id) {
      setError(false);
      return setMod(null);
    }
    const ready = loaded.get(id);
    if (ready) {
      setError(false);
      return setMod(ready);
    }
    setMod(null);
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = true;

    const triggerRetry = () => {
      if (!live || inFlight || loaded.has(id)) return;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      setTries((t) => t + 1);
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') triggerRetry();
    };
    window.addEventListener('online', triggerRetry);
    document.addEventListener('visibilitychange', onVisible);

    const p = loadGameModule(id);
    if (!p) {
      inFlight = false;
      setError(true);
    } else {
      p.then(
        (m) => {
          inFlight = false;
          if (!live) return;
          autoAttempts.current = 0;
          setError(false);
          setMod(m);
        },
        () => {
          inFlight = false;
          if (!live) return;
          void isStaleBuild().then((stale) => {
            if (!live) return;
            if (stale && (!room || room.canReload()) && claimAutoReload()) {
              if (room) room.reload(false);
              else location.reload();
              return;
            }
            if (autoAttempts.current < AUTO_RETRY_MS.length) {
              const delay = AUTO_RETRY_MS[autoAttempts.current++];
              timer = setTimeout(triggerRetry, delay);
            } else {
              setError(true);
            }
          });
        },
      );
    }
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', triggerRetry);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, tries, room]);

  return {
    mod,
    error,
    retry: () => {
      autoAttempts.current = 0;
      setError(false);
      setTries((t) => t + 1);
    },
  };
}
