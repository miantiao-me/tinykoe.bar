# TinyKoe

## Overview

TinyKoe is a minimal, privacy-first dictation dashboard for Metrix.Bar (`min-app-version="0.6.0"`). It provides press-to-talk speech-to-text using user-supplied API keys across three backends—**Gemini** (default), **Doubao ASR**, and **OpenAI**—with live captioning, cursor-targeted text insertion, and zero on-disk transcript storage.

## State Machine & Trigger Gestures

Dictation runs as an explicit single-session state machine (`src/session.ts`) paired with a text delivery module (`src/delivery.ts`) and a serialized overlay HUD controller (`src/hud-controller.ts`):

`idle` → `starting` → `listening` → `draining` (exposed as `finishing`) → `finishing` → `idle`.

- **Hold**: Pressing the configured shortcut starts a session immediately. Releasing during `starting` or within **200 ms** (`HOLD_MISFIRE_MS`) discards the misfire cleanly without sending audio; releasing after 200 ms stops the microphone, drains remaining audio frames, signals provider `finishInput()`, and completes once the final transcript arrives.
- **Tap**: First press starts listening; second press requests finish.
- **Double-tap**: Two presses within **350 ms** (`DOUBLE_TAP_WINDOW_MS`) start listening; a single press while listening requests finish.
- **Escape cancel**: While a session is active, TinyKoe transiently registers global `"Escape"` and unregisters it on session cleanup. Pressing `Esc` aborts audio capture, closes the provider socket/request, releases the target lease, and hides the HUD.
- **Concurrently started I/O**: When a shortcut session begins, target capture (`input.captureTarget`), optional input context capture (`input.captureContext`, skipped for Gemini), microphone start (`microphone.start`), and provider connection (`provider.connect`) launch concurrently. PCM chunks arriving before the provider finishes connecting are queued in memory and flushed in order once connected.
- **Timeout & partial recovery**: Each provider calculates a finish timeout (`finishTimeoutMs(audioSeconds)`). If the server stalls, disconnects early, or recording is interrupted, any accumulated live text is delivered as a `partial` result; otherwise an error pill is shown and the target lease is released.
- **Max duration**: Sessions auto-finish at 290 seconds (`MAX_RECORDING_MS`) to stay safely within host and API limits.

## Speech Providers (`src/providers/`)

All backends implement a shared `ASRProvider` interface (`sampleRate`, `streamsLive`, `connect`, `sendAudio`, `finishInput`, `close`, `finishTimeoutMs`) and share a unified end-to-end `verifyProvider()` helper (`src/providers/provider.ts`). Streaming providers share `AudioPacer` and `connectWebSocket()` (`src/providers/ws-stream.ts`); upload providers extend `UploadASRProvider` (`src/providers/upload-provider.ts`) for WAV encoding, TLS warm-up, and no-redirect uploads.

- **Gemini (`gemini-live.ts`, `gemini-transcribe.ts`, `gemini-shared.ts`)** — *Default engine*:
  - `gemini-transcribe-live-1`: WebSocket Live API (`BidiGenerateContent` at `v1beta`, 16 kHz PCM, `customVocabulary` from hotwords, binary JSON frames with `ws.binaryType = "arraybuffer"`, streaming `interimInputTranscription` / `inputTranscription` / `generationComplete` / `ACTIVITY_END`).
  - `gemini-transcribe-1`: Interactions REST API (`POST /v1beta/interactions`, `store: false`, WAV upload on release, TLS warm-up on start, `redirect: "manual"`).
- **Doubao ASR (`doubao.ts`, `doubao-frame.ts`)**:
  - Volcengine Streaming ASR 2.0 WebSocket (`volc.seedasr.sauc.duration`, 16 kHz PCM, 200 ms chunks, binary framing with `fflate` gzip payloads, `X-Api-Key` + `X-Api-Resource-Id` auth headers).
  - Auto-detects plan from the API key prefix: `ark-` routes to `/api/v3/plan/sauc/bigmodel_async` (Agent Plan); all other keys route to `/api/v3/sauc/bigmodel_async` (Pay-as-you-go).
  - Sends hotwords, optional window/cursor context (`corpus.context`), and optional active-window JPEG screenshot when permitted.
