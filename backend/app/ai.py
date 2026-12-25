import json
import re
from typing import Any

import httpx

from app.config import settings

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_MODEL = "llama-3.3-70b-versatile"
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent"

BLOCKED_PATTERNS = [
    r"\b(fuck|shit|bitch|asshole|bastard|idiot|moron|stupid|dumbass)\b",
    r"\b(kill yourself|kys|die|threat|slur)\b",
    r"\b(scam|phishing|hate you|shut up loser)\b",
]


async def _call_llm(system_prompt: str, user_prompt: str, timeout_s: float = 5.0) -> str | None:
    try:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            if settings.groq_api_key:
                resp = await client.post(
                    GROQ_URL,
                    headers={"Authorization": f"Bearer {settings.groq_api_key}"},
                    json={
                        "model": GROQ_MODEL,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "temperature": 0.2,
                        "max_tokens": 120,
                    },
                )
                resp.raise_for_status()
                return resp.json()["choices"][0]["message"]["content"].strip()

            if settings.gemini_api_key:
                resp = await client.post(
                    GEMINI_URL,
                    params={"key": settings.gemini_api_key},
                    json={
                        "contents": [
                            {
                                "role": "user",
                                "parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}],
                            }
                        ],
                        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 120},
                    },
                )
                resp.raise_for_status()
                candidates = resp.json().get("candidates", [])
                if candidates:
                    return candidates[0]["content"]["parts"][0]["text"].strip()
    except Exception:
        return None
    return None


def _fallback_commentary(ball: dict[str, Any]) -> str:
    batsman = ball.get("batsman", "Batter")
    bowler = ball.get("bowler", "Bowler")
    label = ball.get("event_label", "0")
    if ball.get("is_wicket"):
        wtype = ball.get("wicket_type") or "out"
        return f"Wicket! {bowler} gets {batsman} ({wtype})."
    if ball.get("extra_type") == "wide":
        return f"Wide down the leg side from {bowler}, extra run added."
    if ball.get("extra_type") == "noball":
        return f"Overstepped by {bowler}, no-ball called and extra run given."
    if label == "6":
        return f"Massive six! {batsman} launches {bowler} over the ropes."
    if label == "4":
        return f"Crisp boundary from {batsman}, threaded through the gap off {bowler}."
    if label == "0":
        return f"Dot ball. {bowler} keeps it tight to {batsman}."
    return f"{batsman} tucks {bowler} away for {label}."


async def generate_commentary(ball: dict[str, Any]) -> str:
    if settings.groq_api_key or settings.gemini_api_key:
        system = (
            "Write exactly one crisp cricket commentary sentence (max 18 words). "
            "Use only the provided delivery facts. No hashtags or emojis."
        )
        user = json.dumps(
            {
                "batsman": ball.get("batsman"),
                "bowler": ball.get("bowler"),
                "event": ball.get("event_label"),
                "runs": ball.get("runs"),
                "extras": ball.get("extras"),
                "extra_type": ball.get("extra_type"),
                "is_wicket": ball.get("is_wicket"),
                "wicket_type": ball.get("wicket_type"),
                "over": f"{ball.get('over_num')}.{ball.get('ball_in_over')}",
            }
        )
        llm_line = await _call_llm(system, user, timeout_s=4.0)
        if llm_line:
            return llm_line.splitlines()[0].strip()[:180]
    return _fallback_commentary(ball)


async def moderate_chat(text: str) -> tuple[bool, str]:
    lowered = text.lower()
    for pattern in BLOCKED_PATTERNS:
        if re.search(pattern, lowered):
            return False, "Message blocked for abusive or unsafe language."

    if settings.groq_api_key or settings.gemini_api_key:
        system = (
            "You are a sports chat moderator. Reply ONLY with 'ALLOW' or 'BLOCK'. "
            "Block harassment, slurs, threats, profanity, or spam."
        )
        verdict = await _call_llm(system, text, timeout_s=3.0)
        if verdict and verdict.upper().startswith("BLOCK"):
            return False, "Message blocked by moderation."

    return True, "ok"


