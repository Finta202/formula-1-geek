"""
Imports the Formula 1 season schedule and available session results into Firestore.

Run from the project root after creating serviceAccountKey.json:
    python -m venv .venv
    .venv\\Scripts\\activate          # Windows PowerShell: .venv\\Scripts\\Activate.ps1
    pip install -r requirements.txt
    python scripts/sync_fastf1.py --season 2026

The script writes only server-side data. The browser never speaks directly to
Firestore. It creates/updates the `races` and `drivers` collections.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import fastf1
import pandas as pd
import firebase_admin
from firebase_admin import credentials, firestore

ROOT = Path(__file__).resolve().parents[1]
CACHE_DIR = ROOT / "fastf1_cache"

SESSION_IDS = {
    "practice 1": "fp1",
    "practice 2": "fp2",
    "practice 3": "fp3",
    "qualifying": "qualifying",
    "sprint qualifying": "sprintQualifying",
    "sprint shootout": "sprintQualifying",
    "sprint": "sprint",
    "race": "race",
}


def slugify(value: str) -> str:
    value = value.lower().strip()
    value = re.sub(r"[^a-z0-9]+", "-", value)
    return re.sub(r"(^-|-$)", "", value)


def get_service_account() -> dict[str, Any]:
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT")
    if raw:
        return json.loads(raw)

    key_file = ROOT / "serviceAccountKey.json"
    if not key_file.exists():
        raise FileNotFoundError(
            "Nedostaje serviceAccountKey.json. Preuzmi Firebase Admin SDK privatni ključ "
            "i spremi ga u korijen projekta. Datoteka je već u .gitignore."
        )
    return json.loads(key_file.read_text(encoding="utf-8"))


def initialise_firestore():
    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(get_service_account()))
    return firestore.client()


def to_iso(value: Any) -> str | None:
    if value is None or pd.isna(value):
        return None
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        timestamp = timestamp.tz_localize("UTC")
    else:
        timestamp = timestamp.tz_convert("UTC")
    return timestamp.isoformat().replace("+00:00", "Z")


def value_as_str(value: Any) -> str:
    if value is None or pd.isna(value):
        return ""
    if isinstance(value, pd.Timedelta):
        return str(value).replace("0 days ", "")
    return str(value)

INVALID_TEXT = {"", "none", "null", "nan", "undefined", "<na>"}


def clean_text(value: Any) -> str:
    text = value_as_str(value).strip()
    return "" if text.lower() in INVALID_TEXT else text


def value_as_float(value: Any) -> float:
    try:
        if value is None or pd.isna(value):
            return 0.0
        return float(value)
    except (ValueError, TypeError):
        return 0.0


def value_as_int(value: Any) -> int | None:
    try:
        if value is None or pd.isna(value):
            return None
        return int(float(value))
    except (ValueError, TypeError):
        return None


def is_dnf(row: pd.Series) -> bool:
    status = value_as_str(row.get("Status", "")).lower()
    position_text = value_as_str(row.get("PositionText", "")).lower()
    dnf_words = ("retired", "disqualified", "did not start", "did not qualify", "not classified", "dns", "dnf", "dsq")
    return any(word in status or word in position_text for word in dnf_words)


def format_result_time(row: pd.Series) -> str:
    for column in ("Time", "Q3", "Q2", "Q1"):
        value = row.get(column)
        if value is not None and not pd.isna(value):
            return value_as_str(value)
    return value_as_str(row.get("Status", "")) or "—"


def parse_results(results: pd.DataFrame) -> list[dict[str, Any]]:
    parsed: list[dict[str, Any]] = []

    if results is None or results.empty:
        return parsed

    for _, row in results.iterrows():
        abbreviation = clean_text(row.get("Abbreviation", "")).upper()
        driver_number = clean_text(row.get("DriverNumber", ""))
        full_name = clean_text(row.get("FullName", "")) or abbreviation
        team_name = clean_text(row.get("TeamName", ""))

        # Preskoči retke poput "None None".
        if (
            not full_name
            or not team_name
            or full_name.lower() == "none"
            or team_name.lower() == "none"
        ):
            continue

        driver_id = slugify(abbreviation or driver_number or full_name)

        if not driver_id:
            continue

        position = value_as_int(row.get("Position"))

        parsed.append(
            {
                "driverId": driver_id,
                "abbreviation": abbreviation or driver_id.upper(),
                "fullName": full_name,
                "teamName": team_name,
                "position": position,
                "status": value_as_str(row.get("Status", "")),
                "time": format_result_time(row),
                "championshipPoints": value_as_float(row.get("Points", 0)),
                "dnf": is_dnf(row),
            }
        )

    # Vozači bez klasificirane pozicije idu na kraj.
    return sorted(
        parsed,
        key=lambda item: item["position"] if item["position"] is not None else 999,
    )

def fetch_session(session_name: str, year: int, round_number: int, session_date: Any) -> dict[str, Any]:
    session_id = SESSION_IDS.get(session_name.lower(), slugify(session_name))
    session_payload = {
        "id": session_id,
        "label": session_name,
        "start": to_iso(session_date),
        "status": "upcoming",
        "results": [],
    }

    session_start = pd.Timestamp(session_date)
    if session_start.tzinfo is None:
        session_start = session_start.tz_localize("UTC")
    else:
        session_start = session_start.tz_convert("UTC")

    if session_start.to_pydatetime() > datetime.now(timezone.utc):
        return session_payload

    try:
        session = fastf1.get_session(year, round_number, session_name)
        # Loading telemetry is not needed for this project and makes the import substantially slower.
        session.load(telemetry=False, weather=False, messages=False)
        session_payload["results"] = parse_results(session.results)
        session_payload["status"] = "finished" if session_payload["results"] else "unavailable"
    except Exception as error:  # FastF1 can legitimately lack a session while it is being published.
        session_payload["status"] = "unavailable"
        print(f"  ! Ne mogu učitati {session_name}: {error}")

    return session_payload


def event_sessions(event: pd.Series, year: int, round_number: int) -> list[dict[str, Any]]:
    sessions: list[dict[str, Any]] = []
    for index in range(1, 6):
        session_name = event.get(f"Session{index}")
        if session_name is None or pd.isna(session_name):
            continue
        session_name = str(session_name)
        if session_name.lower() in {"nan", "none"}:
            continue
        session_date = event.get(f"Session{index}DateUtc")
        if session_date is None or pd.isna(session_date):
            session_date = event.get(f"Session{index}Date")
        if session_date is None or pd.isna(session_date):
            continue
        sessions.append(fetch_session(session_name, year, round_number, session_date))
    return sessions


def import_season(season: int) -> None:
    db = initialise_firestore()
    CACHE_DIR.mkdir(exist_ok=True)
    fastf1.Cache.enable_cache(str(CACHE_DIR))

    print(f"Učitavam raspored za sezonu {season}…")
    schedule = fastf1.get_event_schedule(season, include_testing=False)
    all_drivers: dict[str, dict[str, Any]] = {}
    race_documents: list[tuple[Any, dict[str, Any]]] = []

    for _, event in schedule.iterrows():
        round_number = value_as_int(event.get("RoundNumber"))
        if not round_number or round_number < 1:
            continue

        event_name = value_as_str(event.get("EventName"))
        country = value_as_str(event.get("Country"))
        location = value_as_str(event.get("Location"))
        print(f"• Runda {round_number}: {event_name}")
        sessions = event_sessions(event, season, round_number)
        race_session = next((session for session in sessions if session["id"] == "race"), None)
        race_results = race_session["results"] if race_session and race_session["status"] == "finished" else []

        for session in sessions:
            for result in session.get("results", []):
                all_drivers[result["driverId"]] = {
                    "driverId": result["driverId"],
                    "fullName": result["fullName"],
                    "lastName": result["fullName"].split(" ")[-1],
                    "abbreviation": result["abbreviation"],
                    "teamName": result["teamName"],
                    "active": True,
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                }

        race_start = race_session["start"] if race_session else to_iso(event.get("EventDate"))
        document_id = f"{season}-r{round_number:02d}"
        race_documents.append(
            (
                db.collection("races").document(document_id),
                {
                    "season": season,
                    "round": round_number,
                    "eventName": event_name,
                    "officialEventName": value_as_str(event.get("OfficialEventName")),
                    "country": country,
                    "location": location,
                    "eventFormat": value_as_str(event.get("EventFormat")),
                    "raceStart": race_start,
                    "sessions": sessions,
                    "raceResults": race_results,
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                },
            )
        )

    # Firestore batched writes may contain up to 500 operations. Split them safely.
    writes: list[tuple[Any, dict[str, Any], bool]] = []
    writes.extend((reference, payload, True) for reference, payload in race_documents)
    writes.extend((db.collection("drivers").document(driver_id), payload, True) for driver_id, payload in all_drivers.items())

    for start in range(0, len(writes), 450):
        batch = db.batch()
        for reference, payload, merge in writes[start : start + 450]:
            batch.set(reference, payload, merge=merge)
        batch.commit()

    print(f"Sinkronizacija završena: {len(race_documents)} utrka i {len(all_drivers)} vozača.")
    print("Zatim po potrebi pokreni: npm run score")


def main() -> None:
    parser = argparse.ArgumentParser(description="Sinkroniziraj F1 podatke iz FastF1 u Firestore.")
    parser.add_argument("--season", type=int, default=datetime.now().year, help="Godina sezone, npr. 2026")
    args = parser.parse_args()

    try:
        import_season(args.season)
    except Exception as error:
        print(f"Greška: {error}", file=sys.stderr)
        raise SystemExit(1) from error


if __name__ == "__main__":
    main()
