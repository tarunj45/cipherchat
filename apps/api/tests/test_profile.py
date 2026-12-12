import os
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from main import app


class ProfileApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.auth = {"Authorization": "Bearer fixture-token"}

    def test_health(self):
        self.assertEqual(self.client.get("/health").json(), {"status": "ok"})

    def test_unconfigured_api_returns_503_for_authenticated_request(self):
        with patch.dict(os.environ, {"SUPABASE_URL": "", "SUPABASE_PUBLISHABLE_KEY": ""}):
            self.assertEqual(self.client.get("/ready").status_code, 503)
            self.assertEqual(self.client.get("/api/v1/profile", headers=self.auth).status_code, 503)

    def test_profile_requires_bearer_token(self):
        self.assertEqual(self.client.get("/api/v1/profile").status_code, 401)

    def test_profile_rejects_client_selected_user_id(self):
        with patch("main.profile_request") as upstream:
            response = self.client.put("/api/v1/profile", headers=self.auth, json={
                "username": "alice", "display_name": "Alice",
                "user_id": "e68aef27-c47c-4cf4-af0e-515a124c62d5",
            })
        self.assertEqual(response.status_code, 422)
        upstream.assert_not_called()

    def test_profile_rejects_blank_display_name_and_invalid_username(self):
        response = self.client.put("/api/v1/profile", headers=self.auth, json={
            "username": "Alice!", "display_name": "  ",
        })
        self.assertEqual(response.status_code, 422)

    def test_first_sign_in_may_have_no_profile(self):
        with patch("main.profile_request", return_value=[]):
            response = self.client.get("/api/v1/profile", headers=self.auth)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertIsNone(response.json())

    def test_save_uses_callers_token_for_database_request(self):
        stored = {"username": "alice", "display_name": "Alice"}
        with patch("main.profile_request", return_value=stored) as upstream:
            response = self.client.put("/api/v1/profile", headers=self.auth, json={
                "username": "alice", "display_name": " Alice ",
            })
        self.assertEqual(response.json(), stored)
        upstream.assert_called_once_with("fixture-token", "rpc/save_profile", {
            "requested_username": "alice", "requested_display_name": "Alice",
        })
