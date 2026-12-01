"""HTTP + JSON server for GharWapas post-hospital recovery companion."""

from __future__ import annotations

import json
import mimetypes
import os
import sys
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlparse

import db
from discharge_parser import parse_discharge_summary

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")


class GharWapasHandler(BaseHTTPRequestHandler):
    """Serves static frontend assets and JSON API endpoints."""

    server_version = "GharWapas/1.0"

    def log_message(self, format: str, *args: Any) -> None:
        # Clean concise server logs
        sys.stderr.write(f"[GharWapas] {self.address_string()} - {format % args}\n")

    def _send_json(self, status: int, data: Any) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_file(self, rel_path: str) -> None:
        safe_path = os.path.normpath(rel_path).lstrip("/")
        if safe_path in ("", "."):
            full_path = os.path.join(BASE_DIR, "index.html")
        else:
            full_path = os.path.join(BASE_DIR, safe_path)

        # Prevent directory traversal
        if not full_path.startswith(BASE_DIR) or not os.path.isfile(full_path):
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return

        mime, _ = mimetypes.guess_type(full_path)
        with open(full_path, "rb") as f:
            content = f.read()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(HTTPStatus.OK, {"status": "ok", "timestamp": db.now_ist_iso()})
            return

        if path == "/api/patients":
            self._send_json(HTTPStatus.OK, {"patients": db.list_patients()})
            return

        if path.startswith("/api/patients/"):
            parts = [p for p in path.split("/") if p]
            if len(parts) == 3:
                patient = db.get_patient(parts[2])
                if not patient:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                    return
                self._send_json(HTTPStatus.OK, {"patient": patient})
                return

        if path == "/" or path == "/index.html":
            self._serve_file("index.html")
            return
        if path.startswith("/static/"):
            self._serve_file(path)
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json()
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return

        if path == "/api/discharge/parse":
            text = str(body.get("text", "")).strip()
            if not text:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Discharge summary text is required"})
                return
            extracted = parse_discharge_summary(text)
            self._send_json(HTTPStatus.OK, {"extracted": extracted})
            return

        if path == "/api/patients":
            if not str(body.get("name", "")).strip():
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Patient name is required"})
                return
            patient = db.create_patient(body)
            self._send_json(HTTPStatus.CREATED, {"patient": patient})
            return

        if path == "/api/caregiver/verify":
            patient_id = str(body.get("patientId", "")).strip()
            pin = str(body.get("pin", "")).strip()
            patient = db.get_patient(patient_id, include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            cg = patient.get("caregiver", {})
            if not cg.get("consentGranted", False):
                self._send_json(
                    HTTPStatus.FORBIDDEN,
                    {"error": "Patient has paused caregiver access consent. Patient can re-enable consent in Settings."},
                )
                return
            if pin != str(cg.get("pin", "1234")):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "Incorrect caregiver PIN"})
                return
            safe_patient = db.get_patient(patient_id, include_pin=False)
            self._send_json(HTTPStatus.OK, {"authorized": True, "patient": safe_patient})
            return

        parts = [p for p in path.split("/") if p]
        # /api/patients/<id>/medicines/<med_id>/status
        if len(parts) == 6 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "medicines" and parts[5] == "status":
            patient_id, med_id = parts[2], parts[4]
            patient = db.get_patient(patient_id, include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            slot = str(body.get("slot", "")).strip()
            status = str(body.get("status", "")).strip()
            teach_back = body.get("teachBackStatus")
            updated = False
            for med in patient["carePlan"].get("medications", []):
                if med["id"] == med_id:
                    if slot and status:
                        med.setdefault("statusBySlot", {})[slot] = status
                    if teach_back:
                        med["teachBackStatus"] = teach_back
                    updated = True
                    break
            if not updated:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Medication not found"})
                return
            if status == "missed":
                patient.setdefault("alerts", []).insert(0, {
                    "id": f"alt-{uuid.uuid4().hex[:8]}",
                    "type": "missed_medicine",
                    "severity": "warning",
                    "title": f"Missed Dose Flagged ({slot})",
                    "message": f"Patient marked or missed dose for {med_id} ({slot}).",
                    "timestamp": db.now_ist_iso(),
                    "acknowledged": False,
                })
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.OK, {"patient": saved})
            return

        # /api/patients/<id>/check-ins
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "check-ins":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            entry = {
                "id": f"chk-{uuid.uuid4().hex[:8]}",
                "timestamp": db.now_ist_iso(),
                "feeling": body.get("feeling", "Checked in"),
                "discomfortReported": bool(body.get("discomfortReported", False)),
                "symptoms": body.get("symptoms", []),
                "teachBackPassed": bool(body.get("teachBackPassed", False)),
                "notes": body.get("notes", ""),
            }
            patient.setdefault("checkIns", []).insert(0, entry)
            if entry["discomfortReported"]:
                patient.setdefault("alerts", []).insert(0, {
                    "id": f"alt-{uuid.uuid4().hex[:8]}",
                    "type": "red_flag_symptom",
                    "severity": "critical",
                    "title": "Urgent Symptom Reported During Check-In",
                    "message": f"Reported: {', '.join(entry['symptoms']) or entry['notes']}",
                    "timestamp": db.now_ist_iso(),
                    "acknowledged": False,
                })
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.CREATED, {"patient": saved, "checkIn": entry})
            return

        # /api/patients/<id>/alerts
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "alerts":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            alert = {
                "id": f"alt-{uuid.uuid4().hex[:8]}",
                "type": body.get("type", "caregiver_help"),
                "severity": body.get("severity", "warning"),
                "title": body.get("title", "Patient Assistance Requested"),
                "message": body.get("message", "Patient requested family caregiver help."),
                "timestamp": db.now_ist_iso(),
                "acknowledged": False,
            }
            patient.setdefault("alerts", []).insert(0, alert)
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.CREATED, {"patient": saved, "alert": alert})
            return

        # /api/patients/<id>/alerts/<alert_id>/ack
        if len(parts) == 6 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "alerts" and parts[5] == "ack":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            for a in patient.get("alerts", []):
                if a["id"] == parts[4]:
                    a["acknowledged"] = True
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.OK, {"patient": saved})
            return

        # /api/patients/<id>/appointments
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "appointments":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            appt = {
                "id": f"appt-{uuid.uuid4().hex[:8]}",
                "title": str(body.get("title", "Hospital Follow-Up")).strip(),
                "date": str(body.get("date", "")).strip(),
                "time": str(body.get("time", "10:00 AM")).strip(),
                "doctor": str(body.get("doctor", patient.get("doctorName", "Treating Doctor"))).strip(),
                "location": str(body.get("location", patient.get("hospitalName", "Hospital OPD"))).strip(),
                "notes": str(body.get("notes", "")).strip(),
                "needsVerification": False,
            }
            patient["carePlan"].setdefault("appointments", []).append(appt)
            patient["carePlan"]["lastVerifiedAt"] = db.now_ist_iso()
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.CREATED, {"patient": saved, "appointment": appt})
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json()
        except Exception:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return

        parts = [p for p in path.split("/") if p]
        # /api/patients/<id>/care-plan
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "care-plan":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            care_plan = body.get("carePlan")
            if not isinstance(care_plan, dict):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "carePlan object required"})
                return
            # Ensure every manually confirmed medication is marked verified if issues cleared
            for med in care_plan.get("medications", []):
                med["needsVerification"] = bool(med.get("needsVerification", False))
                med["verified"] = not med["needsVerification"]
                if "statusBySlot" not in med:
                    med["statusBySlot"] = {s: "upcoming" for s in med.get("slots", ["morning"])}
            care_plan["verified"] = not any(m.get("needsVerification") for m in care_plan.get("medications", []))
            care_plan["lastVerifiedAt"] = db.now_ist_iso()
            care_plan["verifiedBy"] = body.get("verifiedBy") or patient["caregiver"]["name"]
            patient["carePlan"] = care_plan
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.OK, {"patient": saved})
            return

        # /api/patients/<id>/consent
        if len(parts) == 4 and parts[0] == "api" and parts[1] == "patients" and parts[3] == "consent":
            patient = db.get_patient(parts[2], include_pin=True)
            if not patient:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Patient not found"})
                return
            patient["caregiver"]["consentGranted"] = bool(body.get("consentGranted", True))
            patient["caregiver"]["consentUpdatedAt"] = db.now_ist_iso()
            if body.get("pin"):
                patient["caregiver"]["pin"] = str(body["pin"]).strip()
            saved = db.save_patient(patient)
            self._send_json(HTTPStatus.OK, {"patient": saved})
            return

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")


def run_server(port: int = 8090) -> None:
    db.init_db()
    server = ThreadingHTTPServer(("127.0.0.1", port), GharWapasHandler)
    print(f"GharWapas server running at http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    port_arg = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
    run_server(port_arg)
