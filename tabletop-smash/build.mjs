import { build } from "esbuild";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
const root = dirname(fileURLToPath(import.meta.url));
const dest = process.argv[2]
  ? resolve(process.argv[2])
  : join(root, "dist", "Tabletop-Smash-Arena.html");
const result = await build({
  entryPoints: [join(root, "main.js")],
  bundle: true,
  loader: { ".webp": "dataurl", ".hdr": "binary", ".wav": "binary" },
  minify: true,
  target: "es2020",
  legalComments: "inline",
  write: false,
});
const script = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const licenses = await Promise.all(
  ["three", "@dimforge/rapier3d-compat"].map(
    async (name) =>
      name +
      "\n" +
      (await readFile(join(root, "node_modules", name, "LICENSE"), "utf8")),
  ),
);
const template = await readFile(join(root, "layout.html"), "utf8");
if (!template.includes("/*BUNDLE*/"))
  throw Error("В шаблоне отсутствует место для сборки");
const html = template
  .replace("/*BUNDLE*/", () => script)
  .replace(
    "</body>",
    () =>
      '<script type="text/plain" id="licenses">' +
      licenses.join("\n\n") +
      "</script></body>",
  );
await mkdir(dirname(dest), { recursive: true });
await writeFile(dest, html);
console.log(dest);
