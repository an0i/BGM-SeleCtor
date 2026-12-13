import { QueryAstSchema, type QueryAst } from "./schema.ts";
import { astToSql, type CompileOptions } from "./sql.ts";

export interface UrlCodecOptions {
  param?: string;
  skipValidation?: boolean;
  includeEmpty?: boolean;
  compress?: boolean;
}

const DEFAULT_PARAM = "q";
const COMPRESSED_PREFIX = "z.";
const MAX_DECOMPRESSED_BYTES = 1024 * 1024;

function utf8Encode(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  copy.set(encoded);
  return copy;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function transformBytes(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
  maxOutputBytes?: number,
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  let writeError: unknown = null;
  const writePromise = writer
    .write(bytes)
    .then(() => writer.close())
    .catch((err: unknown) => {
      writeError = err;
    });

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (maxOutputBytes !== undefined && totalBytes > maxOutputBytes) {
        await reader.cancel("Payload exceeds maximum allowed size");
        void writer.abort().catch(() => {});
        throw new Error("解压后的数据超出大小限制");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  await writePromise;
  if (writeError !== null) {
    throw writeError;
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function encodePayload(json: string, compress: boolean): Promise<string> {
  const bytes = utf8Encode(json);
  const plain = bytesToBase64Url(bytes);

  if (!compress || typeof CompressionStream !== "function") {
    return plain;
  }

  try {
    const compressedBytes = await transformBytes(bytes, new CompressionStream("deflate-raw"));
    const compressed = `${COMPRESSED_PREFIX}${bytesToBase64Url(compressedBytes)}`;
    return compressed.length < plain.length ? compressed : plain;
  } catch {
    return plain;
  }
}

function extractParamFromHash(hash: string, param: string): string | null {
  const cleaned = hash.replace(/^#/, "").replace(/^\?/, "");
  if (!cleaned) {
    return null;
  }
  return new URLSearchParams(cleaned).get(param);
}

function extractRawParam(input: string | URL | URLSearchParams, param: string): string | null {
  if (input instanceof URLSearchParams) {
    return input.get(param);
  }
  if (input instanceof URL) {
    return input.searchParams.get(param) ?? extractParamFromHash(input.hash, param);
  }
  if (input.includes("://")) {
    const url = new URL(input);
    return url.searchParams.get(param) ?? extractParamFromHash(url.hash, param);
  }
  const hashIndex = input.indexOf("#");
  const beforeHash = hashIndex >= 0 ? input.slice(0, hashIndex) : input;
  const hash = hashIndex >= 0 ? input.slice(hashIndex) : "";

  if (beforeHash) {
    const queryIndex = beforeHash.indexOf("?");
    const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : beforeHash;
    const fromQuery = new URLSearchParams(query).get(param);
    if (fromQuery !== null) {
      return fromQuery;
    }
  }

  return extractParamFromHash(hash, param);
}

async function decodeParamValue(rawParam: string): Promise<QueryAst> {
  const trimmed = rawParam.trim();
  let jsonText: string;

  if (trimmed.startsWith("{")) {
    jsonText = trimmed;
  } else if (trimmed.startsWith(COMPRESSED_PREFIX)) {
    const payload = trimmed.slice(COMPRESSED_PREFIX.length);
    if (!payload) {
      throw new Error("压缩查询参数为空");
    }
    if (typeof DecompressionStream !== "function") {
      throw new Error("当前浏览器不支持解压压缩格式的查询参数");
    }
    const compressedBytes = base64UrlToBytes(payload);
    const decompressedBytes = await transformBytes(
      compressedBytes,
      new DecompressionStream("deflate-raw"),
      MAX_DECOMPRESSED_BYTES,
    );
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(decompressedBytes);
  } else {
    const bytes = base64UrlToBytes(trimmed);
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  const raw: unknown = JSON.parse(jsonText);
  return QueryAstSchema.parse(raw);
}

export async function astToSearchParams(
  ast: QueryAst,
  options?: UrlCodecOptions,
): Promise<URLSearchParams> {
  const parsed = options?.skipValidation ? ast : QueryAstSchema.parse(ast);
  const param = options?.param ?? DEFAULT_PARAM;
  const params = new URLSearchParams();
  const json = JSON.stringify(parsed);

  if (json !== "{}" || options?.includeEmpty) {
    params.set(param, await encodePayload(json, options?.compress ?? true));
  }
  return params;
}

export async function astToShareCode(ast: QueryAst, options?: UrlCodecOptions): Promise<string> {
  const parsed = options?.skipValidation ? ast : QueryAstSchema.parse(ast);
  const param = options?.param ?? DEFAULT_PARAM;
  const json = JSON.stringify(parsed);
  return `${param}=${await encodePayload(json, options?.compress ?? true)}`;
}

export async function astToUrl(
  ast: QueryAst,
  baseUrl?: string | URL,
  options?: UrlCodecOptions,
): Promise<string> {
  const param = options?.param ?? DEFAULT_PARAM;
  const encoded = (await astToSearchParams(ast, options)).get(param);

  if (baseUrl === undefined) {
    return encoded ? `?${new URLSearchParams({ [param]: encoded }).toString()}` : "";
  }

  const url = new URL(baseUrl);
  if (encoded) {
    url.searchParams.set(param, encoded);
  } else {
    url.searchParams.delete(param);
  }
  return url.toString();
}

export async function urlToAst(
  input: string | URL | URLSearchParams,
  options?: UrlCodecOptions,
): Promise<QueryAst> {
  const param = options?.param ?? DEFAULT_PARAM;
  const rawParam = extractRawParam(input, param)?.trim();

  if (!rawParam) {
    return {};
  }

  return decodeParamValue(rawParam);
}

export async function shareInputToAst(input: string, options?: UrlCodecOptions): Promise<QueryAst> {
  const param = options?.param ?? DEFAULT_PARAM;
  const trimmed = input.trim();

  if (!trimmed) {
    throw new Error("请输入分享链接、查询码或 JSON");
  }

  if (trimmed.startsWith("{")) {
    return decodeParamValue(trimmed);
  }

  if (trimmed.includes("://")) {
    const rawParam = extractRawParam(trimmed, param)?.trim();
    if (!rawParam) {
      throw new Error(`链接中未找到 ${param} 查询参数`);
    }
    return decodeParamValue(rawParam);
  }

  if (trimmed.startsWith("?") || trimmed.startsWith("#")) {
    const rawParam = extractRawParam(trimmed, param)?.trim();
    if (!rawParam) {
      throw new Error(`未找到 ${param} 查询参数`);
    }
    return decodeParamValue(rawParam);
  }

  const paramPrefix = `${param}=`;
  if (trimmed.startsWith(paramPrefix) || trimmed.includes(`&${paramPrefix}`)) {
    const rawParam = extractRawParam(trimmed, param)?.trim();
    if (!rawParam) {
      throw new Error(`未找到有效的 ${param} 查询参数`);
    }
    return decodeParamValue(rawParam);
  }

  const candidate =
    trimmed.startsWith("%7B") || trimmed.startsWith("%7b") ? decodeURIComponent(trimmed) : trimmed;
  return decodeParamValue(candidate);
}

export async function urlToSql(
  input: string | URL | URLSearchParams,
  options?: CompileOptions & UrlCodecOptions,
): Promise<string> {
  return astToSql(await urlToAst(input, options), options);
}
