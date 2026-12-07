import { afterAll, describe, expect, test } from "bun:test";
import imageProvider from "./magpieImage";
import videoProvider from "./magpieVideo";

type CapturedRequest = {
  method: string;
  path: string;
  authorization: string | null;
  contentType: string;
  fields?: Record<string, string>;
  fileFieldNames?: string[];
  fileNames?: string[];
};

const requests: CapturedRequest[] = [];
const imageBytes = Buffer.from("http-image");
const videoBytes = Buffer.from("http-video");
const reference = { type: "binary", data: new Uint8Array([1, 2, 3]), mimeType: "image/png" };

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    const captured: CapturedRequest = {
      method: request.method,
      path: url.pathname,
      authorization: request.headers.get("Authorization"),
      contentType: request.headers.get("Content-Type") ?? "",
    };

    if (request.method === "POST" && url.pathname === "/images/generations") {
      captured.fields = await request.json();
      requests.push(captured);
      return Response.json({ data: [{ b64_json: imageBytes.toString("base64") }] });
    }

    if (request.method === "POST" && url.pathname === "/images/edits") {
      const form = await request.formData();
      captured.fields = Object.fromEntries([...form.entries()].filter(([, value]) => typeof value === "string"));
      captured.fileFieldNames = [];
      captured.fileNames = [];
      for (const [name, value] of form.entries()) {
        if (value instanceof File) {
          captured.fileFieldNames.push(name);
          captured.fileNames.push(value.name);
        }
      }
      requests.push(captured);
      return Response.json({ data: [{ b64_json: imageBytes.toString("base64") }] });
    }

    if (request.method === "POST" && url.pathname === "/videos") {
      captured.fields = await request.json();
      requests.push(captured);
      return Response.json({ id: "task-1", status: "queued" });
    }

    if (request.method === "GET" && url.pathname === "/videos/task-1") {
      requests.push(captured);
      return Response.json({ id: "task-1", status: "completed", progress: 100 });
    }

    if (request.method === "GET" && url.pathname === "/videos/task-1/content") {
      requests.push(captured);
      return new Response(videoBytes, { headers: { "content-type": "video/mp4" } });
    }

    requests.push(captured);
    return Response.json({ error: { message: `unexpected ${request.method} ${url.pathname}` } }, { status: 404 });
  },
});

afterAll(() => {
  server.stop(true);
});

function imageUrl() {
  return `http://127.0.0.1:${server.port}`;
}

function imageContext() {
  return {
    config: { apiUrl: imageUrl(), apiKey: "test-key" },
    tool: {
      fetch: globalThis.fetch,
      errorMessage(value: unknown) {
        return String(value);
      },
    },
  };
}

function videoContext(saved?: { current: unknown }) {
  return {
    config: { apiUrl: imageUrl(), apiKey: "test-key" },
    saveTaskData: async (data: unknown) => {
      if (saved) saved.current = data;
    },
    tool: {
      fetch: globalThis.fetch,
      errorMessage(value: unknown) {
        return String(value);
      },
    },
  };
}

describe("providers over local HTTP", () => {
  test("image generation posts JSON to the local server", async () => {
    const result = await imageProvider.generateImage.call(imageContext(), {
      model: "gateway/unknown-model",
      prompt: "socket prompt",
      n: 1,
      size: "1K",
      ratio: "1:1",
    });

    expect(requests[0]).toMatchObject({
      method: "POST",
      path: "/images/generations",
      authorization: "Bearer test-key",
      contentType: "application/json",
      fields: { model: "gateway/unknown-model", prompt: "socket prompt", n: 1, size: "1K", ratio: "1:1" },
    });
    expect(result[0].data).toEqual(imageBytes);
  });

  test("single-reference edit posts multipart image over HTTP", async () => {
    const result = await imageProvider.generateImage.call(imageContext(), {
      model: "seedream-5.0",
      prompt: "edit once",
      images: [reference],
      ratio: "16:9",
    });

    expect(requests[1]).toMatchObject({
      method: "POST",
      path: "/images/edits",
      authorization: "Bearer test-key",
      fields: {
        model: "opendesign-plugin/seedream-5.0",
        prompt: "edit once",
        n: "1",
        size: "2048x1152",
      },
      fileFieldNames: ["image"],
      fileNames: ["reference1.png"],
    });
    expect(requests[1].contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(result[0].data).toEqual(imageBytes);
  });

  test("multi-reference edit posts repeated image parts over HTTP", async () => {
    const result = await imageProvider.generateImage.call(imageContext(), {
      model: "nano-banana-2",
      prompt: "edit twice",
      images: [reference, reference],
      ratio: "4:3",
    });

    expect(requests[2]).toMatchObject({
      method: "POST",
      path: "/images/edits",
      authorization: "Bearer test-key",
      fields: {
        model: "opendesign-plugin/nano-banana-2",
        prompt: "edit twice",
        n: "1",
        size: "2048x1536",
      },
      fileFieldNames: ["image[]", "image[]"],
      fileNames: ["reference1.png", "reference2.png"],
    });
    expect(requests[2].contentType).toMatch(/^multipart\/form-data; boundary=/);
    expect(result[0].data).toEqual(imageBytes);
  });

  test("video submit, poll, and content use the local HTTP API", async () => {
    const saved = { current: null as unknown };
    const result = await videoProvider.generateVideo.call(videoContext(saved), {
      model: "magi-2",
      prompt: "socket video",
      firstFrame: reference,
      duration: 5,
      resolution: "1080p",
      ratio: "16:9",
    });

    expect(requests[3]).toMatchObject({
      method: "POST",
      path: "/videos",
      authorization: "Bearer test-key",
      fields: {
        model: "opendesign-plugin/magi-2",
        prompt: "socket video",
        duration: 5,
        resolution: "1080p",
        ratio: "16:9",
        input_reference: expect.stringMatching(/^data:image\/png;base64,/),
      },
    });
    expect(requests[3].contentType).toBe("application/json");
    expect(requests[4]).toMatchObject({
      method: "GET",
      path: "/videos/task-1",
      authorization: "Bearer test-key",
    });
    expect(requests[5]).toMatchObject({
      method: "GET",
      path: "/videos/task-1/content",
      authorization: "Bearer test-key",
    });
    expect(result[0]).toMatchObject({ mediaType: "video", type: "binary", mimeType: "video/mp4" });
    expect(result[0].data).toEqual(videoBytes);
    expect(saved.current).toEqual({ videoId: "task-1", apiUrl: imageUrl() });
  });
});
