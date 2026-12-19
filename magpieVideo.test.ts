import { describe, expect, test } from "bun:test";
import provider from "./magpieVideo";

type CapturedCall = { url: string; method: string; body?: unknown; rawBody?: string };

function context(captured: CapturedCall[], saved?: { current: unknown }, statuses: Array<number | "error"> = [], postStatuses: Array<number | "error"> = []) {
  return {
    config: { apiUrl: "http://127.0.0.1:3425/v1", apiKey: "test-key" },
    saveTaskData: async (data: unknown) => {
      if (saved) saved.current = data;
    },
    tool: {
      async fetch(url: string, init?: RequestInit) {
        const method = init?.method ?? "GET";
        captured.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined, rawBody: init?.body ? String(init.body) : undefined });
        if (method === "POST") {
          const scripted = postStatuses.shift();
          if (scripted === "error") throw new Error("socket hang up");
          if (scripted) return new Response("submission rejected", { status: scripted });
          return Response.json({ id: "a.b::task-1", status: "queued" });
        }
        if (url.endsWith("/content")) {
          return new Response(Buffer.from("video-bytes"), { headers: { "content-type": "video/mp4" } });
        }
        const scripted = statuses.shift();
        if (scripted === "error") throw new Error("socket hang up");
        if (scripted) return new Response("bad gateway", { status: scripted });
        return Response.json({ id: "a.b::task-1", status: "completed", progress: 100 });
      },
      errorMessage(value: unknown) {
        return String(value);
      },
    },
  };
}

const reference = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
const videoReference = { type: "binary", data: new Uint8Array([7, 8, 9]), mimeType: "video/mp4" };
const mixedReferenceMode = ["imageReference:9", "videoReference:3"];

function base64Video(data: string, mimeType?: string) {
  return mimeType ? { type: "base64" as const, data, mimeType } : { type: "base64" as const, data };
}

describe("Magpie video provider", () => {
  test("ships the complete routable video model catalogue", () => {
    expect(provider.models.map((model) => model.id)).toEqual([
      "minimax-h3",
      "seedance-2.0-ref",
      "seedance-2.5-ref",
      "doubao-seedance-2-6-261215",
      "doubao-seedance-2-5-260628",
      "doubao-seedance-2-5-flash-261115",
      "doubao-seedance-2-0-260128",
      "wan-2.7",
      "magi-2",
    ]);
  });

  test("submits, polls, downloads, and saves the MAGI-2 task", async () => {
    const captured: CapturedCall[] = [];
    const saved = { current: null as unknown };
    const result = await provider.generateVideo.call(context(captured, saved), {
      model: "magi-2",
      prompt: "make a clip",
      firstFrame: reference,
      lastFrame: reference,
      images: [reference, reference],
      duration: 5,
      resolution: "1080p",
      ratio: "16:9",
    });

    const submit = captured[0];
    expect(submit.method).toBe("POST");
    expect(submit.body).toEqual({
      model: "opendesign-plugin/magi-2",
      prompt: "make a clip",
      duration: 5,
      resolution: "1080p",
      ratio: "16:9",
      input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      last_frame: expect.stringMatching(/^data:image\/png;base64,/),
      reference_images: [expect.stringMatching(/^data:image\/png;base64,/), expect.stringMatching(/^data:image\/png;base64,/)],
    });
    expect(captured[1].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1");
    expect(captured[2].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1/content");
    expect(result[0]).toMatchObject({ mediaType: "video", type: "binary", mimeType: "video/mp4" });
    expect(saved.current).toEqual({ videoId: "a.b::task-1", apiUrl: "http://127.0.0.1:3425/v1" });
  });

  test("validates known single-frame video models", async () => {
    const captured: CapturedCall[] = [];
    const result = await provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-5-260628",
      prompt: "make a clip",
      firstFrame: reference,
      duration: 4,
      resolution: "480p",
      ratio: "adaptive",
    });
    expect(captured[0].body).toMatchObject({ model: "opendesign-plugin/doubao-seedance-2-5-260628", duration: 4, resolution: "480p", ratio: "adaptive", input_reference: expect.any(String) });
    expect(result[0].data).toEqual(new Uint8Array(Buffer.from("video-bytes")));
    await expect(provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-5-260628",
      prompt: "invalid",
      lastFrame: reference,
    })).rejects.toThrow("仅支持首帧图片");
  });

  test("resumes a saved dotted and :: task", async () => {
    const resumeCaptured: CapturedCall[] = [];
    const result = await provider.resumeTask.call(context(resumeCaptured), {
      videoId: "account/video-model::task-9",
      apiUrl: "http://127.0.0.1:3425/v1",
    });
    expect(resumeCaptured[0].url).toContain("/videos/account%2Fvideo-model%3A%3Atask-9");
    expect(result[0].mimeType).toBe("video/mp4");
  });
});

