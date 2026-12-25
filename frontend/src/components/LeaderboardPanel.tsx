import type { LeaderboardEntry } from '../types';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
  onRefresh: () => void;
}

export function LeaderboardPanel({ entries, onRefresh }: LeaderboardPanelProps) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Leaderboard</h2>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
        >
          Refresh
        </button>
      </div>

      {entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400">
          No scored predictions yet. Make a pick before the next over starts.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Fan</th>
                <th className="py-2 px-2 text-right">Exact</th>
                <th className="py-2 px-2 text-right">Adj</th>
                <th className="py-2 pl-2 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {entries.map((entry) => (
                <tr key={entry.user_id} className="text-slate-200">
                  <td className="py-2 pr-2 font-mono text-xs text-slate-400">{entry.rank}</td>
                  <td className="py-2 pr-2 font-medium">{entry.name}</td>
                  <td className="py-2 px-2 text-right font-mono text-xs text-slate-400">
                    {entry.exact_hits}
                  </td>
                  <td className="py-2 px-2 text-right font-mono text-xs text-slate-400">
                    {entry.adjacent_hits}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono font-semibold text-emerald-400">
                    {entry.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
