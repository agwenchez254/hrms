'use client';
import { ArrowRight } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

/** Mobile-only bottom bar. Appears once the hero CTA has scrolled away and hides again when the demo form is on screen. */
export function StickyCta({ heroId, formId }: { heroId: string; formId: string }) {
  const [heroGone, setHeroGone] = useState(false);
  const [formVisible, setFormVisible] = useState(false);
  useEffect(() => {
    const hero = document.getElementById(heroId), form = document.getElementById(formId);
    if (!hero || !form) return;
    const a = new IntersectionObserver(([e]) => setHeroGone(!e.isIntersecting));
    const b = new IntersectionObserver(([e]) => setFormVisible(e.isIntersecting));
    a.observe(hero); b.observe(form);
    return () => { a.disconnect(); b.disconnect(); };
  }, [heroId, formId]);
  const show = heroGone && !formVisible;
  return (
    <div aria-hidden={!show} className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/90 p-3 backdrop-blur-md transition-transform duration-300 md:hidden ${show ? 'translate-y-0' : 'translate-y-full'}`}>
      <a href="#demo" tabIndex={show ? 0 : -1} className="flex h-11 items-center justify-center gap-2 rounded-lg bg-primary text-[14px] font-medium text-primary-foreground active:scale-[0.98]">Book a demo <ArrowRight size={16} weight="bold" /></a>
    </div>
  );
}
