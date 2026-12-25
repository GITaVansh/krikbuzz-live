import type { BallEvent } from '../types';

interface BallFeedProps {
  balls: BallEvent[];
}

function chipColor(label: string): string {
  if (label === 'W') return 'bg-red-600 text-white';
  if (label === '6') return 'bg-amber-500 text-slate-950';
  if (label === '4') return 'bg-emerald-500 text-slate-950';
  if (label.endsWith('wd') || label.endsWith('nb')) return 'bg-sky-700 text-white';
  if (label === '0') return 'bg-slate-800 text-slate-400';
  return 'bg-slate-700 text-slate-100';
}

export function BallFeed({ balls }: BallFeedProps) {
  if (balls.length === 0) {
    return (
      <div className="rounded-lg border border-slate-800 bg-slate-900 p-6 text-center text-sm text-slate-400">
        No deliveries recorded yet. Waiting for live feed...
      </div>
    );
  }

  return (
    <div className="space-y-2" role="feed" aria-label="Ball-by-ball commentary">
      {balls.map((ball) => (
        <article
          key={ball.seq}
          className="flex items-start gap-3 rounded-lg border border-slate-800/80 bg-slate-900 p-3"
        >
          <div className="flex w-12 shrink-0 flex-col items-center gap-1">
            <span
              className={`inline-flex h-7 w-9 items-center justify-center rounded font-mono text-xs font-bold ${chipColor(
                ball.event_label
              )}`}
            >
              {ball.event_label}
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {ball.over_num - 1}.{ball.ball_in_over}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
              <span className="font-medium text-slate-200">
                {ball.bowler} to {ball.batsman}
              </span>
              <span className="font-mono text-[11px] text-slate-500">#{ball.seq}</span>
            </div>
            <p className="mt-1 text-sm text-slate-300">
              {ball.commentary ?? (ball.is_wicket ? `Wicket (${ball.wicket_type ?? 'out'}).` : 'Live commentary incoming...')}
            </p>
          </div>
        </article>
      ))}
    </div>
  );
}
