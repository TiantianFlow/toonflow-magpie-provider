type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type MediaAsset = MediaInput & { mediaType: "image" | "video" | "audio" };

type VideoRequest = {
  model: string;
  prompt: string;
  mode?: string | string[];
  images?: MediaInput[];
  videos?: MediaInput[];
  audios?: MediaInput[];
  firstFrame?: MediaInput;
  lastFrame?: MediaInput;
  duration?: number;
  ratio?: string;
  resolution?: string;
  generateAudio?: boolean;
  other?: Record<string, unknown>;
};

type ProviderTaskData = { [key: string]: unknown };

type Context = {
  config: { apiUrl?: string; apiKey?: string };
  signal?: AbortSignal;
  saveTaskData?: (data: ProviderTaskData) => Promise<void>;
  tool: {
    fetch: typeof globalThis.fetch;
    errorMessage(value: unknown): string;
  };
};

type VideoSpec = {
  kind: "plain" | "h3" | "reference";
  destination: string;
  min: number;
  max: number;
  resolutions: string[];
  ratios: string[];
  images: number;
  videos: number;
  lastFrame: boolean;
};

const SEEDANCE_26_MODEL = "doubao-seedance-2-6-261215";
const SEEDANCE_26_REFERENCE_MODE = "videoReference:10";
const MAX_REFERENCE_VIDEO_BYTES = 8_000_000;
const MAX_REFERENCE_VIDEO_TOTAL_BYTES = 16_000_000;

const VIDEO_MODELS: Record<string, VideoSpec> = {
  "minimax-h3": {
    kind: "h3",
    destination: "cephalon/minimax-h3",
    min: 4,
    max: 15,
    resolutions: ["768P", "2K"],
    ratios: ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    images: 9,
    videos: 3,
    lastFrame: true,
  },
  "seedance-2.0-ref": {
    kind: "reference",
    destination: "cephalon/seedance-2.0",
    min: 4,
    max: 15,
    resolutions: ["720P", "1080P", "4K"],
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    images: 9,
    lastFrame: false,
  },
  "seedance-2.5-ref": {
    kind: "reference",
    destination: "cephalon/seedance-2.5",
    min: 4,
    max: 30,
    resolutions: ["720P", "1080P"],
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    images: 9,
    lastFrame: false,
  },
  "doubao-seedance-2-6-261215": {
    kind: "plain",
    destination: "opendesign-plugin/doubao-seedance-2-6-261215",
    min: 4,
    max: 30,
    resolutions: ["720p", "1080p", "4K"],
    ratios: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 1,
    lastFrame: false,
  },
  "doubao-seedance-2-5-260628": {
    kind: "plain",
    destination: "opendesign-plugin/doubao-seedance-2-5-260628",
    min: 4,
    max: 30,
    resolutions: ["480p", "720p", "1080p"],
    ratios: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 1,
    lastFrame: false,
  },
  "doubao-seedance-2-5-flash-261115": {
    kind: "plain",
    destination: "opendesign-plugin/doubao-seedance-2-5-flash-261115",
    min: 4,
    max: 30,
    resolutions: ["480p", "720p"],
    ratios: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 1,
    lastFrame: false,
  },
  "doubao-seedance-2-0-260128": {
    kind: "plain",
    destination: "opendesign-plugin/doubao-seedance-2-0-260128",
    min: 4,
    max: 30,
    resolutions: ["480p", "720p", "1080p", "4k"],
    ratios: ["16:9", "9:16", "1:1"],
    images: 1,
    lastFrame: false,
  },
  "wan-2.7": {
    kind: "plain",
    destination: "opendesign-plugin/wan-2.7",
    min: 2,
    max: 15,
    resolutions: ["720p", "1080p"],
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"],
    images: 1,
    lastFrame: false,
  },
  "magi-2": {
    kind: "plain",
    destination: "opendesign-plugin/magi-2",
    min: 4,
    max: 5,
    resolutions: ["1080p"],
    ratios: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 5,
    lastFrame: true,
  },
};

const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_MS = 15 * 60 * 1000;
// A paid task keeps running when a single status poll hits a gateway blip, so a few consecutive transient poll failures are retried.
const MAX_TRANSIENT_POLL_FAILURES = 5;
const TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);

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

