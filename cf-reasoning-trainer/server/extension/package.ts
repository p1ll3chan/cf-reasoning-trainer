// C8 (D67): the statement helper extension as a zip students unpack and load. Built from extension/ on
// first request, with this site's own origin in the manifest so the helper talks only to this deployment.
// Stored (uncompressed) entries need only a CRC-32, so no zip library is involved.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const EXTENSION_FILES = ["manifest.json", "background.js", "app.js", "codeforces.js", "extract.js", "README.md"] as const;
const FOLDER = "myicpcteam-helper/";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(data: Buffer) { let c = 0xffffffff; for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipStored(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01: fixed, so the zip is identical for identical files
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const fileName = Buffer.from(name, "utf8"), crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(fileName.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, fileName, data); centrals.push(central, fileName);
    offset += local.length + fileName.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// The repo manifest lists the production and local origins; the download lists only this site's.
export function manifestFor(manifest: string, appOrigin: string) {
  const parsed = JSON.parse(manifest);
  const pattern = `${new URL(appOrigin).origin}/*`;
  parsed.host_permissions = [pattern];
  for (const script of parsed.content_scripts) if (script.js.includes("app.js")) script.matches = [pattern];
  return JSON.stringify(parsed, null, 2) + "\n";
}

export async function buildExtensionZip(appOrigin: string, folder = path.resolve(process.cwd(), "extension")) {
  const entries = await Promise.all(EXTENSION_FILES.map(async name => {
    let text = await readFile(path.join(folder, name), "utf8");
    if (name === "manifest.json") text = manifestFor(text, appOrigin);
    // The relay's tab list must match the manifest, or the worker would look for tabs it can't reach.
    if (name === "background.js") text = text.replace(/const APP_TABS = \[[^\]]*\];/, `const APP_TABS = [${JSON.stringify(`${new URL(appOrigin).origin}/*`)}];`);
    return { name: FOLDER + name, data: Buffer.from(text, "utf8") };
  }));
  return zipStored(entries);
}
