import type { ConnectionState } from '../hooks/useMatchSocket';
import type { BallEvent, Match } from '../types';

interface ScoreboardProps {
  match: Match;
  recentBalls: BallEvent[];
  connectionState: ConnectionState;
  isAdmin: boolean;
  simBusy: boolean;
  onSimulate: () => void;
}

function ballBadgeClass(label: string): string {
  if (label === 'W') return 'bg-red-600 text-white';
  if (label === '6') return 'bg-amber-500 text-slate-950 font-bold';
  if (label === '4') return 'bg-emerald-500 text-slate-950 font-bold';
  if (label.endsWith('wd') || label.endsWith('nb')) return 'bg-sky-700 text-white';
  if (label === '0') return 'bg-slate-800 text-slate-400';
  return 'bg-slate-700 text-slate-100';
}

export function Scoreboard({
  match,
  recentBalls,
  connectionState,
  isAdmin,
  simBusy,
  onSimulate,
}: ScoreboardProps) {
  const thisOver = recentBalls.slice(0, 6).reverse();
  const striker = match.stats?.current_striker;
  const nonStriker = match.stats?.current_non_striker;
  const bowler = match.stats?.current_bowler;
  const strikerStat = striker ? match.stats.batters?.[striker] : undefined;
  const nonStrikerStat = nonStriker ? match.stats.batters?.[nonStriker] : undefined;
  const bowlerStat = bowler ? match.stats.bowlers?.[bowler] : undefined;

  return (
    <section
      aria-label="Live scoreboard"
      className="rounded-lg border border-slate-800 bg-slate-900 p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block h-2 w-2 rounded-full ${
              connectionState === 'live'
                ? 'bg-emerald-400'
                : connectionState === 'reconnecting'
                ? 'bg-amber-400'
                : 'bg-slate-500'
            }`}
            aria-hidden="true"
          />
          <span className="font-medium uppercase tracking-wide text-slate-300">
            {connectionState === 'live' ? 'Live' : connectionState === 'reconnecting' ? 'Reconnecting' : 'Connecting'}
          </span>
          <span className="text-slate-600">|</span>
          <span>{match.title}</span>
        </div>
        <span className="font-mono text-slate-500">seq #{match.last_seq}</span>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            {match.batting_team} &middot; Innings {match.innings}
          </p>
          <div className="mt-0.5 flex items-baseline gap-3">
            <span className="font-mono text-4xl font-bold tracking-tight text-white">
              {match.runs}/{match.wickets}
            </span>
            <span className="font-mono text-base text-slate-300">
              ({match.overs} ov)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wider text-slate-400">CRR</p>
            <p className="font-mono text-lg font-semibold text-emerald-400">
              {match.run_rate.toFixed(2)}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={onSimulate}
              disabled={simBusy}
              className="rounded border border-emerald-500/60 bg-emerald-600/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50"
            >
              {simBusy ? 'Bowling...' : '+1 Ball'}
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2 border-t border-slate-800 pt-3 text-xs sm:grid-cols-2">
        <div className="space-y-1">
          {striker && (
            <div className="flex items-center justify-between text-slate-200">
              <span className="font-medium">{striker}*</span>
              <span className="font-mono text-slate-400">
                {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
              </span>
            </div>
          )}
          {nonStriker && (
            <div className="flex items-center justify-between text-slate-400">
              <span>{nonStriker}</span>
              <span className="font-mono">
                {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between gap-2 sm:items-end">
          {bowler && (
            <div className="flex items-center gap-2 text-slate-300">
              <span className="text-slate-500">Bowler</span>
              <span className="font-medium">{bowler}</span>
              {bowlerStat && (
                <span className="font-mono text-slate-400">
                  {bowlerStat.wickets}/{bowlerStat.runs}
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-1.5" aria-label="Last 6 deliveries">
            {thisOver.length === 0 ? (
              <span className="text-slate-500">Waiting for first ball</span>
            ) : (
              thisOver.map((ball) => (
                <span
                  key={ball.seq}
                  className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1 font-mono text-[11px] ${ballBadgeClass(ball.event_label)}`}
                >
                  {ball.event_label}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
