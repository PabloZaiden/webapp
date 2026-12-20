import type { TrimOptions } from "bun";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { findPackageRoot } from "../package-resolution";
import type { WebAppPublicAssetOptions } from "./public-assets";
import {
  buildWebAppBrowser,
  type WebAppBrowserBuild,
  type WebAppBrowserBuildOptions,
  type WebAppStaticAssetOptions,
} from "./build-browser";

export const BUN_COMPILE_TARGETS = [
  "bun-linux-x64",
  "bun-linux-arm64",
  "bun-darwin-x64",
  "bun-darwin-arm64",
] as const;

export type BunCompileTarget = (typeof BUN_COMPILE_TARGETS)[number];

const BUN_COMPILE_TARGET_SET = new Set<string>(BUN_COMPILE_TARGETS);

export function isBunCompileTarget(value: unknown): value is BunCompileTarget {
  return typeof value === "string" && BUN_COMPILE_TARGET_SET.has(value);
}

export function currentHostBunCompileTarget(): BunCompileTarget | undefined {
  const candidate = `bun-${process.platform}-${process.arch}`;
  return isBunCompileTarget(candidate) ? candidate : undefined;
}

export function isHostBunCompileTarget(target: BunCompileTarget | undefined): boolean {
  if (target === undefined) return true;
  const hostTarget = currentHostBunCompileTarget();
  return hostTarget !== undefined && target === hostTarget;
}

export interface BuildWebAppBinaryOptions {
  entrypoint: string;
  outfile: string;
  target?: BunCompileTarget;
  /**
   * Custom Bun carrier executable to embed into the compiled binary.
   * Useful when stamping a content-derived executable identity (such as a
   * Mach-O `LC_UUID`) before AOT compilation binds the image to the carrier.
   */
  executablePath?: string;
  /**
   * Compile JavaScript/TypeScript ahead of time to native machine code (Bun 1.5+).
   * Defaults to `true` when building for the current host platform/architecture,
   * and `false` when cross-compiling.
   *
   * Note: Bun AOT rejects computed runtime `import()` calls that load code from
   * disk by default; pass `aot: false` for applications that dynamically load
   * external plugins from disk at runtime.
   */
  aot?: boolean;
  /**
   * Trim unused Bun/Node runtime features from the compiled binary.
   * Defaults to `true`.
   */
  trim?: boolean | TrimOptions;
  define?: Record<string, string>;
  web?: { client: WebAppBrowserBuild } | {
    entry?: string;
    publicAssets?: WebAppPublicAssetOptions[];
    assets?: WebAppStaticAssetOptions[];
    build?: WebAppBrowserBuildOptions;
  };
}

