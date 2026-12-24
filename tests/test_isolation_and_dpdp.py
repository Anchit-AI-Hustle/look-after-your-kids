"""Row-level isolation, DPDP consent, pickup mismatch, and geofence tests for Look After Your Kids."""

import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

_TMP = tempfile.TemporaryDirectory()
os.environ["LAYK_DB_PATH"] = os.path.join(_TMP.name, "test_layk.db")

from fastapi.testclient import TestClient
from app.db import init_db
from app.main import app


class TestLookAfterYourKids(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()
        cls.client = TestClient(app)

    def _login(self, email: str, password: str) -> str:
        res = self.client.post("/api/auth/login", json={"email": email, "password": password})
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()["access_token"]

    def test_health(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["bus_gps_adapter_status"], "awaiting_authorized_credentials")

    def test_cross_family_isolation_403(self):
        beta_tok = self._login("parent-beta@layk.local", "LaykBeta#2026!")
        res = self.client.get("/api/parent/children/ch_kid_01", headers={"Authorization": f"Bearer {beta_tok}"})
        self.assertEqual(res.status_code, 403)

    def test_dpdp_parental_consent_required(self):
        tok = self._login("parent@layk.local", "LaykParent#2026!")
        res = self.client.post(
            "/api/parent/children",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "display_name": "NoConsentChild",
                "age_band": "under_8",
                "mode": "child_school",
                "dpdp_verifiable_parental_consent": False,
            },
        )
        self.assertEqual(res.status_code, 400)

    def test_cross_school_isolation_403(self):
        oak_tok = self._login("oak@layk.local", "LaykOak#2026!")
        res = self.client.post(
            "/api/school/attendance",
            headers={"Authorization": f"Bearer {oak_tok}"},
            json={"child_id": "ch_kid_01", "event_type": "check_in"},
        )
        self.assertEqual(res.status_code, 403)

    def test_transport_operator_blocked_from_safeguarding_403(self):
        tr_tok = self._login("transport@layk.local", "LaykBus#2026!")
        res = self.client.get("/api/school/safeguarding", headers={"Authorization": f"Bearer {tr_tok}"})
        self.assertEqual(res.status_code, 403)

    def test_pickup_pin_match_and_mismatch_alert(self):
        sch_tok = self._login("school@layk.local", "LaykSchool#2026!")
        headers = {"Authorization": f"Bearer {sch_tok}"}

        ok = self.client.post("/api/school/pickup-gate/verify", headers=headers, json={"child_id": "ch_kid_01", "entered_pin": "482910"})
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(ok.json()["approved"])

        bad = self.client.post("/api/school/pickup-gate/verify", headers=headers, json={"child_id": "ch_kid_01", "entered_pin": "000000"})
        self.assertEqual(bad.status_code, 200)
        self.assertFalse(bad.json()["approved"])
        self.assertEqual(bad.json()["result"], "mismatch_blocked")

    def test_geofence_outside_creates_amber_alert(self):
        tok = self._login("parent@layk.local", "LaykParent#2026!")
        res = self.client.post(
            "/api/parent/location/ping",
            headers={"Authorization": f"Bearer {tok}"},
            json={"child_id": "ch_kid_01", "lat": 28.7041, "lon": 77.1025},
        )
        self.assertEqual(res.status_code, 201)
        self.assertFalse(res.json()["in_safe_zone"])

    def test_child_sos_separated_from_ai_alerts(self):
        ch_tok = self._login("child@layk.local", "LaykChild#2026!")
        sos = self.client.post("/api/child/sos", headers={"Authorization": f"Bearer {ch_tok}"}, json={"note": "Test SOS"})
        self.assertEqual(sos.status_code, 201)
        self.assertEqual(sos.json()["alert_class"], "child_sos")

        par_tok = self._login("parent@layk.local", "LaykParent#2026!")
        alerts = self.client.get("/api/parent/alerts", headers={"Authorization": f"Bearer {par_tok}"}).json()
        self.assertTrue(len(alerts["child_sos_alerts"]) >= 1)

    def test_phone_pin_not_found_then_signup_and_login(self):
        nf = self.client.post("/api/auth/phone-login", json={"phone": "9811122233", "pin": "4321"})
        self.assertEqual(nf.status_code, 404)
        self.assertEqual(nf.json()["detail"], "USER_NOT_FOUND")

        su = self.client.post(
            "/api/auth/phone-signup",
            json={"phone": "+91-9811122233", "pin": "4321", "full_name": "Meera Parent", "role": "parent"},
        )
        self.assertEqual(su.status_code, 201, su.text)
        self.assertTrue(su.json()["user"]["family_id"].startswith("fam_"))

        ok = self.client.post("/api/auth/phone-login", json={"phone": "9811122233", "pin": "4321"})
        self.assertEqual(ok.status_code, 200)

        bad = self.client.post("/api/auth/phone-login", json={"phone": "9811122233", "pin": "9999"})
        self.assertEqual(bad.status_code, 401)

    def test_smart_room_cameras_and_cross_family_isolation(self):
        par_tok = self._login("parent@layk.local", "LaykParent#2026!")
        headers = {"Authorization": f"Bearer {par_tok}"}
        listed = self.client.get("/api/parent/rooms", headers=headers)
        self.assertEqual(listed.status_code, 200)
        self.assertGreaterEqual(len(listed.json()["rooms"]), 4)

        created = self.client.post(
            "/api/parent/rooms",
            headers=headers,
            json={"name": "Kitchen Doorway", "monitored_zones": "Stove boundary + doorway"},
        )
        self.assertEqual(created.status_code, 201)
        rid = created.json()["id"]

        shutter = self.client.put(f"/api/parent/rooms/{rid}/shutter", headers=headers, json={"shutter_closed": True})
        self.assertEqual(shutter.status_code, 200)
        self.assertTrue(shutter.json()["shutter_closed"])

        cue = self.client.post(
            f"/api/parent/rooms/{rid}/hazard-cue",
            headers=headers,
            json={"detail": "Toddler approached kitchen doorway boundary"},
        )
        self.assertEqual(cue.status_code, 201)
        self.assertEqual(cue.json()["alert_class"], "ai_sensor_risk")

        beta_tok = self._login("parent-beta@layk.local", "LaykBeta#2026!")
        forbidden = self.client.put(
            f"/api/parent/rooms/{rid}/shutter",
            headers={"Authorization": f"Bearer {beta_tok}"},
            json={"shutter_closed": False},
        )
        self.assertEqual(forbidden.status_code, 403)


if __name__ == "__main__":
    unittest.main()
