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

export function getRegisteredCompiledWebAppPublicAssets(): RegisteredCompiledPublicAssetBundle[] | undefined {
  return registeredPublicAssets;
}
