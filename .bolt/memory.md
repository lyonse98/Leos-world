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

- `route-render` must be deployed exactly as written — its code is treated as immutable; a byte-for-byte backup verification habit was established for it.
- JWT verification for `route-render` is intentionally **disabled**; configured via a newly created `supabase/config.toml` with a `route-render` entry (JWT off).
- `supabase/config.toml` did not exist before this turn; it was created by us. A placeholder project id was present in an earlier config attempt and was reduced to a minimal config with just the function entry — unknown whether that affected deploy behavior.
- Bolt deploy tool bug encountered: it returned "No Edge Functions changed since the last deploy" while listing showed zero deployed functions and the live endpoint returned "Requested function was not found." Attempts were blocked after five tries per message; the limit resets each message.
- Bolt's documented workaround for this failure: add a short comment at the top of the function file to force re-detection. This was **not** applied because the user forbade modifying the function code — awaiting user approval for that trade-off.
- Deploy state verification pattern: check listing via tool, then probe the live function endpoint (not-found response confirms non-deployment).

## Open questions & assumptions

- Unresolved: `route-render` is still **not deployed**. User must follow up with either a plain retry ("Deploy the server functions") or approval for Bolt's comment-marker workaround.
- Assumption: the deploy tool's "nothing changed" response is a state-tracking bug (docs corroborate), not a genuine deployment.
- Unknown: whether the placeholder project id in `supabase/config.toml` (now removed/simplified) was contributing to the deploy tool's confusion.
- Verification method after a successful deploy: database panel → Server Functions → `route-render` with deployment count ≥ 1.