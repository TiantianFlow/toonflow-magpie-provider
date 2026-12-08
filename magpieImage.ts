// Magpie image provider for Toonflow (OpenDesign subscription image models).
// Text prompts go to POST {baseUrl}/images/generations. With reference images the request goes to
// POST {baseUrl}/images/edits as multipart (`image` for one reference, `image[]` for several), which
// needs a Magpie gateway whose OpenDesign plugin serves image edits (plugin 0.1.22 or later).

type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" };

type ImageRequest = {
  model: string;
  prompt: string;
  images?: MediaInput[];
  mask?: MediaInput;
  n?: number;
  ratio?: string;
  size?: string;
  quality?: string;
  outputFormat?: string;
  other?: Record<string, unknown>;
};

type Context = {
  config: { apiUrl?: string; apiKey?: string };
  signal?: AbortSignal;
  tool: {
    fetch: typeof globalThis.fetch;
    errorMessage(value: unknown): string;
  };
};

// Reference-image limits of the OpenDesign edit endpoint (plugin 0.1.22). No model accepts a mask.
const MAX_REFERENCES: Record<string, number> = {
  "gpt-image-2": 5,
  "gpt-image-2.6-flare": 16,
  "gpt-image-2.6-sunburst": 16,
  "nano-banana-2": 5,
  "nano-banana-2-lite": 5,
  "nano-banana-3": 5,
  "nano-banana-3-lite": 5,
  "seedream-5.5": 1,
  "seedream-5.0": 5,
  "seedream-5.0-pro": 5,
  "seedream-5.0-flash": 10,
};
const REFERENCE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_REFERENCE_BYTES = 50 * 1024 * 1024;

