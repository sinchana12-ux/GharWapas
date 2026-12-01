"""SQLite persistence and sample clinical demo data for GharWapas."""

from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

IST = timezone(timedelta(hours=5, minutes=30))
DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gharwapas.db")


def now_ist_iso() -> str:
    return datetime.now(IST).strftime("%Y-%m-%d %I:%M %p IST")


def _today_plus(days: int) -> str:
    return (datetime.now(IST) + timedelta(days=days)).strftime("%d %b %Y")


def _today_minus(days: int) -> str:
    return (datetime.now(IST) - timedelta(days=days)).strftime("%Y-%m-%d")


def _seed_patients() -> list[dict[str, Any]]:
    verified_time = now_ist_iso()
    return [
        {
            "id": "pat-ramesh-01",
            "isDemo": True,
            "name": "Ramesh Gowda",
            "age": 68,
            "preferredLanguage": "kn",
            "supportedLanguages": ["kn", "hi", "en"],
            "hospitalName": "Narayana Health City, Bengaluru",
            "doctorName": "Dr. Arvind Kulkarni (Cardiology)",
            "dischargeDate": _today_minus(3),
            "procedure": "Post-Angioplasty & Diabetes Stabilization",
            "caregiver": {
                "name": "Kavitha Ramesh (Daughter)",
                "phone": "+91 98450 11223",
                "relation": "Daughter",
                "consentGranted": True,
                "consentUpdatedAt": verified_time,
                "pin": "1234",
                "connected": True,
                "lastSeen": "Active 5 mins ago",
            },
            "emergencyContact": {
                "name": "Hospital Cardiac Helpline",
                "phone": "108 / 080-7122-2222",
            },
            "carePlan": {
                "verified": True,
                "lastVerifiedAt": verified_time,
                "verifiedBy": "Dr. Arvind Kulkarni & Kavitha Ramesh (Caregiver)",
                "summarySource": "Verified Discharge Summary (Demo Sample)",
                "medications": [
                    {
                        "id": "med-ecosprin",
                        "name": "Ecosprin AV",
                        "dosage": "75mg / 20mg",
                        "quantity": "1 tablet",
                        "slots": ["morning"],
                        "times": ["08:30 AM"],
                        "foodRelation": "After breakfast",
                        "instructions": "1 tablet after breakfast with water",
                        "simpleExplanation": "Eat your morning breakfast first. Then swallow 1 Ecosprin tablet with a glass of water.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "pending",
                        "statusBySlot": {"morning": "due"},
                    },
                    {
                        "id": "med-metformin",
                        "name": "Metformin",
                        "dosage": "500mg",
                        "quantity": "1 tablet",
                        "slots": ["morning", "night"],
                        "times": ["08:30 AM", "08:30 PM"],
                        "foodRelation": "After food",
                        "instructions": "1 tablet after breakfast and 1 tablet after dinner",
                        "simpleExplanation": "Take 1 Metformin tablet right after breakfast, and 1 tablet right after dinner.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "pending",
                        "statusBySlot": {"morning": "missed", "night": "upcoming"},
                    },
                    {
                        "id": "med-pantop",
                        "name": "Pantoprazole",
                        "dosage": "40mg",
                        "quantity": "1 tablet",
                        "slots": ["morning"],
                        "times": ["07:30 AM"],
                        "foodRelation": "Before breakfast",
                        "instructions": "1 tablet on an empty stomach 30 minutes before breakfast",
                        "simpleExplanation": "Take 1 Pantoprazole tablet early in the morning before eating anything.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "verified",
                        "statusBySlot": {"morning": "taken"},
                    },
                    {
                        "id": "med-clopidogrel",
                        "name": "Clopidogrel",
                        "dosage": "75mg",
                        "quantity": "1 tablet",
                        "slots": ["afternoon"],
                        "times": ["02:00 PM"],
                        "foodRelation": "After lunch",
                        "instructions": "1 tablet after lunch daily — do not skip",
                        "simpleExplanation": "After eating lunch, swallow 1 Clopidogrel tablet with water. Never stop without asking the doctor.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "pending",
                        "statusBySlot": {"afternoon": "upcoming"},
                    },
                ],
                "appointments": [
                    {
                        "id": "appt-cardio-1",
                        "title": "Cardiology Post-Discharge Review & ECG",
                        "date": _today_plus(4),
                        "time": "10:30 AM",
                        "doctor": "Dr. Arvind Kulkarni",
                        "location": "Narayana Health City, OPD Block B",
                        "notes": "Bring all current medicine strips and morning fasting sugar report.",
                        "needsVerification": False,
                    },
                    {
                        "id": "appt-lab-1",
                        "title": "Fasting Blood Sugar & Lipid Check",
                        "date": _today_plus(3),
                        "time": "07:30 AM",
                        "doctor": "Diagnostic Lab",
                        "location": "Local Primary Health Centre / Lab",
                        "notes": "Do not eat or drink tea/coffee before blood test.",
                        "needsVerification": False,
                    },
                ],
                "diet": {
                    "eat": [
                        "Warm home-cooked soft meals: ragi mudde, idli, steamed vegetables, dal",
                        "Plenty of plain drinking water (unless doctor restricted fluids)",
                        "Fresh fruits like papaya and apple in small portions",
                    ],
                    "avoid": [
                        "Avoid salty pickles, papad, fried snacks, and coconut-heavy gravies",
                        "Avoid sweets, sugar in tea/coffee, and sugary juices",
                        "Avoid smoking, tobacco, and alcohol completely",
                    ],
                },
                "precautions": [
                    "Do not lift heavy weights (above 3 kg) or climb stairs rapidly for 2 weeks.",
                    "Keep the wrist/groin catheter site dry and clean; check daily for swelling or redness.",
                    "Walk slowly for 10 minutes indoors twice a day; stop immediately if tired or breathless.",
                    "Seek urgent care immediately if you feel chest pain, tightness, severe sweating, or dizziness.",
                ],
            },
            "checkIns": [
                {
                    "id": "chk-seed-1",
                    "timestamp": _today_minus(1) + " 09:15 AM",
                    "feeling": "Doing okay, mild tiredness",
                    "discomfortReported": False,
                    "symptoms": [],
                    "teachBackPassed": True,
                    "notes": "Confirmed morning medicines taken after breakfast.",
                }
            ],
            "alerts": [
                {
                    "id": "alt-seed-1",
                    "type": "missed_medicine",
                    "severity": "warning",
                    "title": "Missed Morning Dose: Metformin 500mg",
                    "message": "Morning dose scheduled at 08:30 AM has not been marked taken.",
                    "timestamp": "Today 09:15 AM",
                    "acknowledged": False,
                }
            ],
        },
        {
            "id": "pat-kamala-02",
            "isDemo": True,
            "name": "Kamala Devi",
            "age": 64,
            "preferredLanguage": "hi",
            "supportedLanguages": ["hi", "kn", "en"],
            "hospitalName": "AIIMS / District Ortho Care, Jaipur",
            "doctorName": "Dr. Meenakshi Sharma (Orthopedics)",
            "dischargeDate": _today_minus(5),
            "procedure": "Right Knee Replacement Recovery",
            "caregiver": {
                "name": "Suresh Verma (Son)",
                "phone": "+91 98290 44556",
                "relation": "Son",
                "consentGranted": True,
                "consentUpdatedAt": verified_time,
                "pin": "1234",
                "connected": True,
                "lastSeen": "Active 12 mins ago",
            },
            "emergencyContact": {
                "name": "Ortho Emergency Desk",
                "phone": "108 / 0141-256-7788",
            },
            "carePlan": {
                "verified": True,
                "lastVerifiedAt": verified_time,
                "verifiedBy": "Dr. Meenakshi Sharma & Suresh Verma (Caregiver)",
                "summarySource": "Verified Discharge Summary (Demo Sample)",
                "medications": [
                    {
                        "id": "med-calcium",
                        "name": "Shelcal HD (Calcium + Vit D3)",
                        "dosage": "500mg",
                        "quantity": "1 tablet",
                        "slots": ["morning"],
                        "times": ["09:00 AM"],
                        "foodRelation": "After breakfast",
                        "instructions": "1 tablet after breakfast",
                        "simpleExplanation": "Eat breakfast first, then take 1 white Shelcal tablet with water.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "pending",
                        "statusBySlot": {"morning": "due"},
                    },
                    {
                        "id": "med-rivaroxaban",
                        "name": "Rivaroxaban",
                        "dosage": "10mg",
                        "quantity": "1 tablet",
                        "slots": ["night"],
                        "times": ["09:00 PM"],
                        "foodRelation": "After dinner",
                        "instructions": "1 tablet after dinner for clot prevention",
                        "simpleExplanation": "After dinner at night, swallow 1 Rivaroxaban tablet with water.",
                        "needsVerification": False,
                        "verificationIssues": [],
                        "verified": True,
                        "teachBackStatus": "pending",
                        "statusBySlot": {"night": "upcoming"},
                    },
                ],
                "appointments": [
                    {
                        "id": "appt-ortho-1",
                        "title": "Stitch Check & Physiotherapy Review",
                        "date": _today_plus(5),
                        "time": "11:00 AM",
                        "doctor": "Dr. Meenakshi Sharma",
                        "location": "Ortho Clinic Room 4",
                        "notes": "Bring walker and wear loose cotton salwar/trousers.",
                        "needsVerification": False,
                    }
                ],
                "diet": {
                    "eat": [
                        "Protein-rich dal, paneer, curd, and green leafy vegetables for bone healing",
                        "Warm milk with turmeric if advised, and 8 glasses of water",
                    ],
                    "avoid": [
                        "Avoid deep-fried street food, excess ghee, and very salty pickles",
                        "Avoid sitting cross-legged on the floor during meals",
                    ],
                },
                "precautions": [
                    "Always use the walker when walking to the bathroom or kitchen.",
                    "Keep the knee bandage dry; do not pour water directly over stitches.",
                    "Do gentle ankle pump exercises every 2 hours while resting.",
                    "Alert doctor immediately if knee becomes very hot, red, oozing pus, or calf swells.",
                ],
            },
            "checkIns": [],
            "alerts": [],
        },
    ]


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    conn = get_conn()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS patients (
                id TEXT PRIMARY KEY,
                data_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.commit()
        cur = conn.execute("SELECT COUNT(*) AS cnt FROM patients")
        count = cur.fetchone()["cnt"]
        if count == 0:
            for patient in _seed_patients():
                conn.execute(
                    "INSERT INTO patients (id, data_json, updated_at) VALUES (?, ?, ?)",
                    (patient["id"], json.dumps(patient), now_ist_iso()),
                )
            conn.commit()
    finally:
        conn.close()


def list_patients() -> list[dict[str, Any]]:
    init_db()
    conn = get_conn()
    try:
        rows = conn.execute("SELECT data_json FROM patients ORDER BY rowid ASC").fetchall()
        result: list[dict[str, Any]] = []
        for r in rows:
            p = json.loads(r["data_json"])
            # Strip PIN before sending list summary
            safe = dict(p)
            if "caregiver" in safe:
                cg = dict(safe["caregiver"])
                cg.pop("pin", None)
                safe["caregiver"] = cg
            result.append(safe)
        return result
    finally:
        conn.close()


def get_patient(patient_id: str, include_pin: bool = False) -> dict[str, Any] | None:
    init_db()
    conn = get_conn()
    try:
        row = conn.execute("SELECT data_json FROM patients WHERE id = ?", (patient_id,)).fetchone()
        if not row:
            return None
        p = json.loads(row["data_json"])
        if not include_pin and "caregiver" in p:
            cg = dict(p["caregiver"])
            cg.pop("pin", None)
            p["caregiver"] = cg
        return p
    finally:
        conn.close()


def save_patient(patient: dict[str, Any]) -> dict[str, Any]:
    init_db()
    conn = get_conn()
    try:
        conn.execute(
            """
            INSERT INTO patients (id, data_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at
            """,
            (patient["id"], json.dumps(patient), now_ist_iso()),
        )
        conn.commit()
        return get_patient(patient["id"])  # type: ignore[return-value]
    finally:
        conn.close()


def create_patient(payload: dict[str, Any]) -> dict[str, Any]:
    verified_time = now_ist_iso()
    patient_id = f"pat-{uuid.uuid4().hex[:8]}"
    care_plan = payload.get("carePlan") or {
        "verified": False,
        "lastVerifiedAt": verified_time,
        "verifiedBy": payload.get("caregiverName", "Family Caregiver"),
        "summarySource": "Registered Discharge Plan",
        "medications": [],
        "appointments": [],
        "diet": {"eat": [], "avoid": []},
        "precautions": [],
    }
    care_plan.setdefault("lastVerifiedAt", verified_time)
    care_plan.setdefault("verifiedBy", payload.get("caregiverName", "Family Caregiver"))
    patient = {
        "id": patient_id,
        "isDemo": False,
        "name": payload.get("name", "Patient").strip(),
        "age": payload.get("age") or 65,
        "preferredLanguage": payload.get("preferredLanguage", "kn"),
        "supportedLanguages": ["kn", "hi", "en"],
        "hospitalName": payload.get("hospitalName", "Local Hospital").strip(),
        "doctorName": payload.get("doctorName", "Treating Doctor").strip(),
        "dischargeDate": payload.get("dischargeDate") or _today_minus(0),
        "procedure": payload.get("procedure", "Post-Hospital Recovery").strip(),
        "caregiver": {
            "name": payload.get("caregiverName", "Family Caregiver").strip(),
            "phone": payload.get("caregiverPhone", "").strip(),
            "relation": payload.get("caregiverRelation", "Family").strip(),
            "consentGranted": bool(payload.get("consentGranted", True)),
            "consentUpdatedAt": verified_time,
            "pin": str(payload.get("caregiverPin") or "1234").strip(),
            "connected": bool(payload.get("caregiverPhone", "").strip()),
            "lastSeen": "Registered just now",
        },
        "emergencyContact": {
            "name": "Emergency Ambulance / Hospital",
            "phone": "108",
        },
        "carePlan": care_plan,
        "checkIns": [],
        "alerts": [],
    }
    return save_patient(patient)
