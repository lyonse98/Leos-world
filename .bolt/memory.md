# Project memory

## Product intent & audience

- Project uses a Supabase Edge Function (`supabase/functions/route-render/index.ts`, ~794 lines) for route rendering; it depends on database tables that already exist in the hosted project.
- Audience/intent details come from `.bolt/prompt` (not restated here).

## Brand personality & voice

- Inferred from `.bolt/prompt`: production-quality, distinctive (non-cookie-cutter) web design expected.

## Visual design & UX direction

- Stack conventions: JSX + Tailwind CSS, React hooks, lucide-react for icons/logos; no additional UI/icon packages unless required (per `.bolt/prompt`).
- Aesthetic direction (beautiful, non-generic, production-worthy) is defined in `.bolt/prompt`.

## Decisions, constraints & rationale

- `route-render` is now **deployed and live** (status ACTIVE, JWT verification off). It was deployed as written, with a single approved marker comment line added at the top to force the deploy tool's re-detection.
- JWT verification intentionally disabled via `supabase/config.toml` entry (created by us; earlier placeholder project id was removed and reduced to a minimal function-only config).
- Bolt deploy tool bug (documented): it reported "No Edge Functions changed since the last deploy" despite zero deployed functions; the top-of-file comment workaround resolved it.
- Deploy state verification pattern: check function listing via tool, then probe the live endpoint ("Unknown action" response to a blank call confirms the function itself is handling requests).
- The function reads a `GEMINI_API_KEY` secret for rendering, configured via the database panel's Secrets page.

## Open questions & assumptions

- `GEMINI_API_KEY` secret not yet set — needed before testing real rendering.
- Unknown (now moot for deploys): whether the earlier placeholder project id in `supabase/config.toml` contributed to the tool bug.
- Deploy-time state-tracking bug in Bolt's tool is assumed fixed by the comment workaround; if it recurs, re-apply a comment-marker change and retry.