const EDIT_PROFILES: Record<string, [string, string][]> = {
  "seedream-5.5": [["1K", "1:1"], ["2K", "1:1"]],
  "seedream-5.0": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "seedream-5.0-pro": [["1K", "1:1"], ["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "nano-banana-2": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"], ["1K", "1:1"], ["1K", "16:9"], ["1K", "9:16"], ["1K", "4:3"], ["1K", "3:4"]],
  "nano-banana-2-lite": [["1K", "1:1"], ["1K", "16:9"], ["1K", "9:16"], ["1K", "4:3"], ["1K", "3:4"]],
  "nano-banana-3": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "nano-banana-3-lite": [["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]],
  "gpt-image-2": [["1K", "1:1"], ["1K", "4:3"], ["1K", "3:4"], ["2K", "1:1"], ["2K", "16:9"], ["2K", "9:16"], ["2K", "4:3"], ["2K", "3:4"]]
};

const EDIT_DEFAULT_PAIRS: Record<string, Record<string, [string, string]>> = {
  "seedream-5.5": { "1:1": ["1K", "1:1"] },
  "seedream-5.0": {
    "1:1": ["2K", "1:1"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
    "4:3": ["2K", "4:3"],
    "3:4": ["2K", "3:4"],
  },
  "seedream-5.0-pro": {
    "1:1": ["2K", "1:1"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
    "4:3": ["2K", "4:3"],
    "3:4": ["2K", "3:4"],
  },
  "nano-banana-2": {
    "1:1": ["2K", "1:1"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
    "4:3": ["2K", "4:3"],
    "3:4": ["2K", "3:4"],
  },
  "nano-banana-2-lite": {
    "1:1": ["1K", "1:1"],
    "16:9": ["1K", "16:9"],
    "9:16": ["1K", "9:16"],
    "4:3": ["1K", "4:3"],
    "3:4": ["1K", "3:4"],
  },
  "nano-banana-3": {
    "1:1": ["2K", "1:1"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
    "4:3": ["2K", "4:3"],
    "3:4": ["2K", "3:4"],
  },
  "nano-banana-3-lite": {
    "1:1": ["2K", "1:1"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
    "4:3": ["2K", "4:3"],
    "3:4": ["2K", "3:4"],
  },
  "gpt-image-2": {
    "1:1": ["1K", "1:1"],
    "4:3": ["1K", "4:3"],
    "3:4": ["1K", "3:4"],
    "16:9": ["2K", "16:9"],
    "9:16": ["2K", "9:16"],
  },
};

const EDIT_QUALITY_MODELS: Record<string, string[]> = {
  "gpt-image-2": ["high", "low", "medium"],
  "gpt-image-2.6-flare": ["high", "low", "medium"],
  "gpt-image-2.6-sunburst": ["high", "low", "medium"],
};

// OpenDesign rejects text-only requests for these models (HTTP 400 on every size/ratio tried), but edits work.
const EDIT_ONLY_MODELS = new Set(["nano-banana-3"]);

// These models ignore `ratio` on text-to-image but honour a pixel `size` (snapped to a multiple of 32), so a ratio
// plus tier is sent as pixel dimensions instead.
const PIXEL_TEXT_MODELS = new Set(["nano-banana-3-lite"]);

function normalizeBaseUrl(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  if (!value) throw new Error("请先填写 Magpie API Base URL");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Magpie API Base URL 格式无效");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Magpie API Base URL 仅支持 HTTP 或 HTTPS");
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new Error("Magpie API Base URL 不能包含凭据或片段");
  }
  return value;
}

function normalizeApiKey(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim().replace(/^Bearer\s+/i, "").trim() : "";
  if (!value) throw new Error("请先填写 Magpie API Key");
  return value;
}

function gatewayModel(model: string): string {
  return model.includes("/") ? model : `opendesign-plugin/${model}`;
}

function capabilityModel(model: string): string {
  return model.startsWith("opendesign-plugin/") ? model.slice("opendesign-plugin/".length) : model;
}

function toDataUrl(input: MediaInput): string {
  const mime = (input.mimeType || "image/png").split(";")[0].trim().toLowerCase();
  if (input.type === "url") return input.url;
  if (input.type === "base64") {
    return input.data.startsWith("data:") ? input.data : `data:${mime};base64,${input.data}`;
  }
  return `data:${mime};base64,${Buffer.from(input.data).toString("base64")}`;
}

function normalizeMime(raw: string | undefined): string {
  const mime = (raw || "").split(";")[0].trim().toLowerCase();
  return mime === "image/jpg" ? "image/jpeg" : mime;
}

function extensionOf(mime: string): string {
  return mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
}

function base64Payload(input: { data: string }): { mime: string; b64: string } {
  const match = /^data:([^;,]+)?;base64,([\s\S]*)$/i.exec(input.data);
  return match ? { mime: match[1] ?? "", b64: match[2] } : { mime: "", b64: input.data };
}

// Turns a Toonflow reference (url, base64 or binary) into a file part for the multipart edit request.
type ReferenceFile = { name: string; mime: string; bytes: Uint8Array };

async function referenceFile(ctx: Context, input: MediaInput, index: number): Promise<ReferenceFile> {
  let bytes: Uint8Array;
  let mime = normalizeMime(input.mimeType);
  if (input.type === "binary") {
    bytes = input.data;
  } else if (input.type === "base64") {
    const parsed = base64Payload(input);
    bytes = Buffer.from(parsed.b64, "base64");
    mime = mime || normalizeMime(parsed.mime);
  } else {
    if (!/^https?:\/\//i.test(input.url)) throw new Error("参考图需要 HTTP/HTTPS 地址、base64 或二进制数据");
    const res = await ctx.tool.fetch(input.url, { signal: ctx.signal });
    if (!res.ok) throw new Error(`下载参考图失败（HTTP ${res.status}）`);
    bytes = new Uint8Array(await res.arrayBuffer());
    mime = normalizeMime(res.headers.get("content-type") || "") || mime;
  }
  if (!bytes.byteLength) throw new Error("参考图内容为空");
  if (bytes.byteLength > MAX_REFERENCE_BYTES) throw new Error("参考图超过 50 MiB 上限");
  // Sniff the real type when the declared one is missing or not an accepted image type.
  if (!REFERENCE_MIMES.has(mime)) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50) mime = "image/png";
    else if (bytes[0] === 0xff && bytes[1] === 0xd8) mime = "image/jpeg";
    else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) mime = "image/webp";
  }
  if (!REFERENCE_MIMES.has(mime)) throw new Error("参考图仅支持 PNG、JPEG、WebP");
  return { name: `reference${index + 1}.${extensionOf(mime)}`, mime, bytes };
}

// Builds the multipart body by hand: the provider sandbox does not expose FormData, Blob or File.
function multipartBody(fields: [string, string][], files: [string, ReferenceFile][]): { body: Uint8Array; contentType: string } {
  const boundary = `----toonflow${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
  const chunks: Uint8Array[] = [];
  const text = (value: string) => chunks.push(Buffer.from(value, "utf8"));
  for (const [name, value] of fields) {
    text(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  }
  for (const [name, file] of files) {
    text(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${file.name}"\r\nContent-Type: ${file.mime}\r\n\r\n`);
    chunks.push(file.bytes);
    text("\r\n");
  }
  text(`--${boundary}--\r\n`);
  return { body: new Uint8Array(Buffer.concat(chunks)), contentType: `multipart/form-data; boundary=${boundary}` };
}

function editAspect(value: string): number | undefined {
  const match = /^(\d+):(\d+)$/.exec(value);
  if (!match) return undefined;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : undefined;
}

function editSize(request: ImageRequest): string | undefined {
  const lookupModel = capabilityModel(request.model);
  const profiles = EDIT_PROFILES[lookupModel];
  if (!profiles) return undefined;
  const requestedRatio = request.ratio?.trim();
  const requestedSize = request.size?.trim();
  if (requestedRatio?.toLowerCase() === "auto") return undefined;
  if (requestedRatio) {
    const supported = [...new Set(profiles.map(([, ratio]) => ratio))];
    if (supported.includes(requestedRatio)) {
      const defaultPair = EDIT_DEFAULT_PAIRS[lookupModel]?.[requestedRatio];
      if (!defaultPair) return undefined;
      const requestedPair = profiles.find(([tier, ratio]) => ratio === requestedRatio && tier === requestedSize);
      return editDimensions(requestedPair ?? defaultPair);
    }

    const requestedAspect = editAspect(requestedRatio);
    if (requestedAspect === undefined) return undefined;
    const mappedRatio = (() => {
      const sameOrientation = supported.filter((ratio) => {
        const aspect = editAspect(ratio);
        return aspect !== undefined && (aspect < 1) === (requestedAspect < 1);
      });
      const candidates = sameOrientation.length ? sameOrientation : supported;
      let best = candidates[0];
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const candidate of candidates) {
        const aspect = editAspect(candidate)!;
        const distance = Math.abs(Math.log(requestedAspect) - Math.log(aspect));
        if (distance < bestDistance) {
          best = candidate;
          bestDistance = distance;
        }
      }
      return best;
    })();
    const defaultPair = EDIT_DEFAULT_PAIRS[lookupModel]?.[mappedRatio];
    if (!defaultPair) return undefined;
    const requestedPair = profiles.find(([tier, ratio]) => ratio === mappedRatio && tier === requestedSize);
    return editDimensions(requestedPair ?? defaultPair);
  }

  if (requestedSize && profiles.some(([tier]) => tier === requestedSize)) return requestedSize;
  return undefined;
}

