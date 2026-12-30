import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const badge = cva('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap', {
  variants: { tone: {
    good: 'border-good-bd bg-good-bg text-good-fg', bad: 'border-bad-bd bg-bad-bg text-bad-fg',
    warn: 'border-warn-bd bg-warn-bg text-warn-fg', info: 'border-info-bd bg-info-bg text-info-fg' } },
  defaultVariants: { tone: 'info' },
});
const dot = { good: 'bg-emerald-600', bad: 'bg-red-600', warn: 'bg-amber-500', info: 'bg-zinc-400' };
export function BadgeBase({ tone = 'info', className, children, ...p }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p}><span className={cn('size-1.5 rounded-full', dot[tone ?? 'info'])} />{children}</span>;
}
