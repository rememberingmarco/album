# MarcoForever | Master roadmap

**Current baseline: December 6, 2026.** This is the single controlling product and execution plan. [Development history](ROADMAP-HISTORY.md) preserves earlier decisions, releases, and troubleshooting records for reference; historical statuses do not supersede this plan. The public website remains in Gathering mode. The next implementation is Phase 1.

## 1. Purpose and infrastructure

Preserve Marco Arango's life through photographs, videos, voices, stories and memories from friends and family. Make contributions easy, the private archive welcoming and automatically discoverable, and the eventual public memorial beautiful. Preserve original media and meaningful human context for long-term family stewardship.

- Public collection: https://marcoforever.com and https://marcoforever.com/contribute
- Private family collection: https://marcoforever.com/family
- Bulk import: https://marcoforever.com/family-import.html
- Memorial editor: https://marcoforever.com/family-memorial.html
- Backup deployment: https://album.marcoarango1986.workers.dev
- Repository and release evidence: https://github.com/rememberingmarco/album and https://github.com/rememberingmarco/album/actions
- Dedicated account: Remembering Marco (marcoarango1986@gmail.com). Cloudflare Worker album, private R2 remembering-marco-media, D1 remembering-marco-archive. Existing GitHub Actions credential is authorized, including Workers AI. Never expose or unnecessarily regenerate credentials.

## 2. Permanent owner decisions

### 2.1 Experience and preservation

- Public contributions are bilingual English/Spanish. Private family workspace is English, mobile-first, simple and welcoming; hide advanced administration under More Options/Settings. Keep approved public wording, original approved public/marco-preview.jpg bytes, and circular portrait framing. No unsolicited public redesign.
- Collect photos, videos, uploaded audio, recorded voice memories and written stories; contributor name optional. All context is optional: When was this taken? Where was this taken? Who is in this photo? What was the occasion? Anything else you'd like to share? Preserve the original contribution; family edits may override or deliberately clear values. No mandatory enrichment tasks, review queues, or reminders.
- Preserve original files and quality. Downloads and exports must retain originals. Generated compatibility previews and AI inputs are internal derivatives, not separate visible memories. User-created edits are separate linked copies, never destructive replacements. Albums reference originals or chosen edits without copying storage.
- Default All Memories displays individual media newest contribution first, grouped by upload day; Stories separately; undated memories visible and searchable. Timeline uses capture context, not upload chronology. Favorites, full-screen navigation, filters, search, Discover, nested albums and optional contextual editing remain available.
- Albums can contain both media and child albums; multiple memberships, rename/move/reorder, cover selection, bulk operations, recursive export and non-destructive removal. Removing membership or an album must not remove the original; preserve children when removing an album.
- Trash is recoverable and counts toward storage; permanent deletion is a separate explicit action, available only for trashed content. No automatic deletion of completed memories, automatic duplicate merging, or destructive cleanup. Incomplete transfers may be reclaimed safely; completed originals survive.
- Exact duplicates and visual similarity are suggestions for optional cleanup, not identity recognition or authority to delete. Names/autocomplete come only from explicitly supplied names.

### 2.2 Privacy, tribute and publication

- Private by default. Public submission tribute permission is checked by default as approved; private imports default to private-only. Tribute permission and public display permission are distinct. Montage uses recorded tribute permission. Publicly displaying a photograph requires separately recorded permission for that exact selected file, including edits; do not inherit public permission from an original.
- No real memorial publication, public photograph selection or mode change until the owner explicitly authorizes publication. Drafting, preview and synthetic/isolated acceptance are allowed. Existing Gathering website continues collecting memories. Memorial mode retains a contribution link; Archive mode supports the permanent tribute.
- Public requests enforce live version, current public permission and trash state. Revocation must block subsequent serving and remove public references; third-party caches may retain prior copies. No private media, names, stories, prompts, transcripts, passwords or identifiers in public repositories, logs or fixtures.
- Use authenticated private access, same-origin mutations, safe output escaping and legitimate abuse prevention. Verify restoration and backups, and provide appropriate access management for family stewardship. Do not weaken protections for convenience.

### 2.3 Costs and operational limits

