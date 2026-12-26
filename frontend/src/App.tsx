import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode } from 'react';
import { api, ApiError } from './api';
import { useMatchSocket } from './hooks/useMatchSocket';
import type {
  BallEvent, ChatMessage, CommentaryEvent, LeaderboardEntry,
  Match, MyPrediction, PredictionBucket, User,
} from './types';

const MATCH_ID = 'demo';
const TOKEN_KEY = 'krikbuzz_token';

const OVER_IS_ZERO_BASED = false;

function pick(source: unknown, ...keys: string[]): any {
  const record = (source ?? {}) as Record<string, unknown>;
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key];
  return undefined;
}
const str = (s: unknown, ...k: string[]) => String(pick(s, ...k) ?? '');
const num = (s: unknown, ...k: string[]) => Number(pick(s, ...k) ?? 0);
const personName = (s: unknown) => str(s, 'user_name', 'name', 'username', 'author') || 'Fan';

function readBall(b: BallEvent) {
  const extraType = str(b, 'extra_type', 'extraType').toLowerCase();
  const bat = num(b, 'runs_batter', 'batter_runs', 'runs_off_bat', 'runs');
  const wicketType = str(b, 'wicket_type', 'dismissal', 'wicketType');
  const wide = extraType.includes('wide');
  const noBall = extraType.includes('no');
  return {
    seq: num(b, 'seq'), innings: num(b, 'innings') || 1,
    over: num(b, 'over', 'over_number'), ball: num(b, 'ball', 'ball_number', 'ball_in_over'),
    striker: str(b, 'batter', 'striker', 'batsman'), other: str(b, 'non_striker', 'nonStriker'),
    bowler: str(b, 'bowler'), out: str(b, 'player_out', 'dismissed_batter'),
    text: str(b, 'commentary', 'text', 'description'),
    total: Number(pick(b, 'total_runs') ?? bat + num(b, 'extras', 'extra_runs')),
    wicket: Boolean(pick(b, 'is_wicket', 'wicket', 'isWicket') || wicketType),
    bat, wicketType, extraType, wide, noBall, legal: !wide && !noBall,
  };
}
type Ball = ReturnType<typeof readBall>;

const overNo = (raw: number) => raw + (OVER_IS_ZERO_BASED ? 1 : 0);
const overs = (legal: number) => `${Math.floor(legal / 6)}.${legal % 6}`;
const sum = (list: Ball[]) => list.reduce((n, b) => n + b.total, 0);
const legalCount = (list: Ball[]) => list.filter((b) => b.legal).length;
const rate = (runs: number, legal: number) => (legal ? ((runs * 6) / legal).toFixed(2) : '0.00');
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const errorText = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Try again.';


