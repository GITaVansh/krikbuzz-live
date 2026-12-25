export interface User {
  id: number;
  email: string;
  name: string;
  role: 'fan' | 'admin' | string;
}

export interface ScoreboardSnapshot {
  match_id: string;
  innings: number;
  batting_team: string;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  run_rate: number;
  last_seq: number;
}

export interface BatterStat {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  strike_rate: number;
}

export interface BowlerStat {
  runs: number;
  balls: number;
  wickets: number;
  wides: number;
  noballs: number;
  economy: number;
}

export interface MatchStats {
  team: {
    batting_team: string;
    bowling_team: string;
    runs: number;
    wickets: number;
    legal_balls: number;
    overs: string;
    run_rate: number;
    extras: number;
    fours: number;
    sixes: number;
    wides: number;
    noballs: number;
  };
  batters: Record<string, BatterStat>;
  bowlers: Record<string, BowlerStat>;
  current_striker?: string;
  current_non_striker?: string;
  current_bowler?: string;
}

export interface Match {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  batting_team: string;
  innings: number;
  total_overs: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  overs: string;
  run_rate: number;
  last_seq: number;
  status: string;
  stats: MatchStats;
}

export interface BallEvent {
  type: 'ball';
  id: number;
  match_id: string;
  seq: number;
  innings: number;
  over: number;
  over_num: number;
  ball_in_over: number;
  batsman: string;
  bowler: string;
  runs: number;
  extras: number;
  extra_type: string | null;
  is_legal: boolean;
  is_wicket: boolean;
  wicket_type: string | null;
  event_label: string;
  commentary: string | null;
  created_at: string | null;
  scoreboard?: ScoreboardSnapshot;
}

export interface CommentaryEvent {
  type: 'commentary';
  match_id: string;
  seq: number;
  commentary: string;
}

export interface ChatMessage {
  type: 'chat';
  id: number;
  match_id: string;
  user_id: number;
  user_name: string;
  text: string;
  created_at: string;
}

export interface OverScoredEvent {
  type: 'over_scored';
  match_id: string;
  scores: Array<{
    prediction_id: number;
    user_id: number;
    innings: number;
    over: number;
    predicted: string;
    actual_runs: number;
    actual_bucket: string;
    points: number;
  }>;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface MyPrediction {
  id: number;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  points: number | null;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: number;
  name: string;
  points: number;
  predictions: number;
  exact_hits: number;
  adjacent_hits: number;
}
