// The signature: the room code on a royal parchment letter with a folded QR section and crimson wax seal.
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { Check, Copy } from 'lucide-preact';
import { QR } from '../kit/QR';

export function roomUrl(code: string): string {
  return `${location.origin}/${code}`;
}

export function prettyUrl(code: string): string {
  return `${location.host}/${code}`;
}

export interface TicketProps {
  code: string;
  /** 'vertical': letter top, QR fold below (screen lobby). 'horizontal': QR fold on the right. */
  layout?: 'vertical' | 'horizontal';
  /** The link under the code is a button that copies it (the TV: the host pastes it into a call). */
  copyLink?: boolean;
  /** Hide the QR stub. */
  noQr?: boolean;
  maxPlayers?: number;
  class?: string;
}

export function Ticket({ code, layout = 'vertical', copyLink, noQr, maxPlayers = 30, class: cls }: TicketProps) {
  return (
    <div class={`ticket ticket-${layout}${cls ? ` ${cls}` : ''}`}>
      <div class="ticket-main">
        <span class="ticket-eyebrow">Room code</span>
        <span class="ticket-code" data-must-see="" aria-label={`Room code ${code.split('').join(' ')}`}>
          {code}
        </span>
        {layout === 'vertical' && (copyLink ? <CopyUrl code={code} /> : <span class="ticket-url">{prettyUrl(code)}</span>)}
      </div>
      {!noQr && (
        <div class="ticket-stub">
          <QR value={roomUrl(code)} label={`QR code: join room ${code}`} />
          <span class="ticket-fine">Scan to join · seats {maxPlayers}</span>
        </div>
      )}
    </div>
  );
}

/** The room link as text that copies on tap, for the TV. Sized by its length so it stays on one line when it can. */
function CopyUrl({ code }: { code: string }) {
  const [copied, copy] = useCopy('Copy this invitation link');
  const text = prettyUrl(code);
  return (
    <button
      type="button"
      class="ticket-url ticket-url-copy"
      style={{ '--chars': text.length } as JSX.CSSProperties}
      aria-label={`Copy room link ${text}`}
      onClick={() => copy(roomUrl(code))}
    >
      <span class="ticket-url-host">{location.host}</span>
      <span class="ticket-url-tail">
        /{code}
        {copied ? <Check class="ticket-url-icon" aria-hidden="true" strokeWidth={3} /> : <Copy class="ticket-url-icon" aria-hidden="true" strokeWidth={2.5} />}
      </span>
    </button>
  );
}

/** Clipboard write with a 2 s "copied" flag; where the clipboard is blocked it falls back to a prompt. */
function useCopy(promptText: string): [boolean, (text: string) => Promise<void>] {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt(promptText, text);
    }
  };
  return [copied, copy];
}

/** Small header stub with the code (phones). */
export function TicketStub({ code }: { code: string }) {
  return (
    <span class="ticket-mini" aria-label={`Room ${code}`}>
      {code}
    </span>
  );
}

/** Share the room link: Web Share where available, else copy. */
export function ShareButton({ code, class: cls }: { code: string; class?: string }) {
  const [copied, copy] = useCopy('Copy this invitation link');
  const share = async () => {
    const url = roomUrl(code);
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: 'You’re invited to Free Party Games', text: `Join room ${code}`, url });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    await copy(url);
  };
  return (
    <button type="button" class={`btn ${cls ?? ''}`} onClick={share}>
      {copied ? 'Link copied' : 'Share link'}
    </button>
  );
}
