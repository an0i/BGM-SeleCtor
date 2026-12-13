type Uint8ArrayConstructorWithFromBase64 = Uint8ArrayConstructor & {
  fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
};

export function readEmbeddedBytes(id: string): Uint8Array<ArrayBuffer> {
  const el = document.getElementById(id);
  const b64 = el?.textContent?.trim();
  el?.remove();
  if (!b64) {
    throw new Error(`Missing embedded asset: ${id}`);
  }
  const fromBase64 = (Uint8Array as Uint8ArrayConstructorWithFromBase64).fromBase64;
  if (typeof fromBase64 === "function") {
    return fromBase64.call(Uint8Array, b64);
  }
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function decompressGzipBytes(
  compressed: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(compressed).body!.pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}
