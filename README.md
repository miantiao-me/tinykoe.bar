English | [简体中文](README.zh-CN.md)

# TinyKoe for Metrix.Bar

Minimal press-to-talk speech dictation inside [Metrix.Bar](https://metrix.bar/). Press a shortcut in any app, speak naturally with live captions, and insert clean text right at your cursor—using your own **Gemini**, **Doubao ASR**, or **OpenAI** API key, with zero transcript storage on disk.

[Download tinykoe.bar](dist/tinykoe.bar?raw=1) · [Get Metrix.Bar](https://metrix.bar/)

| Dictate & Activity | Provider |
| :---: | :---: |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/dictate-en-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/dictate-en-light.webp" /><img alt="TinyKoe home panel with shortcut strip, active engine, usage summary, and 53-week activity heatmap" src="docs/dictate-en-light.webp" width="440" /></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/provider-en-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/provider-en-light.webp" /><img alt="TinyKoe provider configuration for Gemini, Doubao ASR, and OpenAI" src="docs/provider-en-light.webp" width="440" /></picture> |

## What you can do

- **Dictate anywhere with one key**: Choose **Hold** (ignores accidental taps under 200 ms), **Tap** to start and stop, or **Double-tap** to start and single tap to finish. Works with standalone modifier keys (**Right Option / Alt**, **Fn / Globe**, **Left/Right Ctrl**, **Left/Right Command**, **Left/Right Shift**) or any custom shortcut. Press **Esc** at any time to cancel cleanly.
- **Bring your own speech engine**: Switch anytime between **Gemini** (default), **Doubao ASR**, and **OpenAI** from the panel or the menu bar right-click menu. Run a built-in **Test** before dictating to confirm your key works.
- **Follow live captions on screen**: A subtle floating HUD at the bottom of your cursor display shows microphone levels, real-time captions while you speak, quick cancel/finish buttons, and brief completion pills (**Pasted**, **Copied**, or **Error**).
- **Improve accuracy with hotwords and context**: Add custom names, product terms, and technical vocabulary, and optionally share active-window context with supported engines (password fields are always excluded).
- **Get clean, ready-to-send text**: Automatically spaces Chinese/Japanese and English/numbers without touching punctuation, optionally presses **Return** after insertion for chat apps, plays subtle sound cues, and can mute system audio while you record.
- **Keep zero transcript history**: Your dictated words are never saved to disk. TinyKoe only keeps anonymous local counters (daily characters, speaking time, streaks, and a 53-week activity heatmap) that you can clear in one click.

## Install and get started

Requires **Metrix.Bar 0.6.0 or later**.

1. Download [tinykoe.bar](dist/tinykoe.bar?raw=1) and import it into [Metrix.Bar](https://metrix.bar/).
2. Open **Settings** (gear icon) and enter an API key for **Gemini** (default), **Doubao ASR**, or **OpenAI**.
3. Switch to the **Provider** view and click **Test** to verify your key and connection.
4. Open **Privacy** (shield icon) and allow **Microphone**. Enable **Text Insertion** to type directly into other apps, and optionally allow **Input Context** (for window context) and **Audio Control** (to mute system output while recording).
5. Pick a **Dictation shortcut** and **Trigger mode** in Settings, place your cursor in any text field, and start speaking. Global shortcuts require **Metrix.Bar Plus**.

### Dictate into another app

1. On macOS, if TinyKoe asks for Accessibility access, open **System Settings → Privacy & Security → Accessibility** (or **Device Control and Data Access** on newer macOS versions) and enable the running **Metrix.Bar** app.
2. Put your cursor where you want to type, trigger your shortcut, and speak once the floating HUD appears. Keep in mind that people viewing a shared screen may see the live captions while you speak.
3. Release or tap again to insert the text. Each recording ends automatically after about five minutes.

When focus moves away, a field is protected (such as a password box), or direct insertion is unavailable, TinyKoe automatically copies the transcript to your clipboard and keeps it temporarily visible in the panel so you can copy or dismiss it.

### Platform support

| Platform | Standalone modifier presets | Automatic text insertion | Window context & screenshot | Clipboard fallback & manual copy |
| --- | --- | --- | --- | --- |
| **macOS** | Fn / Globe, Left/Right Option, Ctrl, Command, Shift, custom | Supported apps, browsers, and editors (requires macOS Accessibility) | Active window text; optional window screenshot for Doubao ASR (requires Screen Recording) | Supported |
| **Windows** | Left/Right Alt, Ctrl, Shift, custom | Native text fields (clipboard fallback for browsers and editors) | Focused field text and window title | Supported |
| **Linux** | Custom shortcut (where supported by your desktop) | Clipboard fallback | Not available | Supported |

## Speech engines

| Engine | Modes | Live captions | Custom hotwords | Window context | Window screenshot |
| --- | --- | --- | --- | --- | --- |
| **Gemini** *(default)* | **Live** (`gemini-transcribe-live-1`) or **Upload on release** (`gemini-transcribe-1`, ~half cost, not retained by Google) | Live mode | Yes | — | — |
| **Doubao ASR** | Streaming recognition. Keys starting with `ark-` automatically use **Agent Plan**; other keys use **Pay-as-you-go**. | Yes | Yes | Yes | Optional |
| **OpenAI** | **Live** (`gpt-live-transcribe`) or **Upload on release** (`gpt-transcribe`, highest accuracy, lower cost) | Live mode | Yes | Yes | — |

## Hotwords and window context

- **Custom hotwords**: Enter one word or phrase per line in Settings (for example `TinyKoe`, `Metrix.Bar`, or names you dictate often). The **Provider** view shows a live budget indicator (~100 tokens for streaming recognition) and warns you if trailing terms exceed the streaming budget.
- **Window context**: Available for **Doubao ASR** and **OpenAI**. When enabled and allowed in Privacy, TinyKoe shares nearby text around your cursor and the active window title to help recognize names and context. Password fields are always skipped.
- **Window screenshot (Doubao ASR only)**: Off by default. When turned on and Screen Recording access is granted on macOS, TinyKoe attaches a compressed snapshot of the active window (skipped whenever a password field is focused).

## Settings

| Setting | Default | What it controls |
| --- | --- | --- |
| **Dictation shortcut** | _Unset_ | Standalone modifier preset or custom shortcut (requires Metrix.Bar Plus) |
| **Trigger mode** | `Hold` | `Hold` (200 ms misfire guard), `Tap` (toggle), or `Double-tap` (two taps to start, one tap to finish) |
| **Speech engine** | `Gemini` | Default recognition engine (`Gemini`, `Doubao ASR`, or `OpenAI`) |
| **Gemini API key** | _Empty_ | Google AI Studio key stored in your system credential store |
| **Gemini model** | `gemini-transcribe-live-1` | Live streaming or lower-cost upload on release |
| **Doubao ASR API key** | _Empty_ | Volcengine speech key (`ark-` keys automatically use Agent Plan) |
| **OpenAI API key** | _Empty_ | OpenAI Platform key stored in your system credential store |
| **OpenAI model** | `gpt-live-transcribe` | Live streaming or upload on release |
| **Send window context** | `On` | Shares nearby cursor text and active window title with Doubao ASR and OpenAI |
| **Include window screenshot** | `Off` | Doubao ASR only: attaches an active-window snapshot when permitted |
| **Hotwords** | _Empty_ | One term per line to improve domain-specific spelling |
| **Space between Chinese and English** | `On` | Adds a space between adjacent Chinese/Japanese characters and English letters or numbers |
| **Press Return after insertion** | `Off` | Automatically presses Return right after pasting into the same field (handy in chat apps) |
| **Sound effects** | `On` | Subtle cues when recording starts, finishes, or encounters an error |
| **Mute audio while recording** | `Off` | Temporarily mutes system audio output while recording and restores it automatically |

## Troubleshooting

- **Fn / Globe key opens the emoji picker or switches input sources (macOS)**: Open **System Settings → Keyboard** and set **Press 🌐 key to** to **Do Nothing**, or pick another key in TinyKoe settings.
- **Text is copied instead of typed automatically on macOS**: Make sure **Text Insertion** is enabled in Metrix.Bar **Privacy**, then enable the running **Metrix.Bar** app in **System Settings → Privacy & Security → Accessibility** (or **Device Control and Data Access**). If you upgraded or switched between release and preview builds, remove the old entry and re-add the running app.
- **Shortcut shows registration failed**: Global shortcuts require **Metrix.Bar Plus**, or another app may already hold that key. Pick a different shortcut in Settings.
- **Very short Hold presses do nothing**: **Hold** mode intentionally ignores taps shorter than 200 ms to avoid accidental triggers when using a modifier key like Right Option or Right Ctrl. Hold briefly until the HUD appears, or switch to **Tap** / **Double-tap**.
- **Provider test or connection fails**: Check that your API key is valid for the selected engine and has active quota or billing. For Doubao ASR, confirm whether your key is an `ark-` Agent Plan key or a Pay-as-you-go key with Streaming ASR 2.0 enabled.

## Privacy and permissions

- **Zero transcript storage**: Dictated text is never written to disk. Only anonymous daily numbers (characters, sessions, and speaking time) are kept locally for the usage strip and 53-week heatmap, and you can clear them anytime.
- **Password field protection**: Whenever a password or secure input field is focused, TinyKoe refuses to read surrounding text and never captures a window screenshot.
- **Keychain protection**: All API keys are stored in your operating system's credential store via Metrix.Bar and are automatically redacted if an error message is shown.
- **Scoped network access**: TinyKoe only connects to the speech service you select (`generativelanguage.googleapis.com`, `openspeech.bytedance.com`, or `api.openai.com`) and `esm.sh` (for the compression library required by Doubao ASR).

## Credits & License

Inspired by [TinyKoe](https://github.com/missuo/tinykoe).

Licensed under [Apache-2.0](LICENSE).
