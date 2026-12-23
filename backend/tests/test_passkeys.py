import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import test_auth
from test_auth import HEADERS
from app.api.passkeys import verifier


class Passkeys(unittest.TestCase):
    tearDown = test_auth.AuthenticationTests.tearDown
    setup_owner = test_auth.AuthenticationTests.setup_owner

    def setUp(self):
        test_auth.AuthenticationTests.setUp(self)
        self.setup_owner()

    def test_passkeys_only_accept_same_origin_contexts(self):
        server = verifier("https://dock.test")
        server._check_cross_origin(SimpleNamespace(cross_origin=False, top_origin=None))
        for cross, top in (
            (True, None),
            (True, "https://other.test"),
            (False, "https://other.test"),
        ):
            with self.subTest(cross=cross, top=top), self.assertRaises(ValueError):
                server._check_cross_origin(
                    SimpleNamespace(cross_origin=cross, top_origin=top)
                )

    @patch.dict(os.environ, {"PASSKEY_ORIGIN": "https://dock.test"})
    def test_policy_and_scope(self):
        def post(path, data=None, host="https://dock.test"):
            return self.client.post(
                "/api/auth/passkeys/" + path,
                headers={**HEADERS, "Origin": host},
                json=data,
            )

        self.assertEqual(post("challenge", host="https://other.test").status_code, 403)
        with patch("app.api.passkeys.password_login_enabled", return_value=False):
            self.assertEqual(post("challenge").status_code, 403)
        self.assertEqual(
            post("register", dict(name="no", password="invalid")).status_code, 403
        )
        challenge = post("challenge").json()
        self.assertEqual(challenge["options"]["userVerification"], "required")
        data = dict(ticket=challenge["ticket"], response={})
        self.assertEqual(post("confirm", data).status_code, 403)
        self.assertEqual(post("login", data).status_code, 409)