function toDataUrl(input: MediaInput, fallbackMime = "image/png"): string {
  if (input.type === "url") throw new Error("视频参考素材不支持直接传入 URL，请使用 base64 或二进制素材");
  const mime = (input.mimeType || fallbackMime).split(";")[0].trim().toLowerCase();
  if (input.type === "base64") {
    return input.data.startsWith("data:") ? input.data : `data:${mime};base64,${input.data}`;
  }
  return `data:${mime};base64,${Buffer.from(input.data).toString("base64")}`;
}

function toReferenceVideoDataUrl(input: MediaInput): { dataUrl: string; byteLength: number } {
  if (input.type === "url") {
    throw new Error("Seedance 2.6 参考视频不支持 URL，请使用 base64 或二进制素材");
  }
  const declaredMime = input.mimeType?.split(";")[0]?.trim().toLowerCase() || "video/mp4";
  if (input.type === "binary") {
    const bytes = Buffer.from(input.data);
    if (!bytes.byteLength) throw new Error("Seedance 2.6 参考视频不能为空");
    return { dataUrl: `data:${declaredMime};base64,${bytes.toString("base64")}`, byteLength: bytes.byteLength };
  }

  const match = input.data.startsWith("data:")
    ? /^data:([^;,]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(input.data)
    : /^([A-Za-z0-9+/]*={0,2})$/.exec(input.data);
  if (!match) throw new Error("Seedance 2.6 参考视频必须是有效的 base64 数据");
  const mime = input.data.startsWith("data:") ? match[1].trim().toLowerCase() : declaredMime;
  const payload = input.data.startsWith("data:") ? match[2] : match[1];
  const bytes = Buffer.from(payload, "base64");
  if (!bytes.byteLength) throw new Error("Seedance 2.6 参考视频不能为空");
  return {
    dataUrl: input.data.startsWith("data:") ? input.data : `data:${mime};base64,${payload}`,
    byteLength: bytes.byteLength,
  };
}

function toVideoDataUrl(input: MediaInput): string {
  const declared = input.mimeType?.split(";")[0]?.trim().toLowerCase();
  if (input.type === "base64" && input.data.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,(?:[A-Za-z0-9+/]+={0,2})?$/.exec(input.data);
    if (!match) throw new Error("MiniMax H3 参考视频必须是 base64 的 MP4 或 MOV 数据");
    const actual = match[1]?.trim().toLowerCase();
    if (!actual || (actual !== "video/mp4" && actual !== "video/quicktime")) {
      throw new Error("MiniMax H3 参考视频必须是 MP4 或 MOV");
    }
    if (declared && declared !== actual) {
      throw new Error("MiniMax H3 参考视频的 MIME 类型与声明的类型不一致");
    }
    return input.data;
  }
  if (declared !== "video/mp4" && declared !== "video/quicktime") {
    throw new Error("MiniMax H3 参考视频必须是 MP4 或 MOV");
  }
  return toDataUrl(input, declared);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("请求已取消"));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("请求已取消"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function validateDuration(spec: VideoSpec, duration: unknown): number {
  const seconds = duration === undefined ? Math.min(5, spec.max) : duration;
  if (!Number.isInteger(seconds) || seconds < spec.min || seconds > spec.max) {
    throw new Error(`视频时长须为 ${spec.min} 到 ${spec.max} 秒整数`);
  }
  return seconds;
}

function validateResolution(spec: VideoSpec, resolution: unknown): string {
  const value = resolution === undefined ? spec.resolutions[0] : resolution;
  if (typeof value !== "string" || !spec.resolutions.includes(value)) {
    throw new Error(`视频分辨率须为 ${spec.resolutions.join("、")}`);
  }
  return value;
}

function validateRatio(spec: VideoSpec, ratio: unknown, allowed?: string[]): string | undefined {
  if (ratio === undefined) return undefined;
  const values = allowed ?? spec.ratios;
  if (typeof ratio !== "string" || !values.includes(ratio)) {
    throw new Error(`视频不支持的画面比例：${String(ratio)}`);
  }
  return ratio;
}

function isReferenceMode(mode: unknown, spec: VideoSpec): boolean {
  if (!Array.isArray(mode) || mode[0] !== `imageReference:${spec.images}`) return false;
  if (mode.length === 1) return true;
  return spec.kind === "h3" && mode.length === 2 && mode[1] === `videoReference:${spec.videos}`;
}

async function readErrorBody(response: Response, errorMessage: (v: unknown) => string): Promise<string> {
  const text = await response.text().catch(() => "");
  const extracted = errorMessage(text);
  return extracted || `HTTP ${response.status}`;
}

async function pollAndDownload(ctx: Context, baseUrl: string, apiKey: string, videoId: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + MAX_WAIT_MS;
  const authHeader = { Authorization: `Bearer ${apiKey}` };
  const encodedId = encodeURIComponent(videoId);
  let transientFailures = 0;

  while (true) {
    ctx.signal?.throwIfAborted();
    if (Date.now() > deadline) throw new Error("视频生成轮询超时，请稍后查看任务状态");

    let statusRes: Response;
    try {
      statusRes = await ctx.tool.fetch(`${baseUrl}/videos/${encodedId}`, {
        method: "GET",
        headers: { Accept: "application/json", ...authHeader },
      });
    } catch (error) {
      ctx.signal?.throwIfAborted();
      if (++transientFailures > MAX_TRANSIENT_POLL_FAILURES) throw error;
      await sleep(POLL_INTERVAL_MS * transientFailures, ctx.signal);
      continue;
    }
    if (!statusRes.ok) {
      const detail = await readErrorBody(statusRes, ctx.tool.errorMessage);
      if (statusRes.status === 404 || statusRes.status === 410) {
        throw Object.assign(new Error(`视频任务不存在或已过期：${detail}`), { code: "MEDIA_TASK_FAILED" });
      }
      if (TRANSIENT_STATUSES.has(statusRes.status) && ++transientFailures <= MAX_TRANSIENT_POLL_FAILURES) {
        await sleep(POLL_INTERVAL_MS * transientFailures, ctx.signal);
        continue;
      }
      throw new Error(`查询视频任务状态失败（HTTP ${statusRes.status}）：${detail}`);
    }
    transientFailures = 0;

    const job = (await statusRes.json()) as {
      status?: unknown;
      error?: { message?: unknown; code?: unknown } | string;
    };
    const status = typeof job?.status === "string" ? job.status.toLowerCase() : "";
    if (status === "completed") break;
    if (status === "failed" || status === "cancelled" || status === "canceled" || status === "expired") {
      const reason = ctx.tool.errorMessage(job?.error ?? job) || `视频生成失败（${status}）`;
      throw Object.assign(new Error(reason), { code: "MEDIA_TASK_FAILED" });
    }
    await sleep(POLL_INTERVAL_MS, ctx.signal);
  }

  ctx.signal?.throwIfAborted();
  const contentRes = await ctx.tool.fetch(`${baseUrl}/videos/${encodedId}/content`, {
    method: "GET",
    headers: { Accept: "video/mp4", ...authHeader },
  });
  if (!contentRes.ok) {
    const detail = await readErrorBody(contentRes, ctx.tool.errorMessage);
    throw new Error(`下载视频内容失败（HTTP ${contentRes.status}）：${detail}`);
  }
  const mimeType = contentRes.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() || "video/mp4";
  const bytes = new Uint8Array(await contentRes.arrayBuffer());
  if (!bytes.byteLength) throw new Error("下载的视频内容为空");
  ctx.signal?.throwIfAborted();
  return [{ mediaType: "video", type: "binary", data: bytes, mimeType }];
}

export default {
  id: "magpieVideo",
  label: "magpie-video",
  version: "1.4.3",
  readme: "通过 Magpie OpenAI 兼容视频接口生成固定路由的视频。支持提交、轮询、下载和任务恢复。",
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
      id: "minimax-h3",
      label: "MiniMax H3",
      type: "video",
      mode: ["text", "singleImage", "startEndRequired", ["imageReference:9"], ["imageReference:9", "videoReference:3"]],
      durationResolutionMap: [{ duration: [4, 15], resolution: ["768P", "2K"], ratio: ["adaptive", "21:9", "16:9", "4:3", "1:1", "3:4", "9:16"] }],
    },
    {
      id: "seedance-2.0-ref",
      label: "Seedance 2.0 (Reference)",
      type: "video",
      mode: [["imageReference:9"]],
      durationResolutionMap: [{ duration: [4, 15], resolution: ["720P", "1080P", "4K"], ratio: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] }],
    },
    {
      id: "seedance-2.5-ref",
      label: "Seedance 2.5 (Reference)",
      type: "video",
      mode: [["imageReference:9"]],
      durationResolutionMap: [{ duration: [4, 30], resolution: ["720P", "1080P"], ratio: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] }],
    },
    {
      id: "doubao-seedance-2-6-261215",
      label: "Seedance 2.6",
      type: "video",
      mode: ["text", "singleImage", ["videoReference:10"]],
      durationResolutionMap: [{ duration: [4, 30], resolution: ["720p", "1080p", "4K"], ratio: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] }],
    },
    {
      id: "doubao-seedance-2-5-260628",
      label: "Seedance 2.5",
      type: "video",
      mode: ["text", "singleImage"],
      durationResolutionMap: [{ duration: [4, 30], resolution: ["480p", "720p", "1080p"], ratio: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] }],
    },
    {
      id: "doubao-seedance-2-5-flash-261115",
      label: "Seedance 2.5 Flash",
      type: "video",
      mode: ["text", "singleImage"],
      durationResolutionMap: [{ duration: [4, 30], resolution: ["480p", "720p"], ratio: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] }],
    },
    {
      id: "doubao-seedance-2-0-260128",
      label: "Seedance 2.0",
      type: "video",
      mode: ["text", "singleImage"],
      durationResolutionMap: [{ duration: [4, 30], resolution: ["480p", "720p", "1080p", "4k"], ratio: ["16:9", "9:16", "1:1"] }],
    },
    {
      id: "wan-2.7",
      label: "Wan 2.7",
      type: "video",
      mode: ["text", "singleImage"],
      durationResolutionMap: [{ duration: [2, 15], resolution: ["720p", "1080p"], ratio: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"] }],
    },
    {
      id: "magi-2",
      label: "MAGI-2",
      type: "video",
      mode: ["text", "singleImage", "startEndRequired", ["imageReference:5"]],
      audio: true,
      durationResolutionMap: [{ duration: [4, 5], resolution: ["1080p"], ratio: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] }],
    },
  ],

  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const baseUrl = normalizeBaseUrl(this.config.apiUrl);
    const apiKey = normalizeApiKey(this.config.apiKey);
    const spec = Object.hasOwn(VIDEO_MODELS, request.model) ? VIDEO_MODELS[request.model] : undefined;
    if (!spec) throw new Error(`不支持的视频模型：${request.model}`);
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请输入视频生成提示词");
    if (request.audios?.length) throw new Error("视频生成不支持参考音频");
    const isSeedance26 = request.model === SEEDANCE_26_MODEL;
    const hasReferenceVideos = Boolean(request.videos?.length);
    if (hasReferenceVideos && spec.kind !== "h3" && !isSeedance26) throw new Error("视频生成不支持参考视频");
    if (Object.keys(request.other ?? {}).length > 0) throw new Error("不支持额外的厂商专属参数");
    if (request.generateAudio === false && request.model === "magi-2") {
      throw new Error("MAGI-2 始终生成原生同步音频，不支持关闭 generateAudio");
    }

    if (spec.kind === "reference") {
      if (!isReferenceMode(request.mode, spec)) {
        throw new Error(`${request.model} 只支持 ["imageReference:${spec.images}"]`);
      }
      if (request.firstFrame || request.lastFrame) throw new Error("参考视频模型不支持首帧或尾帧图片");
      if (request.generateAudio !== undefined) throw new Error("参考视频模型不支持 generateAudio");
      const references = request.images ?? [];
      if (references.length < 1 || references.length > spec.images) {
        throw new Error(`${request.model} 需要提交 1 到 ${spec.images} 张参考图片`);
      }
      const body: Record<string, unknown> = {
        model: spec.destination,
        prompt,
        seconds: validateDuration(spec, request.duration),
        resolution: validateResolution(spec, request.resolution),
      };
      const ratio = validateRatio(spec, request.ratio);
      if (ratio) body.ratio = ratio;
      body.reference_images = references.map(toDataUrl);
      const submitRes = await this.tool.fetch(`${baseUrl}/videos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (!submitRes.ok) throw new Error(`视频提交失败（HTTP ${submitRes.status}）：${await readErrorBody(submitRes, this.tool.errorMessage)}`);
      const created = (await submitRes.json()) as { id?: unknown };
      const videoId = typeof created?.id === "string" ? created.id.trim() : "";
      if (!videoId) throw new Error("Magpie 视频接口未返回任务 ID");
      await this.saveTaskData?.({ videoId, apiUrl: baseUrl });
      return pollAndDownload(this, baseUrl, apiKey, videoId);
    }

    if (spec.kind === "h3") {
      if (request.generateAudio !== undefined) throw new Error("MiniMax H3 不支持 generateAudio");
      const seconds = validateDuration(spec, request.duration);
      const resolution = validateResolution(spec, request.resolution);
      const stills = request.images ?? [];
      const mode = request.mode ?? "text";
      const body: Record<string, unknown> = { model: spec.destination, prompt, seconds, resolution };
      if (isReferenceMode(mode, spec)) {
        if (request.firstFrame || request.lastFrame) throw new Error("MiniMax H3 参考视频不支持首帧或尾帧图片");
        const videos = request.videos ?? [];
        if (Array.isArray(mode) && mode.includes(`videoReference:${spec.videos}`)) {
          if (stills.length > spec.images || videos.length > spec.videos || (stills.length === 0 && videos.length === 0)) {
            throw new Error(`MiniMax H3 mixed references accept up to ${spec.images} images and ${spec.videos} videos`);
          }
          body.ratio = validateRatio(spec, request.ratio) ?? "adaptive";
          body.content = [
            { type: "text", text: prompt },
            ...stills.map((image) => ({ type: "image_url", image_url: { url: toDataUrl(image) }, role: "reference_image" })),
            ...videos.map((video) => ({ type: "video_url", video_url: { url: toVideoDataUrl(video) }, role: "reference_video" })),
          ];
        } else {
          if (videos.length > 0) throw new Error("MiniMax H3 image-only references cannot include videos");
          if (stills.length < 1 || stills.length > spec.images) {
            throw new Error(`MiniMax H3 需要提交 1 到 ${spec.images} 张参考图片`);
          }
          body.ratio = validateRatio(spec, request.ratio) ?? "adaptive";
          body.reference_images = stills.map(toDataUrl);
        }
      } else if (mode === "text") {
        if (stills.length || request.videos?.length || request.firstFrame || request.lastFrame) throw new Error("MiniMax H3 文生视频不支持参考素材");
        const ratio = validateRatio(spec, request.ratio, spec.ratios.filter((value) => value !== "adaptive"));
        body.ratio = ratio ?? "16:9";
      } else if (mode === "singleImage" || mode === "startEndRequired") {
        const hasFrame = request.firstFrame || request.lastFrame;
        if (request.videos?.length) throw new Error("MiniMax H3 帧模式不支持参考视频");
        if (stills.length && (hasFrame || mode === "startEndRequired")) {
          throw new Error("MiniMax H3 帧模式不支持参考图片");
        }
        if (mode === "singleImage" && stills.length > 1) throw new Error("MiniMax H3 单帧模式只支持一张图片");
        const firstFrame = request.firstFrame ?? stills[0];
        const lastFrame = request.lastFrame;
        if (mode === "singleImage" && firstFrame && lastFrame) {
          throw new Error("MiniMax H3 单帧模式只支持一个首帧或尾帧图片");
        }
        if (mode === "singleImage" && !firstFrame && !lastFrame) {
          throw new Error("MiniMax H3 单帧模式需要一张首帧或尾帧图片");
        }
        if (mode === "startEndRequired" && (!firstFrame || !lastFrame)) {
          throw new Error("MiniMax H3 首尾帧模式需要首帧和尾帧图片");
        }
        if (firstFrame) body.input_reference = toDataUrl(firstFrame);
        if (lastFrame) body.last_frame = toDataUrl(lastFrame);
        if (firstFrame && lastFrame && toDataUrl(firstFrame) === toDataUrl(lastFrame)) {
          throw new Error("MiniMax H3 首帧和尾帧图片不能相同");
        }
        body.ratio = "adaptive";
      } else {
        throw new Error(`MiniMax H3 不支持的模式：${JSON.stringify(mode)}`);
      }
      const submitRes = await this.tool.fetch(`${baseUrl}/videos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (!submitRes.ok) throw new Error(`视频提交失败（HTTP ${submitRes.status}）：${await readErrorBody(submitRes, this.tool.errorMessage)}`);
      const created = (await submitRes.json()) as { id?: unknown };
      const videoId = typeof created?.id === "string" ? created.id.trim() : "";
      if (!videoId) throw new Error("Magpie 视频接口未返回任务 ID");
      await this.saveTaskData?.({ videoId, apiUrl: baseUrl });
      return pollAndDownload(this, baseUrl, apiKey, videoId);
    }

    if (isSeedance26 && hasReferenceVideos) {
      if (!Array.isArray(request.mode) || request.mode.length !== 1 || request.mode[0] !== SEEDANCE_26_REFERENCE_MODE) {
        throw new Error(`${request.model} 不支持的模式：${JSON.stringify(request.mode)}`);
      }
      const videos = request.videos ?? [];
      if (videos.length < 1 || videos.length > 10) {
        throw new Error(`${request.model} 需要提交 1 到 10 个参考视频`);
      }
      const encodedVideos = videos.map(toReferenceVideoDataUrl);
      const totalVideoBytes = encodedVideos.reduce((total, video) => {
        if (video.byteLength > MAX_REFERENCE_VIDEO_BYTES) {
          throw new Error(`Seedance 2.6 单个参考视频不能超过 ${MAX_REFERENCE_VIDEO_BYTES.toLocaleString("en-US")} 字节`);
        }
        return total + video.byteLength;
      }, 0);
      if (totalVideoBytes > MAX_REFERENCE_VIDEO_TOTAL_BYTES) {
        throw new Error(`Seedance 2.6 参考视频总大小不能超过 ${MAX_REFERENCE_VIDEO_TOTAL_BYTES.toLocaleString("en-US")} 字节`);
      }

      const body: Record<string, unknown> = { model: spec.destination, prompt, videos: encodedVideos.map((video) => video.dataUrl) };
      if (request.duration !== undefined) {
        if (!Number.isInteger(request.duration) || request.duration < spec.min || request.duration > spec.max) {
          throw new Error(`${request.model} 支持 ${spec.min} 到 ${spec.max} 秒时长`);
        }
        body.duration = request.duration;
      }
      if (request.resolution !== undefined) {
        if (!spec.resolutions.includes(request.resolution)) {
          throw new Error(`${request.model} 支持的分辨率：${spec.resolutions.join("、")}`);
        }
        body.resolution = request.resolution;
      }
      const stills = request.images ?? [];
      const totalImages = (request.firstFrame ? 1 : 0) + (request.lastFrame ? 1 : 0) + stills.length;
      if (totalImages > spec.images) {
        throw new Error(`${request.model} 仅支持 1 张首帧图片，收到 ${totalImages} 张`);
      }
      if (!spec.lastFrame && request.lastFrame) throw new Error(`${request.model} 仅支持首帧图片`);
      const firstFrame = request.firstFrame ?? stills[0];
      if (request.ratio !== undefined) {
        if (!spec.ratios.includes(request.ratio)) {
          throw new Error(`${request.model} 不支持的画面比例：${request.ratio}`);
        }
        body.ratio = request.ratio;
      }
      if (firstFrame && body.ratio !== undefined && body.ratio !== "adaptive") body.ratio = "adaptive";
      if (firstFrame) body.input_reference = toDataUrl(firstFrame);
      if (request.lastFrame) body.last_frame = toDataUrl(request.lastFrame);
      if (request.generateAudio !== undefined) body.generate_audio = request.generateAudio;

      const submitRes = await this.tool.fetch(`${baseUrl}/videos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (!submitRes.ok) {
        const detail = await readErrorBody(submitRes, this.tool.errorMessage);
        throw new Error(`视频提交失败（HTTP ${submitRes.status}）：${detail}`);
      }
      const created = (await submitRes.json()) as { id?: unknown };
      const videoId = typeof created?.id === "string" ? created.id.trim() : "";
      if (!videoId) throw new Error("Magpie 视频接口未返回任务 ID");
      await this.saveTaskData?.({ videoId, apiUrl: baseUrl });
      return pollAndDownload(this, baseUrl, apiKey, videoId);
    }

    const requestedPlainMode = request.mode ?? (request.firstFrame || request.lastFrame || request.images?.length ? "singleImage" : "text");
    const plainMode = isSeedance26 && Array.isArray(requestedPlainMode)
      && requestedPlainMode.length === 1 && requestedPlainMode[0] === SEEDANCE_26_REFERENCE_MODE
      && !hasReferenceVideos && (request.images?.length === 1 || Boolean(request.firstFrame))
      ? "singleImage"
      : requestedPlainMode;
    const allowedPlainModes = spec.lastFrame
      ? ["text", "singleImage", "startEndRequired", `imageReference:${spec.images}`]
      : ["text", "singleImage"];
    if (!allowedPlainModes.includes(plainMode)) throw new Error(`${request.model} 不支持的模式：${JSON.stringify(plainMode)}`);
    if (plainMode === "text" && (request.firstFrame || request.lastFrame || request.images?.length)) {
      throw new Error("文生视频模式不支持参考图片");
    }
    if (plainMode === "singleImage" && !request.firstFrame && !request.lastFrame && !request.images?.length) {
      throw new Error("单图模式需要一张参考图片");
    }

    const body: Record<string, unknown> = { model: spec.destination, prompt };
    if (request.duration !== undefined) {
      if (!Number.isInteger(request.duration) || request.duration < spec.min || request.duration > spec.max) {
        throw new Error(`${request.model} 支持 ${spec.min} 到 ${spec.max} 秒时长`);
      }
      body.duration = request.duration;
    }
    if (request.resolution !== undefined) {
      if (!spec.resolutions.includes(request.resolution)) {
        throw new Error(`${request.model} 支持的分辨率：${spec.resolutions.join("、")}`);
      }
      body.resolution = request.resolution;
    }
    const stills = request.images ?? [];
    const totalImages = (request.firstFrame ? 1 : 0) + (request.lastFrame ? 1 : 0) + stills.length;
    const maxImages = spec.images;
    if (totalImages > maxImages) {
      throw new Error(!spec.lastFrame
        ? `${request.model} 仅支持 1 张首帧图片，收到 ${totalImages} 张`
        : `${request.model} 最多支持 ${maxImages} 张参考图片`);
    }
    if (!spec.lastFrame && request.lastFrame) throw new Error(`${request.model} 仅支持首帧图片`);
    // Toonflow's singleImage mode delivers its one still in images[]; a first-frame-only model takes that still as its first frame.
    const firstFrame = request.firstFrame ?? (!spec.lastFrame ? stills[0] : undefined);
    const references = !spec.lastFrame ? [] : stills;

    if (request.ratio !== undefined) {
      if (!spec.ratios.includes(request.ratio)) {
        throw new Error(`${request.model} 不支持的画面比例：${request.ratio}`);
      }
      body.ratio = request.ratio;
    }
    // Open Design's first-frame video follows the frame's own aspect ratio, and Seedance refuses a fixed ratio next to a first frame
    // (HTTP 400 invalid_request), so a first-frame-only model sends "adaptive" when the node picked another ratio.
    if (firstFrame && !spec.lastFrame && body.ratio !== undefined && body.ratio !== "adaptive") {
      if (spec.ratios.includes("adaptive")) body.ratio = "adaptive";
      else delete body.ratio;
    }

    if (firstFrame) body.input_reference = toDataUrl(firstFrame);
    if (request.lastFrame) body.last_frame = toDataUrl(request.lastFrame);
    if (references.length) body.reference_images = references.map(toDataUrl);
    if (request.generateAudio !== undefined) body.generate_audio = request.generateAudio;

    const submitRes = await this.tool.fetch(`${baseUrl}/videos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (!submitRes.ok) {
      const detail = await readErrorBody(submitRes, this.tool.errorMessage);
      throw new Error(`视频提交失败（HTTP ${submitRes.status}）：${detail}`);
    }

    const created = (await submitRes.json()) as { id?: unknown };
    const videoId = typeof created?.id === "string" ? created.id.trim() : "";
    if (!videoId) throw new Error("Magpie 视频接口未返回任务 ID");
    await this.saveTaskData?.({ videoId, apiUrl: baseUrl });
    return pollAndDownload(this, baseUrl, apiKey, videoId);
  },

  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const apiKey = normalizeApiKey(this.config.apiKey);
    const videoId = typeof data?.videoId === "string" ? data.videoId.trim() : "";
    if (!videoId) throw new Error("任务恢复数据缺少 videoId");
    const baseUrl = normalizeBaseUrl(data.apiUrl ?? this.config.apiUrl);
    return pollAndDownload(this, baseUrl, apiKey, videoId);
  },
};
