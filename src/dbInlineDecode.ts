export function readEmbeddedBytes(id: string): Uint8Array<ArrayBuffer> {
  const el = document.getElementById(id);
  const b64 = el?.textContent?.trim();
  el?.remove();
  if (!b64) {
    throw new Error(`Missing embedded asset: ${id}`);
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
