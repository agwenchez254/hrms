'use client';
import { Moon, Sun } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

const KEY = 'lp_theme';

/** Isolated leaf. Reads the class set by the pre-paint script, persists the choice, and follows the OS until one is chosen. */
export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = (e: MediaQueryListEvent) => { if (!localStorage.getItem(KEY)) apply(e.matches); };
    const apply = (d: boolean) => { document.documentElement.classList.toggle('dark', d); setDark(d); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const toggle = () => { const d = !dark; document.documentElement.classList.toggle('dark', d); localStorage.setItem(KEY, d ? 'dark' : 'light'); setDark(d); };
  const next = dark ? 'light' : 'dark';
  return (
    <button type="button" onClick={toggle} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}
      className="grid size-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:text-foreground active:scale-[0.96]">
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
