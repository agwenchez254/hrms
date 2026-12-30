import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
export const CardRoot = ({ className, ...p }: HTMLAttributes<HTMLElement>) => <section className={cn('rounded-xl border border-border bg-card', className)} {...p} />;
