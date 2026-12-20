import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  buildWebAppBinary,
  buildWebAppClient,
  BUN_COMPILE_TARGETS,
  currentHostBunCompileTarget,
  isHostBunCompileTarget,
} from "@pablozaiden/webapp/build";
import { fetchClientArtifacts } from "./support/client-artifacts";

async function freePort(): Promise<number> {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const port = server.port;
  await server.stop(true);
  if (port === undefined) {
    throw new Error("Test server did not expose an allocated port");
  }
  return port;
}

async function waitForHealth(baseUrl: string, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(5_000) });
      if (response.ok) {
        await response.text();
        return;
      }
      await response.text();
    } catch {
      // The compiled process is still starting.
    }
    await Bun.sleep(50);
  }
  throw new Error(`Compiled example at ${baseUrl} did not become healthy`);
}

test("compiled core-only example serves the shell and live data without account storage", async () => {
  const exampleDirectory = resolve("examples/kitchen-sink");
  const binaryPath = resolve(
    exampleDirectory,
    "dist/kitchen-sink",
  );
  const dataDirectory = resolve(".cache/tests", `compiled-kitchen-sink-${crypto.randomUUID()}`);
  const runtimeDirectory = `${dataDirectory}-runtime`;
  const port = await freePort();
  const environment = {
    ...process.env,
    KITCHEN_SINK_HOST: "127.0.0.1",
    KITCHEN_SINK_PORT: String(port),
    KITCHEN_SINK_DATA_DIR: dataDirectory,
    HOME: runtimeDirectory,
  };
  let child: ReturnType<typeof Bun.spawn> | undefined;
  let output: Promise<unknown> | undefined;

  rmSync(dataDirectory, { recursive: true, force: true });
  mkdirSync(runtimeDirectory, { recursive: true });
  try {
    const build = Bun.spawn([process.execPath, "src/build.ts"], {
      cwd: exampleDirectory,
      stdout: "ignore",
      stderr: "ignore",
    });
    const buildExitCode = await build.exited;
    expect(buildExitCode).toBe(0);
    const launched = Bun.spawn([binaryPath], { cwd: runtimeDirectory, env: environment, stdout: "pipe", stderr: "pipe" });
    child = launched;
    output = Promise.all([new Response(launched.stdout).text(), new Response(launched.stderr).text()]);
    const baseUrl = `http://127.0.0.1:${String(port)}`;
    await waitForHealth(baseUrl);

    const document = await fetch(`${baseUrl}/`);
    expect(document.status).toBe(200);
    expect(document.headers.get("content-type")).toContain("text/html");
    await document.text();
    const browserArtifacts = await fetchClientArtifacts(`${baseUrl}/`);
    expect([...browserArtifacts.keys()].some((url) => url.endsWith(".js"))).toBe(true);
    expect([...browserArtifacts.keys()].some((url) => url.endsWith(".css"))).toBe(true);

    const ping = await fetch(`${baseUrl}/api/public/ping`);
    expect(ping.status).toBe(200);
    expect(await ping.json()).toEqual({ pong: true });

    const diagnostics = await fetch(`${baseUrl}/public/diagnostics.json`);
    expect(diagnostics.status).toBe(200);
    expect(await diagnostics.json()).toMatchObject({
      app: "kitchen-sink",
      persistence: "memory",
    });

    const project = await fetch(`${baseUrl}/api/projects`, {
      method: "POST", headers: { origin: baseUrl, "content-type": "application/json" }, body: JSON.stringify({ name: "Memory project" }),
    });
    expect(project.status).toBe(200);
    expect(await project.json()).toMatchObject({ name: "Memory project" });
    expect(existsSync(dataDirectory)).toBe(false);
    expect(readdirSync(runtimeDirectory)).toEqual([]);
    for (const path of ["/api/accounts", "/api/preferences/theme", "/api/auth/status"]) {
      expect((await fetch(`${baseUrl}${path}`)).status).toBe(404);
    }
  } finally {
    child?.kill("SIGTERM");
    if (child) expect(await child.exited).toBe(0);
    await output;
    rmSync(dataDirectory, { recursive: true, force: true });
    rmSync(runtimeDirectory, { recursive: true, force: true });
  }
}, 120_000);