describe("fixed Cephalon H3 routing", () => {
  test("submits text, single frame, and start/end requests without duration or audio", async () => {
    const text: CapturedCall[] = [];
    await provider.generateVideo.call(context(text), {
      model: "minimax-h3", prompt: "p", mode: "text", duration: 4, resolution: "768P", ratio: "21:9",
    });
    expect(text[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 4, resolution: "768P", ratio: "21:9",
    });

    const single: CapturedCall[] = [];
    await provider.generateVideo.call(context(single), {
      model: "minimax-h3", prompt: "p", mode: "singleImage", duration: 5, resolution: "2K", firstFrame: reference,
    });
    expect(single[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "2K", ratio: "adaptive",
      input_reference: expect.stringMatching(/^data:image\/png;base64,/),
    });

    const canvasStill: CapturedCall[] = [];
    await provider.generateVideo.call(context(canvasStill), {
      model: "minimax-h3", prompt: "p", mode: "singleImage", duration: 5, resolution: "2K", images: [reference],
    });
    expect(canvasStill[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "2K", ratio: "adaptive",
      input_reference: expect.stringMatching(/^data:image\/png;base64,/),
    });

    const endFrame: CapturedCall[] = [];
    await provider.generateVideo.call(context(endFrame), {
      model: "minimax-h3", prompt: "p", mode: "singleImage", resolution: "2K", lastFrame: reference,
    });
    expect(endFrame[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "2K", ratio: "adaptive",
      last_frame: expect.stringMatching(/^data:image\/png;base64,/),
    });

    const pair: CapturedCall[] = [];
    const otherReference = { type: "binary", data: new Uint8Array([4, 5, 6]), mimeType: "image/png" };
    await provider.generateVideo.call(context(pair), {
      model: "minimax-h3", prompt: "p", mode: "startEndRequired", resolution: "2K", firstFrame: reference, lastFrame: otherReference,
    });
    expect(pair[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "2K", ratio: "adaptive",
      input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      last_frame: expect.stringMatching(/^data:image\/png;base64,/),
    });
  });

  test("submits image-only H3 references in order and encodes dotted and :: IDs", async () => {
    const one: CapturedCall[] = [];
    await provider.generateVideo.call(context(one), {
      model: "minimax-h3", prompt: "p", mode: ["imageReference:9"], resolution: "768P", ratio: "adaptive", images: [reference],
    });
    expect(one[0].body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "768P", ratio: "adaptive",
      reference_images: [expect.stringMatching(/^data:image\/png;base64,/)],
    });

    const nine = Array.from({ length: 9 }, (_, index) => ({ type: "binary", data: new Uint8Array([index]), mimeType: "image/png" }));
    const all: CapturedCall[] = [];
    await provider.generateVideo.call(context(all), {
      model: "minimax-h3", prompt: "p", mode: ["imageReference:9"], resolution: "2K", images: nine,
    });
    const body = all[0].body as { reference_images: string[] };
    expect(body).toEqual({
      model: "cephalon/minimax-h3", prompt: "p", seconds: 5, resolution: "2K", ratio: "adaptive",
      reference_images: expect.arrayContaining([expect.stringMatching(/^data:image\/png;base64,/)]),
    });
    expect(body.reference_images).toHaveLength(9);
    expect(body.reference_images.map((data) => Buffer.from(data.split(",")[1], "base64"))).toEqual(nine.map((input) => input.data));
    expect(all[1].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1");
    expect(all[2].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1/content");
  });

  test("accepts the captured mixed image and video H3 fixture", async () => {
    const captured: CapturedCall[] = [];
    const image = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const video = { type: "binary", data: new Uint8Array([4, 5, 6]), mimeType: "video/mp4" };
    const result = await provider.generateVideo.call(context(captured), {
      model: "minimax-h3", prompt: "Match the palette of {{ref 2}} in {{ref 1}}.",
      mode: mixedReferenceMode, duration: 4, resolution: "2K", ratio: "16:9",
      images: [image], videos: [video],
    });
    expect(captured[0].body).toEqual({
      model: "cephalon/minimax-h3",
      prompt: "Match the palette of {{ref 2}} in {{ref 1}}.",
      seconds: 4,
      resolution: "2K",
      ratio: "16:9",
      content: [
        { type: "text", text: "Match the palette of {{ref 2}} in {{ref 1}}." },
        { type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from([1, 2, 3]).toString("base64")}` }, role: "reference_image" },
        { type: "video_url", video_url: { url: `data:video/mp4;base64,${Buffer.from([4, 5, 6]).toString("base64")}` }, role: "reference_video" },
      ],
    });
    expect(captured[1].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1");
    expect(captured[2].url).toBe("http://127.0.0.1:3425/v1/videos/a.b%3A%3Atask-1/content");
    expect(result[0]).toMatchObject({ mediaType: "video", type: "binary", mimeType: "video/mp4" });
  });

  test("accepts every reference-count shape Toonflow offers in mixed mode", async () => {
    const counts: Array<[number, number]> = [
      [1, 1], [2, 0], [0, 1], [9, 3], [10, 1], [1, 4],
    ];
    for (const [imageCount, videoCount] of counts) {
      const captured: CapturedCall[] = [];
      const request = {
        model: "minimax-h3" as const,
        prompt: "p",
        mode: mixedReferenceMode,
        resolution: "768P" as const,
        images: Array.from({ length: imageCount }, () => reference),
        videos: Array.from({ length: videoCount }, () => videoReference),
      };
      if (imageCount > 9 || videoCount > 3 || (imageCount === 0 && videoCount === 0)) {
        await expect(provider.generateVideo.call(context(captured), request)).rejects.toThrow();
        expect(captured).toHaveLength(0);
      } else {
        await provider.generateVideo.call(context(captured), request);
        expect(captured[0].method).toBe("POST");
 expect(captured).toHaveLength(3);
      }
    }
  });

  test("validates H3 video MIME from the actual base64 data URI", async () => {
    const captured: CapturedCall[] = [];
    const inputs = [
      { ...videoReference },
      base64Video("BAUG", "video/mp4"),
      base64Video("data:video/mp4;base64,BAUG"),
      base64Video("data:video/mp4;base64,BAUG", "video/mp4"),
      base64Video("data:video/quicktime;base64,BAUG", "video/quicktime"),
    ];
    for (const video of inputs) {
      await provider.generateVideo.call(context(captured), {
        model: "minimax-h3", prompt: "p", mode: mixedReferenceMode, resolution: "768P",
        images: [reference], videos: [video],
      });
        expect(captured.filter((entry) => entry.method === "POST").at(-1)).toBeDefined();
    }
  });

  test("accepts every advertised H3 resolution and concrete text ratio", async () => {
    const captured: CapturedCall[] = [];
    for (const resolution of ["768P", "2K"] as const) {
      for (const ratio of ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]) {
        await provider.generateVideo.call(context(captured), {
          model: "minimax-h3", prompt: "p", mode: "text", duration: 15, resolution, ratio,
        });
        const call = captured.filter((entry) => entry.method === "POST").at(-1);
        expect(call?.body).toMatchObject({ seconds: 15, resolution, ratio });
      }
    }
    for (const resolution of ["768P", "2K"] as const) {
      await provider.generateVideo.call(context(captured), {
        model: "minimax-h3", prompt: "p", mode: ["imageReference:9"], duration: 15, resolution, ratio: "adaptive",
        images: [reference],
      });
      const call = captured.filter((entry) => entry.method === "POST").at(-1);
      expect(call?.body).toMatchObject({ seconds: 15, resolution, ratio: "adaptive" });
    }
    expect(captured.filter((entry) => entry.method === "POST")).toHaveLength(14);
  });

  test("rejects every invalid H3 shape before fetch", async () => {
    const nineImages = Array.from({ length: 9 }, () => reference);
    const tenImages = Array.from({ length: 10 }, () => reference);
    const fourVideos = Array.from({ length: 4 }, () => videoReference);
    const invalid = [
      { images: [reference] },
      { mode: "imageReference:9", images: [reference] },
      { mode: ["imageReference:9"], images: [reference], videos: [videoReference] },
      { mode: ["imageReference:9"], images: [], videos: [videoReference] },
      { mode: ["imageReference:8", "videoReference:3"], images: [reference] },
      { mode: mixedReferenceMode, images: [], videos: [] },
      { mode: mixedReferenceMode, images: tenImages, videos: [videoReference] },
      { mode: mixedReferenceMode, images: nineImages, videos: fourVideos },
      { mode: mixedReferenceMode, images: [{ type: "url", url: "https://example.com/a.png" }], videos: [videoReference] },
      { mode: mixedReferenceMode, images: [reference], videos: [{ type: "url", url: "https://example.com/a.mp4" }] },
      { mode: mixedReferenceMode, images: [reference], videos: [{ ...videoReference, mimeType: "video/webm" }] },
      { mode: mixedReferenceMode, images: [reference], videos: [base64Video("data:video/webm;base64,AQID", "video/mp4")] },
      { mode: mixedReferenceMode, images: [reference], videos: [base64Video("data:video/mp4;base64,AQID", "video/quicktime")] },
      { mode: mixedReferenceMode, images: [reference], videos: [base64Video("data:video/mp4,AQID", "video/mp4")] },
      { mode: mixedReferenceMode, images: [reference], videos: [base64Video("AQID")] },
      { mode: mixedReferenceMode, images: [reference], videos: [videoReference], firstFrame: reference },
      { mode: mixedReferenceMode, images: [reference], videos: [videoReference], lastFrame: reference },
      { mode: mixedReferenceMode, images: [reference], videos: [videoReference], audios: [reference] },
      { mode: mixedReferenceMode, images: [reference], videos: [videoReference], other: { content: [] } },
      { mode: "text", images: [reference] },
      { mode: "text", videos: [videoReference] },
      { mode: "singleImage", images: [reference], videos: [videoReference] },
      { mode: "startEndRequired", firstFrame: reference, lastFrame: reference, videos: [videoReference] },
      { mode: "startEndRequired", firstFrame: reference, lastFrame: reference, resolution: "2K" },
      { mode: "singleImage", images: [reference, reference] },
      { mode: "singleImage" },
      { mode: "text", resolution: "adaptive", generateAudio: true },
      { mode: "text", resolution: "adaptive", ratio: "adaptive" },
    ];
    for (const partial of invalid) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured), { model: "minimax-h3", prompt: "p", ...partial })).rejects.toThrow();
      expect(captured).toHaveLength(0);
    }
  });

  test("rejects inherited model names before fetch in all H3 media modes", async () => {
    for (const model of ["constructor", "toString", "__proto__"]) {
      const invalidRequests = [
        { model, prompt: "p", mode: "text" },
        { model, prompt: "p", mode: "singleImage", images: [reference] },
      ];
      for (const request of invalidRequests) {
        const captured: CapturedCall[] = [];
        await expect(provider.generateVideo.call(context(captured), request)).rejects.toThrow("不支持的视频模型");
        expect(captured).toHaveLength(0);
      }
    }
  });

  test("rejects inherited model names on a plain Cephalon-free model before fetch", async () => {
    for (const model of ["constructor", "toString", "__proto__"]) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured), {
        model, prompt: "p", mode: "singleImage", images: [reference],
      })).rejects.toThrow("不支持的视频模型");
      expect(captured).toHaveLength(0);
    }
  });

  test("rejects H3 frames mixed with image references before fetch", async () => {
    const mixedImage = { type: "binary", data: new Uint8Array([4, 5, 6]), mimeType: "image/png" } as const;
    const invalid = [
      {
        mode: "singleImage",
        firstFrame: reference,
        images: [mixedImage],
      },
      {
        mode: "singleImage",
        lastFrame: mixedImage,
        images: [reference],
      },
      {
        mode: "startEndRequired",
        firstFrame: reference,
        lastFrame: mixedImage,
        images: [mixedImage],
      },
    ];
    for (const partial of invalid) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured), {
        model: "minimax-h3", prompt: "p", resolution: "768P", ...partial,
      })).rejects.toThrow("MiniMax H3 帧模式不支持参考图片");
      expect(captured).toHaveLength(0);
    }
  });

  test("does not fail over H3 submit failures", async () => {
    for (const status of [500, 401]) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured, undefined, [], [status]), {
        model: "minimax-h3", prompt: "p", mode: ["imageReference:9"], images: [reference],
      })).rejects.toThrow(`HTTP ${status}`);
      expect(captured).toHaveLength(1);
      expect(captured[0].method).toBe("POST");
    }
  });
});

describe("fixed Cephalon Seedance reference routing", () => {
  test("maps reference IDs only to Cephalon and submits seconds with reference images", async () => {
    for (const [model, destination, duration, resolution] of [
      ["seedance-2.0-ref", "cephalon/seedance-2.0", 15, "4K"],
      ["seedance-2.5-ref", "cephalon/seedance-2.5", 30, "1080P"],
    ] as const) {
      const captured: CapturedCall[] = [];
      await provider.generateVideo.call(context(captured), {
        model, prompt: "p", mode: ["imageReference:9"], duration, resolution, ratio: "adaptive", images: [reference],
      });
      expect(captured[0].body).toEqual({
        model: destination, prompt: "p", seconds: duration, resolution, ratio: "adaptive",
        reference_images: [expect.stringMatching(/^data:image\/png;base64,/)],
      });
      expect(captured[0].body).not.toHaveProperty("input_reference");
      expect(captured[0].body).not.toHaveProperty("last_frame");
      expect(captured[0].body).not.toHaveProperty("content");
    }
  });

  test("rejects every invalid Cephalon reference shape before fetch", async () => {
    for (const model of ["seedance-2.0-ref", "seedance-2.5-ref"]) {
      const invalid = [
        {},
        { mode: "imageReference:9", images: [reference] },
        { mode: ["imageReference:8"], images: [reference] },
        { mode: ["imageReference:9"] },
        { mode: ["imageReference:9"], images: [] },
        { mode: ["imageReference:9"], images: Array.from({ length: 10 }, () => reference) },
        { mode: ["imageReference:9"], images: [{ type: "url", url: "https://example.com/a.png" }] },
        { mode: ["imageReference:9"], images: [reference], firstFrame: reference },
        { mode: ["imageReference:9"], images: [reference], lastFrame: reference },
        { mode: ["imageReference:9"], images: [reference], videos: [reference] },
        { mode: ["imageReference:9"], images: [reference], audios: [reference] },
        { mode: ["imageReference:9"], images: [reference], other: { content: [] } },
      ];
      for (const partial of invalid) {
        const captured: CapturedCall[] = [];
        await expect(provider.generateVideo.call(context(captured), { model, prompt: "p", ...partial })).rejects.toThrow();
        expect(captured).toHaveLength(0);
      }
    }
  });
});

describe("fixed plain Seedance routing", () => {
  test("maps text and i2v requests only to OpenDesign and rejects frames", async () => {
    const plain = [
      ["doubao-seedance-2-6-261215", "opendesign-plugin/doubao-seedance-2-6-261215"],
      ["doubao-seedance-2-5-260628", "opendesign-plugin/doubao-seedance-2-5-260628"],
      ["doubao-seedance-2-5-flash-261115", "opendesign-plugin/doubao-seedance-2-5-flash-261115"],
      ["doubao-seedance-2-0-260128", "opendesign-plugin/doubao-seedance-2-0-260128"],
    ] as const;
    for (const [model, destination] of plain) {
      const text: CapturedCall[] = [];
      await provider.generateVideo.call(context(text), { model, prompt: "p", mode: "text" });
      expect(text[0].body).toEqual({ model: destination, prompt: "p" });

      const i2v: CapturedCall[] = [];
      await provider.generateVideo.call(context(i2v), { model, prompt: "p", mode: "singleImage", images: [reference] });
    expect(i2v[0].body).toEqual({ model: destination, prompt: "p", input_reference: expect.stringMatching(/^data:image\/png;base64,/) });

      for (const request of [
        { prompt: "p", mode: "singleImage", images: [reference], lastFrame: reference },
        { prompt: "p", mode: "startEndRequired", firstFrame: reference, lastFrame: reference },
        { prompt: "p", mode: ["imageReference:9"], images: [reference] },
      ]) {
        const captured: CapturedCall[] = [];
        await expect(provider.generateVideo.call(context(captured), { model, ...request })).rejects.toThrow();
        expect(captured).toHaveLength(0);
      }
    }
  });

  test("rejects raw and unknown routing bypasses", async () => {
    const ids = [
      "cephalon-plugin/seedance-2.0",
      "cephalon-plugin/seedance-2.5",
      "seedance-2.0",
      "group/video",
      "account/video-model",
    ];
    for (const model of ids) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured), { model, prompt: "p" })).rejects.toThrow("不支持的视频模型");
      expect(captured).toHaveLength(0);
    }
    expect(provider.models.map((model) => model.id)).not.toContain("seedance-2.0");
  });

  test("does not fail over plain Seedance submit failures", async () => {
    for (const status of [500, 401]) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured, undefined, [], [status]), {
        model: "doubao-seedance-2-5-260628", prompt: "p", mode: "singleImage", images: [reference],
      })).rejects.toThrow(`HTTP ${status}`);
      expect(captured).toHaveLength(1);
      expect(captured[0].body).toMatchObject({ model: "opendesign-plugin/doubao-seedance-2-5-260628" });
    }
  });
});

describe("single-image (first frame) models", () => {
  const firstFrameOnly = ["doubao-seedance-2-6-261215", "doubao-seedance-2-5-260628", "doubao-seedance-2-5-flash-261115", "doubao-seedance-2-0-260128", "wan-2.7"];

  test("accepts the Toonflow singleImage still in images[] as the first frame", async () => {
    for (const model of firstFrameOnly) {
      const captured: CapturedCall[] = [];
      await provider.generateVideo.call(context(captured), {
        model,
        prompt: "make a clip",
        mode: "singleImage",
        images: [reference],
        duration: 4,
        resolution: "720p",
      });
      expect(captured[0].body).toEqual({
        model: `opendesign-plugin/${model}`,
        prompt: "make a clip",
        duration: 4,
        resolution: "720p",
        input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      });
    }
  });

  test("sends adaptive ratio, or none, next to a first frame", async () => {
    const adaptive: CapturedCall[] = [];
    await provider.generateVideo.call(context(adaptive), { model: "doubao-seedance-2-5-260628", prompt: "p", images: [reference], ratio: "9:16" });
    expect(adaptive[0].body).toMatchObject({ ratio: "adaptive", input_reference: expect.any(String) });
    const viaFrame: CapturedCall[] = [];
    await provider.generateVideo.call(context(viaFrame), { model: "wan-2.7", prompt: "p", firstFrame: reference, ratio: "16:9" });
    expect(viaFrame[0].body).toMatchObject({ ratio: "adaptive" });
    const omitted: CapturedCall[] = [];
    await provider.generateVideo.call(context(omitted), { model: "doubao-seedance-2-0-260128", prompt: "p", images: [reference], ratio: "16:9" });
    expect(omitted[0].body).not.toHaveProperty("ratio");
    const text: CapturedCall[] = [];
    await provider.generateVideo.call(context(text), { model: "doubao-seedance-2-5-260628", prompt: "p", ratio: "16:9" });
    expect(text[0].body).toMatchObject({ ratio: "16:9" });
    const magi: CapturedCall[] = [];
    await provider.generateVideo.call(context(magi), { model: "magi-2", prompt: "p", firstFrame: reference, ratio: "1:1" });
    expect(magi[0].body).toMatchObject({ ratio: "1:1" });
  });

  test("rejects more than one image with a clear error", async () => {
    for (const model of firstFrameOnly) {
      await expect(provider.generateVideo.call(context([]), { model, prompt: "p", images: [reference, reference] })).rejects.toThrow("仅支持 1 张首帧图片，收到 2 张");
      await expect(provider.generateVideo.call(context([]), { model, prompt: "p", firstFrame: reference, images: [reference] })).rejects.toThrow("仅支持 1 张首帧图片");
      await expect(provider.generateVideo.call(context([]), { model, prompt: "p", firstFrame: reference, lastFrame: reference })).rejects.toThrow("仅支持 1 张首帧图片");
    }
  });
});

describe("Seedance 2.6 reference-video routing", () => {
  const mode = ["videoReference:10"];

  test("sends ordered binary and base64 videos with existing first-frame fields", async () => {
    const captured: CapturedCall[] = [];
    await provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-6-261215",
      prompt: "keep the motion",
      mode,
      videos: [videoReference, base64Video("DA0=")],
      images: [reference],
      duration: 8,
      resolution: "1080p",
      ratio: "9:16",
      generateAudio: true,
    });
    expect(captured[0].body).toEqual({
      model: "opendesign-plugin/doubao-seedance-2-6-261215",
      prompt: "keep the motion",
      videos: ["data:video/mp4;base64,BwgJ", "data:video/mp4;base64,DA0="],
      duration: 8,
      resolution: "1080p",
      ratio: "adaptive",
      input_reference: "data:image/png;base64,AQID",
      generate_audio: true,
    });
  });

  test("omits absent options, preserves videos-only ratio, and forwards data URL base64", async () => {
    const omitted: CapturedCall[] = [];
    await provider.generateVideo.call(context(omitted), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [videoReference],
    });
    expect(omitted[0].body).toEqual({
      model: "opendesign-plugin/doubao-seedance-2-6-261215",
      prompt: "p",
      videos: ["data:video/mp4;base64,BwgJ"],
    });
    expect(omitted[0].body).not.toHaveProperty("duration");
    expect(omitted[0].body).not.toHaveProperty("resolution");
    expect(omitted[0].body).not.toHaveProperty("ratio");
    expect(omitted[0].body).not.toHaveProperty("generate_audio");

    const ratio: CapturedCall[] = [];
    await provider.generateVideo.call(context(ratio), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [videoReference], ratio: "16:9",
    });
    expect(ratio[0].body).toMatchObject({ ratio: "16:9" });

    const dataUrl: CapturedCall[] = [];
    const input = base64Video("data:video/webm;base64,AA==", "video/webm");
    await provider.generateVideo.call(context(dataUrl), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [input],
    });
    expect(dataUrl[0].body).toMatchObject({ videos: ["data:video/webm;base64,AA=="] });
  });

  test("omits optional fields when absent and keeps today's no-video payloads byte-identical", async () => {
    const snapshots: Array<{ request: Parameters<typeof provider.generateVideo>[0]; expected: string }> = [
      {
        request: { model: "doubao-seedance-2-6-261215", prompt: "p", mode: "text" },
        expected: '{"model":"opendesign-plugin/doubao-seedance-2-6-261215","prompt":"p"}',
      },
      {
        request: { model: "doubao-seedance-2-6-261215", prompt: "p", mode: "singleImage", images: [reference] },
        expected: '{"model":"opendesign-plugin/doubao-seedance-2-6-261215","prompt":"p","input_reference":"data:image/png;base64,AQID"}',
      },
    ];
    for (const snapshot of snapshots) {
      const captured: CapturedCall[] = [];
      await provider.generateVideo.call(context(captured), snapshot.request);
      expect(captured[0].rawBody).toBe(snapshot.expected);
    }
    await expect(provider.generateVideo.call(context([]), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode: "singleImage", images: [reference, reference],
    })).rejects.toThrow("仅支持 1 张首帧图片");
    await expect(provider.generateVideo.call(context([]), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode: "singleImage", lastFrame: reference,
    })).rejects.toThrow("仅支持首帧图片");
  });

  test("accepts the standalone mode with one to ten videos and rejects URL videos", async () => {
    const ten = Array.from({ length: 10 }, (_, index) => ({ type: "binary" as const, data: new Uint8Array([index]), mimeType: "video/webm" }));
    const captured: CapturedCall[] = [];
    await provider.generateVideo.call(context(captured), { model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: ten });
    expect((captured[0].body as { videos: string[] }).videos).toHaveLength(10);
    expect((captured[0].body as { videos: string[] }).videos[0]).toBe("data:video/webm;base64,AA==");
    await expect(provider.generateVideo.call(context([]), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [{ type: "url", url: "https://example.com/video.mp4" }],
    })).rejects.toThrow("不支持 URL");
  });

  test("rejects per-item and total decoded video byte limits before fetch", async () => {
    const overItem = { type: "binary" as const, data: new Uint8Array(8_000_001), mimeType: "video/mp4" };
    const overTotal = [
      { type: "binary" as const, data: new Uint8Array(8_000_000), mimeType: "video/mp4" },
      { type: "binary" as const, data: new Uint8Array(8_000_001), mimeType: "video/mp4" },
    ];
    await expect(provider.generateVideo.call(context([]), { model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [overItem] })).rejects.toThrow("8,000,000");
    await expect(provider.generateVideo.call(context([]), { model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: overTotal })).rejects.toThrow("8,000,000");
    const totalLimit: CapturedCall[] = [];
    await expect(provider.generateVideo.call(context(totalLimit), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode,
      videos: [
        { type: "binary", data: new Uint8Array(8_000_000), mimeType: "video/mp4" },
        { type: "binary", data: new Uint8Array(8_000_000), mimeType: "video/mp4" },
        { type: "binary", data: new Uint8Array(1), mimeType: "video/mp4" },
      ],
    })).rejects.toThrow("16,000,000");
    expect(totalLimit).toHaveLength(0);
  });

  test("keeps one-image first-frame requests working when the caller supplies the video mode token", async () => {
    const captured: CapturedCall[] = [];
    await provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-6-261215", prompt: "p", mode, images: [reference],
    });
    expect(captured[0].body).toEqual({
      model: "opendesign-plugin/doubao-seedance-2-6-261215",
      prompt: "p",
      input_reference: "data:image/png;base64,AQID",
    });
  });

  test("validates supplied reference-video generation options", async () => {
    for (const request of [
      { duration: 3 },
      { duration: 31 },
      { resolution: "480p" },
      { ratio: "2:1" },
    ]) {
      const captured: CapturedCall[] = [];
      await expect(provider.generateVideo.call(context(captured), {
        model: "doubao-seedance-2-6-261215", prompt: "p", mode, videos: [videoReference], ...request,
      })).rejects.toThrow();
      expect(captured).toHaveLength(0);
    }
  });

  test("keeps reference-video refusal for every other plain model", async () => {
    const captured: CapturedCall[] = [];
    await expect(provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-5-260628", prompt: "p", mode, videos: [videoReference],
    })).rejects.toThrow("不支持参考视频");
    expect(captured).toHaveLength(0);
  });
});

describe("advertised modes", () => {
  const modes = Object.fromEntries(provider.models.map((model) => [model.id, model.mode]));
  // Ported from HBAI-Ltd/Toonflow-app packages/nodes/videoGenerationNode/src/index.vue:538-549.
  const getMatchingModes = (choice: { mode: Array<string | string[]> }, counts: { image: number; video: number; audio: number }) => choice.mode.filter((mode) => {
    const { image, video, audio } = counts;
    if (Array.isArray(mode)) return image + video + audio > 0 && Object.entries(counts).every(([type, count]) =>
      count <= Number(mode.find((item) => item.startsWith(`${type}Reference:`))?.split(":")[1] ?? 0)
    );
    if (mode === "text") return image + video + audio === 0;
    if (video || audio) return false;
    if (mode === "singleImage") return image === 1;
    if (mode === "startEndRequired") return image === 2;
    return ["endFrameOptional", "startFrameOptional"].includes(mode) && image >= 1 && image <= 2;
  });

  test("only uses mode names Toonflow's canvas recognizes", () => {
    for (const [id, list] of Object.entries(modes)) {
      for (const mode of list) {
        const ok = typeof mode === "string" ? ["text", "singleImage", "startEndRequired", "endFrameOptional", "startFrameOptional"].includes(mode) : mode.every((token) => /^(image|video)Reference:[1-9]\d?$/.test(token));
        expect({ id, mode, ok }).toEqual({ id, mode, ok: true });
      }
    }
  });

  test("matches what each model accepts", () => {
    expect(modes["minimax-h3"]).toEqual(["text", "singleImage", "startEndRequired", ["imageReference:9"], ["imageReference:9", "videoReference:3"]]);
    expect(modes["seedance-2.0-ref"]).toEqual([["imageReference:9"]]);
    expect(modes["seedance-2.5-ref"]).toEqual([["imageReference:9"]]);
    expect(modes["doubao-seedance-2-6-261215"]).toEqual(["text", "singleImage", ["videoReference:10"]]);
    for (const id of ["doubao-seedance-2-5-260628", "doubao-seedance-2-5-flash-261115", "doubao-seedance-2-0-260128", "wan-2.7"]) {
      expect(modes[id]).toEqual(["text", "singleImage"]);
    }
    expect(modes["magi-2"]).toEqual(["text", "singleImage", "startEndRequired", ["imageReference:5"]]);
    expect(JSON.stringify(provider.models)).not.toContain("startEnd\"");
  });

  test("matches standalone Seedance 2.6 video mode against media counts", () => {
    const choice = provider.models.find((model) => model.id === "doubao-seedance-2-6-261215")!;
    expect(getMatchingModes(choice, { image: 0, video: 1, audio: 0 })).toEqual([["videoReference:10"]]);
    expect(getMatchingModes(choice, { image: 0, video: 10, audio: 0 })).toEqual([["videoReference:10"]]);
    expect(getMatchingModes(choice, { image: 0, video: 11, audio: 0 })).toEqual([]);
    expect(getMatchingModes(choice, { image: 1, video: 0, audio: 0 })).toEqual(["singleImage"]);
    expect(getMatchingModes(choice, { image: 1, video: 1, audio: 0 })).toEqual([]);
    expect(getMatchingModes(choice, { image: 0, video: 1, audio: 1 })).toEqual([]);
  });

  test("MAGI-2 start/end mode submits a first and last frame", async () => {
    const captured: CapturedCall[] = [];
    await provider.generateVideo.call(context(captured), {
      model: "magi-2",
      prompt: "p",
      mode: "startEndRequired",
      firstFrame: reference,
      lastFrame: reference,
      duration: 4,
      resolution: "1080p",
      ratio: "1:1",
    });
    expect(captured[0].body).toEqual({
      model: "opendesign-plugin/magi-2",
      prompt: "p",
      duration: 4,
      resolution: "1080p",
      ratio: "1:1",
      input_reference: expect.any(String),
      last_frame: expect.any(String),
    });
  });
});

// Polling sleeps 3 s between checks; run the timers instantly so retry paths can be tested.
async function withInstantTimers<T>(run: () => Promise<T>): Promise<T> {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((handler: () => void, _ms?: number, ...args: unknown[]) => real(handler, 0, ...args)) as typeof setTimeout;
  try {
    return await run();
  } finally {
    globalThis.setTimeout = real;
  }
}

describe("status polling", () => {
  test("retries transient gateway errors and network errors", async () => {
    const captured: CapturedCall[] = [];
    const result = await withInstantTimers(() => provider.generateVideo.call(context(captured, undefined, [502, "error", 503]), { model: "magi-2", prompt: "p" }));
    expect(result[0]).toMatchObject({ mediaType: "video", mimeType: "video/mp4" });
    expect(captured.filter((call) => call.method === "GET" && !call.url.endsWith("/content"))).toHaveLength(4);
  });

  test("gives up after repeated gateway errors", async () => {
    await expect(withInstantTimers(() => provider.generateVideo.call(context([], undefined, Array(6).fill(502)), { model: "magi-2", prompt: "p" }))).rejects.toThrow("HTTP 502");
  });

  test("does not retry a missing task", async () => {
    const captured: CapturedCall[] = [];
    await expect(withInstantTimers(() => provider.generateVideo.call(context(captured, undefined, [404]), { model: "magi-2", prompt: "p" }))).rejects.toThrow("视频任务不存在或已过期");
    expect(captured.filter((call) => call.method === "GET")).toHaveLength(1);
  });
});
