"""Practice settings writes and private fields stay scoped to organization roles."""

import unittest
from unittest.mock import MagicMock, patch
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError

from database import practice_settings

ORGANIZATION_ID = UUID(int=1)


class PracticeSettingsTests(unittest.TestCase):
    def setUp(self):
        self.connection = MagicMock()
        self.connection.__enter__.return_value = self.connection
        self.cursor = self.connection.cursor.return_value.__enter__.return_value
        self.enterContext(patch.object(practice_settings, "connect", return_value=self.connection))
        self.enterContext(patch.object(practice_settings, "validate_access_token", return_value={"sub": "auth0|member"}))

    def test_private_settings_are_excluded_for_ordinary_members(self):
        self.cursor.fetchone.return_value = {
            "role": "therapist", "name": "Practice",
            "preferences": {"legal_name": "Protected", "services": "Individual", "unknown": "hidden"},
        }
        self.cursor.fetchall.return_value = []
        result = practice_settings.practice_settings(ORGANIZATION_ID, "Bearer test")
        self.assertEqual(result["preferences"], {"services": "Individual"})
        self.assertFalse(result["canManage"])

    def test_preferences_patch_writes_only_supplied_fields(self):
        self.cursor.rowcount = 1
        update = practice_settings.PracticePreferences(services=" Individual ")
        result = practice_settings.save_practice_preferences(ORGANIZATION_ID, update, "Bearer test")
        self.assertEqual(result, {"preferences": {"services": "Individual"}})
        self.assertEqual(self.cursor.execute.call_args.args[1][0].obj, {"services": "Individual"})

    def test_non_admin_cannot_invite_therapists(self):
        self.cursor.fetchone.return_value = {"role": "therapist"}
        invite = practice_settings.TherapistInvitation(name="Nadia Brooks", email="Nadia.Brooks@example.com")
        with self.assertRaises(HTTPException) as raised:
            practice_settings.invite_therapist(ORGANIZATION_ID, invite, "Bearer test")
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(self.cursor.execute.call_count, 1)

    def test_administrator_invite_uses_existing_verified_email_inbox_flow(self):
        self.cursor.fetchone.side_effect = [{"role": "owner", "actor_id": UUID(int=2)}, None, {"id": UUID(int=3)}]
        invite = practice_settings.TherapistInvitation(name=" Nadia Brooks ", email="Nadia.Brooks@example.com")
        result = practice_settings.invite_therapist(ORGANIZATION_ID, invite, "Bearer test")
        self.assertEqual(result, {"invited": True})
        self.assertEqual(self.cursor.execute.call_args.args[1],
                         (ORGANIZATION_ID, UUID(int=2), "nadia.brooks@example.com", "Nadia Brooks"))

    def test_invalid_time_zone_and_unknown_settings_are_rejected(self):
        for update in ({"time_zone": "invalid/timezone"}, {"unrecognized": "setting"}):
            with self.subTest(update=update), self.assertRaises(ValidationError):
                practice_settings.PracticePreferences(**update)
