import { useEffect, useRef, useState } from 'react';
import type { BallEvent, ChatMessage, CommentaryEvent, OverScoredEvent } from '../types';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  onBall: (ball: BallEvent) => void;
  onCommentary: (ev: CommentaryEvent) => void;
  onChat: (msg: ChatMessage) => void;
  onOverScored: (ev: OverScoredEvent) => void;
}

function buildWsUrl(matchId: string, since: number): string {
  const configured = import.meta.env.VITE_WS_BASE_URL as string | undefined;
  if (configured) {
    return `${configured.replace(/\/$/, '')}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
}

export function useMatchSocket({
  matchId,
  initialSeq,
  onBall,
  onCommentary,
  onChat,
  onOverScored,
}: UseMatchSocketOptions) {
  const [status, setStatus] = useState<ConnectionState>('connecting');
  const lastSeqRef = useRef<number>(initialSeq);
  const seenSeqsRef = useRef<Set<number>>(new Set());

  const callbacksRef = useRef({ onBall, onCommentary, onChat, onOverScored });
  callbacksRef.current = { onBall, onCommentary, onChat, onOverScored };

  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
    }
  }, [initialSeq]);

  useEffect(() => {
    let closedByUser = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedByUser) return;
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(buildWsUrl(matchId, lastSeqRef.current));
      socket = ws;

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string);
          if (data.type === 'ball') {
            const seq = Number(data.seq);
            // Deduplicate by seq so replay + live overlap never doubles a ball.
            if (seenSeqsRef.current.has(seq)) return;
            seenSeqsRef.current.add(seq);
            if (seq > lastSeqRef.current) lastSeqRef.current = seq;
            callbacksRef.current.onBall(data as BallEvent);
          } else if (data.type === 'commentary') {
            callbacksRef.current.onCommentary(data as CommentaryEvent);
          } else if (data.type === 'chat') {
            callbacksRef.current.onChat(data as ChatMessage);
          } else if (data.type === 'over_scored') {
            callbacksRef.current.onOverScored(data as OverScoredEvent);
          }
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onclose = () => {
        if (closedByUser) return;
        setStatus('reconnecting');
        const delayMs = Math.min(4000, 500 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closedByUser = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, [matchId]);

  return { status };
}
