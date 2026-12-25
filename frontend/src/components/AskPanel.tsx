import { useState } from 'react';
import { ApiError, api } from '../api';

interface AskPanelProps {
  matchId: string;
}

const SAMPLE_QUESTIONS = [
  'What is the current score and run rate?',
  'Who is the top scorer?',
  'How many extras and wides so far?',
  'Who is at the crease?',
];

export function AskPanel({ matchId }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    setQuestion(trimmed);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not answer right now.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-white">Ask the Match</h2>
        <p className="text-xs text-slate-400">
          Strictly grounded in stored DB stats. Out-of-scope questions are refused.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SAMPLE_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submitQuestion(q)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-500"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, batters, bowlers, extras..."
          aria-label="Ask the match"
          className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-white disabled:opacity-50"
        >
          {busy ? '...' : 'Ask'}
        </button>
      </form>

      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
      {answer && (
        <div className="rounded border border-slate-800 bg-slate-950 p-3 text-sm text-slate-200">
          {answer}
        </div>
      )}
    </div>
  );
}
