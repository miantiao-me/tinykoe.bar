# TinyKoe

Developer and agent instructions for `tinykoe.bar`. Keep end-user documentation in `README.md` / `README.zh-CN.md` free of internal implementation details; keep architecture and visual specifications in [DESIGN.md](DESIGN.md).

## Commands & release workflow

- Toolchain: project-local Vite+ (`Node.js 24`, `pnpm 12`). Run `pnpm install`, `pnpm check`, `pnpm test`, and `pnpm build` inside `tinykoe.bar/`.
- Build output: single-file unminified bundle at `dist/tinykoe.bar` (`build.minify: false`, readable Worker JS). Track `dist/tinykoe.bar` in Git alongside source.
- Host validation: validate every release build with `Metrix.Bar check --scheduled dist/tinykoe.bar` against Metrix.Bar `>= 0.5.6`.
- Publishing hygiene: keep `homepage` aligned to `https://github.com/miantiao-me/tinykoe.bar` in both `build/tinykoe.bar.xml` and `package.json`, set the GitHub repository Website URL to `https://metrix.bar`, and declare `license="Apache-2.0"` only on the root `<bar>` element alongside `LICENSE`.
- Preview screenshots: store 2× lossless WebP previews in `docs/` rendered from isolated mock fixtures (no real API keys or transcripts) for both English (`README.md`) and Simplified Chinese (`README.zh-CN.md`), with `<picture>` light/dark sources (`dictate-*`, `provider-*` at `440 × 436 DIP`).

## Module map

- `build/tinykoe.bar.xml`: manifest, `min-app-version="0.5.6"`, permissions, localized inputs, `<docs>`, and Worker template.
- `src/index.ts`: worker entry (`scheduled`, `event`, `render`), shortcut lifecycle, provider connectivity test, and state wiring.
- `src/session.ts`: explicit single-session dictation state machine (`idle` → `starting` → `listening` → `draining` → `finishing` → `idle`), concurrent startup I/O, Hold/Tap/Double-tap gestures, Escape cancellation, and max-duration/timeout recovery.
- `src/delivery.ts`: insertion permission probe, `input.insertText` delivery, clipboard fallback, and localized panel/HUD delivery feedback.
- `src/hud-controller.ts`: serialized overlay open/close queue and timed completion pills.
- `src/providers/`:
  - `provider.ts`: `ASRProvider` interface, `verifyProvider()`, `fetchNoRedirect()`, `warmUpEndpoint()`.
  - `ws-stream.ts`: `AudioPacer`, `StreamPhase` (with explicit `"done"` terminal phase), `connectWebSocket()`, `sendJsonMessage()`, `decodeMessageBytes()`, `decodeMessageText()`.
  - `upload-provider.ts`: shared `UploadASRProvider` base class (WAV encoding, 25 MB limit, TLS warm-up, abortable no-redirect uploads) extended by `gemini-transcribe.ts` and `openai-transcribe.ts`.
  - `gemini-live.ts`, `gemini-transcribe.ts`, `gemini-shared.ts`: Gemini Live WebSocket (`v1beta` `BidiGenerateContent`) and Interactions REST (`POST /v1beta/interactions`, `store: false`, `custom_vocabulary`).
  - `doubao.ts`, `doubao-frame.ts`: Volcengine Streaming ASR 2.0 (`volc.seedasr.sauc.duration`, 200 ms 16 kHz PCM, `fflate` gzip binary framing, `ark-` Agent Plan vs Pay-as-you-go endpoint routing).
  - `openai-realtime.ts`, `openai-transcribe.ts`, `openai-shared.ts`: OpenAI Realtime WebSocket (24 kHz PCM) and Transcriptions REST (`prompt` + sanitized `keywords[]`).
- `src/ui.ts`, `src/view.ts`, `src/view-model.ts`, `src/ui-dictate.ts`, `src/ui-provider.ts`, `src/ui-heatmap.ts`, `src/ui-hud.ts`: `440 × 436 DIP` two-view panel, dark floating HUD, and tray menu.
- `src/settings.ts`, `src/usage.ts`, `src/cjk-spacing.ts`, `src/token-estimate.ts`, `src/audio-utils.ts`, `src/sounds.ts`: config resolution, deduplicated local persistence, CJK/Latin spacing, ~100-token hotword budget estimator, WAV/PCM helpers, and synthesized cues.

## Runtime, protocol & security invariants

- **Non-goal**: Pure BYOK official APIs only — do **not** add Doubao IME free/reverse-engineered endpoints.
- **External dependency pinning**: Keep `fflate` externalized to `https://esm.sh/fflate@0.8.4?bundle&target=es2022` in `vite.config.ts`, `<network origin="https://esm.sh" />` in `build/tinykoe.bar.xml`, and `"fflate": "0.8.4"` in `package.json` in lockstep.
- **Metrix.Bar `0.5.6` host contracts**:
  - `new WebSocket(url, { headers })` (`websocket.headers`) with handshake HTTP status on `error`/`close`.
  - **Binary WebSocket frames**: `connectWebSocket()` must force `ws.binaryType = "arraybuffer"` — Google Gemini Live sends UTF-8 JSON inside binary frames, which would otherwise arrive as `Blob` in Metrix.Bar's WebSocket polyfill and silently stall `setupComplete`.
  - Standalone modifier presets (`RightAlt`, `Fn`, `LeftAlt`, `LeftCtrl`, `RightCtrl`, `LeftCmd`, `RightCmd`, `LeftShift`, `RightShift`) for `registerHoldShortcut` (Hold) and `registerShortcut` (Tap / Double-tap via `shortcut.modifierTap`), plus transient `"Escape"` binding during active sessions.
  - `<input-context />` (`input.captureContext`) with host-enforced password-field exclusion (`AXSecureTextField` / `IsSecureEventInputEnabled` on macOS; `EM_GETPASSWORDCHAR` on Windows).
  - `input.insertText({ token, text, pressReturn })` (150 ms host focus recheck before Return) and `microphone.start({ muteOutput })` paired with `<desktop feature="audio" access="control" />`.
- **Zero transcript storage & write deduplication**: Never persist transcript text to `localStorage`, caches, logs, or diagnostics. Only daily numeric aggregates (`sessions`, `chars`, `seconds`) are stored under `tinykoe.usage.v1`. Both `UsageStore` and `saveLocalOverrides()` deduplicate serialized payloads and skip redundant writes; UI option clicks for the already-active value must be no-ops.
- **HTTP security & redaction**: Keep all authenticated `fetch()` calls on `redirect: "manual"` with explicit 3xx rejection (`fetchNoRedirect`), and pass all surfaced errors through `formatError()` to redact keys/tokens and localize common errors.
- **UI & verification gates**: `tests/view.test.ts` enforces zero explicit `undefined` props, no unstyled native `Divider`/`Toast`/`PrimaryButton`/`AlertDialog`, tooltip hygiene, `dimDisabled: false` on disabled buttons, `autoFocus` on Cancel in confirm dialogs, and same-worker light → dark → light round-trip fidelity. Keep Oxlint (`typeAware`, `typeCheck`, `denyWarnings`) and `tests/*.test.ts` passing with zero warnings before building.
