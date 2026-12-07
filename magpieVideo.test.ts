import { describe, expect, test } from "bun:test";
import provider from "./magpieVideo";

type CapturedCall = { url: string; method: string; body?: unknown };

function context(captured: CapturedCall[], saved?: { current: unknown }) {
  return {
    config: { apiUrl: "http://127.0.0.1:3425/v1", apiKey: "test-key" },
    saveTaskData: async (data: unknown) => {
      if (saved) saved.current = data;
    },
    tool: {
      async fetch(url: string, init?: RequestInit) {
        const method = init?.method ?? "GET";
        captured.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (method === "POST") return Response.json({ id: "magi-2::task-1", status: "queued" });
        if (url.endsWith("/content")) {
          return new Response(Buffer.from("video-bytes"), { headers: { "content-type": "video/mp4" } });
        }
        return Response.json({ id: "magi-2::task-1", status: "completed", progress: 100 });
      },
      errorMessage(value: unknown) {
        return String(value);
      },
    },
  };
}

const reference = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };

describe("Magpie video provider", () => {
  test("ships the complete routable video model catalogue", () => {
    expect(provider.models.map((model) => model.id)).toEqual([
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
      model: "magi-2",
      prompt: "make a clip",
      duration: 5,
      resolution: "1080p",
      ratio: "16:9",
      input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      last_frame: expect.stringMatching(/^data:image\/png;base64,/),
      reference_images: [expect.stringMatching(/^data:image\/png;base64,/), expect.stringMatching(/^data:image\/png;base64,/)],
    });
    expect(captured[1].url).toBe("http://127.0.0.1:3425/v1/videos/magi-2%3A%3Atask-1");
    expect(captured[2].url).toBe("http://127.0.0.1:3425/v1/videos/magi-2%3A%3Atask-1/content");
    expect(result[0]).toMatchObject({ mediaType: "video", type: "binary", mimeType: "video/mp4" });
    expect(saved.current).toEqual({ videoId: "magi-2::task-1", apiUrl: "http://127.0.0.1:3425/v1" });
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
    expect(captured[0].body).toMatchObject({ model: "doubao-seedance-2-5-260628", duration: 4, resolution: "480p", ratio: "adaptive", input_reference: expect.any(String) });
    expect(result[0].data).toEqual(new Uint8Array(Buffer.from("video-bytes")));
    await expect(provider.generateVideo.call(context(captured), {
      model: "doubao-seedance-2-5-260628",
      prompt: "invalid",
      lastFrame: reference,
    })).rejects.toThrow("仅支持首帧图片");
  });

  test("passes unknown video ids through unchanged and resumes tasks", async () => {
    const captured: CapturedCall[] = [];
    await provider.generateVideo.call(context(captured), { model: "account/video-model", prompt: "make a clip", duration: 7 });
    expect(captured[0].body).toMatchObject({ model: "account/video-model", duration: 7 });

    const resumeCaptured: CapturedCall[] = [];
    const result = await provider.resumeTask.call(context(resumeCaptured), {
      videoId: "account/video-model::task-9",
      apiUrl: "http://127.0.0.1:3425/v1",
    });
    expect(resumeCaptured[0].url).toContain("/videos/account%2Fvideo-model%3A%3Atask-9");
    expect(result[0].mimeType).toBe("video/mp4");
  });
});
