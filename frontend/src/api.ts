import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  Match,
  MyPrediction,
  PredictionBucket,
  User,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  if (!res.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'detail' in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  me(token: string) {
    return request<User>('/api/auth/me', {}, token);
  },
  getMatches() {
    return request<{ matches: Match[] }>('/api/matches');
  },
  getBalls(matchId: string, since = 0) {
    return request<{ balls: BallEvent[] }>(`/api/matches/${matchId}/balls?since=${since}`);
  },
  getLeaderboard(matchId: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${matchId}/leaderboard`);
  },
  getMyPredictions(matchId: string, token: string) {
    return request<{ predictions: MyPrediction[] }>(
      `/api/matches/${matchId}/predictions/mine`,
      {},
      token
    );
  },
  submitPrediction(
    matchId: string,
    innings: number,
    over: number,
    bucket: PredictionBucket,
    token: string
  ) {
    return request<MyPrediction>(
      `/api/matches/${matchId}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket }),
      },
      token
    );
  },
  getChat(matchId: string) {
    return request<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat`);
  },
  postChat(matchId: string, text: string, token: string) {
    return request<ChatMessage>(
      `/api/matches/${matchId}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      },
      token
    );
  },
  askMatch(matchId: string, question: string) {
    return request<{ answer: string }>(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },
  simulateBall(matchId: string, token: string) {
    return request<{ simulated: number; last_seq: number }>(
      `/api/matches/${matchId}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify({ count: 1 }),
      },
      token
    );
  },
};