const ICONS = {
  live: 'M12 10a2 2 0 100 4 2 2 0 000-4M7.8 7.8a6 6 0 000 8.4M16.2 7.8a6 6 0 010 8.4M4.9 4.9a10 10 0 000 14.2M19.1 4.9a10 10 0 010 14.2',
  bat: 'M14 4l6 6-9 9-6-6zM8 16l-5 5M17 7l3-3',
  ball: 'M12 3a9 9 0 100 18 9 9 0 000-18M7 5c4 4 4 10 0 14M17 5c-4 4-4 10 0 14',
  trophy: 'M8 4h8v5a4 4 0 01-8 0zM8 6H4c0 3 2 5 4 5M16 6h4c0 3-2 5-4 5M12 13v4M8 20h8',
  chat: 'M4 5h16v11H9l-5 4z',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
  send: 'M4 12l16-8-6 16-3-6z',
  refresh: 'M20 11a8 8 0 10-2 6M20 5v6h-6',
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

const Shield = ({ team }: { team: string }) => (
  <svg className="shield" viewBox="0 0 48 52" role="img" aria-label={team}>
    <path d="M24 2l20 7v17c0 12-9 20-20 24C13 46 4 38 4 26V9z" />
    <circle cx="24" cy="25" r="15" />
    <text x="24" y="29" textAnchor="middle">{team.slice(0, 3).toUpperCase()}</text>
  </svg>
);

function Pill({ b, latest }: { b: Ball; latest?: boolean }) {
  const [label, tone] = b.wicket ? ['W', 'w']
    : b.wide ? [b.total > 1 ? `${b.total}wd` : 'wd', 'x']
    : b.noBall ? [b.total > 1 ? `${b.total}nb` : 'nb', 'x']
    : b.bat === 6 ? ['6', 'six']
    : b.bat === 4 ? ['4', 'four']
    : [b.total ? String(b.total) : '•', ''];
  return <span className={`pill ${tone}${latest ? ' latest' : ''}`}>{label}</span>;
}

const Empty = ({ icon, children }: { icon: keyof typeof ICONS; children: ReactNode }) => (
  <div className="empty"><Icon name={icon} /><p>{children}</p></div>
);

function currentInningsBalls(balls: Ball[]): Ball[] {
  if (!balls.length) return [];
  const last = balls[balls.length - 1];
  const out: Ball[] = [];
  let nextOver = last.over;
  for (let i = balls.length - 1; i >= 0; i -= 1) {
    const b = balls[i];
    if (b.innings !== last.innings || b.over > nextOver) break;
    out.push(b);
    nextOver = b.over;
  }
  return out.reverse();
}

function previousInningsRuns(balls: Ball[]): number {
  const current = currentInningsBalls(balls);
  if (!current.length) return 0;
  return sum(currentInningsBalls(balls.slice(0, balls.length - current.length)));
}

function liveState(balls: Ball[]) {
  const inns = currentInningsBalls(balls);
  const last = inns[inns.length - 1];
  return { last, inns, runs: sum(inns), legal: legalCount(inns), wickets: inns.filter((b) => b.wicket).length };
}


function Scoreboard({ balls, teams }: { balls: Ball[]; teams: string[] }) {
  const { last, inns, runs, legal, wickets } = liveState(balls);
  const batting = last ? (last.innings - 1) % 2 : 0;
  const first = previousInningsRuns(balls);
  return (
    <div className="score">
      {[0, 1].map((i) => (
        <div key={i} className={`side${i === batting ? ' batting' : ''}`}>
          <Shield team={teams[i]} />
          <span className="micro">{teams[i]}</span>
        </div>
      ))}
      <div className="figures">
        {last ? (
          <>
            <span className="micro">{teams[batting]} batting</span>
            <p className="total">{runs}<span>/{wickets}</span></p>
            <p className="meta">
              <span><i className="micro">Overs</i> {overs(legal)}</span>
              <span><i className="micro">CRR</i> {rate(runs, legal)}</span>
              {last.innings === 2 && <span><i className="micro">{runs > first ? 'Target reached' : `Need ${first + 1 - runs}`}</i></span>}
            </p>
          </>
        ) : <p className="meta">Waiting for the first ball</p>}
      </div>
      {inns.length > 0 && (
        <ol className="rail" aria-label="Recent deliveries, newest last">
          {inns.slice(-12).map((b, i, all) => <li key={b.seq}><Pill b={b} latest={i === all.length - 1} /></li>)}
        </ol>
      )}
    </div>
  );
}

function Stats({ balls }: { balls: Ball[] }) {
  const { last, inns } = liveState(balls);
  if (!last) return null;
  const dismissed = new Set(inns.filter((b) => b.wicket).map((b) => b.out || b.striker));
  const overDone = legalCount(inns.filter((b) => b.over === last.over)) >= 6;
  let striker = last.striker;
  let partner = last.other || [...inns].reverse().find((b) => b.striker !== striker && !dismissed.has(b.striker))?.striker || '';
  const ran = last.legal ? last.total : last.total - 1;
  if (partner && (ran % 2 === 1) !== overDone) [striker, partner] = [partner, striker];

  const batter = (name: string, onStrike: boolean) => {
    if (!name || dismissed.has(name)) return <p className="player muted">New batter to come</p>;
    const faced = inns.filter((b) => b.striker === name && !b.wide);
    const scored = faced.reduce((n, b) => n + b.bat, 0);
    return (
      <p className="player">
        <span>{onStrike && <i className="dot" aria-label="On strike" />}{name}</span>
        <span className="mono"><b>{scored}</b> ({faced.length})</span>
        <span className="mono muted">SR {faced.length ? ((scored * 100) / faced.length).toFixed(1) : '0.0'}</span>
      </p>
    );
  };
  const spell = inns.filter((b) => b.bowler === last.bowler);
  const conceded = spell.reduce((n, b) => n + (b.legal ? b.bat : b.total), 0);
  const taken = spell.filter((b) => b.wicket && !/run.?out|retired|obstruct/i.test(b.wicketType)).length;

  return (
    <section className="card stats" aria-label="Current players and boundaries">
      <div><h2 className="micro"><Icon name="bat" />Batters</h2>{batter(striker, true)}{batter(partner, false)}</div>
      <div>
        <h2 className="micro"><Icon name="ball" />Bowler</h2>
        <p className="player"><span>{last.bowler}</span></p>
        <p className="player"><span className="mono"><b>{taken}/{conceded}</b> ({overs(legalCount(spell))})</span>
          <span className="mono muted">Econ {rate(conceded, legalCount(spell))}</span></p>
      </div>
      <div className="bounds">
        {[4, 6].map((n) => (
          <p key={n}><b>{inns.filter((b) => b.bat === n).length}</b><span className="micro">{n}s</span></p>
        ))}
      </div>
    </section>
  );
}


function Feed({ balls, notes }: { balls: Ball[]; notes: Record<number, string> }) {
  const inns = currentInningsBalls(balls);
  if (!inns.length) return <Empty icon="ball">Commentary starts with the first delivery.</Empty>;
  const groups = new Map<string, Ball[]>();
  [...inns].reverse().forEach((b) => {
    const key = `${b.innings}-${b.over}`;
    groups.set(key, [...(groups.get(key) ?? []), b]);
  });
  return (
    <>
      {[...groups].map(([key, list]) => (
        <section key={key}>
          <h3 className="over-head micro">
            <span>Over {overNo(list[0].over)} • {sum(list)} runs</span>
            <span>{list.filter((b) => b.wicket).length > 0 && `${list.filter((b) => b.wicket).length} wkt`}</span>
          </h3>
          <ol>
            {list.map((b) => (
              <li className="delivery" key={b.seq}>
                <span className="mono muted">{overNo(b.over) - 1}.{b.ball}</span>
                <Pill b={b} />
                <div>
                  <p><b>{b.bowler} to {b.striker}</b>{b.wicket && <span className="out">, OUT {b.wicketType}</span>}
                    {!b.legal && `, ${b.extraType}`}</p>
                  {(notes[b.seq] || b.text) && <p className="muted">{notes[b.seq] || b.text}</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </>
  );
}


const BUCKETS: [PredictionBucket, string][] = [['0-5', 'Tight over'], ['6-10', 'Steady scoring'], ['11+', 'Big over']];
const predKey = (p: MyPrediction) => `${num(p, 'innings')}-${num(p, 'over', 'over_number')}`;
const points = (p: MyPrediction) => pick(p, 'points', 'points_awarded') as number | undefined;

function Predict({ token, balls, mine, onSaved, onSignIn }: {
  token: string | null; balls: Ball[]; mine: MyPrediction[]; onSaved: () => void; onSignIn: () => void;
}) {
  const inns = currentInningsBalls(balls);
  const last = inns[inns.length - 1];
  const innings = last?.innings ?? 1;
  const over = last ? last.over + 1 : OVER_IS_ZERO_BASED ? 0 : 1;
  const inPlay = last && legalCount(inns.filter((b) => b.over === last.over)) < 6;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = mine.find((p) => predKey(p) === `${innings}-${over}`);

  async function choose(bucket: PredictionBucket) {
    if (!token) return onSignIn();
    setBusy(true); setError('');
    try { await api.submitPrediction(MATCH_ID, innings, over, bucket, token); onSaved(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="pad">
      <div className="badges">
        {inPlay && <span className="badge locked"><Icon name="lock" />Over {overNo(last.over)} locked</span>}
        <span className="badge open"><Icon name="live" />Over {overNo(over)} open</span>
      </div>
      <h2>How many runs in over {overNo(over)}?</h2>
      <div className="buckets">
        {BUCKETS.map(([bucket, hint]) => (
          <button key={bucket} className="bucket" disabled={busy} aria-pressed={str(current, 'bucket') === bucket} onClick={() => choose(bucket)}>
            <b>{bucket}</b><span>{hint}</span>
          </button>
        ))}
      </div>
      {!token && <p className="muted">Sign in to save your pick.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {mine.length > 0 && <h3 className="micro">Your picks</h3>}
      <ul className="chips">
        {mine.map((p) => (
          <li key={predKey(p)}>
            <span>Inn {num(p, 'innings')}, over {overNo(num(p, 'over', 'over_number'))}</span>
            <b>{str(p, 'bucket')}</b>
            <span className={points(p) ? 'won' : 'muted'}>{points(p) === undefined ? 'Pending' : `${points(p)} pts`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Leaderboard({ rows }: { rows: LeaderboardEntry[] }) {
  if (!rows.length) return <Empty icon="trophy">No points yet. Predict an over to claim the top spot.</Empty>;
  const list = rows.map((r, i) => ({
    key: str(r, 'user_id', 'id') || String(i), rank: num(r, 'rank') || i + 1,
    name: personName(r), points: num(r, 'points', 'total_points', 'score'),
  }));
  return (
    <div className="pad">
      <ol className="podium">
        {list.slice(0, 3).map((r, i) => (
          <li key={r.key} className={`place${i + 1}`}>
            <span className="avatar">{initials(r.name)}</span>
            <b>{r.name}</b>
            <span className="step"><span className="micro">Rank {r.rank}</span><strong>{r.points}</strong></span>
          </li>
        ))}
      </ol>
      <ol>
        {list.slice(3).map((r) => (
          <li className="leader" key={r.key}>
            <span className="mono muted">{r.rank}</span><span className="avatar">{initials(r.name)}</span>
            <span>{r.name}</span><b className="mono">{r.points}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Ask() {
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState<{ q: string; a: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setBusy(true); setError('');
    try { setReply({ q, a: (await api.askMatch(MATCH_ID, q)).answer }); setQuestion(''); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return (
    <div className="pad">
      <h2><Icon name="spark" />Ask AI about this match</h2>
      <form className="row" onSubmit={submit}>
        <input aria-label="Your question" placeholder="Who is scoring fastest?" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <button className="primary" disabled={busy}>{busy ? 'Checking' : 'Ask'}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {reply && <div className="answer" aria-live="polite"><b>{reply.q}</b><p>{reply.a}</p></div>}
    </div>
  );
}

function Chat({ messages, token, onSent, onSignIn }: {
  messages: ChatMessage[]; token: string | null; onSent: (m: ChatMessage) => void; onSignIn: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [messages.length]);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!token || !text.trim()) return;
    setBusy(true); setError('');
    try { onSent(await api.postChat(MATCH_ID, text.trim(), token)); setText(''); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return (
    <div className="chat">
      <h2><Icon name="chat" />Fan Chat</h2>
      <ul ref={list} aria-live="polite">
        {!messages.length && <li className="muted">Be the first to call it.</li>}
        {messages.map((m, i) => (
          <li key={str(m, 'id') || i}>
            <span className="avatar">{initials(personName(m))}</span>
            <p><b>{personName(m)}</b>{str(m, 'text', 'message')}</p>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      {token ? (
        <form className="row" onSubmit={send}>
          <input aria-label="Chat message" placeholder="Say something" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="primary" disabled={busy} aria-label="Send message"><Icon name="send" /></button>
        </form>
      ) : <button className="primary" onClick={onSignIn}>Sign in to chat</button>}
    </div>
  );
}

function AuthPanel({ onDone, onClose }: { onDone: (token: string, user: User) => void; onClose: () => void }) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (k: string) => String(data.get(k) ?? '');
    setBusy(true); setError('');
    try {
      const res = signup
        ? await api.signup(field('email'), field('password'), field('name'))
        : await api.login(field('email'), field('password'));
      onDone(res.token, res.user);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  return (
    <section className="card pad auth" aria-label={signup ? 'Create account' : 'Sign in'} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form onSubmit={submit}>
        {signup && <label>Name<input name="name" autoComplete="name" required /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" autoFocus required /></label>
        <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required /></label>
        <button className="primary" disabled={busy}>{signup ? 'Create account' : 'Sign in'}</button>
        <button type="button" onClick={() => { setSignup(!signup); setError(''); }}>{signup ? 'I have an account' : 'New here?'}</button>
        <button type="button" onClick={onClose}>Close</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}


const TABS = [
  ['feed', 'Feed', 'ball'], ['predict', 'Predict', 'bat'], ['board', 'Leaders', 'trophy'],
  ['ask', 'Ask AI', 'spark'], ['chat', 'Chat', 'chat'],
] as const;
type Tab = (typeof TABS)[number][0];
const DESKTOP = '(min-width: 960px)';

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [ballMap, setBallMap] = useState<Record<number, Ball>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [rows, setRows] = useState<LeaderboardEntry[]>([]);
  const [mine, setMine] = useState<MyPrediction[]>([]);
  const [initialSeq, setInitialSeq] = useState(0);
  const [tab, setTab] = useState<Tab>('feed');
  const [authOpen, setAuthOpen] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [wide, setWide] = useState(() => window.matchMedia(DESKTOP).matches);
  const lastSeq = useRef(0);
  const pending = useRef(new Set<string>());

  const addBalls = useCallback((incoming: BallEvent[]) => {
    const read = incoming.map(readBall);
    read.forEach((b) => { lastSeq.current = Math.max(lastSeq.current, b.seq); });
    setBallMap((prev) => {
      const next = { ...prev };
      read.forEach((b) => { next[b.seq] = b; });
      return next;
    });
  }, []);
  const addChat = useCallback((m: ChatMessage) => {
    setMessages((prev) => (str(m, 'id') && prev.some((x) => str(x, 'id') === str(m, 'id')) ? prev : [...prev, m]));
  }, []);
  const fail = useCallback((e: unknown) => setError(errorText(e)), []);
  const refreshScores = useCallback(() => {
    api.getLeaderboard(MATCH_ID).then((r) => setRows(r.leaderboard)).catch(fail);
    if (!token) { pending.current.clear(); setMine([]); return; }
    api.getMyPredictions(MATCH_ID, token).then((r) => {
      r.predictions.forEach((p) => {
        const key = predKey(p);
        if (points(p) === undefined) pending.current.add(key);
        else if (pending.current.delete(key)) setToast(`Over ${overNo(num(p, 'over', 'over_number'))} scored: ${points(p)} points`);
      });
      setMine(r.predictions);
    }).catch(fail);
  }, [token, fail]);
  const onBall = useCallback((b: BallEvent) => addBalls([b]), [addBalls]);
  const onCommentary = useCallback((c: CommentaryEvent) => {
    setNotes((prev) => ({ ...prev, [num(c, 'seq', 'ball_seq')]: str(c, 'text', 'commentary') }));
  }, []);

  const { status } = useMatchSocket({
    matchId: MATCH_ID, initialSeq, onBall, onCommentary, onChat: addChat, onOverScored: refreshScores,
  });

  useEffect(() => {
    api.getMatches().then((r) => setMatch(r.matches.find((m) => str(m, 'id') === MATCH_ID) ?? r.matches[0] ?? null)).catch(fail);
    api.getBalls(MATCH_ID, 0).then((r) => { addBalls(r.balls); setInitialSeq(lastSeq.current); }).catch(fail);
    api.getChat(MATCH_ID)
      .then((r) => setMessages((live) => [...r.messages, ...live.filter((m) => !r.messages.some((x) => str(x, 'id') === str(m, 'id')))]))
      .catch(fail);
  }, [addBalls, fail]);
  useEffect(() => {
    if (status === 'live') api.getBalls(MATCH_ID, lastSeq.current).then((r) => addBalls(r.balls)).catch(fail);
  }, [status, addBalls, fail]);
  useEffect(() => { refreshScores(); }, [refreshScores]);
  useEffect(() => {
    if (!token) return;
    api.me(token).then(setUser).catch((e) => {
      if (e instanceof ApiError) { localStorage.removeItem(TOKEN_KEY); setToken(null); }
    });
  }, [token]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const query = window.matchMedia(DESKTOP);
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);

  const balls = Object.values(ballMap).sort((a, b) => a.seq - b.seq);
  const teams = [str(match, 'team_a', 'home_team', 'team1') || 'IND', str(match, 'team_b', 'away_team', 'team2') || 'AUS'];
  const tabs = TABS.filter(([id]) => !wide || id !== 'chat');
  const active: Tab = wide && tab === 'chat' ? 'feed' : tab;
  const activeIndex = tabs.findIndex(([id]) => id === active);
  const openAuth = () => setAuthOpen(true);
  const chat = <Chat messages={messages} token={token} onSent={addChat} onSignIn={openAuth} />;

  function onTabKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const id = tabs[(activeIndex + step + tabs.length) % tabs.length][0];
    setTab(id);
    document.getElementById(`tab-${id}`)?.focus();
  }
  async function simulate() {
    if (!token) return;
    try { await api.simulateBall(MATCH_ID, token); setError(''); }
    catch (e) { fail(e); }
  }

  return (
    <>
      <header className="hero">
        <div className="wrap">
          <nav>
            <strong>Krikbuzz Live</strong>
            <span className={`status ${status}`} role="status"><i />{status === 'live' ? 'Live' : status === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
            {user?.role === 'admin' && <button onClick={simulate}><Icon name="refresh" />Simulate ball</button>}
            {token ? (
              <button onClick={() => { localStorage.removeItem(TOKEN_KEY); setToken(null); setUser(null); }}>Sign out</button>
            ) : <button onClick={openAuth}>Sign in</button>}
          </nav>
          <h1>{str(match, 'title', 'name') || teams.join(' v ')}</h1>
          <Scoreboard balls={balls} teams={teams} />
        </div>
      </header>

      <main className="wrap">
        {authOpen && (
          <AuthPanel onClose={() => setAuthOpen(false)}
            onDone={(t, u) => { localStorage.setItem(TOKEN_KEY, t); setToken(t); setUser(u); setAuthOpen(false); }} />
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <Stats balls={balls} />
        <div className="workspace">
          <div>
            <div className="tabs" role="tablist" aria-label="Match sections" onKeyDown={onTabKey}
              style={{ '--count': tabs.length, '--index': activeIndex } as CSSProperties}>
              <span className="slider" aria-hidden="true" />
              {tabs.map(([id, label, icon]) => (
                <button key={id} id={`tab-${id}`} role="tab" aria-selected={active === id} aria-controls="panel"
                  tabIndex={active === id ? 0 : -1} onClick={() => setTab(id)}><Icon name={icon} />{label}</button>
              ))}
            </div>
            <section id="panel" className="card" role="tabpanel" aria-labelledby={`tab-${active}`}>
              {active === 'feed' && <Feed balls={balls} notes={notes} />}
              {active === 'predict' && <Predict token={token} balls={balls} mine={mine} onSaved={refreshScores} onSignIn={openAuth} />}
              {active === 'board' && <Leaderboard rows={rows} />}
              {active === 'ask' && <Ask />}
              {active === 'chat' && chat}
            </section>
          </div>
          {wide && <aside className="card dock" aria-label="Fan chat">{chat}</aside>}
        </div>
      </main>
      <div className="toast-zone" role="status">{toast && <p className="toast"><Icon name="trophy" />{toast}</p>}</div>
    </>
  );
}