test("serves development assets and embeds the published frontend unchanged in a standalone binary", async () => {
  const directory = resolve(".cache/tests", `configured-assets-${crypto.randomUUID()}`);
  const entrypoint = join(directory, "server.ts");
  const assetDirectory = join(directory, "assets");
  const publicWidgetEntry = join(directory, "widget.ts");
  const publicWidgetCss = join(directory, "widget.css");
  const binary = join(directory, "asset-host");
  const worker = `self.onmessage = () => self.postMessage("ready");`;
  const sourcemap = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });
  const runtimeDirectory = join(directory, "runtime");
  try {
    mkdirSync(runtimeDirectory, { recursive: true });
    await Bun.write(join(directory, "main.ts"), `import "./main.css"; document.title = "Asset Host";`);
    await Bun.write(join(directory, "main.css"), `body { margin: 0; }`);
    await Bun.write(publicWidgetCss, `.widget-badge { color: green; }`);
    await Bun.write(publicWidgetEntry, `import "./widget.css"; console.log("widget-ready");`);
    await Bun.write(join(assetDirectory, "workers", "editor.js"), worker);
    await Bun.write(join(assetDirectory, "workers", "editor.js.map"), sourcemap);
    await Bun.write(entrypoint, `import { createWebAppPublicAsset, createWebAppServer } from "@pablozaiden/webapp/server";
const app = createWebAppServer({
  appName: "Asset Host",
  envPrefix: "ASSET_HOST",
  web: {
    entry: new URL("./main.ts", import.meta.url),
    assets: [{ src: new URL("./assets", import.meta.url), path: "/webapp-assets/editor" }],
  },
  publicRoutes: {
    "/public/widget.js": createWebAppPublicAsset({
      path: "/public/widget.js",
      entrypoint: new URL("./widget.ts", import.meta.url),
      contentType: "application/javascript; charset=utf-8",
    }),
  },
});
await app.start();
process.on("SIGTERM", async () => { await app.stop(true); process.exit(0); });
`);
    const clientDirectory = join(directory, "client");
    const publicAssets = [{
      path: "/public/widget.js",
      entrypoint: publicWidgetEntry,
      contentType: "application/javascript; charset=utf-8",
    }];
    const client = await buildWebAppClient({
      entry: join(directory, "main.ts"),
      outdir: clientDirectory,
      appName: "Asset Host",
      assets: [{ src: assetDirectory, path: "/webapp-assets/editor" }],
      publicAssets,
    });
    for (const mode of ["hot", "binary", "binary-no-aot"]) {
      if (mode === "binary") {
        renameSync(assetDirectory, join(directory, "retired-assets"));
        renameSync(join(directory, "main.ts"), join(directory, "retired-main.ts"));
        renameSync(join(directory, "main.css"), join(directory, "retired-main.css"));
        renameSync(publicWidgetEntry, join(directory, "retired-widget.ts"));
        renameSync(publicWidgetCss, join(directory, "retired-widget.css"));
        await buildWebAppBinary({ entrypoint, outfile: binary, web: { client } });
      } else if (mode === "binary-no-aot") {
        await buildWebAppBinary({ entrypoint, outfile: `${binary}-no-aot`, aot: false, web: { client } });
      }
      const port = await freePort();
      const child = Bun.spawn(
        mode === "hot"
          ? [process.execPath, "--hot", entrypoint]
          : [mode === "binary-no-aot" ? `${binary}-no-aot` : binary],
        {
          env: {
            ...process.env,
            ASSET_HOST_HOST: "127.0.0.1",
            ASSET_HOST_PORT: String(port),
            ASSET_HOST_DATA_DIR: join(directory, `data-${mode}`),
            TMPDIR: runtimeDirectory,
          },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const stdout = new Response(child.stdout).text();
      const stderr = new Response(child.stderr).text();
      try {
        const baseUrl = `http://127.0.0.1:${port}`;
        await waitForHealth(baseUrl, 10_000);
        await fetchClientArtifacts(`${baseUrl}/`);
        const bootstrap = await fetch(`${baseUrl}/webapp-client.json`, { signal: AbortSignal.timeout(5_000) });
        expect(await bootstrap.json()).toEqual({ mode: "integrated", publicBasePath: "/" });
        if (mode !== "hot") {
          const document = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(5_000) });
          expect(await document.text()).toBe(await Bun.file(join(clientDirectory, "index.html")).text());
          for await (const path of new Bun.Glob("**/*").scan({ cwd: clientDirectory, onlyFiles: true })) {
            if (path === "webapp-client.json") continue;
            const response = await fetch(new URL(path, `${baseUrl}/`), { signal: AbortSignal.timeout(5_000) });
            expect(response.status, path).toBe(200);
            expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(await Bun.file(join(clientDirectory, path)).arrayBuffer()));
          }
        }
        for (const [path, content] of [["editor.js", worker], ["editor.js.map", sourcemap]]) {
          const response = await fetch(`${baseUrl}/webapp-assets/editor/workers/${path}`, { signal: AbortSignal.timeout(5_000) });
          expect(response.status).toBe(200);
          expect(await response.text()).toBe(content!);
        }
        const widgetEntryResponse = await fetch(`${baseUrl}/public/widget.js`, { signal: AbortSignal.timeout(5_000) });
        expect(widgetEntryResponse.status).toBe(200);
        expect(widgetEntryResponse.headers.get("content-type")).toBe("application/javascript; charset=utf-8");
        expect(await widgetEntryResponse.text()).toContain("widget-ready");
        const widgetCssResponse = await fetch(`${baseUrl}/public/widget.css`, { signal: AbortSignal.timeout(5_000) });
        expect(widgetCssResponse.status).toBe(200);
        expect(widgetCssResponse.headers.get("content-type")).toContain("text/css");
        expect(await widgetCssResponse.text()).toContain("widget-badge");
      } catch (error) {
        child.kill();
        await child.exited;
        throw new Error(`${mode} asset host failed: ${String(error)}\n${await stdout}\n${await stderr}`, { cause: error });
      } finally {
        child.kill();
        await child.exited;
        await Promise.all([stdout, stderr]);
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);

test("isHostBunCompileTarget identifies native host targets and rejects cross targets", () => {
  const hostTarget = currentHostBunCompileTarget();
  expect(hostTarget).toBeDefined();
  expect(isHostBunCompileTarget(undefined)).toBe(true);
  expect(isHostBunCompileTarget(hostTarget)).toBe(true);
  for (const target of BUN_COMPILE_TARGETS) {
    expect(isHostBunCompileTarget(target)).toBe(target === hostTarget);
  }
});

function findExecutableIdentityOffset(bytes: Buffer): number | undefined {
  if (bytes.length >= 64 && bytes.readUInt32BE(0) === 0x7f454c46) {
    const align4 = (size: number) => (size + 3) & ~3;
    const phoff = Number(bytes.readBigUInt64LE(32));
    const phentsize = bytes.readUInt16LE(54);
    const phnum = bytes.readUInt16LE(56);
    for (let i = 0; i < phnum; i++) {
      const header = phoff + i * phentsize;
      if (bytes.readUInt32LE(header) !== 4) continue;
      const start = Number(bytes.readBigUInt64LE(header + 8));
      const end = start + Number(bytes.readBigUInt64LE(header + 32));
      let note = start;
      while (note + 12 <= end) {
        const nameSize = bytes.readUInt32LE(note);
        const descSize = bytes.readUInt32LE(note + 4);
        const desc = note + 12 + align4(nameSize);
        if (bytes.readUInt32LE(note + 8) === 3 && nameSize === 4 && bytes.subarray(note + 12, note + 16).toString("latin1") === "GNU\0" && descSize >= 16) {
          return desc;
        }
        note = desc + align4(descSize);
      }
    }
  } else if (bytes.length >= 32 && bytes.readUInt32LE(0) === 0xfeedfacf) {
    const commandCount = bytes.readUInt32LE(16);
    let offset = 32;
    for (let i = 0; i < commandCount; i++) {
      if (bytes.readUInt32LE(offset) === 0x1b) return offset + 8;
      offset += bytes.readUInt32LE(offset + 4);
    }
  }
  return undefined;
}

test("buildWebAppBinary forwards executablePath to Bun compile with AOT", async () => {
  const directory = resolve(".cache/tests", `custom-carrier-${crypto.randomUUID()}`);
  const entrypoint = join(directory, "cli.ts");
  const mainClient = join(directory, "main.ts");
  const carrier = join(directory, "bun-carrier");
  const binary = join(directory, "custom-carrier-bin");
  try {
    mkdirSync(directory, { recursive: true });
    await Bun.write(mainClient, `document.title = "Carrier";`);
    await Bun.write(entrypoint, `console.log("CARRIER_OK");`);
    const runtimeBytes = Buffer.from(readFileSync(process.execPath));
    const identityOffset = findExecutableIdentityOffset(runtimeBytes);
    expect(identityOffset).toBeDefined();
    const customIdentity = Buffer.from("0123456789ab8cde8f0123456789abcd", "hex");
    customIdentity.copy(runtimeBytes, identityOffset!);
    writeFileSync(carrier, runtimeBytes);
    chmodSync(carrier, 0o755);

    await buildWebAppBinary({
      entrypoint,
      outfile: binary,
      executablePath: carrier,
      web: { entry: mainClient },
    });

    const builtBytes = readFileSync(binary);
    expect(builtBytes.subarray(identityOffset!, identityOffset! + 16).equals(customIdentity)).toBe(true);
    const run = Bun.spawn([binary], { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
      run.exited,
    ]);
    expect({ stdout, stderr, exitCode }).toEqual({ stdout: "CARRIER_OK\n", stderr: "", exitCode: 0 });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);

