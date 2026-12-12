import json
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from configure import configure


class RenderConfigurationTest(unittest.TestCase):
    @patch.dict(os.environ, {
        "MATRIX_SERVER_NAME": "matrix.example.test", "MATRIX_PUBLIC_URL": "https://matrix.example.test",
        "MATRIX_JWT_SECRET": "j" * 48, "MATRIX_INSTANCE_SECRET": "i" * 48, "MATRIX_EPHEMERAL_HOST": "true",
        "MATRIX_DATABASE_HOST": "pg.example.test", "MATRIX_DATABASE_USER": "synapse",
        "MATRIX_DATABASE_PASSWORD": "private-test-value", "MATRIX_DATABASE_NAME": "synapse",
        "MATRIX_S3_ENDPOINT": "https://objects.example.test/storage/v1/s3", "MATRIX_S3_REGION": "us-east-1",
        "MATRIX_S3_ACCESS_KEY_ID": "test-key", "MATRIX_S3_SECRET_ACCESS_KEY": "test-secret", "MATRIX_S3_BUCKET": "synapse",
        "PORT": "10000",
    }, clear=True)
    def test_stateless_instances_recreate_same_signing_key_and_persist_media(self):
        with TemporaryDirectory() as first, TemporaryDirectory() as second:
            first, second = Path(first), Path(second)
            configure(first)
            configure(second)
            self.assertEqual((first / "homeserver.signing.key").read_bytes(), (second / "homeserver.signing.key").read_bytes())
            settings = json.loads((first / "homeserver.yaml").read_text())
            self.assertEqual(settings["listeners"][0]["port"], 10000)
            self.assertTrue(settings["media_storage_providers"][0]["store_synchronous"])
            self.assertEqual(settings["database"]["name"], "psycopg2")
            with patch.dict(os.environ, {"MATRIX_INSTANCE_SECRET": "n" * 48}):
                with self.assertRaises(SystemExit):
                    configure(first)
            with patch.dict(os.environ, {"MATRIX_S3_SECRET_ACCESS_KEY": ""}):
                with self.assertRaises(SystemExit):
                    configure(second)
