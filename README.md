# bb-plugin-tinyasr

TinyASR speech-to-text provider for BB voice input. Registers TinyASR as an
AI service (`transcribe`) so BB can use a local/remote TinyASR server for
voice transcription.

## Requirements

- BB `>= 0.52`, Plugin SDK `>= 0.6.329`.
- `ffmpeg` on the machine running the BB server (used to convert OGG/Opus
  and other formats to 16 kHz mono WAV before sending to TinyASR). If
  `ffmpeg` is missing, the plugin reports `not ready` with a clear message.

## Installation

From a local checkout:

```bash
bb plugin install /path/to/bb-plugin-tinyasr --yes
```

Or from Git once published:

```bash
bb plugin install git:https://github.com/tikhomirov/bb-plugin-tinyasr --yes
```

## Configuration

Settings (visible in BB settings for the plugin):

| Key | Default | Description |
| --- | --- | --- |
| `base_url` | `http://192.168.10.30:8093/v1` | TinyASR API base URL (with `/v1`). |
| `model` | `tinyasr` | Model name sent to TinyASR. |
| `language` | `ru` | Language hint (`ru`, `en`, `uk`). |
| `timeout_ms` | `30000` | Request timeout in milliseconds. |

Use TinyASR for voice input:

```bash
bb settings ai-services set voice tinyasr
```

## How it works

1. BB records audio (typically WebM/Opus).
2. The plugin converts the audio to 16 kHz mono WAV with `ffmpeg`.
3. The WAV is sent as multipart to `POST /v1/audio/transcriptions`.
4. The returned text is used as the transcription.

TinyASR does not decode OGG/Opus itself, hence the `ffmpeg` conversion.

## Health check

On status requests the plugin calls `GET /ready` on the TinyASR server and
checks that `ffmpeg` is available.

## License

MIT

## Local server

If you already have a TinyASR server (and downloaded models), set `base_url`
to its URL. Otherwise BB can set up a local server for you:

1. Set `base_url` to `http://127.0.0.1:8093/v1`.
2. Enable `auto_start_local` in the plugin settings.
3. The plugin downloads the prebuilt `tinyasr-server-linux-x86_64` binary from
   [tinyasr-server releases](https://github.com/tikhomirov/tinyasr-server/releases/latest)
   and the TinyASR + Silero VAD models into `~/.local/share/bb-plugin-tinyasr`,
   then starts the server automatically.

Alternatively, set `local_binary_path` and `local_model_dir` to use existing
files. Supports Linux x86_64, macOS (arm64/x86_64) and Windows x86_64; requires `ffmpeg`.
