const providerFiles = ["magpieImage.ts", "magpieVideo.ts"];
const transpiler = new Bun.Transpiler({ loader: "ts" });

for (const file of providerFiles) {
  const source = await Bun.file(file).text();
  transpiler.transformSync(source);

  const definitionStart = source.indexOf("export default {");
  if (definitionStart < 0) throw new Error(`${file} must export a provider definition`);
  const definitionEnd = source.indexOf("\n  async ", definitionStart);
  const definition = source.slice(definitionStart, definitionEnd < 0 ? undefined : definitionEnd);
  const requiredFields = ["id", "label", "version", "readme", "models"];
  for (const field of requiredFields) {
    if (!new RegExp(`[\\r\\n]\\s+${field}:`).test(definition)) throw new Error(`${file} is missing static ${field}`);
  }
  const id = /[\r\n]\s+id: "([^"]+)"/.exec(definition)?.[1];
  if (!id || !/^[a-z][a-zA-Z0-9]*$/.test(id) || id !== file.replace(/\.ts$/, "")) {
    throw new Error(`${file} has an invalid or mismatched id`);
  }
  if (/[\r\n]\s+modelsUrl: /.test(definition)) {
    const url = /[\r\n]\s+modelsUrl: "([^"]+)"/.exec(definition)?.[1];
    const parsed = url ? new URL(url) : undefined;
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.username || parsed.password || parsed.hash) {
      throw new Error(`${file} has an invalid modelsUrl`);
    }
  }
  const modelsStart = definition.indexOf("models: [");
  const modelsEnd = definition.indexOf("\n  ],", modelsStart);
  const literalEnd = definition.indexOf("]", modelsEnd);
  if (modelsStart < 0 || modelsEnd < 0) throw new Error(`${file} models must be a static literal`);
  const modelsLiteral = definition.slice(modelsStart, literalEnd + 1);
  if (modelsLiteral.includes("${") || modelsLiteral.includes("...")) throw new Error(`${file} models must be a static literal`);

  if ((await Bun.file(file).size) > 2097152) throw new Error(`${file} exceeds the 2 MiB Toonflow provider limit`);
}

const imageSource = await Bun.file("magpieImage.ts").text();
const tableStart = imageSource.indexOf("const EDIT_PROFILES");
const literalStart = imageSource.indexOf("{", tableStart);
const literalEnd = imageSource.indexOf("\n};", literalStart);
if (tableStart < 0 || literalStart < 0 || literalEnd < 0) {
  throw new Error("EDIT_PROFILES must be a top-level JSON-compatible literal");
}
JSON.parse(imageSource.slice(literalStart, literalEnd + 2));

console.log("Providers transpile, static metadata/model literals parse, and EDIT_PROFILES parses.");
