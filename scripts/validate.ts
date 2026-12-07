const providerFiles = ["magpieImage.ts", "magpieVideo.ts"];
const transpiler = new Bun.Transpiler({ loader: "ts" });

for (const file of providerFiles) {
  const source = await Bun.file(file).text();
  transpiler.transformSync(source);
}

const imageSource = await Bun.file("magpieImage.ts").text();
const tableStart = imageSource.indexOf("const EDIT_PROFILES");
const literalStart = imageSource.indexOf("{", tableStart);
const literalEnd = imageSource.indexOf("\n};", literalStart);
if (tableStart < 0 || literalStart < 0 || literalEnd < 0) {
  throw new Error("EDIT_PROFILES must be a top-level JSON-compatible literal");
}
JSON.parse(imageSource.slice(literalStart, literalEnd + 2));

console.log("Provider files transpile and EDIT_PROFILES parses.");
