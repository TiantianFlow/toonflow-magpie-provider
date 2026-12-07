import { describe, expect, test } from "bun:test";
import provider from "./magpieImage";

const EDIT_RATIOS = {
  "seedream-5.5": ["1:1"],
  "seedream-5.0": ["1:1", "16:9", "9:16", "4:3", "3:4"],
  "seedream-5.0-pro": ["1:1", "16:9", "9:16", "4:3", "3:4"],
  "nano-banana-2": ["1:1", "16:9", "9:16", "4:3", "3:4"],
  "nano-banana-2-lite": ["1:1", "16:9", "9:16", "4:3", "3:4"],
  "gpt-image-2": ["1:1", "16:9", "9:16", "4:3", "3:4"],
};

const UNPROFILED_MODELS = ["seedream-5.0-flash", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"];
const TOONFLOW_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9"];
const ALL_MODELS = [...Object.keys(EDIT_RATIOS), ...UNPROFILED_MODELS];

type CapturedRequest = { fields: Record<string, string>; fieldNames: string[] };

function context(captured: CapturedRequest[]) {
  return {
    config: { apiUrl: "http://127.0.0.1:3425/v1", apiKey: "test-key" },
    tool: {
      async fetch(_url: string, init?: RequestInit) {
        const body = new TextDecoder().decode(init?.body as Uint8Array);
        const boundary = /boundary=([^;]+)/.exec(String(init?.headers?.["Content-Type"]))?.[1] ?? "";
        const parts = body.split(`--${boundary}`).slice(1, -1);
        const fields: Record<string, string> = {};
        const fieldNames: string[] = [];
        for (const part of parts) {
          const match = /Content-Disposition: form-data; name="([^"]+)"\r\n\r\n([\s\S]*)\r\n$/.exec(part);
          if (match && !match[1].startsWith("image")) {
            fields[match[1]] = match[2];
            fieldNames.push(match[1]);
          }
        }
        captured.push({ fields, fieldNames });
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
  await provider.generateImage.call(context(captured), {
    model,
    prompt: "edit this image",
    images: [{ type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" }],
    ...request,
  });
  expect(captured).toHaveLength(1);
  return captured[0];
}

describe("Magpie image edit geometry", () => {
  test("maps every Toonflow ratio to a supported edit ratio", async () => {
    for (const model of Object.keys(EDIT_RATIOS)) {
      for (const ratio of TOONFLOW_RATIOS) {
        const result = await edit(model, { ratio });
        expect(EDIT_RATIOS[model]).toContain(result.fields.size);
        expect(result.fields).not.toHaveProperty("quality");
        expect(result.fieldNames.filter((name) => name === "size" || name === "editRatio")).toHaveLength(1);
      }
    }
  });

  test("uses documented mappings", async () => {
    expect((await edit("seedream-5.0", { ratio: "3:2" })).fields.size).toBe("4:3");
    expect((await edit("seedream-5.0", { ratio: "2:3" })).fields.size).toBe("3:4");
    expect((await edit("seedream-5.0", { ratio: "21:9" })).fields.size).toBe("16:9");
    expect((await edit("seedream-5.5", { ratio: "16:9" })).fields.size).toBe("1:1");
    expect((await edit("seedream-5.5", { ratio: "3:4" })).fields.size).toBe("1:1");
  });

  test("sends one geometry field or none and never both tier and ratio", async () => {
    for (const model of ALL_MODELS) {
      const combined = await edit(model, { ratio: "3:2", size: "2K", quality: "high" });
      const geometryNames = combined.fieldNames.filter((name) => name === "size" || name === "editRatio");
      expect(geometryNames).toHaveLength(UNPROFILED_MODELS.includes(model) ? 0 : 1);
      if (UNPROFILED_MODELS.includes(model)) {
        expect(combined.fields).not.toHaveProperty("size");
        expect(combined.fields).not.toHaveProperty("quality");
      }
    }
    const profiled = await edit("gpt-image-2", { ratio: "3:2", size: "2K", quality: "high" });
    expect(profiled.fields).toEqual({ model: "opendesign-plugin/gpt-image-2", prompt: "edit this image", n: "1", size: "4:3", quality: "high" });
  });
});
