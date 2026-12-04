"""Regression checks for Auth0-only invitees and verified address binding."""

import io
import json
import unittest
from unittest.mock import MagicMock, patch
from uuid import UUID

from fastapi import HTTPException

from database.practice_settings import accept_email_invitation, verified_practice_email
from server import inbox


class PracticeInvitationTests(unittest.TestCase):
    def test_verified_email_is_bound_to_access_token_subject(self):
        profiles = [
            ({"sub": "auth0|invitee", "email": "Nadia.Brooks@example.com", "email_verified": True},
             "nadia.brooks@example.com"),
            ({"sub": "auth0|different", "email": "nadia.brooks@example.com", "email_verified": True}, None),
            ({"sub": "auth0|invitee", "email": "nadia.brooks@example.com", "email_verified": False}, None),
        ]
        for profile, expected in profiles:
            with self.subTest(profile=profile), patch("database.auth.auth0_domain", return_value="tenant.auth0.com"), \
                    patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(profile).encode())) as userinfo:
                self.assertEqual(verified_practice_email("Bearer test-token", "auth0|invitee"), expected)
                request = userinfo.call_args.args[0]
                self.assertEqual(request.full_url, "https://tenant.auth0.com/userinfo")
                self.assertEqual(request.get_header("Authorization"), "Bearer test-token")

    def test_invitation_appears_before_application_onboarding(self):
        connection = MagicMock()
        connection.__enter__.return_value = connection
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.fetchall.return_value = []
        cursor.fetchone.return_value = None
        invitations = [{"id": "practice-invitation", "source": "email"}]
        with patch("server.validate_access_token", return_value={"sub": "auth0|invitee"}), \
                patch("server.connect", return_value=connection), \
                patch("server.practice_settings.inbox_invitations", return_value=invitations):
            result = inbox("Bearer test-token")
        self.assertEqual(result["role"], "unregistered")
        self.assertEqual(result["unreadCount"], 1)
        self.assertEqual(result["practiceInvitations"], invitations)

    def test_unfinished_client_setup_does_not_block_joining_as_therapist(self):
        registration = {"id": "draft-registration", "status": "pending"}
        result, cursor = self.accept_with_registration(registration)
        self.assertEqual(result, {"accepted": True})
        statements = cursor.execute.call_args_list
        self.assertTrue(any("SET status = 'deactivated', discoverable = false" in call.args[0]
                            and call.args[1] == ("draft-registration",) for call in statements))
        self.assertTrue(any("INSERT INTO app.organization_practitioners" in call.args[0] for call in statements))

    def test_connected_client_cannot_join_as_therapist_with_same_sign_in(self):
        with self.assertRaises(HTTPException) as raised:
            self.accept_with_registration({"id": "connected-registration", "status": "connected"})
        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("connected client profile", raised.exception.detail)

    def accept_with_registration(self, registration):
        connection = MagicMock()
        connection.__enter__.return_value = connection
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.fetchone.side_effect = [
            {"organization_id": "practice", "invitee_name": "Test Therapist",
             "accepted_at": None, "accepted_by_user_id": None},
            registration, None, {"id": "actor"}, {"id": "membership"},
        ]
        with patch("database.practice_settings.validate_access_token", return_value={"sub": "auth0|invitee"}), \
                patch("database.practice_settings.verified_practice_email", return_value="invitee@example.com"), \
                patch("database.practice_settings.connect", return_value=connection):
            result = accept_email_invitation(UUID(int=1), "Bearer test-token")
        return result, cursor
