import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { brotliCompress, constants, gzip } from "node:zlib";
import { promisify } from "node:util";

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const distDir = join(process.cwd(), "dist");
const compressible = new Set([
  ".js",
  ".css",
  ".html",
  ".svg",
  ".json",
  ".txt",
  ".xml",
  ".webmanifest",
]);
const minBytes = 512;

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (entry.isFile() && compressible.has(extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

const files = await collectFiles(distDir);
let rawTotal = 0;
let brTotal = 0;
let gzTotal = 0;
let compressedCount = 0;

await Promise.all(
  files.map(async (filePath) => {
    const info = await stat(filePath);
    if (info.size < minBytes) return;
    const content = await readFile(filePath);
    const [brBuf, gzBuf] = await Promise.all([
      brotliAsync(content, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: 11,
          [constants.BROTLI_PARAM_SIZE_HINT]: content.length,
        },
      }),
      gzipAsync(content, { level: 9 }),
    ]);
    rawTotal += content.length;
    if (brBuf.length < content.length) {
      await writeFile(`${filePath}.br`, brBuf);
      brTotal += brBuf.length;
    } else {
      brTotal += content.length;
    }
    if (gzBuf.length < content.length) {
      await writeFile(`${filePath}.gz`, gzBuf);
      gzTotal += gzBuf.length;
    } else {
      gzTotal += content.length;
    }
    compressedCount++;
  }),
);

const pct = (compressed) =>
  rawTotal > 0 ? ((1 - compressed / rawTotal) * 100).toFixed(1) : "0.0";
console.log(
  `Pre-compressed ${compressedCount} dist assets: raw ${(rawTotal / 1024).toFixed(1)} kB -> brotli ${(brTotal / 1024).toFixed(1)} kB (-${pct(brTotal)}%), gzip ${(gzTotal / 1024).toFixed(1)} kB (-${pct(gzTotal)}%).`,
);