function editDimensions([tier, ratio]: [string, string]): string {
  const longest = tier === "1K" ? 1024 : tier === "1.5K" ? 1536 : tier === "2K" ? 2048 : 4096;
  const match = /^(\d+):(\d+)$/.exec(ratio);
  if (!match) return tier;
  const widthRatio = Number(match[1]);
  const heightRatio = Number(match[2]);
  if (widthRatio > heightRatio) return `${longest}x${Math.round((longest * heightRatio) / widthRatio)}`;
  if (heightRatio > widthRatio) return `${Math.round((longest * widthRatio) / heightRatio)}x${longest}`;
  return `${longest}x${longest}`;
}

function editQuality(request: ImageRequest): string | undefined {
  const quality = request.quality?.trim();
  return quality && EDIT_QUALITY_MODELS[capabilityModel(request.model)]?.includes(quality) ? quality : undefined;
}

function textPixelSize(request: ImageRequest): string | undefined {
  const size = request.size?.trim();
  const ratio = request.ratio?.trim();
  if (size && /^\d+x\d+$/i.test(size)) return size.toLowerCase();
  const tier = size && /^(1K|2K)$/i.test(size) ? size.toUpperCase() : "1K";
  if (ratio && ratio.toLowerCase() !== "auto" && editAspect(ratio) !== undefined) return editDimensions([tier, ratio]);
  return size ? editDimensions([tier, "1:1"]) : undefined;
}

