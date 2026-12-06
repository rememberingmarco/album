# MarcoForever roadmap

## Product rules
Public submissions remain bilingual; private family workspace is English, mobile-first, simple and welcoming. No mandatory enrichment, review queues or automatic AI date guesses. Never alter originals. Private by default; tribute permission is not public publication permission. Keep operating costs controlled and preserve all existing contributions.

## 1. Family workspace
- Default All Memories: individual media, grouped by upload day, newest contributions first. Stories accessible separately. All undated media remain visible and searchable.
- Timeline: contributor-provided dates, years or decades first; reliable original capture metadata only when provenance supports it. Never substitute upload, screenshot, scan or reproduction dates. Unknown dates stay unknown. Family edits are optional and take precedence. A private-only Ask AI button beside the individual memory's When was this taken? field may suggest an approximate date with evidence or abstain; accept, decline or give more context to reconsider. Never automatically apply suggestions. No public AI controls.
- Discover: automatic content categories, visual descriptions, semantic search, OCR and transcription where feasible. No family work required. No automatic identity recognition or speculative chronology. AI activation requires private processing and cost verification.
- Favorites, full-screen previews, direct uploads, search, filters, backups and original downloads. Hide advanced settings.

## 2. Albums
Albums support direct media and nested albums simultaneously; multiple memberships reference one original. Create, rename, move, reorder, cover, bulk select, download recursively. Removing membership or an album never deletes originals. Recoverable trash, optional details, no prompts to enrich.

## 3. Montage
Dedicated album tree with direct unsorted membership and optional nested chapters. Manual ordering, chronological sort with undated items separate, captions, notes, voice clips, soundtrack planning and ordered original exports; include only recorded tribute permission. Organizer only. No video editing, project interchange, beat synchronization, transitions, audio mixing or rendering. Export numbered original files for external editing.

## 4. Permanent memorial
Simple website editor: portrait, full-bleed family cover, biography, playlists, galleries, finished montage via YouTube link, sharing preview. Draft/preview/publish; explicit public permission separately from tribute permission. Gathering, Memorial and Archive modes.

## 5. Preservation
Originals, restore, portable exports, storage monitoring, access management, backup verification and family stewardship.

## Approved upload and storage policy
- Owner approved up to $3.60/month in storage charges (approximately 250 GB-month at the discussed standard R2 pricing, subject to actual usage and pricing). No arbitrary media duration, file-count or submission-size restrictions. Preserve original quality; use internal batching, resumable uploads and actual infrastructure constraints. Do not introduce a five-minute video limit. Remove the existing ten-minute voice recording cutoff when recording lifecycle is verified. Implement storage monitoring, largest-file review, duplicate review, recoverable trash, explicit permanent deletion and backup access under private Settings. No automatic deletion. Existing operational limits must be reconciled and tested before removal; do not silently retain them as production policy.

## Acceptance
- Owner authorization policy (all features): temporary testing restrictions must automatically retire at acceptance. Discretionary quotas, delays, eligibility restrictions, throughput caps, feature gates and conservative operational defaults that materially constrain intended functionality require explicit owner approval before being imposed in production. Document purpose, scope, impact, and retirement condition for every temporary restriction. Never silently retain test-mode behavior. Audit existing restrictions against approved operating requirements, remove obsolete/arbitrary test restrictions, and present any remaining discretionary limits for owner decision. Preserve essential security, privacy, legal obligations, actual provider constraints and approved budget controls. Owner authorization of operational policy does not waive these obligations.
- Permanent release policy: every temporary test limit, fixture, feature restriction and test-mode dependency must be isolated from production or retired as part of acceptance. Promotion automatically selects the approved production policy; no fallback to testing limits. Regression tests must prove removal and normal production throughput before a feature is accepted. Genuine privacy, security, provider quota and approved spending safeguards remain in effect. Record outstanding acceptance blockers explicitly.
Verify authenticated workflows and public regression tests before declaring live. No AI provider calls or paid activation until privacy, availability and cost are validated.

## Implementation checkpoint
- Previous gallery, explicit-date timeline and nested-album release: automated checks and production deployment passed; authenticated interaction testing remains open.
- Shared favorites, recoverable trash, optional family details layered over contributor metadata: implementation in progress. Complete private backup includes trashed originals; tribute export excludes trashed files. No permanent deletion in this release.

- Favorites, recoverable trash and optional details: deployment and source checks passed; signed-in interaction acceptance remains open.
- Compact gallery, large preview with previous/next, multi-select add to album, rename and move with cycle prevention: implemented in next release, pending acceptance. No originals altered. Cover photos, recursive album export, and AI remain open.

- Public bilingual upload and private editable details: When was this taken?, Where was this taken?, Who is in this photo?, What was the occasion?, Anything else you'd like to share? All optional; family fields prefilled with contribution values, editable including clearing, original data retained. Names searchable in private collection and included in export. Private autocomplete and provenance-aware AI date suggestions remain planned.

