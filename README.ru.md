# bb-plugin-tinyasr

Плагин BB, подключающий TinyASR как провайдер распознавания речи (STT) для
голосового ввода. Регистрирует TinyASR как AI-сервис (`transcribe`) для
удалённого или локального сервера.

## Требования

- BB `>= 0.52`, Plugin SDK `>= 0.6.329`.
- `ffmpeg` на машине, где работает сервер BB: конвертирует OGG/Opus и другие
  форматы в WAV 16 кГц mono. При отсутствии плагин сообщает `not ready`.
- Для локального автостарта: Linux x86_64, macOS (arm64/x86_64) или Windows x86_64.

## Установка

```bash
bb plugin install git:https://github.com/tikhomirov/bb-plugin-tinyasr --yes
```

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
| `local_binary_path` | `""` | Путь к существующему бинарнику `tinyasr-server`. |
| `local_model_dir` | `""` | Каталог с существующими моделями TinyASR. |
| `auto_start_local` | `false` | Скачать и запустить локальный сервер при `base_url` на localhost. |

Использовать TinyASR для голосового ввода:

```bash
bb settings ai-services set voice tinyasr
```

## Удалённый или локальный сервер

Для существующего сервера укажите его `base_url`.

Для локального режима задайте `base_url` = `http://127.0.0.1:8093/v1` и
включите `auto_start_local`: плагин скачает подходящий бинарник из
[релизов tinyasr-server](https://github.com/tikhomirov/tinyasr-server/releases/latest)
и модели TinyASR + Silero VAD в `~/.local/share/bb-plugin-tinyasr`, затем
запустит сервер. Для своих файлов задайте `local_binary_path` и `local_model_dir`.

## Как это работает

1. BB записывает аудио (обычно WebM/Opus).
2. Плагин конвертирует аудио в WAV 16 кГц mono через `ffmpeg`.
3. WAV отправляется multipart на `POST /v1/audio/transcriptions`.
4. Возвращённый текст используется как транскрипция.

TinyASR сам не декодирует OGG/Opus, поэтому нужна конвертация через `ffmpeg`.

## Проверка работоспособности

При запросе статуса плагин проверяет `ffmpeg` и вызывает `GET /ready` на
сервере TinyASR.

## Лицензия

MIT
