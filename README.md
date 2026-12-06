# Remembering Marco / Recordando a Marco

A small bilingual memory collection site for Marco Arango. Public contributions, private family archive. Application code only: never commit photographs, recordings, submissions, passwords, or secret keys.

## Deployment

Cloudflare Workers with static assets, private R2 media and D1. No paid Workers plan required for the initial target. R2 must be enabled in the dedicated account; billing enrollment may be required. Keep public R2 access disabled. Connect this GitHub repository through Workers & Pages > Create application > GitHub. The Worker name is album, matching the existing Cloudflare project. Create the private R2 bucket remembering-marco-media before deploying. The deploy command is npx wrangler deploy. Configure runtime secrets in the Cloudflare dashboard, never in GitHub.

Required runtime values: TURNSTILE_SITE_KEY and TURNSTILE_SECRET (managed by the deployment workflow). Initial family access uses the verifier of a high-entropy randomly generated password. The plaintext is not committed or logged. To rotate access, set FAMILY_PASSWORD as a Worker secret, at least 20 random characters; this overrides the initial verifier. The deployment automation configures the Turnstile widget for the actual workers.dev hostname. The private collection uses username family and the privately supplied password. Until configuration is complete, submission endpoints fail closed. The default storage reservation cap is 9,000,000,000 bytes. Monitor R2 usage and operations; free usage is not a guaranteed spending cap.

Before sharing the URL: verify English/Spanish, a real photo, iPhone video and audio upload, microphone permission, failed/partial upload behavior, unauthorized archive access, authorized downloads, and private R2 configuration. The landing image is intentionally a placeholder until the family approves a photograph.

## Development

Use a current Wrangler 4 release. Run npx wrangler dev. Configure local secrets in .dev.vars (ignored). Never use Turnstile test keys in production.

The initial implementation is not production accepted until hosted end-to-end tests pass. Preserve original media; make an independent family backup before removing any stored memories.
