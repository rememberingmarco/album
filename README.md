# Remembering Marco / Recordando a Marco

A small bilingual memory collection site for Marco Arango. Public contributions, private family archive. Application code only: never commit photographs, recordings, submissions, passwords, or secret keys.

## Deployment

Cloudflare Workers with static assets, private R2 media and D1. No paid Workers plan required for the initial target. R2 must be enabled in the dedicated account; billing enrollment may be required. Keep public R2 access disabled. Connect this GitHub repository through Workers & Pages > Create application > GitHub. The Worker name is album, matching the existing Cloudflare project. Create the private R2 bucket remembering-marco-media before deploying. The deploy command is npx wrangler deploy. Configure runtime secrets in the Cloudflare dashboard, never in GitHub.

Required runtime values: TURNSTILE_SITE_KEY and TURNSTILE_SECRET (managed by the deployment workflow). Initial family access uses the verifier of a high-entropy randomly generated password. The plaintext is not committed or logged. To rotate access, set FAMILY_PASSWORD as a Worker secret, at least 20 random characters; this overrides the initial verifier. The deployment automation configures the Turnstile widget for the actual workers.dev hostname. The private collection uses username family and the privately supplied password. Until configuration is complete, submission endpoints fail closed. The default storage reservation cap is 9,000,000,000 bytes. Monitor R2 usage and operations; free usage is not a guaranteed spending cap.

Before sharing the URL: verify English/Spanish, a real photo, iPhone video and audio upload, microphone permission, failed/partial upload behavior, unauthorized archive access, authorized downloads, and private R2 configuration. The landing image is intentionally a placeholder until the family approves a photograph.

## Development

Use a current Wrangler 4 release. Run npx wrangler dev. Configure local secrets in .dev.vars (ignored). Never use Turnstile test keys in production.

The initial implementation is not production accepted until hosted end-to-end tests pass. Preserve original media; make an independent family backup before removing any stored memories.


### Private photo compatibility

Deployment copies the integrity-pinned [heic-to 1.6.7 browser decoder and corresponding source](https://www.npmjs.com/package/heic-to/v/1.6.7) into the site's own assets. The unmodified browser bundle uses [libheif 1.23.7 source](https://github.com/strukturag/libheif/tree/v1.23.7) under LGPL-3.0. The package includes its wrapper, build instructions and license. The deployed license is available at `/vendor/HEIC-TO-LICENSE.txt`. For local development, run `npm install` and `node scripts/prepare-photo-decoder.mjs` before opening the family gallery.

The family browser tries native decoding first, with the bundled decoder as a HEIC/HEIF fallback. No image goes to a conversion service. The authenticated archive prepares missing previews one at a time while visible, covering completed public contributions, private imports and existing archives through the same path. Device decoding limits, unsupported formats and interrupted sessions can defer previews. The original still downloads. JPEG previews are internal derivatives kept separately from the original bytes, edit lineage and public display permissions.


### Private photo text

The visible family archive can run Tesseract.js 7 with English and Spanish training data. Deployment self-hosts the pinned browser, worker, Wasm and language files. The assets come from [Tesseract.js](https://github.com/naptha/tesseract.js/tree/v7.0.0), [Tesseract.js Core](https://github.com/naptha/tesseract.js-core) and [the language data packages](https://github.com/naptha/tesseract.js-data). Recognition runs in the browser and the output is stored as unverified searchable text. Handwriting, small text and accents can be misread. For a local browser run, use `node scripts/prepare-ocr-assets.mjs` after installing dependencies.


### Private audio transcription

The archive uses a pinned [Mediabunny browser bundle and source](https://github.com/Vanilagy/mediabunny), licensed under MPL-2.0, to extract short audio chunks from supported recordings and video files. Deployment self-hosts the unmodified bundle and license. When synthetic acceptance is confirmed, the existing [Workers AI Whisper model](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/) transcribes English and Spanish on the account's free allocation. The model is documented as zero data retention. Original files remain private and unchanged. Local development can prepare the browser dependency with `node scripts/prepare-transcription-assets.mjs`.


### Verify and recover a full family backup

In the private collection, choose **More options**, then **Download archive (ZIP)**. The full backup includes original memory files, context, album structure, edit links, permission records, text and transcript evidence, and memorial versions. It also includes the prepared display images associated with those records. Treat the ZIP and any recovered folder as private. The tribute-only export is intended for authorized tribute work and does not include the global archive manifest.

Run `python3 scripts/verify-family-backup.py /path/to/backup.zip` to check ZIP entry integrity, the recorded original sizes and archive relationships. To recover original files and structured manifests into a fresh directory, add `--recover-to /path/to/new-folder`. Recovery never changes Cloudflare or switches the current public website mode. Keep the recovered original archive for stewardship and test restoration in an isolated environment before using any recovery material with a live account.


To test the recovered data through the portal against fresh, temporary local D1 and R2 bindings, run `node scripts/verify-isolated-restore.mjs /path/to/recovered-folder` after installing dependencies. This restores private records to the isolated service, compares original files by SHA-256, and confirms previous memorial versions remain private during recovery. It creates no production bindings and makes no publication change. Store the family access credential in the existing Cloudflare managed settings and share it through the family's chosen secure channel.
