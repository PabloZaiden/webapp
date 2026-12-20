import { compileWebAppPublicAsset, type WebAppPublicAssetOptions } from "../build/public-assets";
import {
  assertUniquePublicAssetPaths,
  decodePublicAssetBody,
  decodePublicAssetBundle,
  encodePublicAssetBundle,
  normalizePublicAssetPath,
  type SerializedWebAppPublicAssetArtifact,
  type SerializedWebAppPublicAssetBundle,
  type WebAppPublicAssetBundle,
} from "./public-asset-manifest";
import {
  getRegisteredCompiledWebAppPublicAssets,
  type RegisteredCompiledPublicAssetBundle,
} from "./compiled-assets";
import type { PublicRouteDefinition } from "./server-types";

export { compileWebAppPublicAsset, type WebAppPublicAssetOptions } from "../build/public-assets";

declare const __WEBAPP_COMPILED__: boolean | undefined;

const COMPILED_PUBLIC_ASSETS_SYMBOL = Symbol.for("webapp.compiledPublicAssets");
export const WEBAPP_PUBLIC_ASSET_ROUTE = Symbol.for("webapp.publicAssetRoute");

export interface WebAppPublicAssetBundleSummary {
  entry: string;
  artifactPaths: readonly string[];
}

export interface WebAppPublicAssetRouteMetadata {
  primaryPath: string;
  getBundleSummary: () => Promise<WebAppPublicAssetBundleSummary>;
}

type PublicAssetRoute = PublicRouteDefinition & {
  readonly [WEBAPP_PUBLIC_ASSET_ROUTE]: WebAppPublicAssetRouteMetadata;
};

interface LegacyCompiledPublicAsset {
  path: string;
  body: string;
}

interface EmbeddedPublicAssets {
  bundles: WebAppPublicAssetBundle[];
  legacyAssets: LegacyCompiledPublicAsset[];
}

function hasCompiledPublicAssetsSymbol(): boolean {
  return Object.prototype.hasOwnProperty.call(globalThis, COMPILED_PUBLIC_ASSETS_SYMBOL);
}

function readLegacyCompiledPublicAssets(value: unknown): LegacyCompiledPublicAsset[] {
  if (!Array.isArray(value)) {
    throw new Error("Invalid compiled public asset manifest: assets must be an array");
  }
  return value.map((candidate, index) => {
    if (typeof candidate !== "object" || candidate === null) {
      throw new Error(`Invalid compiled public asset at assets[${index}]`);
    }
    const asset = candidate as Partial<LegacyCompiledPublicAsset>;
    if (typeof asset.path !== "string" || typeof asset.body !== "string") {
      throw new Error(`Invalid compiled public asset metadata at assets[${index}]`);
    }
    const path = normalizePublicAssetPath(asset.path);
    if (path !== asset.path) {
      throw new Error(`Compiled public asset path is not normalized at assets[${index}]: ${asset.path}`);
    }
    decodePublicAssetBody(asset.body, `assets[${index}].body`);
    return { path, body: asset.body };
  });
}

function customResponseHeaders(options: WebAppPublicAssetOptions): Record<string, string> {
  const headers = new Headers(options.headers);
  headers.delete("content-type");
  return Object.fromEntries(headers.entries());
}

function readEmbeddedPublicAssets(): EmbeddedPublicAssets | undefined {
  const value = (globalThis as { [key: symbol]: unknown })[COMPILED_PUBLIC_ASSETS_SYMBOL];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "object" || value === null) {
    throw new Error("Invalid compiled public asset manifest");
  }
  const manifest = value as {
    bundles?: unknown;
    assets?: unknown;
  };
  if (manifest.bundles !== undefined) {
    if (!Array.isArray(manifest.bundles)) {
      throw new Error("Invalid compiled public asset manifest: bundles must be an array");
    }
    const bundles = manifest.bundles.map((bundle, index) => decodePublicAssetBundle(bundle, `bundles[${index}]`));
    assertUniquePublicAssetPaths(bundles.map((bundle) => bundle.entry), "compiled public asset bundle entries");
    return { bundles, legacyAssets: [] };
  }
  return { bundles: [], legacyAssets: readLegacyCompiledPublicAssets(manifest.assets) };
}

function embeddedPublicAssetBundle(path: string, contentType: string): WebAppPublicAssetBundle | undefined {
  const embedded = readEmbeddedPublicAssets();
  if (!embedded) return undefined;
  const bundle = embedded.bundles.find((candidate) => candidate.entry === path);
  if (bundle) return bundle;
  const legacy = embedded.legacyAssets.find((candidate) => candidate.path === path);
  if (!legacy) return undefined;
  return {
    entry: path,
    artifacts: [{
      path,
      contentType,
      kind: "entry-point",
      content: decodePublicAssetBody(legacy.body, `assets.${path}.body`),
    }],
  };
}