- Minimize actual expenses. **USD $3.60/month is the maximum authorized R2 storage expense, not a target, standard expense, prepaid allocation or permission to consume unnecessary storage.** Stay free whenever practical. Existing 250 GB capacity/reservation ceiling is a protective approximation under discussed R2 pricing, not a usage goal or guaranteed invoice amount. Reconcile actual usage, pricing, derivatives, pending reservations and operation charges; distinguish estimates from billing measurements. Seek approval before exceeding the authorized storage expense or adding other paid services.
- Owner confirmed Workers Free plan; use its provider-enforced 10,000 neurons/day free allocation (UTC reset). No paid AI overages or subscriptions. Track actual reported consumption; embedding calls without receipts are unknown consumption, not zero. Provider account quota is authoritative across models. Prior Meta license acceptance is authorized and complete. New provider/model licenses, privacy terms and cost must be validated before use.
- No arbitrary media duration, file count, submission size, daily photo count, eligibility restriction, delay, throughput cap, or feature gate that materially constrains intended functionality. Technical batches and actual infrastructure limits are acceptable; they must not become user-facing arbitrary restrictions. No five-minute video limit or ten-minute recording cutoff. Preserve long media; use multipart uploads and transcription chunking as necessary.
- Temporary test limits, fixtures, gates and dependencies must automatically retire or remain isolated at acceptance. Document any remaining material discretionary restriction and obtain explicit owner approval before imposing it. Essential privacy/security/legal/provider constraints and approved spending controls remain. Do not silently revert to testing limits.
- Current technical settings to reconcile in acceptance, not new approvals: 8 MiB multipart parts, approximately 80 GB maximum individual file with current R2 part count; 250 GB reservation/session ceiling; 20-file internal manifests; 48-hour incomplete-session cleanup with keyed import revival; admission counts 30/network/hour and 300 overall/hour; 50-item bulk-add requests and 1,000-item montage order payload; 32 MiB edited-copy request; current vision input 8 MiB JPEG/PNG/WebP; five-photo scheduled inference batches. Audit whether UI transparently batches, whether provider constraints justify limits and whether throughput/abuse controls are proportionate. Do not remove essential security without replacement. No automatic completed-file deletion.

### 2.4 Intelligence and dates

- Automatic quiet enrichment: visual descriptions, useful tags, Discover, meaning-based search, OCR, transcription and visual similarity. No automatic facial identification, speculative identity or automatic AI chronology. Do not require family members to classify contributions.
- Date precedence: explicit family correction (including deliberately cleared date), contributor date/year/decade, provenance-supported original capture metadata, otherwise unknown. Never use upload time, filesystem modification time, scan/reproduction/screenshot time as historical capture time. Camera metadata can be wrong; label the source, retain the original evidence.
- Private Ask AI beside the individual photo date field only. Suggest approximate year/range with supporting evidence and uncertainty, or abstain; accept, decline, add context and reconsider. Never automatically apply. Existing date replacement requires explicit confirmation and saving. No public AI controls.
- Recognized text and transcripts are private searchable evidence, not automatically verified dates, names or events. Do not identify speakers automatically. Preserve originals and human-supplied information when AI outputs change.

### 2.5 Montage and memorial scope

- Montage is an organizer, not a video editor: dedicated root with direct unsorted media and optional nested chapters, manual and chronological arrangement, undated items separate, captions, notes, voice clips, soundtrack planning and numbered original-file exports. Owner edits externally and supplies finished YouTube link. No internal rendering, audio mixing, transitions, beat synchronization or project interchange.
- Permanent memorial editor: portrait, full-bleed family cover, biography, title/subtitle, music/playlists, ordered galleries, finished YouTube montage, sharing image/title/description, private draft and preview, explicit publish, version restoration and Gathering/Memorial/Archive modes. Simple editing, permission enforcement and non-destructive framing. Preserve the current public contribution page until owner-authorized publication.

## 3. Current baseline and evidence

Status meanings: **Verified** means observed working production behavior for the specific test stated; **Deployed** means hosted checks and production deployment passed but full interactive/runtime acceptance may remain; **Open** means not implemented or not established. Do not treat a deployment as complete feature acceptance.

