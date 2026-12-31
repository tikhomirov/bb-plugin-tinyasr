import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { downloadFile, validModel, ensureLocalServer } from "./server";

const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(directories.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function directory() {
  const path = await mkdtemp(join(tmpdir(), "tinyasr-test-"));
  directories.push(path);
  return path;
}
describe("managed local files", () => {
  it("creates the native parent directory without truncated filename directories", async () => {
    const root = await directory();
    const destination = join(root, "nested", "tinyasr-server.exe");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("binary")));
    await downloadFile("https://example.invalid/binary", destination);
    expect(await readFile(destination, "utf8")).toBe("binary");
    expect(await readdir(join(root, "nested"))).toEqual(["tinyasr-server.exe"]);
  });
  it("rejects missing, empty, corrupt and truncated gzip models", async () => {
    const root = await directory();
    const path = join(root, "model.gz");
    expect(await validModel(path)).toBe(false);
    for (const data of [Buffer.alloc(0), Buffer.from("broken"), gzipSync("model").subarray(0, 12), gzipSync("")]) {
      await writeFile(path, data);
      expect(await validModel(path)).toBe(false);
    }
    await writeFile(path, gzipSync("model"));
    expect(await validModel(path)).toBe(true);
  });
  it("does not leave a cached file after a failed HTTP response", async () => {
    const root = await directory();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("missing", { status: 404 })));
    await expect(downloadFile("https://example.invalid/missing", join(root, "model.gz"))).rejects.toThrow("HTTP 404");
    expect(await readdir(root)).toEqual([]);
  });
});

describe("local startup", () => {
  it("shares concurrent readiness checks", async () => {
    let release!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    const config = { autoStartLocal: true, localBinaryPath: "", localModelDir: "" };
    const first = ensureLocalServer("http://localhost:8093/v1", config);
    const second = ensureLocalServer("http://localhost:8093/v1", config);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    release(new Response("ready"));
    await Promise.all([first, second]);
  });
  it("rejects an invalid executable without an unhandled child error", async () => {
    const root = await directory();
    for (const name of ["en-ru-uk.tzf.gz", "silero_vad.onnx.gz"]) {
      await writeFile(join(root, name), gzipSync("model"));
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(ensureLocalServer("http://localhost:8093/v1", {
      autoStartLocal: true, localBinaryPath: root, localModelDir: root,
    })).rejects.toThrow();
  });
});