- Private people autocomplete from explicitly entered names, no public suggestions or face recognition. Expanded upload regression to cover existing records, names, family overrides and clearing. Pending acceptance.

- Five memory fields and private people suggestions: deployment and automated regression passed. Album covers, recursive ZIP downloads and non-destructive removal with child promotion implemented next, pending acceptance. No public or AI changes.

- Album covers and safe removal release deployed; recursive ZIP interaction remains unverified. Dedicated montage root, optional chapters, individual additions with tribute permission, manual order and numbered original ZIP implemented; pending acceptance. Captions, music planning, bulk montage selection and chronological arrangement remain open.

- Montage foundation passed production deployment and automated checks. Bulk tribute-permitted additions, optional per-membership captions and editing notes, year/decade ordering with undated items last, and numbered chapter downloads implemented next. YouTube embedding remains a future memorial website feature.

- Montage organizer release passed deployment and automated checks. Search now queries the full archive across explicitly provided information; initial Discover categories use contributor/family context and media type only, not visual AI. AI indexing, visual search, transcription and optional date assistant remain inactive. Pending acceptance.

- Search/Discover release passed production deployment. Private visual-index storage, bounded result normalization, search/Discover integration, eligibility checks and fail-closed activation gates implemented. No provider binding, calls, license acceptance, scheduling or spending enabled. Actual inference adapter, cost accounting, automatic backfill, semantic embeddings and Ask AI remain open.

- Visual-index foundation deployed. Guarded vision adapter and scheduled batch indexing implemented with atomic claims, daily attempt ceiling (20), batches of five, no automatic retries for failed jobs, and no date or identity inference. All activation gates remain unset; no AI binding or provider authorization changed. Actual account quota, supported image encoding and live synthetic inference must be verified before activation. Failed/stale job recovery and larger/HEIC image preparation remain open.

- Guarded inference release passed deployment and automated checks. The fixed 20-attempt testing ceiling was removed from the live execution path. Production indexing requires verified acceptance and an explicit validated production budget; it cannot silently inherit the synthetic test limit. Production activation remains disabled until those prerequisites are established. Batch size is a per-invocation resource control, not a daily allowance; scheduling throughput must be validated before activation.

- Owner-approved storage release: 250 GB reservation ceiling, larger multipart files (80 GB practical limit with current part size), automatic client manifest batching, no recording timer, removal of 4 GB/network/hour byte threshold; retain admission request-count abuse controls. Private Settings storage accounting, largest-file review, backup access and recoverable trash actions implemented. Permanent deletion, duplicate review, full cross-reload upload recovery and browser large-batch acceptance remain open. No automatic deletion of completed originals.

- Explicit permanent deletion implemented only for trashed completed memories on finalized submissions, with authenticated same-origin confirmation, retryable deletion state, original-object deletion, reference cleanup and atomic reservation release. No automatic permanent deletion. Storage cost display corrected. Duplicate detection and actual browser large-upload acceptance remain open.

- Storage and deletion cumulative release passed hosted regression and production deployment on 8a64366. Exact duplicate review added: same-size candidate selection, private streaming SHA-256, cached fingerprints, optional Trash actions, no automatic deletion or metadata merging. Grouping regression added; actual Cloudflare streaming digest and signed-in interaction acceptance remain open.

- Exact duplicate review passed hosted checks and production deployment on e4b061e. Private memorial website draft editor implemented with revision conflict protection, mode selection, biography, portrait and cover selection from private archive, music links and validated YouTube link, draft save and private preview. No public rendering/publishing or permission changes yet. Public gathering page unchanged. Crop adjustment, gallery curation, public permission grants, video embedding and publish/rollback remain open. Duplicate runtime fingerprint verification remains open.

- Private memorial draft editor passed hosted checks and production deployment on 49d0560. Added private thumbnail gallery curation, ordering and removal, portrait/cover five-position framing, backwards-compatible draft defaults and regression coverage. No public permissions or publishing activated. Framing is not freeform crop/zoom; video embedding and publication remain open.

- Photo editor first integration: pinned Filerobot 4.8.1 upstream browser bundle self-hosted at deploy, private viewer entry, local crop/adjust/filter tools, separate linked edited copies using original submission consent and context, original link and storage reservation accounting. Single-request edited derivative path currently supports up to 32 MiB due to buffered worker memory; multipart derivative uploads remain open. Actual bundle availability, CSP compatibility (library styling), mobile editing and save acceptance not verified. Original restoration is retaining/selecting the original, not a replacement toggle. No external AI or automatic public exposure.

- Photo editor integration passed hosted checks and production deployment on ba799bd. Dedicated authenticated editor page implemented with route-specific inline-style permission for Filerobot, strict self-only network/script policy retained, direct canvas/base64 blob encoding and regression tests. No wider CSP relaxation. Interactive browser acceptance remains open; 32 MiB derivative path remains a documented technical constraint.

