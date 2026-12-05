# Canta - Music Study App

Canta gives choir groups a dashboard for priorities and announcements, song folders for study materials, and a practice log with attendance. Central / East, North / West, and South are the initial groups. Members can view shared study materials and log practice for their own group. Organizers can publish posts, add song folders and materials, and view or log practice for any group.

## Run locally

Use Node.js 22.12+ in the Node 22 line, or Node.js 24+.

```powershell
npm ci
npm run dev
```

With Supabase configured, the app opens at sign-in. Select **Open local demo** to try the organizer and group views. Demo records and uploads stay in this browser, in local storage and IndexedDB. With no Supabase configuration, the development server opens directly in the demo. The production build uses Supabase accounts.

```powershell
npm run lint
npm run typecheck
npm run build
```

## Set up Supabase

1. Copy `.env.example` to `.env.local` if it does not already exist. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the Project URL and `sb_publishable_` key from your project's **Connect** dialog. Restart Vite after changing these values. Keep elevated credentials out of frontend environment variables. [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
2. Open the Canta project's **SQL Editor** as a project administrator. Apply pending migrations in `supabase/migrations` in filename order. On older projects, [dashboard_update.sql](supabase/dashboard_update.sql) bundles the priority form, dashboard actions, and per-feed archive migrations. Apply [the announcement actions and file names migration](supabase/migrations/20261127021719_canta_announcement_actions_and_file_names.sql) after those changes and the file actions migration. Enable the project's Data API if it was disabled. The migrations also work with a Supabase CLI project linked to Canta.
3. Enable email/password sign-in and turn off **Allow new users to sign up** in Supabase Auth. In **Authentication → URL Configuration**, set the production site URL and allow the development and production redirect URLs for password recovery. Configure SMTP for delivery to choir members. [Auth settings](https://supabase.com/docs/guides/auth/general-configuration) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

## Create accounts and choir groups

In **Accounts**, an admin can use **Add choir group** or **Add role**. Each named role uses either member access within an assigned group or organizer access across groups. Use **+** to create an account or **Edit account** to assign an existing account a role and group.

Give each new account a unique username and password. Usernames are case-insensitive. Recovery email is optional, and an admin-created account can sign in immediately. Existing accounts can keep using their email and password. An admin can add a username later with **Edit account**.

Members with a recovery email can use **Forgot password?** to request a reset link. For a member without email, use **Accounts → Change password**. [Supabase password recovery](https://supabase.com/docs/guides/auth/passwords#resetting-a-password)

A Canta admin can also use **Accounts → Pending** to assign accounts registered before public signup closed. For an initial manual setup in the SQL Editor, replace the example names and emails with the confirmed users and choose an existing choir group ID for each member.

```sql
insert into public.canta_profiles (id, display_name, role, group_id)
select id, 'Choir Member', 'member', 'central-east'
from auth.users
where email = 'member@example.com' and email_confirmed_at is not null;

insert into public.canta_profiles (id, display_name, role, group_id)
select id, 'Choir Organizer', 'organizer', null
from auth.users
where email = 'organizer@example.com' and email_confirmed_at is not null;
```

Sign in as the organizer to add a song under **Study files** and upload a PDF or rehearsal track. Sign in as a member to verify that the library is shared and that the practice log shows the member's group.

## Enable admin accounts

1. Run [the admin accounts migration](supabase/migrations/20261204000100_canta_admin_accounts.sql) in the Canta project's SQL Editor.
   Then apply the [choir directory](supabase/migrations/20261205000100_canta_choir_directory.sql) and [username](supabase/migrations/20261205000200_canta_usernames.sql) migrations in order. Deploy the current `canta-cloudinary-practice-photos` function for choir group support.
2. For the first admin, grant an active, confirmed account `role = 'organizer'`, `group_id = null`, and `is_admin = true` in its Canta profile. The one-time SQL prepared for this installation is in `supabase/first-admin.local/assign.sql`. That local file is excluded from Git.
3. Deploy the account and sign-in functions with `supabase functions deploy canta-admin-accounts canta-username-sign-in --project-ref eongchjyitocbdfyblxq --no-verify-jwt`. The admin function checks the caller’s current admin permission. The public sign-in function privately resolves the username and asks Supabase Auth to verify the password. Accounts without a recovery email use a non-deliverable Auth identifier.
4. Deploy the frontend and sign in as the admin. **Accounts** lists active, pending and archived accounts. Use **+** to add an account, or the account menu to edit a username, recovery email, role or group, change a password, archive or restore access. Existing admin accounts are protected from reassignment and archiving through this page. Admins can change their own password.

## Study files and practice

- The dashboard has icon tabs for practice priorities and announcements. Organizers use the plus button to publish a post. Priorities require at least one song and accept an optional title and message. Use **See more** to open the full song list when it exceeds one line.
- Both dashboard feeds load 10 posts at a time. Each post menu includes details for members and editing, pinning, color, and archiving for organizers. The cleaning icon at the bottom right archives the open feed after confirmation. Archived posts are retained in Supabase.
- Study files and each folder can contain songs and subfolders. Organizers use the **New folder** and **New song** icons to add an item to the current location. The icons beside search switch between list and grid view.
- An item's three-dot menu provides **Download**, **Copy link**, and **Details** to signed-in members. Organizers can also **Rename**, **Move**, and **Delete**. Downloads package the song materials and folder structure as a ZIP. Copied links require Canta access. Folders created before the library actions migration can show an unavailable creation date.
- Deleting a folder removes its contents from Study files. Song rows and their materials are retained in the database and storage, so existing priorities and practice logs still show the song titles.
- Open a song to see **Music sheet**, **Lyrics**, **Voices**, and **Audios**. Organizers add materials with the plus button. Sheets and lyrics accept PDF, JPEG, PNG, and WebP. Lyrics also accept TXT or typed text. **Voices** holds individual voice parts. **Audios** holds minus-one recordings, choir demos, and instrumentals. A card with one item opens it directly. A card with several items opens a list. Files in Supabase Storage are private and use signed links that expire after 15 minutes.
- The three-dot menu for an individual file provides **Copy link** and **Details**, including its title, original upload filename, creation date and time, and creator. Uploads made before filename tracking show **Not recorded**. Organizers can also **Rename** and **Delete** files. Copied links open the file after signing in to Canta.
- Study files and practice logs load up to 10 entries at a time. The practice log supports **Today**, **Yesterday**, and a chosen date in Philippine time (`Asia/Manila`). **All dates** groups sessions under date headings. Each practice row shows its group, rehearsal hours, and songs. Open the row for details or use its attendance button to search attendees.
- Practice logs accept one optional JPEG, PNG, or WebP photo up to 5 MB. Photos load in the practice details and follow the same group access rules as the log. Apply [the practice photos migration](supabase/migrations/20261127103056_canta_practice_photos.sql) and deploy `canta-cloudinary-practice-photos`. The function uses the same `CLOUDINARY_URL` secret as audio and stores the group’s photos as authenticated Cloudinary assets.
- The database stores songs, voice parts, files, priorities, practice sessions, and singers separately. Join tables link songs to priorities and rehearsals, and singers to practice attendance. The same spelling of a singer's name within a group is reused across practices, ignoring capitalization and surrounding whitespace.

## Performance and access

The library and practice log use bounded batches and request only displayed columns. Song lookup uses debounced, cancellable requests and a trigram index. Practice indexes cover group and date. The app fetches lyrics, signed file links, and rehearsal details when opened. Multi-row writes for posts and practice are transactional, with stable submission IDs for retries.

Row-level security scopes practice and attendance to the member's group. Accounts without a Canta profile have no study access. Only organizers can add library materials or publish posts. The private bucket limits uploads to 25 MB per file. Typed lyrics and uploaded TXT lyrics are stored as plain text. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)

To enable images, apply [the study images and audio categories migration](supabase/migrations/20261127035607_canta_study_images_and_audio_categories.sql). In **Storage → canta-study-files → Edit bucket**, add `image/jpeg`, `image/png`, and `image/webp` to the allowed MIME types alongside the existing PDF and audio types. Keep the bucket private. [Supabase bucket settings](https://supabase.com/docs/reference/javascript/file-buckets-updatebucket)

## Enable Cloudinary audio

1. Apply [the Cloudinary audio migration](supabase/migrations/20261127080445_canta_cloudinary_audio.sql) in the Canta project's **SQL Editor** after the study images and audio categories migration.
2. In **Cloudinary Console → Settings → API Keys**, copy an active API key and reveal its matching API secret. Replace `<your_api_key>` and `<your_api_secret>` in the environment variable template with those values. In the Canta project's **Edge Functions → Secrets**, set the name to `CLOUDINARY_URL` and paste the portion starting with `cloudinary://` into the value field. Keep this credential in Supabase Edge Function secrets. [Cloudinary credentials](https://cloudinary.com/documentation/developer_onboarding_faq_find_credentials) · [Supabase function secrets](https://supabase.com/docs/guides/functions/secrets)
3. Deploy `canta-cloudinary-audio` from this workspace using the Supabase CLI, signed in with access to the Canta project. [Deploying Edge Functions](https://supabase.com/docs/guides/functions/deploy)

   ```powershell
   supabase functions deploy canta-cloudinary-audio --project-ref eongchjyitocbdfyblxq
   ```

4. Sign in to Canta as an organizer and upload a track from a song's **Voices** or **Audios** card. Sign in as a choir member to check playback and seeking.

New recordings (MP3, WAV, M4A, AAC, OGG, or FLAC, up to 100 MB) upload directly to Cloudinary. Supabase stores each recording's song, category, voice part, and asset reference. Existing Supabase recordings remain playable. Sheets and lyrics continue using Supabase. Canta checks study access before issuing a signed Cloudinary playback URL that expires after 15 minutes. Audio delivery counts toward the Cloudinary account's bandwidth quota. [Cloudinary access controls](https://cloudinary.com/documentation/control_access_to_media) · [Cloudinary plan limits](https://cloudinary.com/pricing/compare-plans)
