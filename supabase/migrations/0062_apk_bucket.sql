-- Permanent public place for the Android APK (18.12.2026): links from Expo expire after about 14 days.
-- Nobody writes here from the app: no policy on storage.objects, files are put by the Edge Function publish-apk (service role).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('apk', 'apk', true, 52428800, array['application/vnd.android.package-archive'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
