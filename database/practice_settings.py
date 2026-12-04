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
        return {**membership, "canManage": can_manage, "members": cursor.fetchall()}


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
