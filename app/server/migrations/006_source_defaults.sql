-- Remove the former novel defaults while retaining saved titles, chapters and progress.
UPDATE novel_extensions SET installed=0
WHERE id IN ('readnovelfull','royalroad','wuxiaworld','bakatsuki');

-- Apply the requested comic preference once; later manual priority changes are preserved.
UPDATE provider_settings SET data_json=json_set(data_json,'$.priority',1)
WHERE provider_id IN (
  SELECT 'keiyoushi-' || source_id FROM comic_sources
  WHERE json_extract(data_json,'$.lang')='en'
    AND json_extract(data_json,'$.baseUrl') IN ('https://mangadot.net','https://mangadot.net/')
);
UPDATE provider_settings SET data_json=json_set(data_json,'$.priority',3)
WHERE provider_id IN (
  SELECT 'keiyoushi-' || source_id FROM comic_sources
  WHERE json_extract(data_json,'$.lang')='en'
    AND json_extract(data_json,'$.baseUrl') IN ('https://comix.to','https://comix.to/','https://comix.ws','https://comix.ws/')
);
