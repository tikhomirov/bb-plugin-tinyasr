import { execFile, spawn } from "node:child_process";
import { access, chmod, mkdir, rename, writeFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import type { BbPluginApi } from "@get-bb/plugin-sdk";

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_URL = "http://192.168.10.30:8093/v1";
const DEFAULT_MODEL = "tinyasr";
const DEFAULT_LANGUAGE = "ru";
const DEFAULT_TIMEOUT_MS = 30000;

const FFMPEG_MISSING_MESSAGE =
  "ffmpeg is not installed or not on PATH. Install ffmpeg on the BB server (Windows: winget install Gyan.FFmpeg; macOS: brew install ffmpeg; Debian/Ubuntu: sudo apt install ffmpeg) and restart BB.";

const SERVER_VERSION = "v0.1.5";
const LOCAL_INSTALL_DIR = join(homedir(), ".local", "share", "bb-plugin-tinyasr");
const RELEASE_BASE_URL =
  `https://github.com/tikhomirov/tinyasr-server/releases/download/${SERVER_VERSION}`;

export function localBinaryAsset(): string {
  const platform = process.platform;
  const arch = process.arch;
  if (!((platform === "darwin" && ["arm64", "x64"].includes(arch)) || (["win32", "linux"].includes(platform) && arch === "x64"))) {
    throw new Error(`Unsupported TinyASR platform: ${platform}/${arch}. Configure local_binary_path explicitly.`);
  }
  if (platform === "darwin") {
    return arch === "arm64"
      ? "tinyasr-server-macos-arm64"
      : "tinyasr-server-macos-x86_64";
  }
  if (platform === "win32") {
    return "tinyasr-server-windows-x86_64.exe";
  }
  return "tinyasr-server-linux-x86_64";
}

function localBinaryFileName(): string {
  return process.platform === "win32" ? "tinyasr-server.exe" : "tinyasr-server";
}
const MODEL_URLS: Record<string, string> = {
  "en-ru-uk.tzf.gz":
    "https://raw.githubusercontent.com/dkaraush/tinyasr/main/models/en-ru-uk.tzf.gz",
  "silero_vad.onnx.gz":
    "https://raw.githubusercontent.com/dkaraush/tinyasr/main/models/silero_vad.onnx.gz",
};

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function downloadFile(url: string, destination: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!response.ok || response.body === null) {
    throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  }
  await mkdir(dirname(destination), { recursive: true });
  const temp = `${destination}.part`;
  try {
    await writeFile(temp, Buffer.from(await response.arrayBuffer()));
    await rename(temp, destination);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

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


let localServerProcess: ReturnType<typeof spawn> | null = null;
let localServerStart: Promise<void> | null = null;

export async function validModel(path: string): Promise<boolean> {
  try {
    let bytes = 0;
    await pipeline(createReadStream(path), createGunzip(), new Writable({
      write(chunk, _encoding, callback) { bytes += chunk.length; callback(); },
    }));
    return bytes > 0;
  } catch {
    return false;
  }
}

function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function localServerPort(baseUrl: string): number {
  try {
    const url = new URL(baseUrl);
    const port = Number(url.port);
    return Number.isFinite(port) && port > 0 ? port : 8093;
  } catch {
    return 8093;
  }
}

async function waitForReady(baseUrl: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(readyUrl(baseUrl), {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) return true;
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

export async function ensureLocalServer(baseUrl: string, config: {
  localBinaryPath: string;
  localModelDir: string;
  autoStartLocal: boolean;
}): Promise<void> {
  if (!config.autoStartLocal || !isLocalBaseUrl(baseUrl)) return;
  if (localServerStart) return localServerStart;
  localServerStart = startLocalServer(baseUrl, config);
  try {
    await localServerStart;
  } finally {
    localServerStart = null;
  }
}

async function startLocalServer(baseUrl: string, config: {
  localBinaryPath: string;
  localModelDir: string;
}): Promise<void> {
  try {
    const response = await fetch(readyUrl(baseUrl), {
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) return;
  } catch {
    // need to start
  }
  if (localServerProcess) {
    if (await waitForReady(baseUrl, 60000)) return;
    throw new Error("TinyASR local server did not become ready within 60 seconds.");
  }
  const binaryDir = join(LOCAL_INSTALL_DIR, SERVER_VERSION, `${process.platform}-${process.arch}`);
  const binaryPath = config.localBinaryPath || join(binaryDir, localBinaryFileName());
  if (!(await exists(binaryPath))) {
    if (config.localBinaryPath) throw new Error(`TinyASR binary not found: ${binaryPath}`);
    await downloadFile(`${RELEASE_BASE_URL}/${localBinaryAsset()}`, binaryPath);
    if (process.platform !== "win32") await chmod(binaryPath, 0o755);
  }
  const modelDir = config.localModelDir || process.env.TINYASR_MODEL_DIR || join(LOCAL_INSTALL_DIR, "models");
  for (const [name, url] of Object.entries(MODEL_URLS)) {
    const target = join(modelDir, name);
    if (await validModel(target)) continue;
    if (config.localModelDir || process.env.TINYASR_MODEL_DIR) {
      throw new Error(`TinyASR model missing or corrupt: ${target}`);
    }
    await downloadFile(url, target);
    if (!(await validModel(target))) {
      await unlink(target).catch(() => undefined);
      throw new Error(`Downloaded TinyASR model is corrupt: ${target}`);
    }
  }
  const proc = spawn(binaryPath, [], {
    env: { ...process.env, PORT: String(localServerPort(baseUrl)), TINYASR_MODEL_DIR: modelDir },
    detached: true,
    stdio: "ignore",
  });
  await new Promise<void>((resolve, reject) => {
    proc.once("error", reject);
    proc.once("spawn", resolve);
  });
  // Keep an error listener for the entire lifetime of the child.
  proc.on("error", () => { if (localServerProcess === proc) localServerProcess = null; });
  proc.unref();
  localServerProcess = proc;
  proc.on("exit", () => { if (localServerProcess === proc) localServerProcess = null; });
  if (!(await waitForReady(baseUrl, 60000))) {
    proc.kill();
    if (localServerProcess === proc) localServerProcess = null;
    throw new Error("TinyASR local server did not become ready within 60 seconds.");
  }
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
    local_binary_path: {
      type: "string",
      label: "Local server binary path",
      description:
        "Path to a locally built tinyasr-server binary (used when auto-start is enabled).",
      default: "",
    },
    local_model_dir: {
      type: "string",
      label: "Local model directory",
      description:
        "Directory containing TinyASR models (TINYASR_MODEL_DIR) for the local server.",
      default: "",
    },
    auto_start_local: {
      type: "boolean",
      label: "Auto-start local server",
      description:
        "When base_url is localhost and the server is not responding, download the prebuilt tinyasr-server binary and models (or use local_binary_path/local_model_dir) and start it.",
      default: false,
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
      localBinaryPath:
        typeof values.local_binary_path === "string"
          ? values.local_binary_path.trim()
          : "",
      localModelDir:
        typeof values.local_model_dir === "string"
          ? values.local_model_dir.trim()
          : "",
      autoStartLocal: values.auto_start_local === true,
    };
  }

  async function status(): Promise<{ ready: true } | { ready: false; message: string }> {
    const config = await readConfig();
    try {
      if (config.autoStartLocal) {
        await ensureLocalServer(config.baseUrl, {
          localBinaryPath: config.localBinaryPath,
          localModelDir: config.localModelDir,
          autoStartLocal: config.autoStartLocal,
        });
      }
    } catch (error) {
      return { ready: false, message: error instanceof Error ? error.message : String(error) };
    }
    if (!(await ffmpegAvailable())) {
      return { ready: false, message: FFMPEG_MISSING_MESSAGE };
    }
    const { baseUrl } = config;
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
    const config = await readConfig();
    if (config.autoStartLocal) {
      await ensureLocalServer(config.baseUrl, {
        localBinaryPath: config.localBinaryPath,
        localModelDir: config.localModelDir,
        autoStartLocal: config.autoStartLocal,
      });
    }
    const { baseUrl, model, language, timeoutMs } = config;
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

  const initial = await readConfig();
  if (initial.autoStartLocal && isLocalBaseUrl(initial.baseUrl)) {
    void ensureLocalServer(initial.baseUrl, {
      localBinaryPath: initial.localBinaryPath,
      localModelDir: initial.localModelDir,
      autoStartLocal: initial.autoStartLocal,
    }).catch((error: unknown) => {
      console.error("TinyASR local auto-start failed:", error);
    });
  }

  bb.experimental_aiServices.register({
    id: "tinyasr",
    displayName: "TinyASR",
    transcribe: (audio, { signal, hint }) => transcribe(audio, { signal, hint }),
    status,
  });
}
