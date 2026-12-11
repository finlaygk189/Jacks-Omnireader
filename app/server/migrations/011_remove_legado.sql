-- Remove retired source records without touching local imports or other providers.
DELETE FROM library WHERE title_id GLOB 'legado-*:*';
UPDATE library
SET linked_sources_json = (
  SELECT json_group_array(json(value))
  FROM json_each(library.linked_sources_json)
  WHERE json_extract(value, '$.id') NOT GLOB 'legado-*:*'
)
WHERE EXISTS (
  SELECT 1 FROM json_each(library.linked_sources_json)
  WHERE json_extract(value, '$.id') GLOB 'legado-*:*'
);
DELETE FROM progress WHERE title_id GLOB 'legado-*:*';
DELETE FROM reading_history WHERE title_id GLOB 'legado-*:*';
DELETE FROM bookmarks WHERE title_id GLOB 'legado-*:*';
DELETE FROM provider_settings WHERE provider_id GLOB 'legado-*';

DROP TABLE IF EXISTS legado_chapters;
DROP TABLE IF EXISTS legado_media;
DROP TABLE IF EXISTS legado_books;
DROP TABLE IF EXISTS legado_sources;