function registeredPublicAssetBundle(path: string): RegisteredCompiledPublicAssetBundle | undefined {
  const bundles = getRegisteredCompiledWebAppPublicAssets();
  if (!bundles) return undefined;
  assertUniquePublicAssetPaths(bundles.map((bundle) => bundle.entry), "compiled public asset bundle entries");
  const bundle = bundles.find((candidate) => candidate.entry === path);
  if (!bundle) return undefined;
  for (const [index, artifact] of bundle.artifacts.entries()) {
    if (normalizePublicAssetPath(artifact.path) !== artifact.path) {
      throw new Error(`Public asset artifact path is not normalized at ${bundle.entry}.artifacts[${index}]: ${artifact.path}`);
    }
  }
  assertUniquePublicAssetPaths(bundle.artifacts.map((artifact) => artifact.path), bundle.entry);
  return bundle;
}

export function createWebAppPublicAsset(options: WebAppPublicAssetOptions): PublicRouteDefinition {
  const path = normalizePublicAssetPath(options.path);
  const headers = customResponseHeaders(options);
  let assetPromise: Promise<WebAppPublicAssetBundle> | undefined;
  const getByteBackedBundle = async (): Promise<WebAppPublicAssetBundle> => {
    const embedded = embeddedPublicAssetBundle(path, options.contentType);
    if (embedded) return embedded;
    if (hasCompiledPublicAssetsSymbol() || (typeof __WEBAPP_COMPILED__ === "boolean" && __WEBAPP_COMPILED__)) {
      throw new Error(`Compiled public asset manifest does not contain configured entry ${path}`);
    }
    assetPromise ??= compileWebAppPublicAsset({ ...options, path });
    return await assetPromise;
  };
  const getRegisteredBundle = (): RegisteredCompiledPublicAssetBundle | undefined => {
    if (getRegisteredCompiledWebAppPublicAssets() === undefined) {
      return undefined;
    }
    const bundle = registeredPublicAssetBundle(path);
    if (!bundle) {
      throw new Error(`Compiled public asset manifest does not contain configured entry ${path}`);
    }
    return bundle;
  };
  const getBundleSummary = async (): Promise<WebAppPublicAssetBundleSummary> => {
    const registered = getRegisteredBundle();
    if (registered) {
      return {
        entry: registered.entry,
        artifactPaths: registered.artifacts.map((artifact) => artifact.path),
      };
    }
    const bundle = await getByteBackedBundle();
    return {
      entry: bundle.entry,
      artifactPaths: bundle.artifacts.map((artifact) => artifact.path),
    };
  };

  const route: PublicAssetRoute = {
    [WEBAPP_PUBLIC_ASSET_ROUTE]: { primaryPath: path, getBundleSummary },
    headers,
    GET: async (req) => {
      const requestedPath = new URL(req.url).pathname;
      const registered = getRegisteredBundle();
      if (registered) {
        const artifact = registered.artifacts.find((candidate) => candidate.path === requestedPath);
        if (!artifact) {
          return undefined;
        }
        const responseHeaders = { "content-type": artifact.contentType };
        if (req.method === "HEAD") {
          return new Response(null, { headers: responseHeaders });
        }
        return new Response(Bun.file(artifact.filePath), { headers: responseHeaders });
      }
      const bundle = await getByteBackedBundle();
      const artifact = bundle.artifacts.find((candidate) => candidate.path === requestedPath);
      if (!artifact) {
        return undefined;
      }
      const responseHeaders = { "content-type": artifact.contentType };
      if (req.method === "HEAD") {
        return new Response(null, { headers: responseHeaders });
      }
      return new Response(artifact.content.slice(), { headers: responseHeaders });
    },
  };
  return route;
}

export function webAppPublicAssetRouteMetadata(value: unknown): WebAppPublicAssetRouteMetadata | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const metadata = (value as Partial<PublicAssetRoute>)[WEBAPP_PUBLIC_ASSET_ROUTE];
  if (
    typeof metadata !== "object"
    || metadata === null
    || typeof metadata.primaryPath !== "string"
    || typeof metadata.getBundleSummary !== "function"
  ) {
    return undefined;
  }
  return metadata;
}

export function serializePublicAssetBundles(
  bundles: WebAppPublicAssetBundle[],
): { bundles: SerializedWebAppPublicAssetBundle[] } {
  return { bundles: bundles.map(encodePublicAssetBundle) };
}

export type { SerializedWebAppPublicAssetArtifact, SerializedWebAppPublicAssetBundle };
