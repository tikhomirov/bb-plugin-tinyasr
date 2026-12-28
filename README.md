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

If you do not have a TinyASR server, you can run one locally:

1. Clone and build the server: https://github.com/tikhomirov/tinyasr-server
   (`cargo build --release`).
2. Download the TinyASR model into a directory (e.g. `./models`).
3. Start it: `PORT=8093 TINYASR_MODEL_DIR=./models ./target/release/tinyasr-server`
   (or set `local_binary_path` + `local_model_dir` and enable `auto_start_local`
   in the plugin settings to let BB start it automatically when `base_url`
   points at localhost).
4. Set `base_url` to `http://127.0.0.1:8093/v1`.
