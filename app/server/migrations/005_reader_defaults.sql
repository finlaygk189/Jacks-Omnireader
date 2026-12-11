-- Apply the requested defaults once. Later preference changes remain untouched.
UPDATE preferences
SET data_json = json_set(data_json, '$.fit', 'height', '$.autoNext', json('true'))
WHERE json_valid(data_json);