function formatTargetValue(value: unknown): string {
  if (value === undefined) return "<missing>";
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

function supportedTargetMessage(): string {
  return `Supported Bun compile targets: ${BUN_COMPILE_TARGETS.join(", ")}.`;
}

export function assertBunCompileTarget(value: unknown): asserts value is BunCompileTarget {
  if (!isBunCompileTarget(value)) {
    throw new Error(`Invalid Bun compile target ${formatTargetValue(value)}. ${supportedTargetMessage()}`);
  }
}

export function getBunCompileTargetFromArgs(argv = Bun.argv): BunCompileTarget | undefined {
  const targetArguments: Array<{ argument: string; value: string }> = [];
  for (const [index, argument] of argv.entries()) {
    if (argument === undefined) continue;
    if (argument === "--target" || (argument.startsWith("--target") && !argument.startsWith("--target="))) {
      const nextArgument = argv[index + 1];
      const received = argument === "--target" && nextArgument && !nextArgument.startsWith("--")
        ? `${argument} ${nextArgument}`
        : argument;
      throw new Error(`Malformed Bun compile target option ${formatTargetValue(received)}. Expected --target=<target>. ${supportedTargetMessage()}`);
    }
    if (argument.startsWith("--target=")) {
      targetArguments.push({
        argument,
        value: argument.slice("--target=".length),
      });
    }
  }
  if (targetArguments.length === 0) return undefined;
  if (targetArguments.length > 1) {
    throw new Error(`Duplicate Bun compile target options are not allowed: ${targetArguments.map(({ argument }) => argument).join(", ")}. ${supportedTargetMessage()}`);
  }
  const targetArgument = targetArguments[0];
  if (targetArgument === undefined) return undefined;
  const { value } = targetArgument;
  assertBunCompileTarget(value);
  return value;
}

export async function buildWebAppBinary(options: BuildWebAppBinaryOptions): Promise<void> {
  if (options.target !== undefined) {
    assertBunCompileTarget(options.target);
  }
  const entrypoint = resolve(options.entrypoint);
  const packageRoot = findPackageRoot(dirname(entrypoint));
  mkdirSync(dirname(options.outfile), { recursive: true });
  const buildId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const cacheDir = resolve(packageRoot, ".cache", "webapp-build", buildId);
  try {
    mkdirSync(cacheDir, { recursive: true });
    const web = options.web;
    const browser = web && "client" in web ? web.client : await buildWebAppBrowser({
      entry: resolve(dirname(entrypoint), web?.entry ?? "./web/main.tsx"),
      define: options.define,
      build: web?.build,
      publicAssets: web?.publicAssets,
      assets: web?.assets,
    });
    const assetsDir = resolve(cacheDir, "assets");
    mkdirSync(assetsDir, { recursive: true });
    const importLines: string[] = [
      `import { registerCompiledWebAppClient, registerCompiledWebAppPublicAssets } from ${JSON.stringify(resolve(import.meta.dir, "../server/compiled-assets.ts"))};`,
    ];
    const clientAssetEntries: string[] = [];
    for (const [index, { content, ...asset }] of browser.assets.entries()) {
      const identifier = `clientAsset${index}`;
      const filename = `client-${index}.bin`;
      writeFileSync(resolve(assetsDir, filename), content);
      importLines.push(`import ${identifier} from ${JSON.stringify(`./assets/${filename}`)} with { type: "file" };`);
      clientAssetEntries.push(
        `{ path: ${JSON.stringify(asset.path)}, contentType: ${JSON.stringify(asset.contentType)}, kind: ${JSON.stringify(asset.kind)}, role: ${JSON.stringify(asset.role)}${asset.scriptOrder === undefined ? "" : `, scriptOrder: ${asset.scriptOrder}`}, filePath: ${identifier} }`,
      );
    }
    const publicBundleEntries: string[] = [];
    for (const [bundleIndex, bundle] of browser.publicAssetBundles.entries()) {
      const artifactEntries: string[] = [];
      for (const [artifactIndex, artifact] of bundle.artifacts.entries()) {
        const identifier = `publicAsset${bundleIndex}_${artifactIndex}`;
        const filename = `public-${bundleIndex}-${artifactIndex}.bin`;
        writeFileSync(resolve(assetsDir, filename), artifact.content);
        importLines.push(`import ${identifier} from ${JSON.stringify(`./assets/${filename}`)} with { type: "file" };`);
        artifactEntries.push(
          `{ path: ${JSON.stringify(artifact.path)}, contentType: ${JSON.stringify(artifact.contentType)}, kind: ${JSON.stringify(artifact.kind)}, filePath: ${identifier} }`,
        );
      }
      publicBundleEntries.push(`{ entry: ${JSON.stringify(bundle.entry)}, artifacts: [${artifactEntries.join(", ")}] }`);
    }
    const compiledAssetsModule = resolve(cacheDir, "compiled-webapp-assets.ts");
    writeFileSync(compiledAssetsModule, `${importLines.join("\n")}
registerCompiledWebAppClient({ packageRoot: ${JSON.stringify(packageRoot)}, assets: [${clientAssetEntries.join(", ")}] });
registerCompiledWebAppPublicAssets([${publicBundleEntries.join(", ")}]);
`);
    const compiledEntrypoint = resolve(cacheDir, "entrypoint.ts");
    writeFileSync(compiledEntrypoint, `import "./compiled-webapp-assets";
import ${JSON.stringify(entrypoint)};
`);
    const aot = options.aot ?? isHostBunCompileTarget(options.target);
    const trim = options.trim ?? true;
    const result = await Bun.build({
      entrypoints: [compiledEntrypoint],
      target: "bun",
      minify: true,
      sourcemap: "external",
      define: {
        ...options.define,
        __WEBAPP_COMPILED__: "true",
      },
      compile: {
        ...(options.target ? { target: options.target } : {}),
        ...(options.executablePath ? { executablePath: options.executablePath } : {}),
        outfile: options.outfile,
        aot,
        trim,
      },
    });
    if (!result.success) {
      for (const log of result.logs) {
        console.error(log);
      }
      throw new Error("Binary build failed");
    }
    chmodSync(options.outfile, 0o755);
  } finally {
    rmSync(cacheDir, { recursive: true, force: true });
  }
}