- **OpenAI (`openai-realtime.ts`, `openai-transcribe.ts`, `openai-shared.ts`)**:
  - `gpt-live-transcribe`: Realtime WebSocket (`wss://api.openai.com/v1/realtime?intent=transcription`, native 24 kHz PCM capture, `input_audio_transcription` deltas/completions, `prompt` built from window context and sanitized `keywords`).
  - `gpt-transcribe`: Transcriptions REST API (`POST /v1/audio/transcriptions`, WAV upload on release, `prompt` + `keywords[]`, TLS warm-up on start, `redirect: "manual"`).

## Text Processing, Context & Privacy

- **CJK/Latin spacing (`src/cjk-spacing.ts`)**: Adds a single space at CJK ↔ Latin/digit boundaries without padding punctuation or modifying already-spaced text.
- **Hotword token budget (`src/token-estimate.ts`)**: Estimates inline streaming token cost against a 100-token budget (`HOTWORD_TOKEN_BUDGET`) and warns in the Provider tab if trailing terms will be truncated.
- **Zero transcript persistence (`src/usage.ts`)**: Transcripts are kept only in memory (`state.lastResult`) until dismissed or the worker stops. Local storage (`tinykoe.usage.v1`) keeps only per-day `{ sessions, chars, seconds }` counters driving the 4 summary tiles and 53-week (371-day) heatmap.
- **Safe delivery & Return**: Shortcut sessions attempt `input.insertText` against the captured target lease (optionally setting `pressReturn: true` after the host's 150 ms focus recheck). If insertion is unavailable, denied, or focus moved, TinyKoe falls back to `navigator.clipboard.writeText`.
- **Lease-bound output mute**: When enabled and `<desktop feature="audio" access="control" />` is granted, `microphone.start({ muteOutput: true })` mutes the default output device and guarantees host-side restoration on stop, cancel, interrupt, or worker exit.

## Appearance & Layout

- **Flyout (`src/view.ts`, `src/ui-dictate.ts`, `src/ui-provider.ts`)**: Compact `440 × 436 DIP` solid material (`maxWidth: 560` centered when resized wider). Single-row header integrates logo, 2-view switcher (**Dictate** / **Provider**), Privacy shield, and Settings gear—eliminating a separate tab bar. The dictation footer appears only on the Dictate screen or during active recording.
- **Home view (`src/ui-dictate.ts`, `src/ui-heatmap.ts`)**: Pairs a 2-row command strip (shortcut keycap + active engine row) with on-demand single-line permission banners and a mutually exclusive main area (live captions while speaking, temporary last result when present, or an aligned 4-column metric strip + 53-week heatmap when idle).
- **Palette**: Restrained teal-emerald accent (`#0F766E` light / `#2DD4BF` dark) reserved for voice vitality, active status dots, primary action, and heatmap intensity (`#DCE4EC` → `#0B665D` light; `#242B33` → `#3CE0CC` dark), while chrome and tabs remain neutral. High-contrast fixed dark HUD overlay (`#11151AF2`, 22 DIP pill radius) sits 72 DIP above the bottom edge of the cursor display.
- **53-week heatmap (`src/ui-heatmap.ts`)**: Integer-pixel `6 × 6 DIP` cells with `1 DIP` gaps (`370 DIP` total width for crisp 2x rendering) under a proportionally spanned month-label row aligned to exact week boundaries, with an inline icon-only clear button when usage exists.
- **Tray menu (`src/ui-hud.ts`)**: Dynamic icon reflecting idle (`ri:voiceprint-line`), active (`ri:record-circle-fill`), and finishing (`ri:loader-4-line`), with start/stop dictation, shortcut and today's stats summary, engine selector, connected/offline microphone radio list, and direct links to Privacy and Settings.
