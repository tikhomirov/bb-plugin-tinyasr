## What you get

Transcribe voice input in BB through a TinyASR server. Recorded audio is
converted to 16 kHz mono WAV with ffmpeg and sent to the server's
`/v1/audio/transcriptions` endpoint, so OGG/Opus recordings work even though
TinyASR does not decode them itself.

## How it works

1. BB records audio (typically WebM/Opus).
2. The plugin converts it to WAV 16 kHz mono using ffmpeg.
3. The WAV is uploaded as multipart to the TinyASR server.
4. The returned text is used as the transcription.

## Requirements

- BB `>= 0.52` and Plugin SDK `>= 0.6.329`.
- A reachable TinyASR server or local auto-start (default `http://192.168.10.30:8093/v1`).
- `ffmpeg` on the machine running the BB server. Without it the plugin
  reports `not ready` and refuses to transcribe.

## Configuration

Settings: `base_url`, `model`, `language` (`ru`/`en`/`uk`), `timeout_ms`,
`auto_start_local`, `local_binary_path`, `local_model_dir`. Local auto-start
supports Linux x86_64, macOS arm64/x86_64 and Windows x86_64; see README for paths
and model-directory environment priority.
Enable for voice input with `bb settings ai-services set voice tinyasr`.
