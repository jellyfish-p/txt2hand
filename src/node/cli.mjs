#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { render } from "./core.mjs";

try {
  const { values } = parseArgs({ options: {
    input: { type: "string", short: "i" }, request: { type: "string", short: "j" },
    output: { type: "string", short: "o", default: "handwritten" },
    format: { type: "string" }, name: { type: "string" }, fonts: { type: "string" },
    help: { type: "boolean", short: "h" },
  } });
  if (values.help) {
    console.log("txt2hand Node core — no browser or network required\nnode cli.mjs --input answers.md --output ./handwritten [--format png|pdf] [--name name]\nnode cli.mjs --request job.json --output ./handwritten\n--input - reads Markdown from stdin; --fonts overrides the bundled fonts directory.");
  } else {
    if ((values.input !== undefined) === (values.request !== undefined)) throw new Error("Provide exactly one of --input or --request.");
    const path = values.input ?? values.request;
    let text;
    if (path === "-") {
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      text = Buffer.concat(chunks).toString("utf8");
    } else text = await readFile(resolve(path), "utf8");
    text = text.replace(/^\uFEFF/, "");
    const request = values.request !== undefined ? JSON.parse(text) : { markdown: text };
    if (values.format !== undefined) request.format = values.format;
    if (values.name !== undefined) request.filename = values.name;
    const { bytes, ...result } = await render(request, values.fonts ? { fontsDirectory: resolve(values.fonts) } : {});
    const directory = resolve(values.output);
    await mkdir(directory, { recursive: true });
    const outputPath = join(directory, result.filename);
    await writeFile(outputPath, bytes);
    console.log(JSON.stringify({ ...result, path: outputPath }));
  }
} catch (error) {
  console.error(`txt2hand: ${error.message}`);
  process.exitCode = 1;
}
