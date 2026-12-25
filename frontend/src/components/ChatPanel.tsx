import { useState } from 'react';
import { ApiError, api } from '../api';
import type { ChatMessage, User } from '../types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: User | null;
  token: string | null;
  onRequestAuth: () => void;
}

export function ChatPanel({
  matchId,
  messages,
  user,
  token,
  onRequestAuth,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !token) {
      onRequestAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await api.postChat(matchId, trimmed, token);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not send message.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col rounded-lg border border-slate-800 bg-slate-900">
      <div className="border-b border-slate-800 px-4 py-2.5 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Fan Chat</h2>
        <span className="text-[11px] text-slate-400">5 msgs / 10s &middot; moderated</span>
      </div>

      <div className="h-64 overflow-y-auto px-4 py-3 space-y-2.5">
        {messages.length === 0 ? (
          <p className="text-center text-xs text-slate-500 pt-10">
            No messages yet. Say something about the match.
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="text-sm">
              <span className="font-semibold text-emerald-400">{m.user_name}: </span>
              <span className="text-slate-200">{m.text}</span>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="border-t border-slate-800 p-3 space-y-2">
        {error && (
          <p className="text-xs text-red-400" role="alert">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? 'Write a message...' : 'Sign in to join chat'}
            aria-label="Chat message"
            className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
