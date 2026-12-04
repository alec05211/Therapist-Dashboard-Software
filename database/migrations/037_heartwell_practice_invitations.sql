-- Reuse Jeremy's organization so existing client and appointment IDs stay valid.
-- Match the reserved fixture identities before creating invitations.
WITH founder AS (
  SELECT membership.organization_id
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
), target AS (
  SELECT organization_id FROM founder WHERE (SELECT count(*) FROM founder) = 1
), invitees AS (
  SELECT DISTINCT actor.id
  FROM app.application_users actor
  JOIN app.organization_memberships membership ON membership.user_id = actor.id
  JOIN app.organization_practitioners practitioner ON practitioner.membership_id = membership.id
  JOIN (VALUES
    ('Nadia Brooks', 'nadia.brooks@example.com'),
    ('Samuel Ortiz', 'samuel.ortiz@example.com')
  ) fixture(name, email)
    ON fixture.name = btrim(split_part(practitioner.professional_name, ',', 1))
    AND (fixture.email = lower(actor.email) OR fixture.email = lower(practitioner.contact_email))
  WHERE actor.status = 'active' AND membership.status = 'active'
    AND practitioner.status = 'active'
)
INSERT INTO app.organization_memberships (organization_id, user_id, role, status)
SELECT target.organization_id, invitees.id, 'therapist', 'invited'
FROM target CROSS JOIN invitees
ON CONFLICT (organization_id, user_id) DO NOTHING;