| Area | Current state | Remaining acceptance or scope |
|---|---|---|
| Public bilingual collection | Deployed; at least one real original upload previously verified | Desktop/iPhone recording, large/multiple uploads, recovery, bilingual interactions |
| Private archive, contextual editing, supplied-name autocomplete, favorites, Timeline, Stories, Discover | Deployed | Authenticated browser behavior and preservation of context |
| Albums, covers, recursive export, membership management | Deployed | General reorder and large bulk operation scope; verify recursive downloads, move and removal |
| Bulk Import | Deployed; nested folder organization, browser-local checkpoints, idempotent batches, Web Locks and expired keyed recovery | Actual folder/drop/reload/concurrent cleanup and large-batch tests; legacy checkpoint compatibility |
| Storage, Trash, explicit deletion and backup | Deployed | Actual storage reconciliation, digest/cleanup/restore and portable backup completeness |
| Exact duplicates | Deployed, SHA-256 streaming path | Runtime digest and signed-in review |
| Visual similarity | Deployed, local perceptual hash | Browser decoding, scale, relevance, crop/rotation limitations |
| Open-source photo editor | Deployed, pinned Filerobot 4.8.1; linked edited copies | Mobile save, edit history, larger transfers, advanced framing, compatible previews |
| Montage organizer | Deployed, nested chapters, bulk selection, date ordering, notes/captions, numbered ZIP | Voice clip and soundtrack planning scope, large ordering, actual exports |
| Memorial editor and publishing | Deployed, permission records/revocation, version restore, YouTube, sharing metadata | Isolated publish/rollback and full interaction; advanced crop; public permission and metadata privacy audit |
| Vision provider | Verified license + synthetic inference | Preserve accepted setup, no repeated licensing |
| Automatic visual captions | Verified one of one eligible photos, zero failures after v3 correction | Larger/unsupported images, reliable retries, broader coverage, tags and discovery |
| Caption search integration | Deployed; stale v1-only filter corrected | Interactive search and Discover |
| On-demand AI dating | Deployed | Actual interactive acceptance, provenance and larger formats |
| Semantic search | Deployed and synthetic multilingual relevance accepted | Actual production embeddings and query acceptance, large collection relevance/performance |
| Original JPEG EXIF date extraction | Deployed | Production metadata acceptance, other formats, clear provenance through edits/exports |
| HEIC/large-image compatibility | Open; originals accepted, compatible derivatives not implemented | Phase 1 |
| OCR, audio/video transcription | Open | Phase 3 |
| Comprehensive interactive acceptance and stewardship | Open | Phase 5 |

