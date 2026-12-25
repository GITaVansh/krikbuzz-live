import { useState } from 'react';
import { ApiError, api } from '../api';
import type { Match, MyPrediction, PredictionBucket, User } from '../types';

interface PredictionsPanelProps {
  match: Match;
  user: User | null;
  token: string | null;
  predictions: MyPrediction[];
  onCreated: (pred: MyPrediction) => void;
  onRequestAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: '0-5', label: '0-5 runs', hint: 'Quiet over' },
  { value: '6-10', label: '6-10 runs', hint: 'Steady' },
  { value: '11+', label: '11+ runs', hint: 'Big over' },
];

export function PredictionsPanel({
  match,
  user,
  token,
  predictions,
  onCreated,
  onRequestAuth,
}: PredictionsPanelProps) {
  const nextOpenOver = Math.floor(match.legal_balls / 6) + (match.legal_balls % 6 > 0 ? 2 : 1);
  const [bucket, setBucket] = useState<PredictionBucket>('6-10');
  const [over, setOver] = useState<number>(nextOpenOver);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedOver = Math.max(nextOpenOver, over);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !token) {
      onRequestAuth();
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await api.submitPrediction(
        match.id,
        match.innings,
        selectedOver,
        bucket,
        token
      );
      onCreated(created);
      setNotice(`Locked "${bucket}" for Over ${selectedOver}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save prediction.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Predict Over Runs</h2>
            <p className="text-xs text-slate-400">
              10 pts exact &middot; 3 pts adjacent &middot; locks when over starts
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Over</span>
            <input
              type="number"
              min={nextOpenOver}
              max={match.total_overs}
              value={selectedOver}
              onChange={(e) => setOver(Number(e.target.value))}
              className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Run bucket">
          {BUCKETS.map((item) => {
            const active = bucket === item.value;
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setBucket(item.value)}
                className={`rounded border px-2 py-2.5 text-center transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="font-mono text-sm font-semibold">{item.label}</div>
                <div className="text-[11px] text-slate-400">{item.hint}</div>
              </button>
            );
          })}
        </div>

        {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
        {notice && <p className="text-xs text-emerald-400" role="status">{notice}</p>}

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          {user ? (busy ? 'Submitting...' : `Lock Prediction for Over ${selectedOver}`) : 'Sign in to Predict'}
        </button>
      </form>

      <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Your Predictions
        </h3>
        {!user ? (
          <p className="mt-2 text-xs text-slate-400">Sign in to track your over picks.</p>
        ) : predictions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-400">No predictions submitted yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {predictions.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span className="font-mono text-xs text-slate-300">
                  Inn {p.innings} &middot; Over {p.over}
                </span>
                <span className="font-mono text-xs font-semibold text-slate-100">
                  {p.bucket}
                </span>
                <span
                  className={`font-mono text-xs font-semibold ${
                    p.points === null
                      ? 'text-slate-500'
                      : p.points === 10
                      ? 'text-emerald-400'
                      : p.points === 3
                      ? 'text-amber-400'
                      : 'text-slate-400'
                  }`}
                >
                  {p.points === null ? 'Pending' : `+${p.points} pts`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
