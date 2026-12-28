import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { spawn } from "node:child_process";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_URL = "http://192.168.10.30:8093/v1";
const DEFAULT_MODEL = "tinyasr";
const DEFAULT_LANGUAGE = "ru";
const DEFAULT_TIMEOUT_MS = 30000;

const FFMPEG_MISSING_MESSAGE =
  "ffmpeg is not installed or not on PATH. Install ffmpeg (for example `sudo apt install ffmpeg`) and restart BB.";

async function ffmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync("ffmpeg", ["-version"]);
    return true;
  } catch {
    return false;
  }
}

function stripV1(baseUrl: string): string {
  return baseUrl.replace(/\/v1\/?$/u, "").replace(/\/$/u, "");
}

function readyUrl(baseUrl: string): string {
  return `${stripV1(baseUrl)}/ready`;
}

function transcriptionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/$/u, "");
  return `${trimmed}/audio/transcriptions`;
}

async function convertToWav(input: Buffer, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        "pipe:0",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-f",
        "wav",
        "pipe:1",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    const chunks: Buffer[] = [];
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    proc.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") {
        reject(new Error(FFMPEG_MISSING_MESSAGE));
      } else {
        reject(error);
      }
    });
    proc.on("close", (code) => {
      if (code !== 0) {
        reject(
          new Error(
            `ffmpeg failed to convert audio (exit ${code}): ${stderr.trim() || "unknown error"}`,
          ),
        );
      } else {
        resolve(Buffer.concat(chunks));
      }
    });

    if (signal) {
      const onAbort = () => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }

    proc.stdin.on("error", () => {
      // ignore broken pipe; close handler reports the real error
    });
    proc.stdin.write(input);
    proc.stdin.end();
  });
}

export default async function plugin(bb: BbPluginApi): Promise<void> {
  const settings = bb.settings.define({
    base_url: {
      type: "string",
      label: "Base URL",
      description: "TinyASR API base URL (with /v1).",
      default: DEFAULT_BASE_URL,
    },
    model: {
      type: "string",
      label: "Model",
      description: "Model name reported to TinyASR.",
      default: DEFAULT_MODEL,
    },
    language: {
      type: "string",
      label: "Language",
      description: "Language hint: ru, en or uk.",
      default: DEFAULT_LANGUAGE,
    },
    timeout_ms: {
      type: "number",
      label: "Timeout (ms)",
      description: "Request timeout in milliseconds.",
      default: DEFAULT_TIMEOUT_MS,
    },
  });

  async function readConfig() {
    const values = await settings.get();
    return {
      baseUrl:
        typeof values.base_url === "string" && values.base_url.trim().length > 0
          ? values.base_url.trim()
          : DEFAULT_BASE_URL,
      model:
        typeof values.model === "string" && values.model.trim().length > 0
          ? values.model.trim()
          : DEFAULT_MODEL,
      language:
        typeof values.language === "string" && values.language.trim().length > 0
          ? values.language.trim()
          : DEFAULT_LANGUAGE,
      timeoutMs:
        typeof values.timeout_ms === "number" && values.timeout_ms > 0
          ? values.timeout_ms
          : DEFAULT_TIMEOUT_MS,
    };
  }

  async function status(): Promise<{ ready: true } | { ready: false; message: string }> {
    if (!(await ffmpegAvailable())) {
      return { ready: false, message: FFMPEG_MISSING_MESSAGE };
    }
    const { baseUrl } = await readConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(readyUrl(baseUrl), { signal: controller.signal });
      if (!response.ok) {
        return {
          ready: false,
          message: `TinyASR not ready: HTTP ${response.status}`,
        };
      }
      return { ready: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ready: false, message: `TinyASR unreachable: ${message}` };
    } finally {
      clearTimeout(timer);
    }
  }

  async function transcribe(
    audio: File,
    options: { signal: AbortSignal; hint?: string | null },
  ): Promise<string> {
    if (!(await ffmpegAvailable())) {
      throw new Error(FFMPEG_MISSING_MESSAGE);
    }
    const { baseUrl, model, language, timeoutMs } = await readConfig();
    const signal = options.signal;

    const input = Buffer.from(await audio.arrayBuffer());
    const wav = await convertToWav(input, signal);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      const form = new FormData();
      form.set("file", new File([new Uint8Array(wav)], "audio.wav", { type: "audio/wav" }));
      form.set("language", language);
      form.set("response_format", "json");
      if (model) form.set("model", model);
      if (options.hint) form.set("prompt", options.hint);

      const response = await fetch(transcriptionsUrl(baseUrl), {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(
          `TinyASR transcription failed: HTTP ${response.status}${text ? `: ${text}` : ""}`,
        );
      }
      const data = (await response.json().catch(() => null)) as
        | { text?: unknown }
        | string
        | null;
      const text =
        typeof (data as { text?: unknown } | null)?.text === "string"
          ? (data as { text: string }).text
          : typeof data === "string"
            ? data
            : null;
      if (text === null) {
        throw new Error("TinyASR returned an unexpected response");
      }
      return text.trim();
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }

  bb.experimental_aiServices.register({
    id: "tinyasr",
    displayName: "TinyASR",
    transcribe: (audio, { signal, hint }) => transcribe(audio, { signal, hint }),
    status,
  });
}
