import * as P from '@radix-ui/react-progress';
export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <P.Root value={value} className="relative h-1.5 w-full min-w-24 overflow-hidden rounded-full bg-track">
        <P.Indicator className="h-full rounded-full bg-primary transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]" style={{ transform: `translateX(-${100 - value}%)` }} />
      </P.Root>
      <span className="w-9 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{value}%</span>
    </div>
  );
}