def _deterministic_answer(question: str, stats: dict[str, Any], match_title: str) -> str:
    q = question.lower().strip()
    team = stats.get("team", {})
    batters: dict[str, dict[str, Any]] = stats.get("batters", {})
    bowlers: dict[str, dict[str, Any]] = stats.get("bowlers", {})

    refusal = (
        "I can only answer using the recorded stats for this match "
        "(score, overs, run rate, extras, boundaries, batters, and bowlers)."
    )

    # Reject obviously out-of-scope questions so we never hallucinate.
    unsupported_terms = (
        "weather",
        "rain",
        "pitch",
        "toss",
        "stadium",
        "crowd",
        "attendance",
        "ticket",
        "tomorrow",
        "yesterday",
        "world cup",
        "age",
        "salary",
        "ranking",
        "predict",
        "who will win",
        "odds",
    )
    if any(term in q for term in unsupported_terms):
        return refusal

    # Direct player lookup by last name or full name.
    for name, st in batters.items():
        last = name.split()[-1].lower()
        if name.lower() in q or (len(last) >= 4 and last in q):
            status_str = "out" if st.get("out") else "not out"
            return (
                f"{name}: {st.get('runs', 0)} runs ({status_str}) off {st.get('balls', 0)} balls, "
                f"{st.get('fours', 0)} fours, {st.get('sixes', 0)} sixes, SR {st.get('strike_rate', 0.0)}."
            )

    for name, st in bowlers.items():
        last = name.split()[-1].lower()
        if name.lower() in q or (len(last) >= 4 and last in q):
            return (
                f"{name}: {st.get('wickets', 0)} wickets for {st.get('runs', 0)} runs in "
                f"{st.get('balls', 0)} legal balls, economy {st.get('economy', 0.0)}."
            )

    if any(k in q for k in ("top scorer", "highest scorer", "most runs", "leading scorer")):
        if not batters:
            return "No batting data recorded yet."
        top_name, top = max(batters.items(), key=lambda kv: (kv[1].get("runs", 0), -kv[1].get("balls", 0)))
        return f"Top scorer: {top_name} with {top.get('runs', 0)} runs off {top.get('balls', 0)} balls."

    if any(k in q for k in ("top wicket", "most wickets", "best bowler", "leading wicket")):
        if not bowlers:
            return "No bowling data recorded yet."
        top_name, top = max(bowlers.items(), key=lambda kv: (kv[1].get("wickets", 0), -kv[1].get("runs", 0)))
        return (
            f"Leading bowler: {top_name} with {top.get('wickets', 0)} wickets "
            f"for {top.get('runs', 0)} runs (econ {top.get('economy', 0.0)})."
        )

    if any(k in q for k in ("extra", "wide", "no ball", "no-ball", "noball")):
        return (
            f"Extras: {team.get('extras', 0)} total "
            f"({team.get('wides', 0)} wides, {team.get('noballs', 0)} no-balls)."
        )

    if any(k in q for k in ("four", "six", "boundar")):
        return f"Boundaries: {team.get('fours', 0)} fours and {team.get('sixes', 0)} sixes."

    if any(k in q for k in ("who is batting", "at the crease", "striker", "current bowler")):
        return (
            f"At the crease: {stats.get('current_striker', 'N/A')}* and "
            f"{stats.get('current_non_striker', 'N/A')}. "
            f"Bowling: {stats.get('current_bowler', 'N/A')}."
        )

    if any(k in q for k in ("score", "runs", "wicket", "over", "run rate", "rr", "status")):
        return (
            f"{match_title}: {team.get('batting_team', '')} {team.get('runs', 0)}/"
            f"{team.get('wickets', 0)} in {team.get('overs', '0.0')} overs "
            f"(RR {team.get('run_rate', 0.0)})."
        )

    return refusal


async def answer_match_question(question: str, stats: dict[str, Any], match_title: str) -> str:
    if settings.groq_api_key or settings.gemini_api_key:
        system = (
            "You are a cricket stats assistant for a live scoreboard. "
            "Answer using ONLY the JSON stats provided below. "
            "Do NOT invent any numbers, names, weather, toss, or predictions. "
            "If the JSON cannot answer the question, reply with: "
            "'I cannot answer that from the stored match stats.'\n"
            f"Match: {match_title}\n"
            f"Stats JSON: {json.dumps(stats)}"
        )
        llm_answer = await _call_llm(system, question, timeout_s=5.0)
        if llm_answer:
            return llm_answer
    return _deterministic_answer(question, stats, match_title)
