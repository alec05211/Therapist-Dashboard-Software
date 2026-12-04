"""Practice account, invitations and directory scoped to organization membership."""

from uuid import UUID

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator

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
    cursor.execute(f"""SELECT membership.role, organization.name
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
        return {**membership, "canManage": can_manage, "members": members}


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
