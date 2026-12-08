import { describe, expect, test } from "bun:test";
import { default as imageProvider } from "./magpieImage";

const EDIT_PROFILES = {
  "seedream-5.5": [["1K", "1:1"], ["2K", "1:1"]],
  "seedream-5.0": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "seedream-5.0-pro": [["1K", "1:1"], ["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "nano-banana-2": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"], ["1K", "1:1"], ["1K", "16:9"], ["1K", "9:16"], ["1K", "4:3"], ["1K", "3:4"]],
  "nano-banana-2-lite": [["1K", "1:1"], ["1K", "16:9"], ["1K", "9:16"], ["1K", "4:3"], ["1K", "3:4"]],
  "nano-banana-3": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "nano-banana-3-lite": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "gpt-image-2": [["1K", "1:1"], ["1K", "4:3"], ["1K", "3:4"], ["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
};

const EDIT_DEFAULT_PAIRS = {
  "seedream-5.5": { "1:1": ["1K", "1:1"] },
  "seedream-5.0": { "1:1": ["2K", "1:1"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"], "4:3": ["2K", "4:3"], "3:4": ["2K", "3:4"] },
  "seedream-5.0-pro": { "1:1": ["2K", "1:1"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"], "4:3": ["2K", "4:3"], "3:4": ["2K", "3:4"] },
  "nano-banana-2": { "1:1": ["2K", "1:1"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"], "4:3": ["2K", "4:3"], "3:4": ["2K", "3:4"] },
  "nano-banana-2-lite": { "1:1": ["1K", "1:1"], "16:9": ["1K", "16:9"], "9:16": ["1K", "9:16"], "4:3": ["1K", "4:3"], "3:4": ["1K", "3:4"] },
  "nano-banana-3": { "1:1": ["2K", "1:1"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"], "4:3": ["2K", "4:3"], "3:4": ["2K", "3:4"] },
  "nano-banana-3-lite": { "1:1": ["2K", "1:1"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"], "4:3": ["2K", "4:3"], "3:4": ["2K", "3:4"] },
  "gpt-image-2": { "1:1": ["1K", "1:1"], "4:3": ["1K", "4:3"], "3:4": ["1K", "3:4"], "16:9": ["2K", "16:9"], "9:16": ["2K", "9:16"] },
};

const UNPROFILED_MODELS = ["seedream-5.0-flash", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const TOONFLOW_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"];
const PROFILED_MODELS = Object.keys(EDIT_PROFILES);
const ALL_MODELS = [...PROFILED_MODELS, ...UNPROFILED_MODELS];
const RATIO_MAPPINGS = { "3:2": "4:3", "2:3": "3:4", "21:9": "16:9" };
const reference = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
const EDIT_QUALITY_MODELS = {
  "gpt-image-2": ["high", "low", "medium"],
  "gpt-image-2.6-flare": ["high", "low", "medium"],
  "gpt-image-2.6-sunburst": ["high", "low", "medium"],
};

type CapturedRequest = { fields: Record<string, string>; fieldNames: string[]; fileNames: string[]; body?: unknown };

function context(captured: CapturedRequest[]) {
  return {
    config: { apiUrl: "http://127.0.0.1:3425/v1", apiKey: "test-key" },
    tool: {
      async fetch(_url: string, init?: RequestInit) {
        const rawBody = init?.body;
        const body = new TextDecoder().decode(typeof rawBody === "string" ? new TextEncoder().encode(rawBody) : rawBody as Uint8Array);
        const boundary = /boundary=([^;]+)/.exec(String(init?.headers?.["Content-Type"]))?.[1] ?? "";
        const parts = body.split(`--${boundary}`).slice(1, -1);
        const fields: Record<string, string> = {};
        const fieldNames: string[] = [];
        const fileNames: string[] = [];
        for (const part of parts) {
          const match = /Content-Disposition: form-data; name="([^"]+)"(?:; filename="[^"]+")?\r\n(?:Content-Type: [^\r\n]+\r\n)?\r\n([\s\S]*)\r\n$/.exec(part);
          if (match && !match[1].startsWith("image")) {
            fields[match[1]] = match[2];
            fieldNames.push(match[1]);
          } else if (match) {
            fileNames.push(match[1]);
          }
        }
        const contentType = String(init?.headers?.["Content-Type"] ?? "");
        if (contentType.startsWith("application/json")) {
          captured.push({ fields, fieldNames, fileNames, body: JSON.parse(body) });
        } else {
          captured.push({ fields, fieldNames, fileNames });
        }
        return Response.json({ data: [{ b64_json: Buffer.from("test-image").toString("base64") }] });
      },
      errorMessage(value: unknown) {
        return String(value);
      },
    },
  };
}

async function edit(model: string, request: Record<string, unknown>) {
  const captured: CapturedRequest[] = [];
  await imageProvider.generateImage.call(context(captured), {
    model,
    prompt: "edit this image",
    images: [{ type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" }],
    ...request,
  });
  expect(captured).toHaveLength(1);
  return captured[0];
}

function expectedSize(model: string, requestedRatio: string): string {
  const supported = [...new Set(EDIT_PROFILES[model].map(([, ratio]) => ratio))];
  const mappedRatio = supported.length === 1 && supported[0] === "1:1" ? "1:1" : supported.includes(requestedRatio) ? requestedRatio : RATIO_MAPPINGS[requestedRatio];
  if (!mappedRatio) throw new Error(`No expected mapping for ${model} ${requestedRatio}`);
  const [tier, ratio] = EDIT_DEFAULT_PAIRS[model][mappedRatio];
  const longest = tier === "1K" ? 1024 : tier === "1.5K" ? 1536 : 2048;
  const [widthRatio, heightRatio] = ratio.split(":").map(Number);
  if (widthRatio > heightRatio) return `${longest}x${Math.round((longest * heightRatio) / widthRatio)}`;
  if (heightRatio > widthRatio) return `${Math.round((longest * widthRatio) / heightRatio)}x${longest}`;
  return `${longest}x${longest}`;
}

describe("Magpie image edit geometry", () => {
  test("ships the complete image model catalogue", () => {
    expect(imageProvider.models.map((model) => model.id)).toEqual([
      "seedream-5.5",
      "seedream-5.0",
      "seedream-5.0-pro",
      "seedream-5.0-flash",
      "nano-banana-2",
      "nano-banana-2-lite",
      "nano-banana-3",
      "nano-banana-3-lite",
      "gpt-image-2",
      "gpt-image-2.6-flare",
      "gpt-image-2.6-sunburst",
    ]);
  });

  test("maps every Toonflow ratio to a profile-bearing model pair", async () => {
    for (const model of PROFILED_MODELS) {
      for (const ratio of TOONFLOW_RATIOS) {
        const result = await edit(model, { ratio });
        expect(result.fields.size).toBe(expectedSize(model, ratio));
        expect(result.fieldNames.filter((name) => name === "size" || name === "editRatio")).toHaveLength(1);
      }
    }
  });

  test("generates images through the generations endpoint", async () => {
    const captured: CapturedRequest[] = [];
    await imageProvider.generateImage.call(context(captured), {
      model: "gateway/unknown-model",
      prompt: "make a picture",
      n: 2,
      size: "1K",
      ratio: "1:1",
    });
    expect(captured).toHaveLength(1);
    expect(captured[0].body).toMatchObject({ model: "gateway/unknown-model", prompt: "make a picture", n: 2, size: "1K", ratio: "1:1" });
  });

  test("uses documented mappings", async () => {
    expect((await edit("seedream-5.0", { ratio: "3:2" })).fields.size).toBe("2048x1536");
    expect((await edit("seedream-5.0", { ratio: "2:3" })).fields.size).toBe("1536x2048");
    expect((await edit("seedream-5.0", { ratio: "21:9" })).fields.size).toBe("2048x1152");
    expect((await edit("seedream-5.5", { ratio: "16:9" })).fields.size).toBe("1024x1024");
    expect((await edit("seedream-5.5", { ratio: "3:4" })).fields.size).toBe("1024x1024");
  });

  test("uses explicit accepted ratio-to-tier defaults", async () => {
    for (const [model, defaults] of Object.entries(EDIT_DEFAULT_PAIRS)) {
      for (const [ratio, [tier]] of Object.entries(defaults)) {
        const result = await edit(model, { ratio });
        expect(result.fields.size).toBe(expectedSize(model, ratio));
        expect(EDIT_PROFILES[model]).toContainEqual([tier, ratio]);
        expect(result.fields.model).toBe(`opendesign-plugin/${model}`);
      }
    }
    expect((await edit("seedream-5.0-pro", { ratio: "1:1" })).fields.size).toBe("2048x2048");
  });

  test("Nano Banana 3 is edit-only and Nano Banana 3 Lite does text and edit", async () => {
    const byId = Object.fromEntries(imageProvider.models.map((model) => [model.id, model]));
    expect(byId["nano-banana-3"].mode).toEqual(["singleImage", "multiReference"]);
    expect(byId["nano-banana-3-lite"].mode).toEqual(["text", "singleImage", "multiReference"]);

    const captured: CapturedRequest[] = [];
    await expect(imageProvider.generateImage.call(context(captured), { model: "nano-banana-3", prompt: "no reference", ratio: "1:1" })).rejects.toThrow("暂不支持纯文生图");
    await expect(imageProvider.generateImage.call(context(captured), { model: "opendesign-plugin/nano-banana-3", prompt: "no reference" })).rejects.toThrow("暂不支持纯文生图");
    expect(captured).toHaveLength(0);

    expect((await edit("nano-banana-3", { ratio: "16:9" })).fields.size).toBe("2048x1152");
    expect((await edit("nano-banana-3", { ratio: "3:2", size: "1K" })).fields.size).toBe("2048x1536");
    expect((await edit("nano-banana-3-lite", { ratio: "9:16" })).fields.size).toBe("1152x2048");
    expect((await edit("nano-banana-3-lite", { ratio: "21:9" })).fields.size).toBe("2048x1152");
    expect((await edit("nano-banana-3-lite", { images: [reference, reference, reference, reference, reference] })).fileNames).toHaveLength(5);
    await expect(edit("nano-banana-3-lite", { images: Array.from({ length: 6 }, () => reference) })).rejects.toThrow("最多支持 5 张参考图");
  });

  test("Nano Banana 3 Lite text-to-image sends pixel sizes because OpenDesign ignores ratio", async () => {
    const generate = async (request: Record<string, unknown>) => {
      const captured: CapturedRequest[] = [];
      await imageProvider.generateImage.call(context(captured), { model: "nano-banana-3-lite", prompt: "make a picture", ...request });
      expect(captured).toHaveLength(1);
      return captured[0].body as Record<string, unknown>;
    };
    expect(await generate({})).toEqual({ model: "opendesign-plugin/nano-banana-3-lite", prompt: "make a picture", n: 1 });
    expect((await generate({ ratio: "16:9" })).size).toBe("1024x576");
    expect((await generate({ ratio: "16:9", size: "2K" })).size).toBe("2048x1152");
    expect((await generate({ ratio: "9:16", size: "1K" })).size).toBe("576x1024");
    expect((await generate({ ratio: "3:4", size: "2K" })).size).toBe("1536x2048");
    expect((await generate({ ratio: "21:9", size: "2K" })).size).toBe("2048x878");
    expect((await generate({ size: "2K" })).size).toBe("2048x2048");
    expect((await generate({ size: "1024x768" })).size).toBe("1024x768");
    expect(await generate({ ratio: "16:9" })).not.toHaveProperty("ratio");
    expect(await generate({ ratio: "auto" })).not.toHaveProperty("size");
  });

  test("treats auto as no requested edit geometry", async () => {
    for (const model of ["seedream-5.0", "seedream-5.0-flash", "gpt-image-2.6-flare"]) {
      const result = await edit(model, { ratio: "AUTO", size: "2K", quality: "high" });
      expect(result.fields).not.toHaveProperty("size");
      if (model !== "gpt-image-2.6-flare") expect(result.fields).not.toHaveProperty("quality");
    }
    expect((await edit("seedream-5.0", { size: "2K" })).fields.size).toBe("2K");
  });

  test("normalizes known opendesign-plugin slash ids", async () => {
    const model = "opendesign-plugin/seedream-5.0";
    const ratioResult = await edit(model, { ratio: "16:9" });
    expect(ratioResult.fields.model).toBe(model);
    expect(ratioResult.fields.size).toBe("2048x1152");

    const gptModel = "opendesign-plugin/gpt-image-2";
    const qualityResult = await edit(gptModel, { ratio: "1:1", quality: "high" });
    expect(qualityResult.fields.model).toBe(gptModel);
    expect(qualityResult.fields.size).toBe("1024x1024");
    expect(qualityResult.fields.quality).toBe("high");
    expect((await edit(gptModel, { ratio: "1:1", images: [reference, reference] })).fileNames).toHaveLength(2);
    await expect(edit(gptModel, { ratio: "1:1", images: Array.from({ length: 6 }, () => reference) })).rejects.toThrow("最多支持 5 张参考图");

    await expect(edit("other-plugin/seedream-5.0", { ratio: "16:9", images: [reference, reference] })).rejects.toThrow("最多支持 1 张参考图");
  });

  test("sends exact seedream and gpt profile pairs", async () => {
    expect((await edit("seedream-5.0", { ratio: "16:9" })).fields.size).toBe("2048x1152");
    expect((await edit("seedream-5.0", { ratio: "4:3" })).fields.size).toBe("2048x1536");
    expect((await edit("gpt-image-2", { ratio: "16:9" })).fields.size).toBe("2048x1152");
    expect((await edit("gpt-image-2", { ratio: "4:3" })).fields.size).toBe("1024x768");
  });

  test("keeps GPT quality and omits unsupported edit quality", async () => {
    for (const model of ALL_MODELS) {
      const result = await edit(model, { ratio: "4:3", quality: "high" });
      const supportedQuality = EDIT_QUALITY_MODELS[model]?.includes("high") ?? false;
      expect(result.fields.quality).toBe(supportedQuality ? "high" : undefined);
      if (UNPROFILED_MODELS.includes(model)) {
        expect(result.fields).not.toHaveProperty("size");
      }
    }
    const gpt = await edit("gpt-image-2", { ratio: "4:3", quality: "high" });
    expect(gpt.fields).toMatchObject({ quality: "high", size: "1024x768" });
    const flare = await edit("gpt-image-2.6-flare", { quality: "high" });
    expect(flare.fields).toMatchObject({ quality: "high" });
    expect(flare.fields).not.toHaveProperty("size");
  });

  test("rejects invalid geometry", async () => {
    expect((await edit("seedream-5.0", { size: "1K" })).fields).not.toHaveProperty("size");
    expect((await edit("seedream-5.0", { size: "1K", ratio: "16:9" })).fields.size).toBe("2048x1152");
    expect((await edit("gpt-image-2", { size: "1K", ratio: "16:9" })).fields.size).toBe("2048x1152");
    for (const model of ALL_MODELS) {
      const invalid = await edit(model, { size: "4K" });
      const geometry = invalid.fieldNames.filter((name) => name === "size" || name === "editRatio");
      expect(geometry).toHaveLength(0);
    }
  });

  test("sends one geometry field or none and never both tier and ratio", async () => {
    for (const model of ALL_MODELS) {
      const combined = await edit(model, { ratio: "3:2", size: "2K", quality: "high" });
      const geometryNames = combined.fieldNames.filter((name) => name === "size" || name === "editRatio");
      expect(geometryNames).toHaveLength(UNPROFILED_MODELS.includes(model) ? 0 : 1);
      expect(combined.fields.quality).toBe(EDIT_QUALITY_MODELS[model]?.includes("high") ? "high" : undefined);
      if (UNPROFILED_MODELS.includes(model)) {
        expect(combined.fields).not.toHaveProperty("size");
        expect(combined.fields.quality).toBe(model === "seedream-5.0-flash" ? undefined : "high");
      }
    }
    const profiled = await edit("gpt-image-2", { ratio: "3:2", size: "2K", quality: "high" });
    expect(profiled.fields).toEqual({ model: "opendesign-plugin/gpt-image-2", prompt: "edit this image", n: "1", size: "2048x1536", quality: "high" });
  });

  test("uses single and multi-reference multipart shapes", async () => {
    const reference = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const single = await edit("seedream-5.0", { images: [reference], ratio: "16:9" });
    expect(single.fileNames).toEqual(["image"]);
    expect(single.fieldNames.filter((name) => name === "size")).toHaveLength(1);
    const multi = await edit("nano-banana-2", { images: [reference, reference] });
    expect(multi.fileNames).toEqual(["image[]", "image[]"]);
    expect(multi.fields.n).toBe("1");
    await expect(edit("gateway/unknown-model", { images: [reference, reference] })).rejects.toThrow("最多支持 1 张参考图");
  });

  test("rejects masks with and without references", async () => {
    const mask = { type: "binary", data: new Uint8Array([4, 5, 6]), mimeType: "image/png" };
    await expect(edit("gpt-image-2", { images: [reference], mask })).rejects.toThrow("不支持蒙版");
    const captured: CapturedRequest[] = [];
    await expect(imageProvider.generateImage.call(context(captured), { model: "gpt-image-2", prompt: "reference-free mask", mask })).rejects.toThrow("不支持蒙版");
    expect(captured).toHaveLength(0);
  });

  test("enforces per-model reference caps", async () => {
    await expect(edit("seedream-5.5", { images: [reference, reference] })).rejects.toThrow("最多支持 1 张参考图");
    await expect(edit("gpt-image-2", { images: Array.from({ length: 6 }, () => reference) })).rejects.toThrow("最多支持 5 张参考图");
  });

  test("unprofiled models omit geometry and use supported quality only", async () => {
    const flash = await edit("seedream-5.0-flash", { ratio: "16:9", size: "2K", quality: "high" });
    expect(flash.fields).not.toHaveProperty("size");
    expect(flash.fields).not.toHaveProperty("quality");
    for (const model of ["gpt-image-2.6-flare", "gpt-image-2.6-sunburst"]) {
      const result = await edit(model, { ratio: "16:9", size: "2K", quality: "high" });
      expect(result.fields).not.toHaveProperty("size");
      expect(result.fields.quality).toBe("high");
    }
  });
});
