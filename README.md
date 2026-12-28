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
the matching prebuilt binary from
[tinyasr-server releases](https://github.com/tikhomirov/tinyasr-server/releases/latest)
and the TinyASR + Silero VAD models into `~/.local/share/bb-plugin-tinyasr`,
then starts the server. To use files you already have, set `local_binary_path`
and `local_model_dir` instead.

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
