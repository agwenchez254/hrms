'use client';
import { Check, Copy } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

/** Monospace "install line" style chip: one click copies the demo sign-in so a visitor can try the app in seconds. */
export function CopyChip({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setDone(true); clearTimeout(t.current); t.current = setTimeout(() => setDone(false), 1800); } catch { /* clipboard blocked: the value stays selectable */ }
  }
  return (
    <div className="inline-flex max-w-full items-center gap-3 rounded-lg border border-border bg-card/80 py-1.5 pl-3.5 pr-1.5 font-mono text-[12.5px] backdrop-blur-sm">
      <span className="select-none text-muted-foreground">{label}</span>
      <span className="truncate text-foreground">{value}</span>
      <button type="button" onClick={copy} aria-label={done ? 'Copied' : `Copy ${value}`} className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground active:scale-[0.94]">
        {done ? <Check size={14} weight="bold" className="text-primary" /> : <Copy size={14} />}
      </button>
    </div>
  );
}