- Private Bulk Import implemented under More Options: multiple files, desktop drag/drop of files, folder chooser where supported, shared optional context, automatic manifest batching, original multipart uploads, same-page retries and progress. Authenticated same-origin creation bypasses public admission counts but retains storage budget and token-scoped part transfers; imports are private-only regardless of request consent. Folder hierarchy is not preserved as albums, and cross-reload recovery and mobile/browser acceptance remain open. No automatic overwriting, deduplication or deletion.

- Bulk Import passed hosted regression and production deployment on 46789c6. Optional folder-to-album preservation implemented using import-specific path mappings, nested album creation and idempotent membership insertion after upload finalization. No duplicate originals or automatic merging with unrelated albums. Folder paths come from browser folder selection; drag/drop folder recursion and recovery across page reloads remain open. Hosted and browser acceptance pending.

- Nested album import passed hosted regression and production deployment on 97cb4e9. Added recursive desktop folder drag/drop with complete directory reader pagination, preserved relative paths, ordinary-file fallback, and explicit errors instead of silent partial directory selection. Unit coverage added. Browser compatibility and cross-reload recovery remain open.

- Recursive folder drag/drop passed hosted regression and production deployment. Browser-local import checkpoints implemented: save manifest identities, batch/session progress, metadata and folder mappings, require reselecting matching files, restore original selection order, resume acknowledged parts and completed batches, optional explicit discard. No media bytes stored locally. Existing 48-hour incomplete-session expiry still applies. Browser storage availability, multiple-tab conflicts, lost initial creation response and actual reload recovery acceptance remain outstanding; file identity is metadata-based rather than content hashing.

- Persistent import checkpoint release passed hosted regression and production deployment on ecac270. Added stable job/batch creation keys, manifest hash conflict checks, atomic batch mapping, deterministic server-side token derivation, completed-file replay status and retry tests. New clients can safely repeat lost creation responses. Legacy unkeyed requests remain compatible. Multiple-tab upload races, expired-session recovery, and real browser acceptance remain open.

- Idempotent batch creation passed hosted checks and production deployment on 3cc387d. Same-browser import coordination implemented using Web Locks, automatic lock release on tab close, stale checkpoint comparison, and guarded checkpoint discard. Older browsers without Web Locks retain functionality but cannot guarantee simultaneous-tab exclusion. Expired session recovery and browser interaction acceptance remain outstanding.

- Browser-tab coordination passed hosted checks and production deployment on f765ac1. Keyed authenticated import replay now refreshes pending sessions, revives cleaned partial sessions subject to the approved storage budget, and reconciles server-confirmed multipart progress. Completed originals and album mappings retained. Existing cleanup can reclaim abandoned partial transfers; recovery restarts only those unfinished files. Legacy unkeyed checkpoints retain original token path. Browser acceptance and concurrent cleanup edge-case validation remain open.

- Expired keyed private import recovery passed hosted regression and production deployment on 836c958. Separate public-photo permission recording/revocation implemented in private memorial editor, requiring explicit confirmation and evidence for the exact selected file. No inherited permission for edited copies, no public routes, no actual permissions granted, no public publishing. Hosted and interactive acceptance pending.

- Public photo permission controls passed hosted checks and deployment on 26fe85a. Versioned explicit memorial publication, restore and Gathering return implemented, with per-request current permission/trash checks for public photos, server-rendered escaped content, YouTube privacy-enhanced embed, and separate contribution route. No production publication action performed. Synthetic regression only; actual publication interaction acceptance remains open. Sharing preview customization and full freeform crop remain open.

- Publication release f9825a7 failed hosted acceptance: 29/30 tests passed; public landing fallback returned 500 without database access. Corrected gathering fallback while retaining fail-closed public-photo access. Added contribution-route and unavailable-storage regressions. No actual memorial publication performed. Reacceptance pending.

- Publication correction passed hosted regression and production deployment on b82cea0. Added private sharing-image/title/description selection and live card preview; published Open Graph and Twitter metadata use only explicitly permitted selected images, otherwise existing approved banner. Revocation immediately blocks future image requests and falls back to default metadata; third-party caches may retain previous previews. Existing Gathering banner and public mode unchanged. Hosted acceptance pending.

- Sharing preview release passed hosted checks and deployment on 51609fc. Local browser perceptual difference-hash similarity review implemented, with private cached fingerprints, side-by-side possible matches and optional recoverable trash. No identity recognition, provider calls or automatic cleanup. Browser decode support and quadratic comparison performance on very large collections remain acceptance items; crop/rotation invariance is not guaranteed. Hosted checks pending.

- Owner authorized Meta model license acceptance. Dedicated synthetic-only account acceptance workflow added; uses existing dedicated Cloudflare credential, no archive access and no billing configuration changes. Provider permission, account plan/free quota and actual inference response still require evidence. Private automatic indexing remains inactive.