Evidence at this baseline (do not repeat successful tests unnecessarily):
- Latest application deployment b8b89432f81189a6a14ee48c61a7cb87e64d6fb6: [checks](https://github.com/rememberingmarco/album/actions/runs/47636992124), [deploy](https://github.com/rememberingmarco/album/actions/runs/47636992117).
- [Vision provider acceptance](https://github.com/rememberingmarco/album/actions/runs/47631829741), [actual production captions](https://github.com/rememberingmarco/album/actions/runs/47635160197): 1/1, 106.432322236625 neurons including earlier failed attempts; [caption visibility correction](https://github.com/rememberingmarco/album/actions/runs/47635996644).
- [AI dating deployment](https://github.com/rememberingmarco/album/actions/runs/47635571384), [similarity deployment](https://github.com/rememberingmarco/album/actions/runs/47630372661).
- [Semantic synthetic acceptance](https://github.com/rememberingmarco/album/actions/runs/47636609778) BGE-M3 English/Spanish related 0.815, unrelated 0.428; [activation deployment](https://github.com/rememberingmarco/album/actions/runs/47636727044), [last coverage diagnostic](https://github.com/rememberingmarco/album/actions/runs/47636727114) 0/1 embeddings at that time; current coverage not established.
- [Publication fallback correction](https://github.com/rememberingmarco/album/actions/runs/47630000742), [sharing preview deployment](https://github.com/rememberingmarco/album/actions/runs/47630161156). No actual memorial publication authorized.
- Detailed historical checkpoint evidence is retained in ROADMAP-HISTORY.md.

## 4. Linear execution plan

Complete phases in this dependency order. Work on independent tasks within a phase, or a later unblocked task if an external dependency stalls the current phase; do not wait idly or require repeated owner prompts. Validate each feature as it is developed; Phase 5 is the final integrated audit, not permission to defer basic regression checks.

### Phase 1 | Compatible images and preservation foundation (next)

- [ ] Evaluate native and established open-source HEIC/HEIF decoding, runtime/browser limits, licensing and costs. Implement automatic compatible private previews and suitably sized AI derivatives for HEIC, HEIF, larger JPEG/PNG/WebP and other accepted image formats where feasible. Do not require contributors to manually convert or restrict original uploads. Handle unsupported decoding transparently and preserve original access.
- [ ] Integrate derivative preparation into public uploads, private imports and existing-archive backfill where feasible. Avoid duplicate visible memories, unnecessary storage and external private transfers. Track derivative size/reservations, retries, lifecycle, privacy and explicit permanent deletion; reconcile cleanup with completed originals and storage accounting.
- [ ] Use compatible derivatives in archive thumbnails/viewers, album covers, similarity, photo editor, automatic vision indexing and Ask AI where appropriate. Preserve original downloads, export quality and metadata from original rather than derivative. Do not automatically expose derived images publicly.
- [ ] Add synthetic format/large-image and interruption tests; verify realistic iPhone/desktop preview and upload paths. Verify original byte preservation, storage accounting, permissions and deletion lifecycle.

**Exit:** Supported originals remain intact; automatic preparation enables compatible previews and AI processing, with verified safe handling of unsupported formats and no new paid service or arbitrary upload restriction.

### Phase 2 | Complete date provenance and intelligent retrieval

- [ ] Verify deployed JPEG metadata extraction and extend reliable original capture metadata to HEIC/HEIF, PNG and video where supported. Preserve explicit family clears, contributor precedence, date source in views/exports and original provenance for edits. Avoid promoting derivative metadata or guessed chronology.
- [ ] Verify actual caption indexing and search visibility across new prepared inputs. Reconcile failed/stale claims, missing usage receipts, scheduling throughput and quota deferral; do not reprocess completed captions unnecessarily. Add useful visual tags and improve Discover without mandatory human work.
- [ ] Verify production semantic embeddings and authenticated meaning-based retrieval, including bilingual queries, conventional keyword matches, unindexed/failed embedding behavior, trash exclusion, pagination, relevance and large collections. Preserve true vector retrieval, not synonym-only search. Incorporate relevant explicit context where practical without changing its authority. No need to repeat accepted synthetic provider tests unless implementation changes.
- [ ] Complete on-demand Ask AI acceptance: estimate/evidence/abstention, extra context, decline, explicit replacement confirmation, Save details, shared accounting and no automatic edits. Validate compatibility inputs and interaction on mobile.

**Exit:** Provenance-aware timeline, automatic captions/Discover, meaning-based search and optional photo dating operate together with tested privacy, original preservation and free-plan constraints.

### Phase 3 | Recognized text and voices

- [ ] Implement automatic private OCR for supported photos/images, including signage, posters, printed dates and handwritten memories where feasible. Store recognized text separately from verified human context; integrate search/Discover. Do not infer dates or identities automatically.
- [ ] Evaluate available free transcription model/runtime support and privacy/licensing requirements; implement English/Spanish searchable audio and video transcription using safe audio extraction and technical chunking as needed. Preserve unlimited-duration originals within actual infrastructure/storage constraints. No automatic speaker identification, public transcripts or additional paid subscriptions.
- [ ] Integrate OCR/transcripts into relevant search and Discover, including semantic retrieval where practical. Track processing progress, retries, quota usage, provenance, trash and deletion. Validate synthetic outputs and realistic supported formats. Clearly record genuine unsupported formats/provider limitations without imposing arbitrary user restrictions.

**Exit:** Supported text and recordings are privately searchable, automatically processed, and safely preserved. Any genuine provider blocker is documented with evidence; continue other approved work.

### Phase 4 | Complete editing, organization and memorial preparation

- [ ] Complete existing Filerobot editor interaction and iPhone save acceptance; add non-destructive adjustment/version history and clear original-versus-edited navigation. Resolve single-request edited-copy size constraint through appropriate transfer design; avoid duplicated originals and permission inheritance. Complete freeform crop/zoom for memorial presentation where needed.
- [ ] Audit ordinary album reorder and bulk actions, nested folder preservation and recoverable import workflows; close any missing approved capability without duplicating working implementations.
- [ ] Complete montage organizer requirements, including voice clips and soundtrack planning where not already supported, reliable order/chapter exports and undated handling. No video rendering. Verify recorded tribute permission on export and selection.
- [ ] Complete private memorial preview/framing/sharing, publication and restoration acceptance in an isolated environment. Audit public derivatives/media metadata exposure, current permission, revocation, trash, caching, GET/HEAD consistency and rollback. Keep actual public website in Gathering mode; owner supplies finished YouTube link and explicitly authorizes real publication separately.

**Exit:** Family can organize/edit/prepare the memorial and export the montage independently without sacrificing originals, privacy or existing accepted functionality.

### Phase 5 | Integrated acceptance, cost audit and stewardship

- [ ] Complete authenticated desktop/mobile (especially iPhone Safari) tests of public contribution, bilingual UI, photos/long video/audio, voice recording, large selections, upload errors/retries, bulk folder import, cross-reload recovery, idempotency and concurrent cleanup.
- [ ] Verify gallery/viewer, Stories, favorites, optional context, supplied-name autocomplete, albums, export, storage, exact duplicates, similarity, Trash/restore, explicit deletion and photo editor. Test large collections, permissions and original bytes; verify no unintended exclusions.
- [ ] Verify full intelligent organization: automatic processing, caption/search/Discover, semantic results, dating, capture metadata, OCR, transcripts, quotas and recovery. Reconcile actual limits in source and UI against permanent owner policy; retire obsolete testing restrictions. Optimize actual cost without adding arbitrary restrictions.
- [ ] Audit backup/restore and portable exports: original files, stories, context/provenance, album structure, edit lineage, permissions, and memorial state as needed for stewardship. Existing ZIP backup does not by itself prove full restoration or account access management. Define and test safe recovery, access rotation and family stewardship procedures; use isolated fixtures for destructive tests. Do not change actual family access without owner approval where required.
- [ ] Complete security, privacy, production regression and performance checks. Verify approved public contribution page unchanged, and record explicit acceptance evidence or real outstanding blocker for every requirement. Keep implementation and production/interactive acceptance separate.

**Exit:** Approved scope works end to end, backups can be verified/restored, cost controls are accurate, and no hidden temporary limits or unresolved material defects remain. Only actual publication and any genuine owner-dependent decisions remain for owner action.

### Phase 6 | Owner-controlled publication and ongoing stewardship

- [ ] Owner prepares final biography, selected photographs, music and finished external YouTube montage at their own pace. Verify exact-photo public permissions and preview.
- [ ] Publish only after explicit owner authorization; verify live content, correct sharing metadata, contribution availability in chosen mode, revocation and restoration capability. Do not treat approval of engineering as publication approval.
- [ ] Maintain secure access, preservation and recoverability; monitor actual storage/usage without mandatory family maintenance tasks. Further spending or substantive new scope requires owner approval.

## 5. Execution and acceptance protocol

The owner has authorized autonomous engineering through all approved, unblocked requirements. Inspect current main, source and workflow evidence before changing anything; use the existing dedicated account and GitHub Actions deployment path (scripts/deploy.mjs triggers releases). Preserve working features and do not repeat accepted implementation/provider setup. Add regression tests, commit meaningful changes, verify hosted tests, correct failures, verify deployment and actual behavior where possible. Continue independent work instead of stopping at each workflow checkpoint. Never invent commits, citations, test results, production observations or claim background work without an actual mechanism. Only interrupt for a genuine owner dependency; when necessary provide direct links and incremental screen-by-screen instructions suitable for an iPhone.

Update this roadmap in place: revise the baseline, mark phase tasks complete only with supporting evidence, record real limitations and keep the next actionable item clear. Preserve significant historical evidence separately in ROADMAP-HISTORY.md; do not append contradictory requirements to the active plan. A later owner decision supersedes earlier instructions and must be incorporated in the controlling policy and affected phase. Do not create competing roadmaps.
