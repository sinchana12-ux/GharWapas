"""Unit and HTTP API integration tests for GharWapas."""

from __future__ import annotations

import io
import json
import os
import sys
import tempfile
import unittest

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if APP_DIR not in sys.path:
    sys.path.insert(0, APP_DIR)

import db  # noqa: E402
import server  # noqa: E402
from discharge_parser import parse_discharge_summary  # noqa: E402


class _MockSocket:
    def __init__(self, raw_request: bytes) -> None:
        self._rfile = io.BytesIO(raw_request)
        self._wfile = io.BytesIO()

    def makefile(self, mode: str, *args: object, **kwargs: object) -> io.BytesIO:
        return self._rfile if "r" in mode else self._wfile

    def sendall(self, data: bytes) -> None:
        self._wfile.write(data)

    def raw_response(self) -> bytes:
        return self._wfile.getvalue()


class TestDischargeParser(unittest.TestCase):
    def test_clean_summary_extraction(self) -> None:
        text = """
        DISCHARGE MEDICATIONS:
        Tab. Ecosprin AV 75mg - 1 tablet morning after breakfast
        Tab. Metformin 500mg - 1-0-1 after food

        FOLLOW-UP APPOINTMENTS:
        Cardiology review on 15 Dec 2026 at 10:30 AM

        DIET INSTRUCTIONS:
        Avoid salty pickles and fried food
        Eat soft idli and dal

        PRECAUTIONS:
        Keep surgical wound dry and do not lift heavy weights
        """
        res = parse_discharge_summary(text)
        self.assertFalse(res["hasUnverifiedItems"])
        self.assertEqual(len(res["medications"]), 2)
        self.assertEqual(res["medications"][0]["name"], "Ecosprin Av")
        self.assertEqual(res["medications"][0]["dosage"], "75mg")
        self.assertEqual(res["medications"][0]["foodRelation"], "After breakfast")
        self.assertEqual(res["medications"][1]["slots"], ["morning", "night"])
        self.assertEqual(len(res["appointments"]), 1)
        self.assertIn("15 Dec 2026", res["appointments"][0]["date"])

    def test_ambiguous_and_conflicting_flags(self) -> None:
        text = """
        DISCHARGE MEDICATIONS:
        Tab. Atorva - take daily
        Tab. Metformin 500mg - 1 tablet before and after food
        Tab. Metformin 500mg - night after dinner
        """
        res = parse_discharge_summary(text)
        self.assertTrue(res["hasUnverifiedItems"])
        self.assertTrue(any("Missing dosage" in f for f in res["flags"]))
        self.assertTrue(any("Duplicate medicine" in f for f in res["flags"]))
        self.assertTrue(any(m["needsVerification"] for m in res["medications"]))


class TestServerAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp = tempfile.TemporaryDirectory()
        db.DB_PATH = os.path.join(cls._tmp.name, "test_gharwapas.db")
        db.init_db()

    @classmethod
    def tearDownClass(cls) -> None:
        cls._tmp.cleanup()

    def _req(self, path: str, method: str = "GET", payload: dict | None = None) -> tuple[int, dict]:
        body_bytes = json.dumps(payload).encode("utf-8") if payload is not None else b""
        headers = f"{method} {path} HTTP/1.1\r\nHost: localhost\r\n"
        if payload is not None:
            headers += f"Content-Type: application/json\r\nContent-Length: {len(body_bytes)}\r\n"
        headers += "\r\n"
        sock = _MockSocket(headers.encode("utf-8") + body_bytes)
        server.GharWapasHandler(sock, ("127.0.0.1", 50000), None)
        raw = sock.raw_response().decode("utf-8")
        head, _, resp_body = raw.partition("\r\n\r\n")
        status_code = int(head.splitlines()[0].split()[1])
        return status_code, json.loads(resp_body)

    def test_patients_and_pin_stripped(self) -> None:
        status, data = self._req("/api/patients")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(data["patients"]), 2)
        for p in data["patients"]:
            self.assertNotIn("pin", p["caregiver"])

    def test_caregiver_pin_and_consent_enforcement(self) -> None:
        # Wrong PIN
        st, _ = self._req("/api/caregiver/verify", "POST", {"patientId": "pat-ramesh-01", "pin": "9999"})
        self.assertEqual(st, 401)
        # Valid PIN
        st, body = self._req("/api/caregiver/verify", "POST", {"patientId": "pat-ramesh-01", "pin": "1234"})
        self.assertEqual(st, 200)
        self.assertTrue(body["authorized"])
        # Pause consent -> blocked even with right PIN
        st, _ = self._req("/api/patients/pat-ramesh-01/consent", "PUT", {"consentGranted": False})
        self.assertEqual(st, 200)
        st, _ = self._req("/api/caregiver/verify", "POST", {"patientId": "pat-ramesh-01", "pin": "1234"})
        self.assertEqual(st, 403)
        # Restore consent
        self._req("/api/patients/pat-ramesh-01/consent", "PUT", {"consentGranted": True})

    def test_onboarding_meds_checkin_and_alerts(self) -> None:
        st, parsed = self._req("/api/discharge/parse", "POST", {
            "text": "Tab. Amlodipine 5mg - 1 tablet morning after breakfast"
        })
        self.assertEqual(st, 200)
        meds = parsed["extracted"]["medications"]
        self.assertEqual(len(meds), 1)

        st, created = self._req("/api/patients", "POST", {
            "name": "Test Elder",
            "preferredLanguage": "kn",
            "caregiverName": "Ravi",
            "caregiverPhone": "9999988888",
            "carePlan": {
                "verified": True,
                "medications": meds,
                "appointments": [],
                "diet": {"eat": ["Idli"], "avoid": ["Salt"]},
                "precautions": ["Rest"],
            },
        })
        self.assertEqual(st, 201)
        pid = created["patient"]["id"]
        med_id = created["patient"]["carePlan"]["medications"][0]["id"]
        self.assertIn("lastVerifiedAt", created["patient"]["carePlan"])

        # Mark teach-back verified & dose taken
        st, updated = self._req(f"/api/patients/{pid}/medicines/{med_id}/status", "POST", {
            "slot": "morning",
            "status": "taken",
            "teachBackStatus": "verified",
        })
        self.assertEqual(st, 200)
        m = updated["patient"]["carePlan"]["medications"][0]
        self.assertEqual(m["statusBySlot"]["morning"], "taken")
        self.assertEqual(m["teachBackStatus"], "verified")

        # Urgent discomfort check-in creates critical alert
        st, chk = self._req(f"/api/patients/{pid}/check-ins", "POST", {
            "feeling": "Urgent",
            "discomfortReported": True,
            "symptoms": ["chest pain"],
            "notes": "chest pain",
        })
        self.assertEqual(st, 201)
        self.assertTrue(any(a["severity"] == "critical" for a in chk["patient"]["alerts"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
