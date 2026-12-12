import io
import json
import os
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

import jwt
from fastapi.testclient import TestClient
from main import app


class MessagingSessionTests(unittest.TestCase):
    device = "A" * 32
    user_id = "c08cca31-87f8-4c11-9d94-57aa9cb05667"
    full_id = "@u_c08cca3187f84c119d9457aa9cb05667:matrix.test"
    secret = "a-test-assertion-key-at-least-32-bytes-long"

    def setUp(self):
        self.client = TestClient(app)
        self.headers = {"Authorization": "Bearer account-fixture"}
        environment = patch.dict(os.environ, {
            "MATRIX_URL": "https://matrix.test", "MATRIX_JWT_SECRET": self.secret,
            "MATRIX_SERVER_NAME": "matrix.test", "SUPABASE_URL": "https://accounts.test",
            "SUPABASE_PUBLISHABLE_KEY": "publishable-fixture",
        })
        environment.start()
        self.addCleanup(environment.stop)

    def test_messaging_requires_account_token(self):
        response = self.client.post("/api/v1/messaging/session", json={"device_id": self.device})
        self.assertEqual(response.status_code, 401)

    def test_caller_cannot_select_matrix_account(self):
        response = self.client.post("/api/v1/messaging/session", headers=self.headers,
            json={"user_id": "@someone:matrix.test", "device_id": self.device})
        self.assertEqual(response.status_code, 422)

    def test_revoked_device_cannot_obtain_a_matrix_session(self):
        with patch("main.account_request", return_value={"id": self.user_id}), \
                patch("main.profile_request", return_value=[{"device_id": self.device}]), patch("main.opener.open") as upstream:
            response = self.client.post("/api/v1/messaging/session", headers=self.headers, json={"device_id": self.device})
        self.assertEqual(response.status_code, 403)
        upstream.assert_not_called()

    def test_assertion_is_derived_from_authenticated_account(self):
        matrix_response = {"user_id": self.full_id, "device_id": self.device, "access_token": "matrix-fixture"}
        with patch("main.account_request", return_value={"id": self.user_id}), \
                patch("main.profile_request", side_effect=[[], [{"display_name": "CipherChat User"}], [], None]), \
                patch("main.opener.open", return_value=io.BytesIO(json.dumps(matrix_response).encode())) as upstream:
            response = self.client.post("/api/v1/messaging/session", headers=self.headers, json={"device_id": self.device})
        self.assertEqual(response.json(), matrix_response)
        self.assertEqual(response.headers["cache-control"], "no-store")
        assertion = json.loads(upstream.call_args.args[0].data)
        claims = jwt.decode(assertion["token"], self.secret, algorithms=["HS256"], audience="cipherchat-matrix", issuer="cipherchat-api")
        self.assertEqual(claims["sub"], self.full_id[1:].split(":")[0])
        self.assertLessEqual(claims["exp"] - claims["iat"], 30)

    def test_account_deletion_rejects_old_email_verification(self):
        old = int(datetime.now(timezone.utc).timestamp()) - 600
        old_token = jwt.encode({"sub": self.user_id, "amr": [{"method": "otp", "timestamp": old}]}, self.secret, algorithm="HS256")
        with patch.dict(os.environ, {"MATRIX_ADMIN_TOKEN": "matrix-test", "SUPABASE_ADMIN_KEY": "supabase-test"}), \
                patch("main.account_request", return_value={"id": self.user_id}), patch("main.delete_upstream") as destroy:
            response = self.client.delete("/api/v1/account", headers={"Authorization": f"Bearer {old_token}"})
        self.assertEqual(response.status_code, 403)
        destroy.assert_not_called()

    def test_account_deletion_derives_both_targets_from_verified_token(self):
        now = int(datetime.now(timezone.utc).timestamp())
        token = jwt.encode({"sub": self.user_id, "amr": [{"method": "otp", "timestamp": now}]}, self.secret, algorithm="HS256")
        with patch.dict(os.environ, {"MATRIX_ADMIN_TOKEN": "matrix-test", "SUPABASE_ADMIN_KEY": "supabase-test"}), \
                patch("main.account_request", return_value={"id": self.user_id}), patch("main.delete_upstream") as destroy:
            response = self.client.delete("/api/v1/account", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(response.status_code, 204)
        calls = [call.args[0].full_url for call in destroy.call_args_list]
        self.assertEqual(calls, [
            "https://matrix.test/_synapse/admin/v1/deactivate/%40u_c08cca3187f84c119d9457aa9cb05667%3Amatrix.test",
            f"https://accounts.test/auth/v1/admin/users/{self.user_id}",
        ])
