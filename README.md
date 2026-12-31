![bb-plugin-tinyasr](assets/cover.webp)

# bb-plugin-tinyasr

TinyASR speech-to-text provider for BB voice input. Registers TinyASR as an
AI service (`transcribe`) so BB can use a remote or local TinyASR server for
voice transcription.

## Requirements

- BB `>= 0.52`, Plugin SDK `>= 0.6.329`.
- `ffmpeg` on the machine running the BB server (converts OGG/Opus and other
  formats to 16 kHz mono WAV before sending to TinyASR). Without `ffmpeg` the
  plugin reports `not ready` with an installation hint.
- For local auto-start: Linux x86_64, macOS (arm64/x86_64), or Windows x86_64.

## Installation

```bash
bb plugin install git:https://github.com/tikhomirov/bb-plugin-tinyasr --yes
```

Or from a local checkout:

```bash
bb plugin install /path/to/bb-plugin-tinyasr --yes
```

## Configuration

Settings (BB settings for the plugin):

| Key | Default | Description |
| --- | --- | --- |
| `base_url` | `http://192.168.10.30:8093/v1` | TinyASR API base URL (with `/v1`). |
| `model` | `tinyasr` | Model name sent to TinyASR. |
| `language` | `ru` | Language hint (`ru`, `en`, `uk`). |
| `timeout_ms` | `30000` | Request timeout in milliseconds. |
| `local_binary_path` | `""` | Existing `tinyasr-server` binary path (optional). |
| `local_model_dir` | `""` | Existing TinyASR models directory (optional). |
| `auto_start_local` | `false` | Download/start a local server when `base_url` is localhost. |

Enable for voice input:

```bash
bb settings ai-services set voice tinyasr
```

## Remote or local server

To use an existing TinyASR server, set `base_url` to its URL.

To run a local server (no server of your own), set `base_url` to
`http://127.0.0.1:8093/v1` and enable `auto_start_local`. The plugin downloads
the matching prebuilt v0.1.5 binary and the TinyASR + Silero VAD models,
then starts the server. Managed binaries are cached by version and platform:

- Linux/macOS: `~/.local/share/bb-plugin-tinyasr/v0.1.5/<platform>-<arch>/`.
- Windows: `%USERPROFILE%\.local\share\bb-plugin-tinyasr\v0.1.5\win32-x64\`.
- Models: `models` under the same installation root (outside the version directory).

The Windows binary is `tinyasr-server.exe`. The plugin does not use `/opt` or
require a Unix shell. Install ffmpeg separately and ensure it is on the BB
server process PATH (for example `winget install Gyan.FFmpeg` on Windows,
`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu).
Restart BB after changing PATH.

`local_binary_path` selects an existing executable; an invalid explicit path
is reported instead of silently downloading a replacement. Use absolute paths.
Model-directory priority is `local_model_dir`, then inherited
`TINYASR_MODEL_DIR`, then the managed `models` directory. This resolved path is
always passed to the child as `TINYASR_MODEL_DIR`; `PORT` comes from `base_url`.
Other environment variables are inherited. TTS settings are not managed by this
STT plugin.

Missing or corrupt managed gzip models (`en-ru-uk.tzf.gz`, `silero_vad.onnx.gz`)
are downloaded again. Explicit model directories are validated but never modified;
replace invalid files yourself. Binary versions have separate caches, so old
unversioned binaries are not reused. Concurrent auto-start calls share one start
attempt; startup errors and the 60-second readiness timeout are reported. This
is on-demand startup, not a system service or continuous restart supervisor.

## How it works

1. BB records audio (typically WebM/Opus).
2. The plugin converts the audio to 16 kHz mono WAV with `ffmpeg`.
3. The WAV is sent as multipart to `POST /v1/audio/transcriptions`.
4. The returned text is used as the transcription.

TinyASR does not decode OGG/Opus itself, hence the `ffmpeg` conversion.

## Health check

On status requests the plugin checks `ffmpeg` and calls `GET /ready` on the
TinyASR server.

## License

MIT
