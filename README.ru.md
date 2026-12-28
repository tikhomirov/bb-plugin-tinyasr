# bb-plugin-tinyasr

Плагин BB, подключающий TinyASR как провайдер распознавания речи (STT) для
голосового ввода. Регистрирует TinyASR как AI-сервис (`transcribe`).

## Требования

- BB `>= 0.52`, Plugin SDK `>= 0.6.329`.
- `ffmpeg` на машине, где работает сервер BB (используется для конвертации
  OGG/Opus и других форматов в WAV 16 кГц mono перед отправкой в TinyASR).
  При отсутствии `ffmpeg` плагин сообщает `not ready` с понятным сообщением.

## Установка

Из локального каталога:

```bash
bb plugin install /path/to/bb-plugin-tinyasr --yes
```

## Конфигурация

| Ключ | По умолчанию | Описание |
| --- | --- | --- |
| `base_url` | `http://192.168.10.30:8093/v1` | Базовый URL API TinyASR (с `/v1`). |
| `model` | `tinyasr` | Имя модели, отправляемое в TinyASR. |
| `language` | `ru` | Подсказка языка (`ru`, `en`, `uk`). |
| `timeout_ms` | `30000` | Таймаут запроса в миллисекундах. |

Использовать TinyASR для голосового ввода:

```bash
bb settings ai-services set voice tinyasr
```

## Как это работает

1. BB записывает аудио (обычно WebM/Opus).
2. Плагин конвертирует аудио в WAV 16 кГц mono через `ffmpeg`.
3. WAV отправляется multipart на `POST /v1/audio/transcriptions`.
4. Возвращённый текст используется как транскрипция.

TinyASR сам не декодирует OGG/Opus, поэтому нужна конвертация через `ffmpeg`.

## Проверка работоспособности

При запросе статуса плагин вызывает `GET /ready` на сервере TinyASR и
проверяет наличие `ffmpeg`.

## Лицензия

MIT

## Локальный сервер

Если сервер уже есть (с загруженными моделями), укажите его `base_url`.
Иначе включите `auto_start_local` и задайте `base_url` =
`http://127.0.0.1:8093/v1`: плагин скачает готовый бинарник
`tinyasr-server-linux-x86_64` из
[релизов tinyasr-server](https://github.com/tikhomirov/tinyasr-server/releases/latest)
и модели TinyASR + Silero VAD в `~/.local/share/bb-plugin-tinyasr`, затем
запустит сервер. Либо укажите `local_binary_path` и `local_model_dir` для
существующей установки. Требуется Linux x86_64 (glibc, OpenSSL 3) и ffmpeg.
