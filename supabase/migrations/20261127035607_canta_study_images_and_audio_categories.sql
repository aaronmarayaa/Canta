begin;

alter table public.canta_song_files
  drop constraint if exists canta_song_files_check,
  drop constraint if exists canta_song_files_object_path_check,
  drop constraint if exists canta_song_files_kind_check,
  drop constraint if exists canta_song_files_payload_check,
  drop constraint if exists canta_song_files_voice_check,
  add constraint canta_song_files_object_path_check check (
    object_path ~ ('^' || song_id::text || '/[0-9a-f-]{36}\.(pdf|jpe?g|png|webp|mp3|wav|m4a|aac|ogg|flac)$')
  ),
  add constraint canta_song_files_kind_check check (
    kind in ('score', 'lyrics', 'voice_track', 'minus_one', 'choir_demo', 'instrumental')
  ),
  add constraint canta_song_files_payload_check check (
    (kind = 'lyrics' and lyrics_body is not null and char_length(lyrics_body) <= 40000
      and lyrics_body ~ '[^[:space:]]'
      and object_path is null and media_type is null and size_bytes is null)
    or
    (lyrics_body is null and object_path is not null and media_type is not null and size_bytes is not null
      and (
        (kind in ('score', 'lyrics') and (
          (media_type = 'application/pdf' and object_path like '%.pdf')
          or (media_type = 'image/jpeg' and object_path ~ '\.jpe?g$')
          or (media_type = 'image/png' and object_path like '%.png')
          or (media_type = 'image/webp' and object_path like '%.webp')
        ))
        or
        (kind in ('voice_track', 'minus_one', 'choir_demo', 'instrumental')
          and object_path ~ '\.(mp3|wav|m4a|aac|ogg|flac)$'
          and media_type in ('audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac'))
      ))
  ),
  add constraint canta_song_files_voice_check check (
    kind = 'score' or (kind = 'voice_track' and voice_part_id is not null)
      or (kind in ('lyrics', 'minus_one', 'choir_demo', 'instrumental') and voice_part_id is null)
  );

alter policy canta_upload_study_objects on storage.objects
  with check (bucket_id = 'canta-study-files' and (select canta_private.is_organizer())
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpe?g|png|webp|mp3|wav|m4a|aac|ogg|flac)$');

commit;
