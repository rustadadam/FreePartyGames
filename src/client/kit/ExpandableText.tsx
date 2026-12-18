// Collapsible text block that starts expanded by default across all games.
// Only shows the bottom expand/collapse chevron button when the text exceeds `lines` (default 1).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, ChevronUp } from 'lucide-preact';

export interface ExpandableTextProps {
  text: string;
  /** Default is true (expanded) for all games. */
  defaultOpen?: boolean;
  /** Number of lines to keep when collapsed (default 1). */
  lines?: number;
  class?: string;
  label?: string;
}

export function ExpandableText({ text, defaultOpen = true, lines = 1, class: cls, label }: ExpandableTextProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [long, setLong] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    setOpen(defaultOpen);
  }, [text, defaultOpen]);

  const measure = () => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      const cs = getComputedStyle(el);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
      setLong(el.getBoundingClientRect().height > lh * lines + 4);
    } else if (lines === 1) {
      setLong(el.scrollWidth > el.clientWidth + 1);
    } else {
      setLong(el.scrollHeight > el.clientHeight + 2);
    }
  };

  useLayoutEffect(measure, [text, open, lines]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    let alive = true;
    document.fonts?.ready.then(() => alive && measure());
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [text, open, lines]);

  const rootCls = `k-expand${long ? ' is-long' : ''}${open ? ' is-open' : ''}${cls ? ` ${cls}` : ''}`;
  const textCls = `k-expand-text${!open ? (lines === 1 ? ' is-single' : ' is-clamped') : ''}`;
  const style = lines > 1 ? ({ '--k-expand-lines': String(lines) } as Record<string, string>) : undefined;

  if (!long) {
    return (
      <div class={rootCls} style={style}>
        <span ref={ref} class={textCls}>
          {text}
        </span>
      </div>
    );
  }

  return (
    <button
      type="button"
      class={rootCls}
      style={style}
      aria-expanded={open}
      aria-label={label ? `${open ? 'Collapse' : 'Expand'} ${label}` : open ? 'Collapse text' : 'Expand text'}
      onClick={() => setOpen((o) => !o)}
    >
      <span ref={ref} class={textCls}>
        {text}
      </span>
      <span class="k-expand-bar" aria-hidden="true">
        {open ? <ChevronUp strokeWidth={2.5} /> : <ChevronDown strokeWidth={2.5} />}
      </span>
    </button>
  );
}