async function readErrorBody(response: Response, errorMessage: (v: unknown) => string): Promise<string> {
  const text = await response.text().catch(() => "");
  const extracted = errorMessage(text);
  return extracted || `HTTP ${response.status}`;
}

// Reads a generations/edits answer: b64_json or a url (downloaded), the same for both routes.
async function readAssets(ctx: Context, res: Response): Promise<MediaAsset[]> {
  const payload = (await res.json()) as { data?: { url?: unknown; b64_json?: unknown }[] };
  const items = Array.isArray(payload?.data) ? payload.data : [];
  if (!items.length) throw new Error("Magpie 图片接口未返回结果");
  const assets: MediaAsset[] = [];
  for (const item of items) {
    ctx.signal?.throwIfAborted();
    const b64 = typeof item?.b64_json === "string" ? item.b64_json.trim() : "";
    if (b64) {
      assets.push({ mediaType: "image", type: "binary", data: Buffer.from(b64, "base64"), mimeType: "image/png" });
      continue;
    }
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    if (!url) continue;
    const file = await ctx.tool.fetch(url, { signal: ctx.signal });
    if (!file.ok) throw new Error(`下载生成图片失败（HTTP ${file.status}）`);
    const rawMime = file.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() || "";
    const mimeType = rawMime.startsWith("image/") ? rawMime : "image/png";
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.byteLength) throw new Error("下载的图片内容为空");
    assets.push({ mediaType: "image", type: "binary", data: bytes, mimeType });
  }
  return assets;
}

