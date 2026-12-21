declare module "https://esm.sh/fflate@0.8.4?bundle&target=es2022" {
  export function gzipSync(data: Uint8Array, opts?: { level?: number }): Uint8Array;
  export function gunzipSync(data: Uint8Array): Uint8Array;
}
