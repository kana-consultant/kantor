-- Give every active VPS that was registered without a health check one default
-- check, so VPS Monitor shows a real status instead of "unknown" forever.
--
-- The check is a TCP connect to port 443 of the server. It is only added when
-- the VPS has a public IPv4 address and an app on an https:// URL, so a server
-- that never served 443 does not start raising "down" alerts. A VPS that has
-- any check already, also a disabled one, is left alone.
--
-- The VPS tables have FORCE ROW LEVEL SECURITY and migrations run without
-- app.current_tenant, so loop per tenant and set it (as
-- 20260630010000_tracker_active_session_unique.up.sql does).
DO $$
DECLARE
  current_tenant_id UUID;
BEGIN
  FOR current_tenant_id IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.current_tenant', current_tenant_id::text, true);
    INSERT INTO vps_health_checks (tenant_id, vps_id, label, type, target, interval_seconds, timeout_seconds)
    SELECT s.tenant_id, s.id, 'Server (port 443)', 'tcp', btrim(s.ip_address) || ':443', 60, 5
    FROM vps_servers s
    WHERE s.tenant_id = current_tenant_id
      AND s.status = 'active'
      AND CASE
            WHEN btrim(s.ip_address) ~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])(\.|$)){4}$'
              AND btrim(s.ip_address) !~ '\.$'
            THEN NOT (btrim(s.ip_address)::inet <<= ANY (ARRAY[
              '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
              '172.16.0.0/12', '192.168.0.0/16', '224.0.0.0/3'
            ]::inet[]))
            ELSE FALSE
          END
      AND EXISTS (SELECT 1 FROM vps_apps a WHERE a.vps_id = s.id AND a.url ILIKE 'https://%')
      AND NOT EXISTS (SELECT 1 FROM vps_health_checks c WHERE c.vps_id = s.id);
  END LOOP;
END $$;
