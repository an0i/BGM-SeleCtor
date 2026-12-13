import { QueryAstSchema, type QueryAst } from "./schema.ts";
import { astToSql, type CompileOptions } from "./sql.ts";

export interface UrlCodecOptions {
  param?: string;
  skipValidation?: boolean;
}

const DEFAULT_PARAM = "q";

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function extractSearchParams(input: string | URL | URLSearchParams): URLSearchParams {
  if (input instanceof URLSearchParams) {
    return input;
  }
  if (input instanceof URL) {
    return input.searchParams;
  }
  if (input.includes("://")) {
    return new URL(input).searchParams;
  }
  const withoutHash = input.split("#", 1)[0];
  const queryIndex = withoutHash.indexOf("?");
  const query = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : withoutHash;
  return new URLSearchParams(query);
}

export function astToSearchParams(ast: QueryAst, options?: UrlCodecOptions): URLSearchParams {
  const parsed = options?.skipValidation ? ast : QueryAstSchema.parse(ast);
  const param = options?.param ?? DEFAULT_PARAM;
  const params = new URLSearchParams();
  const json = JSON.stringify(parsed);

  if (json !== "{}") {
    params.set(param, toBase64Url(json));
  }
  return params;
}

export function astToUrl(
  ast: QueryAst,
  baseUrl?: string | URL,
  options?: UrlCodecOptions,
): string {
  const param = options?.param ?? DEFAULT_PARAM;
  const encoded = astToSearchParams(ast, options).get(param);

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

export function urlToAst(
  input: string | URL | URLSearchParams,
  options?: UrlCodecOptions,
): QueryAst {
  const param = options?.param ?? DEFAULT_PARAM;
  const rawParam = extractSearchParams(input).get(param)?.trim();

  if (!rawParam) {
    return {};
  }

  const jsonText = rawParam.startsWith("{") ? rawParam : fromBase64Url(rawParam);
  const raw: unknown = JSON.parse(jsonText);
  return QueryAstSchema.parse(raw);
}

export function urlToSql(
  input: string | URL | URLSearchParams,
  options?: CompileOptions & UrlCodecOptions,
): string {
  return astToSql(urlToAst(input, options), options);
}
