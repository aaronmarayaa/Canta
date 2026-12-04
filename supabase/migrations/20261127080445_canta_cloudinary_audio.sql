begin;

alter table public.canta_song_files
  drop constraint if exists canta_song_files_object_path_check,
  drop constraint if exists canta_song_files_size_bytes_check,
  add constraint canta_song_files_object_path_check check (
    object_path ~ ('^' || song_id::text || '/[0-9a-f-]{36}\.(pdf|jpe?g|png|webp|mp3|wav|m4a|aac|ogg|flac)$')
    or (
      kind in ('voice_track', 'minus_one', 'choir_demo', 'instrumental')
      and object_path ~ ('^cloudinary:' || song_id::text || '/' || id::text || '\.(mp3|wav|m4a|aac|ogg|flac)$')
    )
  ),
  add constraint canta_song_files_size_bytes_check check (
    size_bytes between 1 and case when object_path like 'cloudinary:%' then 100000000 else 26214400 end
  );

notify pgrst, 'reload schema';

commit;
