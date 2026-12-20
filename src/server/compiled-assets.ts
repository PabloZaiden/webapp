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

let registeredClient: RegisteredCompiledClient | undefined;
let registeredPublicAssets: RegisteredCompiledPublicAssetBundle[] | undefined;

export function registerCompiledWebAppClient(client: RegisteredCompiledClient): void {
  registeredClient = client;
}

export function getRegisteredCompiledWebAppClient(): RegisteredCompiledClient | undefined {
  return registeredClient;
}

export function registerCompiledWebAppPublicAssets(bundles: RegisteredCompiledPublicAssetBundle[]): void {
  registeredPublicAssets = bundles;
}

export interface CompiledWebAppAsset {
  readonly path: string;
  readonly contentType: string;
  readonly filePath: string;
}

export function getRegisteredCompiledWebAppPublicAssets(): RegisteredCompiledPublicAssetBundle[] | undefined {
  return registeredPublicAssets;
}

export function getCompiledWebAppAssets(): readonly CompiledWebAppAsset[] | undefined {
  if (!registeredClient) {
    return undefined;
  }
  const assets: CompiledWebAppAsset[] = registeredClient.assets.map((asset) => ({
    path: asset.path,
    contentType: asset.contentType,
    filePath: asset.filePath,
  }));
  if (registeredPublicAssets) {
    for (const bundle of registeredPublicAssets) {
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
