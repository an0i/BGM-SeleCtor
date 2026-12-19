import { parseQueryAst, type QueryAst } from "./schema.ts";

const QUERY_PARAM = "q";
const COMPRESSED_PREFIX = "z.";
const MAX_DECOMPRESSED_BYTES = 1024 * 1024;

function utf8Encode(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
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
  const bytes = new Uint8Array(binary.length);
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

async function encodePayload(json: string): Promise<string> {
  const bytes = utf8Encode(json);
  const plain = bytesToBase64Url(bytes);

  if (typeof CompressionStream !== "function") {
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

function extractParamFromHash(hash: string): string | null {
  const cleaned = hash.replace(/^#/, "").replace(/^\?/, "");
  return cleaned ? new URLSearchParams(cleaned).get(QUERY_PARAM) : null;
}

function extractRawParam(input: string): string | null {
  if (input.includes("://")) {
    const url = new URL(input);
    return url.searchParams.get(QUERY_PARAM) ?? extractParamFromHash(url.hash);
  }
  const hashIndex = input.indexOf("#");
  const beforeHash = hashIndex >= 0 ? input.slice(0, hashIndex) : input;
  const hash = hashIndex >= 0 ? input.slice(hashIndex) : "";

  if (beforeHash) {
    const queryIndex = beforeHash.indexOf("?");
    const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : beforeHash;
    const fromQuery = new URLSearchParams(query).get(QUERY_PARAM);
    if (fromQuery !== null) {
      return fromQuery;
    }
  }

  return extractParamFromHash(hash);
}

export function hasQueryParam(input: string): boolean {
  return extractRawParam(input) !== null;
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

  return parseQueryAst(JSON.parse(jsonText));
}

function applyPayloadToUrl(encoded: string | null, baseUrl: string): string {
  const url = new URL(baseUrl);
  if (encoded) {
    url.searchParams.set(QUERY_PARAM, encoded);
  } else {
    url.searchParams.delete(QUERY_PARAM);
  }
  return url.toString();
}

export async function astJsonToUrl(json: string, baseUrl: string): Promise<string> {
  const encoded = json !== "{}" ? await encodePayload(json) : null;
  return applyPayloadToUrl(encoded, baseUrl);
}

export async function astToShareOutputs(
  ast: QueryAst,
  baseUrl?: string,
): Promise<{ shareCode: string; shareUrl: string }> {
  const payload = await encodePayload(JSON.stringify(ast));
  return {
    shareCode: `${QUERY_PARAM}=${payload}`,
    shareUrl: baseUrl !== undefined ? applyPayloadToUrl(payload, baseUrl) : "",
  };
}

export async function urlToAst(input: string): Promise<QueryAst> {
  const rawParam = extractRawParam(input)?.trim();
  return rawParam ? decodeParamValue(rawParam) : {};
}

export async function shareInputToAst(input: string): Promise<QueryAst> {
  const trimmed = input.trim();

  if (!trimmed) {
    throw new Error("请输入分享链接、查询码或 JSON");
  }

  if (trimmed.startsWith("{")) {
    return decodeParamValue(trimmed);
  }

  const paramPrefix = `${QUERY_PARAM}=`;
  const looksLikeParamSource =
    trimmed.includes("://") ||
    trimmed.startsWith("?") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith(paramPrefix) ||
    trimmed.includes(`&${paramPrefix}`);

  if (looksLikeParamSource) {
    const rawParam = extractRawParam(trimmed)?.trim();
    if (!rawParam) {
      throw new Error(`未找到有效的 ${QUERY_PARAM} 查询参数`);
    }
    return decodeParamValue(rawParam);
  }

  const candidate =
    trimmed.startsWith("%7B") || trimmed.startsWith("%7b") ? decodeURIComponent(trimmed) : trimmed;
  return decodeParamValue(candidate);
}
