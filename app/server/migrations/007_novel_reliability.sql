CREATE TABLE IF NOT EXISTS novel_source_health (
  provider TEXT PRIMARY KEY, successes INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0,
  last_success TEXT, last_failure TEXT
);
-- Apply the requested source order once; future manual changes remain intact.
UPDATE provider_settings SET data_json=json_remove(data_json,'$.priority')
WHERE provider_id IN ('lnreader-novelarchive','lnreader-novelfire','lnreader-wuxiaworld','lnreader-bakatsuki','lnreader-novelbuddy','lnreader-chikari','lnreader-novelphoenix','lnreader-noveldex','lnreader-novelito','lnreader-wuxiap','lnreader-lnori','lnreader-FWN.com');
