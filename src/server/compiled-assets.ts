import type { WebAppPublicAssetKind } from "./public-asset-manifest";

export interface RegisteredCompiledClientAsset {
  path: string;
  contentType: string;
  kind: WebAppPublicAssetKind;
  role: "script" | "style" | "asset";
  scriptOrder?: number;
  filePath: string;
}

export interface RegisteredCompiledClient {
  packageRoot: string;
  assets: RegisteredCompiledClientAsset[];
}

export interface RegisteredCompiledPublicAssetArtifact {
  path: string;
  contentType: string;
  kind: WebAppPublicAssetKind;
  filePath: string;
}

export interface RegisteredCompiledPublicAssetBundle {
  entry: string;
  artifacts: RegisteredCompiledPublicAssetArtifact[];
}

interface CompiledAssetsRegistry {
  client?: RegisteredCompiledClient;
  publicAssets?: RegisteredCompiledPublicAssetBundle[];
}

const COMPILED_ASSETS_REGISTRY_SYMBOL = Symbol.for("webapp.compiledAssetsRegistry");

function getCompiledAssetsRegistry(): CompiledAssetsRegistry {
  const host = globalThis as { [key: symbol]: CompiledAssetsRegistry | undefined };
  let registry = host[COMPILED_ASSETS_REGISTRY_SYMBOL];
  if (!registry) {
    registry = {};
    host[COMPILED_ASSETS_REGISTRY_SYMBOL] = registry;
  }
  return registry;
}

export function registerCompiledWebAppClient(client: RegisteredCompiledClient): void {
  getCompiledAssetsRegistry().client = client;
}

export function getRegisteredCompiledWebAppClient(): RegisteredCompiledClient | undefined {
  return getCompiledAssetsRegistry().client;
}

export function registerCompiledWebAppPublicAssets(bundles: RegisteredCompiledPublicAssetBundle[]): void {
  getCompiledAssetsRegistry().publicAssets = bundles;
}

export interface CompiledWebAppAsset {
  readonly path: string;
  readonly contentType: string;
  readonly filePath: string;
}

export function getRegisteredCompiledWebAppPublicAssets(): RegisteredCompiledPublicAssetBundle[] | undefined {
  return getCompiledAssetsRegistry().publicAssets;
}

export function getCompiledWebAppAssets(): readonly CompiledWebAppAsset[] | undefined {
  const registry = getCompiledAssetsRegistry();
  if (!registry.client) {
    return undefined;
  }
  const assets: CompiledWebAppAsset[] = registry.client.assets.map((asset) => ({
    path: asset.path,
    contentType: asset.contentType,
    filePath: asset.filePath,
  }));
  if (registry.publicAssets) {
    for (const bundle of registry.publicAssets) {
      for (const artifact of bundle.artifacts) {
        assets.push({
          path: artifact.path,
          contentType: artifact.contentType,
          filePath: artifact.filePath,
        });
      }
    }
  }
  return assets;
}
