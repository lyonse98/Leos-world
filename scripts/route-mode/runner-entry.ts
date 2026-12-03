// The route harness's runner bundle entry (Dec 2, 2026, the
// park): routePlayback plus the routeMode namespace, bundled
// together so the harness shares ONE routeMode module
// instance with the runner. The suggestion park
// (routeMode.ts) is module state — a separately bundled
// routeMode copy (the `rm` bundle) flips a switch the runner
// never reads. Blocks that exercise the suggestion machinery
// flip `rp.routeMode.suggestionPark` — the runner's own copy.
export * from '../../src/core/routePlayback';
export * as routeMode from '../../src/core/routeMode';
