-- Remove the default checks (and, by cascade, their events). A check that was
-- renamed or pointed elsewhere since then belongs to the user and stays.
DO $$
DECLARE
  current_tenant_id UUID;
BEGIN
  FOR current_tenant_id IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant', current_tenant_id::text, true);
    DELETE FROM vps_health_checks c
    USING vps_servers s
    WHERE s.id = c.vps_id
      AND c.tenant_id = current_tenant_id
      AND c.label = 'Server (port 443)'
      AND c.type = 'tcp'
      AND c.target = btrim(s.ip_address) || ':443';
  END LOOP;
END $$;
