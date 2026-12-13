import { z } from "zod";
import { promises as fs, createReadStream, createWriteStream } from "fs";
import path from "path";
import crypto from "crypto";
import { promises as stream } from "stream";

const AUX_URL = "https://github.com/bangumi/Archive/raw/master/aux/latest.json";
const TMP_DIR_PATH = "tmp";
const DUMP_FILENAME = "dump.zip";
const DUMP_FILE_PATH = path.join(TMP_DIR_PATH, DUMP_FILENAME);

export const AUX_EXAMPLE = {
  browser_download_url:
    "https://github.com/bangumi/Archive/releases/download/archive/dump-2026-12-08.210335Z.zip",
  content_type: "application/zip",
  created_at: "2026-12-08T21:03:35Z",
  digest: "sha256:14ab1b09d039aa5c5d2274c6ace8c94c4c6f51b210e76d8ae863c7a7cb5d5eb0",
  id: 852291715,
  label: "",
  name: "dump-2026-12-08.210335Z.zip",
  node_id: "RA_kwDOGogJqs4yzPCD",
  size: 472777945,
  updated_at: "2026-12-08T21:03:52Z",
  url: "https://api.github.com/repos/bangumi/Archive/releases/assets/852291715",
};

const AuxSchema = z.object({
  browser_download_url: z.url(),
  content_type: z.string(),
  created_at: z.iso.datetime(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  id: z.int(),
  label: z.string(),
  name: z.string(),
  node_id: z.string(),
  size: z.int().nonnegative(),
  updated_at: z.iso.datetime(),
  url: z.url(),
});

const aux = await fetch(AUX_URL)
  .then((res) => {
    if (!res.ok) throw new Error(`Failed to fetch ${AUX_URL}: ${res.status}`);
    return res.json();
  })
  .then((data) => AuxSchema.parse(data));

await fs.mkdir(TMP_DIR_PATH, { recursive: true });

const hasDumpFile = await fs
  .stat(DUMP_FILE_PATH)
  .then((stats) => stats.isFile())
  .catch(() => false);

const sha256File = async (path: string) => {
  const hash = crypto.createHash("sha256");
  await stream.pipeline(createReadStream(path), hash);
  return hash.digest("hex");
};

const canSkipDumpFileDownload =
  hasDumpFile && `sha256:${await sha256File(DUMP_FILE_PATH)}` === aux.digest;

if (!canSkipDumpFileDownload) {
  const dumpBody = await fetch(aux.browser_download_url).then((res) => {
    if (!res.ok || res.body === null)
      throw new Error(`Failed to fetch ${aux.browser_download_url}: ${res.status}`);
    return res.body;
  });

  await stream.pipeline(dumpBody, createWriteStream(DUMP_FILE_PATH));

  const dumpFileDigest = `sha256:${await sha256File(DUMP_FILE_PATH)}`;
  if (dumpFileDigest !== aux.digest) {
    await fs.rm(DUMP_FILE_PATH);
    throw new Error(
      `Failed to fetch ${aux.browser_download_url}: download(${dumpFileDigest}) != aux(${aux.digest})`,
    );
  }
}
