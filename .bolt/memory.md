# Project memory

## Product intent & audience

- App ("Miles") uses a Supabase Edge Function (`supabase/functions/route-render/index.ts`, ~794 lines) for route rendering, backed by existing database tables in the hosted project.
- Product/audience intent details come from `.bolt/prompt` (not restated here).

## Brand personality & voice

- Inferred from `.bolt/prompt`: production-quality, distinctive (non-cookie-cutter) web design expected.

## Visual design & UX direction

- Stack conventions: JSX + Tailwind CSS, React hooks, lucide-react for icons/logos; no additional UI/icon packages unless required (per `.bolt/prompt`).

## Decisions, constraints & rationale

- `route-render` is deployed and live (status ACTIVE, JWT verification off via a minimal function-only `supabase/config.toml` we created). Deploy bug note: Bolt's deploy tool once reported "No Edge Functions changed" despite zero deployed functions; a top-of-file marker comment workaround forced re-detection.
- Deploy verification pattern: check function listing, then probe the live endpoint (blank call returning "Unknown action" confirms the function handles requests).
- Project is on Supabase **Free plan**: database auto-pauses after ~1 week of inactivity (~2 weeks idle as of this turn). Symptom signature confirmed: API gateway responds instantly, but all direct DB connections (app queries, MCP tools) time out while the deployed edge function's blank probe still works. Data is safe; resuming via the Supabase dashboard ("Resume project") restores everything with no code changes. Site visits do NOT count as activity — only direct DB queries do.
- Function reads a `GEMINI_API_KEY` secret (configured via the database panel's Secrets page). Only reference secrets/keys by name; never store values.
- The app's env file was missing locally in the sandbox, so authenticated probes via the anon key weren't possible — diagnose through the edge function's network path instead.

## Open questions & assumptions

- `GEMINI_API_KEY` secret not yet set — needed before testing real rendering.
- User must manually resume the paused database; verify table connectivity once they confirm resumption.
- Free plan will re-pause after another ~week of quiet; assume light activity or plan upgrade is the user's choice to prevent recurrence.