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
  min: number;
  max: number;
  resolutions: string[];
  ratios: string[];
  images: number;
  lastFrame: boolean;
};

const VIDEO_MODELS: Record<string, VideoSpec> = {
  "doubao-seedance-2-5-260628": {
    min: 4,
    max: 30,
    resolutions: ["480p", "720p", "1080p"],
    ratios: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 1,
    lastFrame: false,
  },
  "doubao-seedance-2-5-flash-261115": {
    min: 4,
    max: 30,
    resolutions: ["480p", "720p"],
    ratios: ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    images: 1,
    lastFrame: false,
  },
  "doubao-seedance-2-0-260128": {
    min: 4,
    max: 30,
    resolutions: ["480p", "720p", "1080p", "4k"],
    ratios: ["16:9", "9:16", "1:1"],
    images: 1,
    lastFrame: false,
  },
  "wan-2.7": {
    min: 2,
    max: 15,
    resolutions: ["720p", "1080p"],
    ratios: ["adaptive", "16:9", "9:16", "1:1", "4:3", "3:4"],
    images: 1,
    lastFrame: false,
  },
  "magi-2": {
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

function toDataUrl(input: MediaInput): string {
  if (input.type === "url") throw new Error("视频参考图不支持直接传入 URL，请使用 base64 或二进制图片");
  const mime = (input.mimeType || "image/png").split(";")[0].trim().toLowerCase();
  if (input.type === "base64") {
    return input.data.startsWith("data:") ? input.data : `data:${mime};base64,${input.data}`;
  }
  return `data:${mime};base64,${Buffer.from(input.data).toString("base64")}`;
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
  version: "1.3.0",
  readme: "通过 Magpie OpenAI 兼容视频接口生成 OpenDesign 视频。支持提交、轮询、下载和任务恢复。",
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
    const spec = VIDEO_MODELS[request.model];
    const prompt = typeof request.prompt === "string" ? request.prompt.trim() : "";
    if (!prompt) throw new Error("请输入视频生成提示词");
    if (request.videos?.length || request.audios?.length) throw new Error("视频生成不支持参考视频或参考音频");
    if (request.generateAudio === false && request.model === "magi-2") {
      throw new Error("MAGI-2 始终生成原生同步音频，不支持关闭 generateAudio");
    }
    if (Object.keys(request.other ?? {}).length > 0) throw new Error("不支持额外的厂商专属参数");

    const body: Record<string, unknown> = { model: request.model, prompt };
    if (request.duration !== undefined) {
      if (spec && (!Number.isInteger(request.duration) || request.duration < spec.min || request.duration > spec.max)) {
        throw new Error(`${request.model} 支持 ${spec.min} 到 ${spec.max} 秒时长`);
      }
      body.duration = request.duration;
    }
    if (request.resolution !== undefined) {
      if (spec && !spec.resolutions.includes(request.resolution)) {
        throw new Error(`${request.model} 支持的分辨率：${spec.resolutions.join("、")}`);
      }
      body.resolution = request.resolution;
    }
    const stills = request.images ?? [];
    const totalImages = (request.firstFrame ? 1 : 0) + (request.lastFrame ? 1 : 0) + stills.length;
    const maxImages = spec?.images ?? 1;
    if (totalImages > maxImages) {
      throw new Error(spec && !spec.lastFrame
        ? `${request.model} 仅支持 1 张首帧图片，收到 ${totalImages} 张`
        : `${request.model} 最多支持 ${maxImages} 张参考图片`);
    }
    if (spec && !spec.lastFrame && request.lastFrame) throw new Error(`${request.model} 仅支持首帧图片`);
    // Toonflow's singleImage mode delivers its one still in images[]; a first-frame-only model takes that still as its first frame.
    const firstFrame = request.firstFrame ?? (spec && !spec.lastFrame ? stills[0] : undefined);
    const references = spec && !spec.lastFrame ? [] : stills;

    if (request.ratio !== undefined) {
      if (spec && !spec.ratios.includes(request.ratio)) {
        throw new Error(`${request.model} 不支持的画面比例：${request.ratio}`);
      }
      body.ratio = request.ratio;
    }
    // Open Design's first-frame video follows the frame's own aspect ratio, and Seedance refuses a fixed ratio next to a first frame
    // (HTTP 400 invalid_request), so a first-frame-only model sends "adaptive" when the node picked another ratio.
    if (firstFrame && spec && !spec.lastFrame && body.ratio !== undefined && body.ratio !== "adaptive") {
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
