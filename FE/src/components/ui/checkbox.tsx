import * as C from '@radix-ui/react-checkbox';
import { Check } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
export function Checkbox({ className, ...p }: C.CheckboxProps) {
  return (
    <C.Root className={cn('flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border border-muted-foreground/50 bg-card transition-colors data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30', className)} {...p}>
      <C.Indicator className="text-primary-foreground"><Check size={12} weight="bold" /></C.Indicator>
    </C.Root>
  );
}
