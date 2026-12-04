CREATE TABLE app.practice_email_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES app.organizations(id),
  invited_by_user_id uuid NOT NULL REFERENCES app.application_users(id),
  email text NOT NULL CHECK (email = lower(btrim(email))),
  invitee_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_by_user_id uuid REFERENCES app.application_users(id),
  accepted_at timestamptz,
  UNIQUE (organization_id, email),
  CHECK ((accepted_at IS NULL) = (accepted_by_user_id IS NULL))
);

WITH founder AS (
  SELECT membership.organization_id, actor.id
  FROM app.organization_memberships membership
  JOIN app.organization_practitioners practitioner
    ON practitioner.membership_id = membership.id
    AND practitioner.organization_id = membership.organization_id
  JOIN app.application_users actor ON actor.id = membership.user_id
  JOIN app.organizations organization ON organization.id = membership.organization_id
  WHERE practitioner.professional_name = 'Jeremy Heartwell'
    AND (lower(actor.email) = 'jeremy.heartwell@example.com'
      OR lower(practitioner.contact_email) = 'jeremy.heartwell@example.com')
    AND actor.status = 'active' AND membership.status = 'active'
    AND membership.role IN ('owner', 'administrator')
    AND practitioner.status = 'active' AND organization.status = 'active'
)
INSERT INTO app.practice_email_invitations (organization_id, invited_by_user_id, email, invitee_name)
SELECT founder.organization_id, founder.id, invitee.email, invitee.name
FROM founder
CROSS JOIN (VALUES
  ('nadia.brooks@example.com', 'Nadia Brooks'),
  ('samuel.ortiz@example.com', 'Samuel Ortiz')
) invitee(email, name)
WHERE (SELECT count(*) FROM founder) = 1
ON CONFLICT (organization_id, email) DO NOTHING;
