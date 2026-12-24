"""Tests for Look After Your Kids local-edge need predictor, parent coaching, feedback loop, and cross-family isolation."""

import os
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))


class TestChildNeedPredictor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp_dir = tempfile.TemporaryDirectory()
        os.environ["LAYK_DB_PATH"] = str(Path(cls.tmp_dir.name) / "test_layk_needs.db")
        from app.db import init_db
        from app.main import app

        init_db()
        cls.client = TestClient(app)

        login_a = cls.client.post(
            "/api/auth/login",
            json={"email": "parent@layk.local", "password": os.environ.get("LAYK_PARENT_A_PASSWORD", "LaykParent#2026!")},
        )
        assert login_a.status_code == 200, login_a.text
        cls.headers_a = {"Authorization": f"Bearer {login_a.json()['access_token']}"}

        login_b = cls.client.post(
            "/api/auth/login",
            json={"email": "parent-beta@layk.local", "password": os.environ.get("LAYK_PARENT_B_PASSWORD", "LaykBeta#2026!")},
        )
        assert login_b.status_code == 200, login_b.text
        cls.headers_b = {"Authorization": f"Bearer {login_b.json()['access_token']}"}

        children_a = cls.client.get("/api/parent/children", headers=cls.headers_a).json()["children"]
        cls.child_a_id = children_a[0]["id"]

    @classmethod
    def tearDownClass(cls):
        cls.tmp_dir.cleanup()

    def test_01_need_assessment_and_parent_coaching(self):
        r = self.client.get(f"/api/parent/baby/{self.child_a_id}/need-assessment", headers=self.headers_a)
        self.assertEqual(r.status_code, 200, r.text)
        data = r.json()
        self.assertEqual(data["processing_mode"], "local_edge_routine_model")
        self.assertGreaterEqual(len(data["ranked_needs"]), 4)
        self.assertGreaterEqual(len(data["parent_coaching_steps"]), 2)
        self.assertIn("Non-medical", data["medical_disclaimer"])

    def test_02_local_edge_nursery_simulation_never_uploads_raw_media(self):
        r = self.client.post(
            f"/api/parent/baby/{self.child_a_id}/edge-simulate",
            headers=self.headers_a,
            json={"scenario": "cry_and_warm_room"},
        )
        self.assertEqual(r.status_code, 200, r.text)
        body = r.json()
        self.assertEqual(body["edge_result"]["processing_mode"], "local_edge_only")
        self.assertFalse(body["edge_result"]["raw_media_uploaded"])
        self.assertGreaterEqual(len(body["edge_result"]["cues"]), 2)
        self.assertIn("need_assessment", body)

    def test_03_parent_feedback_loop_and_cross_family_isolation_403(self):
        fb = self.client.post(
            f"/api/parent/baby/{self.child_a_id}/need-feedback",
            headers=self.headers_a,
            json={"confirmed_need": "hungry", "was_helpful": True, "note": "Took full 120ml feed"},
        )
        self.assertEqual(fb.status_code, 201, fb.text)

        # Verify feedback increments personalization stats
        after = self.client.get(f"/api/parent/baby/{self.child_a_id}/need-assessment", headers=self.headers_a).json()
        self.assertGreaterEqual(after["personalization"]["feedback_samples"], 1)
        self.assertEqual(after["personalization"]["helpful_rate"], 1.0)

        # Family B must receive 403 Forbidden on Family A's child endpoints
        for method, path, payload in [
            ("GET", f"/api/parent/baby/{self.child_a_id}/need-assessment", None),
            ("POST", f"/api/parent/baby/{self.child_a_id}/edge-simulate", {"scenario": "settled_sleep"}),
            ("POST", f"/api/parent/baby/{self.child_a_id}/need-feedback", {"confirmed_need": "sleepy", "was_helpful": True}),
        ]:
            resp = (
                self.client.get(path, headers=self.headers_b)
                if method == "GET"
                else self.client.post(path, headers=self.headers_b, json=payload)
            )
            self.assertEqual(resp.status_code, 403, f"{method} {path} returned {resp.status_code}")


if __name__ == "__main__":
    unittest.main()
