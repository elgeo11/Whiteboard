# SimpleWhiteboard Supabase foundation

This folder contains the version-controlled backend foundation for the publishing system.

## What is included

- `config.toml`: local Supabase CLI configuration.
- `migrations/`: database schema, constraints, triggers, RLS policies and private Storage buckets.
- `../supabase-config.js`: browser-safe project URL and publishable-key placeholders.
- `../supabase-client.js`: initializes the Supabase JavaScript client without changing the existing editor.

## Required account setup

1. Create a Supabase project in your own Supabase account.
2. In Project Settings / API, copy the Project URL and the publishable key (or legacy anon key).
3. Put those two values in the root `supabase-config.js`.
4. Never place a service-role key or secret key in browser code or Git.
5. In Authentication / URL Configuration, set the Site URL to the actual deployed SimpleWhiteboard URL.
6. Add the exact local development URLs you use, such as `http://127.0.0.1:5500/**` and `http://localhost:5500/**`, to the allowed redirect URLs.
7. Keep email verification enabled for production. Configure a real SMTP provider before relying on production confirmation and password-reset emails.

## Apply migrations

Install the Supabase CLI and Docker Desktop if you want to run the complete local Supabase stack.

From the repository root:

```powershell
supabase --version
supabase start
supabase db reset
```

The local reset applies every migration to the local development database. It does not modify a hosted project.

After creating the hosted project, link it:

```powershell
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase db push --dry-run
supabase db push
```

Review the dry-run output before applying migrations to the hosted project. Never run a destructive reset against production.

## Schema overview

- `profiles`: public profile fields, with a unique lowercase username index.
- `works`: publication metadata and lifecycle status.
- `work_versions`: append-only version metadata and Storage paths.
- `work_id_aliases`: old public IDs reserved for future redirects.
- `reports`: authenticated user reports; moderation tools are a later phase.

The two Storage buckets are private. RLS permits an owner to manage objects under their own UUID path and permits anonymous reads only when the corresponding work is published.

## Browser configuration

The app loads the Supabase v2 SDK from jsDelivr, followed by `supabase-config.js` and `supabase-client.js`. With empty placeholders, the current whiteboard continues to run locally and Supabase remains disabled. No existing Canvas or IndexedDB behavior depends on Supabase in Phase 1.

## Important implementation boundary

Phase 1 establishes the backend foundation only. It does not yet add sign-up/login screens, publishing controls, Explore, structured drawing serialization or publication APIs. Those belong to later phases.

## Structured drawing documents

The browser editor uses the versioned `simplewhiteboard.document` JSON envelope
(`formatVersion: 1`). It separates canvas metadata and ordered elements from the
PNG preview/export. Existing IndexedDB records containing only `dataUrl` are
migrated lazily when opened and retained as locked image elements with
`editability: "image-based"`. This preserves old drawings without claiming
that flattened artwork is native editable strokes.

The editor now records pen and eraser paths, Magic Pen paths, shapes and
inserted text as ordered document elements and replays those elements when a
document is opened. Bucket fills are stored as full-canvas raster checkpoints
to preserve their exact pixel result; legacy flattened drawings remain locked
image elements. A raster checkpoint intentionally flattens the artwork before
that fill operation, while later operations can again be stored as native
elements. The current canvas still uses a raster surface for live interaction;
object-level selection, moving, resizing and deletion are separate future
editing capabilities.


## Publishing workflow

The browser app now supports publishing saved Library projects.

1. Sign in or create an account. Usernames are unique and are created with the Auth account.
2. Save the drawing to the local Library.
3. Open the drawing on Canvas and choose **Publish**.
4. Set a public title and a unique public ID. The app checks both current IDs and reserved aliases.
5. The app uploads a structured `simplewhiteboard.document` JSON file and a PNG preview into the private Storage buckets, appends a version row, and then marks the work as published.
6. Share the generated URL. Public viewers can open it without signing in.
7. Reopen **Publish** on the same saved project to publish a new version or unpublish it.

Publishing is manual: local edits do not change the public version until **Republish changes** is selected. Changing a public ID retains the previous ID as an alias, so older links redirect to the current ID. Unpublishing makes the work and its stored version unavailable to public visitors.

The local-project-to-published-work association is stored in this browser's local storage. If browser storage is cleared or the project is opened on another device, the current version of this first publishing implementation does not automatically reconnect that local project to its remote published work.

Public URLs use the app's current origin with a `?work=<public-id>` query parameter. Configure the Supabase Auth Site URL and redirect allowlist for the actual deployed site before production use. Local Live Server URLs are suitable for development and testing only.

## Current publishing scope

- Public viewing renders the structured document, including its native strokes, shapes and text, rather than relying only on the preview PNG.
- Raster checkpoints (for example, bucket-fill content) remain raster elements inside the document.
- Account profile editing, Explore discovery, public profile pages, copying another user's work into the Library, moderation/report UI, and administrator tools are later milestones.


## Professional account and published-artwork experience

The account flow includes sign-up password confirmation, sign-in, email confirmation resend, password reset/recovery, sign-out, public creator profiles, profile editing and profile avatar uploads. Avatar uploads use the public `profile-avatars` bucket with owner-scoped write policies.

Published artwork pages include creator attribution, like/unlike, save-to-Library, share-link copy, report submission, and comments. Comments are publicly readable only while the parent work is published; signed-in users can create comments and manage their own comments. Reports use the existing constrained reason categories.

Saving a published artwork creates a separate local editable document copy in IndexedDB. The default destination is the automatically created `Saved Published Artworks` folder, and the user can choose any existing Library folder. Source work metadata is retained on the local project and file. The copy is independent of the creator's published original.

Additional migrations:
- `20261213150000_work_comments.sql`
- `20261213160000_profile_avatars.sql`

Apply pending migrations to the linked remote Supabase project with `npx.cmd supabase@latest db push --dry-run --remote`, review the listed migration names, then `npx.cmd supabase@latest db push --remote`.