export default {
  id: "magpieImage",
  label: "magpie-image",
  version: "1.3.0",
  readme:
    "通过 Magpie OpenAI 兼容图片接口调用 OpenDesign 图片模型：文生图走 POST /v1/images/generations，带参考图时走 POST /v1/images/edits（multipart）。不支持蒙版。",
  rules: [
    {
      type: "input",
      field: "apiUrl",
      title: "Magpie API Base URL",
      value: "http://127.0.0.1:3425/v1",
      props: { placeholder: "http://127.0.0.1:3425/v1", autocomplete: "off" },
      validate: [{ required: true, message: "请填写 Magpie API Base URL" }],
    },
    {
      type: "input",
      field: "apiKey",
      title: "API Key",
      value: "",
      props: { type: "password", showPassword: true, autocomplete: "off" },
      validate: [{ required: true, message: "请填写 Magpie API Key" }],
    },
  ],
  models: [
    {
      id: "seedream-5.5",
      label: "Seedream 5.5",
      type: "image",
      mode: ["text", "singleImage"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1"],
    },
    {
      id: "seedream-5.0",
      label: "Seedream 5.0",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "seedream-5.0-pro",
      label: "Seedream 5.0 Pro",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "seedream-5.0-flash",
      label: "Seedream 5.0 Flash",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "1.5K", "2K"],
      imageRatios: [],
    },
    {
      id: "nano-banana-2",
      label: "Nano Banana 2",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "nano-banana-2-lite",
      label: "Nano Banana 2 Lite",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "nano-banana-3",
      label: "Nano Banana 3",
      type: "image",
      mode: ["singleImage", "multiReference"],
      imageSizes: ["2K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "nano-banana-3-lite",
      label: "Nano Banana 3 Lite",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "gpt-image-2",
      label: "GPT Image 2.0",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
    },
    {
      id: "gpt-image-2.6-flare",
      label: "GPT Image 2.6 Flare",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K"],
      imageRatios: [],
    },
    {
      id: "gpt-image-2.6-sunburst",
      label: "GPT Image 2.6 Sunburst",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K"],
      imageRatios: [],
    },
  ],

  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const baseUrl = normalizeBaseUrl(this.config.apiUrl);
    const apiKey = normalizeApiKey(this.config.apiKey);

    const gateway = gatewayModel(request.model);

    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请输入图片生成提示词");

    const n = Number.isInteger(request.n) && request.n && request.n > 0 ? Math.min(request.n, 4) : 1;
    const references = request.images ?? [];

    if (references.length || request.mask) {
      // Reference images: an edit. OpenDesign edits take a prompt plus references and no mask.
      if (request.mask) throw new Error("OpenDesign 图片编辑不支持蒙版，请去掉蒙版后重试。");
      const cap = MAX_REFERENCES[capabilityModel(request.model)] ?? 1;
      if (references.length > cap) throw new Error(`${request.model} 最多支持 ${cap} 张参考图，当前 ${references.length} 张`);
      const files: ReferenceFile[] = [];
      for (let i = 0; i < references.length; i++) files.push(await referenceFile(this, references[i], i));
      const size = editSize(request);
      const assets: MediaAsset[] = [];
      // An edit returns one image per request, so n > 1 means n requests.
      for (let k = 0; k < n; k++) {
        this.signal?.throwIfAborted();
        const fields: [string, string][] = [["model", gateway], ["prompt", prompt], ["n", "1"]];
        if (size) fields.push(["size", size]);
        const quality = editQuality(request);
        if (quality) fields.push(["quality", quality]);
        const form = multipartBody(fields, files.map((file): [string, ReferenceFile] => [files.length > 1 ? "image[]" : "image", file]));
        const res = await this.tool.fetch(`${baseUrl}/images/edits`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": form.contentType, Accept: "application/json" },
          body: form.body,
          signal: this.signal,
        });
        if (!res.ok) {
          const detail = await readErrorBody(res, this.tool.errorMessage);
          throw new Error(`图片编辑失败（HTTP ${res.status}）：${detail}`);
        }
        assets.push(...(await readAssets(this, res)));
      }
      if (!assets.length) throw new Error("Magpie 图片结果中没有可用的图片地址");
      return assets;
    }

    const capability = capabilityModel(request.model);
    if (EDIT_ONLY_MODELS.has(capability)) {
      throw new Error(`${request.model} 暂不支持纯文生图（OpenDesign 对该模型的文生图请求返回 400），请添加参考图做图片编辑，或改用 nano-banana-3-lite。`);
    }
    const body: Record<string, unknown> = { model: gateway, prompt, n };
    if (PIXEL_TEXT_MODELS.has(capability)) {
      const pixels = textPixelSize(request);
      if (pixels) body.size = pixels;
    } else {
      if (request.size) body.size = request.size;
      if (request.ratio) body.ratio = request.ratio;
    }
    if (request.quality) body.quality = request.quality;
    if (Object.keys(request.other ?? {}).length > 0) Object.assign(body, request.other);

    const res = await this.tool.fetch(`${baseUrl}/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: this.signal,
    });
    if (!res.ok) {
      const detail = await readErrorBody(res, this.tool.errorMessage);
      throw new Error(`图片生成失败（HTTP ${res.status}）：${detail}`);
    }
    const assets = await readAssets(this, res);
    if (!assets.length) throw new Error("Magpie 图片结果中没有可用的图片地址");
    return assets;
  },
};
