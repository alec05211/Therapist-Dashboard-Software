"""Practice account, invitations and directory scoped to organization membership."""

from re import fullmatch
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import Response
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from database.auth import validate_access_token
from database.connection import connect

router = APIRouter(prefix="/practice")

ACTIVE_MEMBERSHIP = """membership.status = 'active'
    AND membership.starts_at <= CURRENT_TIMESTAMP
    AND (membership.ends_at IS NULL OR membership.ends_at > CURRENT_TIMESTAMP)"""


class PracticeName(BaseModel):
    name: str = Field(max_length=160)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, name: str) -> str:
        if not name.strip():
            raise ValueError("Enter a practice name.")
        return name.strip()


PreferenceText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1600)]


class PracticePreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")

    contact_email: PreferenceText = ""
    phone: PreferenceText = ""
    website: PreferenceText = ""
    time_zone: PreferenceText = ""
    services: PreferenceText = ""
    locations: PreferenceText = ""
    telehealth: PreferenceText = ""
    booking_notice: PreferenceText = ""
    cancellation_policy: PreferenceText = ""
    reminder_preferences: PreferenceText = ""
    intake_contact: PreferenceText = ""
    intake_forms: PreferenceText = ""
    consent_templates: PreferenceText = ""
    legal_name: PreferenceText = ""
    jurisdiction: PreferenceText = ""
    registry_reference: PreferenceText = ""
    registry_url: PreferenceText = ""
    billing_contact: PreferenceText = ""
    default_fees: PreferenceText = ""
    insurance_plans: PreferenceText = ""
    documentation_templates: PreferenceText = ""
    recording_consent: PreferenceText = ""
    retention_policy: PreferenceText = ""
    security_contact: PreferenceText = ""

    @field_validator("contact_email", "intake_contact", "billing_contact", "security_contact")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return normalize_email(value) if value else value

    @field_validator("website", "registry_url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        if value:
            url = urlsplit(value)
            if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password:
                raise ValueError("Enter a complete website address.")
        return value

    @field_validator("time_zone")
    @classmethod
    def validate_time_zone(cls, value: str) -> str:
        if value:
            try:
                ZoneInfo(value)
            except (ValueError, ZoneInfoNotFoundError) as exc:
                raise ValueError("Enter a time zone such as America/New_York.") from exc
        return value


PRIVATE_PREFERENCES = {
    "legal_name", "jurisdiction", "registry_reference", "registry_url",
    "retention_policy", "security_contact",
}


def normalize_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 254 or not fullmatch(r"[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+", email):
        raise ValueError("Enter a valid email address.")
    return email


class TherapistInvitation(PracticeName):
    email: str

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return normalize_email(value)


@router.get("/memberships")
def practice_memberships(authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        cursor.execute(f"""SELECT organization.id, organization.name, membership.role, membership.status
            FROM app.application_users actor
            JOIN app.organization_memberships membership ON membership.user_id = actor.id
            JOIN app.organizations organization ON organization.id = membership.organization_id
            WHERE actor.auth0_subject = %s AND actor.status = 'active' AND organization.status = 'active'
              AND (({ACTIVE_MEMBERSHIP}) OR (membership.status = 'invited'
                   AND (membership.ends_at IS NULL OR membership.ends_at > CURRENT_TIMESTAMP)))
            ORDER BY organization.name, organization.id""", (subject,))
        return {"memberships": cursor.fetchall()}


def require_member(cursor, organization_id: UUID, subject: str):
    cursor.execute(f"""SELECT membership.role, organization.name, actor.id AS actor_id,
            organization.settings->'preferences' AS preferences
        FROM app.organization_memberships membership
        JOIN app.application_users actor ON actor.id = membership.user_id
        JOIN app.organizations organization ON organization.id = membership.organization_id
        WHERE membership.organization_id = %s AND actor.auth0_subject = %s
          AND actor.status = 'active' AND organization.status = 'active'
          AND {ACTIVE_MEMBERSHIP}""", (organization_id, subject))
    membership = cursor.fetchone()
    if not membership:
        raise HTTPException(404, "Practice not found.")
    return membership


@router.post("/{organization_id}/accept")
def accept_practice_invitation(organization_id: UUID, authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        cursor.execute("""UPDATE app.organization_memberships membership
            SET status = 'active', starts_at = CURRENT_TIMESTAMP
            FROM app.application_users actor, app.organizations organization
            WHERE membership.organization_id = %s AND membership.user_id = actor.id
              AND organization.id = membership.organization_id AND organization.status = 'active'
              AND actor.auth0_subject = %s AND actor.status = 'active' AND membership.status = 'invited'
              AND (membership.ends_at IS NULL OR membership.ends_at > CURRENT_TIMESTAMP)""",
            (organization_id, subject))
        if not cursor.rowcount:
            require_member(cursor, organization_id, subject)
    return {"accepted": True}


@router.get("/{organization_id}/settings")
def practice_settings(organization_id: UUID, authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        membership = require_member(cursor, organization_id, subject)
        can_manage = membership["role"] in ("owner", "administrator")
        cursor.execute(f"""SELECT membership.id, membership.role, membership.status,
                COALESCE(NULLIF(practitioner.professional_name, ''), NULLIF(actor.display_name, ''), 'Unnamed member') AS name,
                profile.photo IS NOT NULL AND membership.status = 'active' AS "hasPhoto",
                practitioner.id IS NOT NULL AS "isPractitioner"
            FROM app.organization_memberships membership
            JOIN app.application_users actor ON actor.id = membership.user_id
            LEFT JOIN app.organization_practitioners practitioner ON practitioner.membership_id = membership.id
                AND practitioner.organization_id = membership.organization_id AND practitioner.status = 'active'
            LEFT JOIN app.account_profiles profile ON profile.auth0_subject = actor.auth0_subject
            WHERE membership.organization_id = %s AND actor.status = 'active'
              AND (({ACTIVE_MEMBERSHIP}) OR (%s AND membership.status = 'invited'
                   AND (membership.ends_at IS NULL OR membership.ends_at > CURRENT_TIMESTAMP)))
            ORDER BY membership.status, name, membership.id""", (organization_id, can_manage))
        members = cursor.fetchall()
        if can_manage:
            cursor.execute("""SELECT invitation.id, 'therapist' AS role, 'invited' AS status,
                       invitation.invitee_name AS name, false AS "hasPhoto", false AS "isPractitioner"
                FROM app.practice_email_invitations invitation
                WHERE invitation.organization_id = %s AND invitation.accepted_at IS NULL
                  AND NOT EXISTS (
                    SELECT 1 FROM app.organization_memberships membership
                    JOIN app.application_users actor ON actor.id = membership.user_id
                    WHERE membership.organization_id = invitation.organization_id
                      AND membership.status IN ('active', 'invited')
                      AND (lower(actor.email) = invitation.email OR actor.display_name = invitation.invitee_name)
                  )
                ORDER BY invitation.invitee_name""", (organization_id,))
            members.extend(cursor.fetchall())
        stored = membership["preferences"] or {}
        preferences = {
            key: value for key, value in stored.items()
            if key in PracticePreferences.model_fields and (can_manage or key not in PRIVATE_PREFERENCES)
        } if isinstance(stored, dict) else {}
        return {"name": membership["name"], "role": membership["role"], "canManage": can_manage,
                "members": members, "preferences": preferences}


@router.put("/{organization_id}/settings")
def rename_practice(organization_id: UUID, request: PracticeName, authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        cursor.execute(f"""UPDATE app.organizations organization SET name = %s
            FROM app.organization_memberships membership, app.application_users actor
            WHERE organization.id = %s AND organization.id = membership.organization_id
              AND organization.status = 'active' AND membership.user_id = actor.id
              AND actor.auth0_subject = %s AND actor.status = 'active'
              AND membership.role IN ('owner', 'administrator') AND {ACTIVE_MEMBERSHIP}""",
            (request.name, organization_id, subject))
        if not cursor.rowcount:
            raise HTTPException(404, "Practice not found.")
    return {"name": request.name}


@router.put("/{organization_id}/preferences")
def save_practice_preferences(organization_id: UUID, request: PracticePreferences,
                              authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    changes = request.model_dump(exclude_unset=True)
    with connect() as connection, connection.cursor() as cursor:
        cursor.execute(f"""UPDATE app.organizations organization
            SET settings = jsonb_set(
                settings, '{{preferences}}',
                CASE WHEN jsonb_typeof(settings->'preferences') = 'object'
                     THEN settings->'preferences' ELSE '{{}}'::jsonb END || %s, true
            )
            FROM app.organization_memberships membership, app.application_users actor
            WHERE organization.id = %s AND organization.id = membership.organization_id
              AND organization.status = 'active' AND membership.user_id = actor.id
              AND actor.auth0_subject = %s AND actor.status = 'active'
              AND membership.role IN ('owner', 'administrator') AND {ACTIVE_MEMBERSHIP}""",
            (Jsonb(changes), organization_id, subject))
        if not cursor.rowcount:
            raise HTTPException(404, "Practice not found.")
    return {"preferences": changes}


@router.post("/{organization_id}/invitations", status_code=201)
def invite_therapist(organization_id: UUID, request: TherapistInvitation,
                     authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        membership = require_member(cursor, organization_id, subject)
        if membership["role"] not in ("owner", "administrator"):
            raise HTTPException(403, "A practice administrator must send therapist invitations.")
        cursor.execute(f"""SELECT 1 FROM app.organization_memberships membership
            JOIN app.application_users actor ON actor.id = membership.user_id
            LEFT JOIN app.organization_practitioners practitioner ON practitioner.membership_id = membership.id
            WHERE membership.organization_id = %s AND actor.status = 'active'
              AND (lower(actor.email) = %s OR lower(practitioner.contact_email) = %s)
              AND (({ACTIVE_MEMBERSHIP}) OR membership.status = 'invited')""",
            (organization_id, request.email, request.email))
        if cursor.fetchone():
            raise HTTPException(409, "This therapist is already a member or has an invitation.")
        cursor.execute("""INSERT INTO app.practice_email_invitations
            (organization_id, invited_by_user_id, email, invitee_name)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (organization_id, email) DO NOTHING RETURNING id""",
            (organization_id, membership["actor_id"], request.email, request.name))
        if not cursor.fetchone():
            raise HTTPException(409, "An invitation already exists for this email address.")
    return {"invited": True}


@router.get("/{organization_id}/members/{member_id}/photo")
def practice_member_photo(organization_id: UUID, member_id: UUID, authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    with connect() as connection, connection.cursor() as cursor:
        require_member(cursor, organization_id, subject)
        cursor.execute(f"""SELECT profile.photo, profile.photo_mime
            FROM app.organization_memberships membership
            JOIN app.application_users actor ON actor.id = membership.user_id
            JOIN app.account_profiles profile ON profile.auth0_subject = actor.auth0_subject
            WHERE membership.organization_id = %s AND membership.id = %s
              AND actor.status = 'active' AND profile.photo IS NOT NULL AND {ACTIVE_MEMBERSHIP}""",
            (organization_id, member_id))
        row = cursor.fetchone()
    if not row:
        raise HTTPException(404, "Photo not found.")
    return Response(bytes(row["photo"]), media_type=row["photo_mime"],
                    headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def verified_practice_email(authorization: str, subject: str) -> str | None:
    """Resolve the authenticated identity's verified email from Auth0."""
    import json
    from urllib.request import Request, urlopen

    from database.auth import auth0_domain

    request = Request(f"https://{auth0_domain()}/userinfo",
                      headers={"Authorization": authorization, "Accept": "application/json"})
    try:
        with urlopen(request, timeout=4) as response:
            profile = json.load(response)
    except (OSError, ValueError):
        return None
    if not isinstance(profile, dict) or profile.get("sub") != subject or profile.get("email_verified") is not True:
        return None
    email = profile.get("email")
    return email.strip().lower() if isinstance(email, str) and email.strip() else None


def inbox_invitations(connection, authorization: str, subject: str) -> list[dict]:
    with connection.cursor() as cursor:
        cursor.execute("""SELECT 1 FROM app.practice_email_invitations WHERE accepted_at IS NULL LIMIT 1""")
        has_email_invites = cursor.fetchone() is not None
    email = verified_practice_email(authorization, subject) if has_email_invites else None
    with connection.cursor() as cursor:
        cursor.execute("""
            SELECT invitation.id, invitation.created_at, organization.name AS organization_name,
                   COALESCE(inviter.display_name, organization.name) AS counterpart_name, 'email' AS source
            FROM app.practice_email_invitations invitation
            JOIN app.organizations organization ON organization.id = invitation.organization_id
            JOIN app.application_users inviter ON inviter.id = invitation.invited_by_user_id
            WHERE invitation.email = %s AND invitation.accepted_at IS NULL AND organization.status = 'active'
              AND NOT EXISTS (
                SELECT 1 FROM app.organization_memberships membership
                JOIN app.application_users actor ON actor.id = membership.user_id
                WHERE actor.auth0_subject = %s AND membership.organization_id = organization.id
                  AND membership.status IN ('invited', 'active')
              )
            UNION ALL
            SELECT membership.organization_id, membership.created_at, organization.name,
                   organization.name, 'membership'
            FROM app.organization_memberships membership
            JOIN app.application_users actor ON actor.id = membership.user_id
            JOIN app.organizations organization ON organization.id = membership.organization_id
            WHERE actor.auth0_subject = %s AND actor.status = 'active'
              AND membership.status = 'invited' AND organization.status = 'active'
              AND (membership.ends_at IS NULL OR membership.ends_at > CURRENT_TIMESTAMP)
            ORDER BY created_at DESC
        """, (email, subject, subject))
        return cursor.fetchall()


@router.post("/email-invitations/{invitation_id}/accept")
def accept_email_invitation(invitation_id: UUID, authorization: str | None = Header(default=None)):
    subject = validate_access_token(authorization)["sub"]
    email = verified_practice_email(authorization, subject)
    if not email:
        raise HTTPException(403, "A verified sign-in email is required to accept this invitation.")

    with connect() as connection, connection.cursor() as cursor:
        cursor.execute("""SELECT invitation.*, organization.name
            FROM app.practice_email_invitations invitation
            JOIN app.organizations organization ON organization.id = invitation.organization_id
            WHERE invitation.id = %s AND invitation.email = %s AND organization.status = 'active'
            FOR UPDATE OF invitation""", (invitation_id, email))
        invitation = cursor.fetchone()
        if not invitation:
            raise HTTPException(404, "Practice invitation not found.")
        # An unfinished client registration grants no care access. Lock it
        # before checking for a linked portal so a concurrent client invitation
        # cannot connect the identity while it is joining as a therapist.
        cursor.execute("""SELECT id, status FROM app.client_account_registrations
            WHERE auth0_subject = %s FOR UPDATE""", (subject,))
        registration = cursor.fetchone()
        cursor.execute("SELECT 1 FROM app.client_portal_accounts WHERE auth0_subject = %s", (subject,))
        if cursor.fetchone() or (registration and registration["status"] == "connected"):
            raise HTTPException(409, "This sign-in already has a connected client profile. Use a therapist sign-in to join the practice.")

        cursor.execute("""INSERT INTO app.application_users (auth0_subject, email, display_name)
            VALUES (%s, %s, %s) ON CONFLICT (auth0_subject) DO NOTHING""",
            (subject, email, invitation["invitee_name"]))
        cursor.execute("SELECT id FROM app.application_users WHERE auth0_subject = %s AND status = 'active' FOR UPDATE",
                       (subject,))
        actor = cursor.fetchone()
        if not actor:
            raise HTTPException(403, "This therapist account is inactive. Ask your practice administrator to review your access.")
        if invitation["accepted_by_user_id"] and invitation["accepted_by_user_id"] != actor["id"]:
            raise HTTPException(409, "This invitation was already accepted by another sign-in.")
        if invitation["accepted_at"]:
            return {"accepted": True}

        if registration and registration["status"] == "pending":
            cursor.execute("""UPDATE app.client_account_registrations
                SET status = 'deactivated', discoverable = false WHERE id = %s""", (registration["id"],))

        cursor.execute("""INSERT INTO app.organization_memberships (organization_id, user_id, role, status)
            VALUES (%s, %s, 'therapist', 'active')
            ON CONFLICT (organization_id, user_id) DO UPDATE
              SET status = 'active', starts_at = CURRENT_TIMESTAMP
              WHERE app.organization_memberships.status = 'invited'
                AND (app.organization_memberships.ends_at IS NULL
                  OR app.organization_memberships.ends_at > CURRENT_TIMESTAMP)
            RETURNING id""", (invitation["organization_id"], actor["id"]))
        membership = cursor.fetchone()
        if not membership:
            require_member(cursor, invitation["organization_id"], subject)
        else:
            cursor.execute("""INSERT INTO app.organization_practitioners
                (organization_id, membership_id, professional_name, contact_email)
                SELECT %s, %s, %s, %s
                WHERE NOT EXISTS (
                  SELECT 1 FROM app.organization_practitioners practitioner
                  JOIN app.organization_memberships membership ON membership.id = practitioner.membership_id
                  WHERE membership.user_id = %s AND membership.status = 'active' AND practitioner.status = 'active'
                )""", (invitation["organization_id"], membership["id"], invitation["invitee_name"], email, actor["id"]))
        cursor.execute("""UPDATE app.practice_email_invitations
            SET accepted_by_user_id = %s, accepted_at = CURRENT_TIMESTAMP WHERE id = %s""",
            (actor["id"], invitation_id))
    return {"accepted": True}
