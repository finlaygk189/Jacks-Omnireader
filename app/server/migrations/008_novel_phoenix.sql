-- Novel Phoenix replaces Novel Fire. Retain Fire's books, chapter IDs and progress.
UPDATE novel_extensions SET installed=0 WHERE id='novelfire';
INSERT OR IGNORE INTO comic_defaults(key) VALUES('novels-list-v2:novelfire');
DELETE FROM comic_defaults WHERE key='novels-list-v2:novelphoenix';
UPDATE provider_settings SET data_json=json_remove(data_json,'$.priority') WHERE provider_id='lnreader-novelphoenix';
