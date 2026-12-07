import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const temporaryRoot = await mkdtemp(join(tmpdir(), "edit-proof-"));

function proofPath(name: string) {
  return join(temporaryRoot, name);
}

async function runProof(path: string) {
  return Bun.spawn(["/bin/sh", "scripts/edit-proof.sh", path], {
    cwd: process.cwd(),
    env: {
      PATH: `${temporaryRoot}:/usr/bin:/bin`,
      MAGPIE_BASE_URL: "http://127.0.0.1:3425/v1",
      MAGPIE_API_KEY: "test-key",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
}

describe("edit proof script", () => {
  test("uploads the reference as an image file form field", async () => {
    const argsPath = proofPath("curl-args");
    const imagePath = proofPath("reference.png");
    await writeFile(imagePath, "png-bytes");
    await writeFile(join(temporaryRoot, "curl"), `#!/bin/sh\nprintf '%s\\n' \"$@\" > ${JSON.stringify(argsPath)}\n`, { mode: 0o755 });
    const process = await runProof(imagePath);
    expect(await process.exited).toBe(0);
    const args = (await readFile(argsPath, "utf8")).trim().split("\n");
    expect(args).toContain("-F");
    expect(args.at(-1)).toBe(`image=@${imagePath};type=image/png`);
    expect(args).toContain("-F");
    expect(args).toContain("size=1024x1024");
  });

  test("fails loudly for a missing reference image", async () => {
    const process = await runProof(proofPath("missing.png"));
    expect(await process.exited).not.toBe(0);
    expect(await new Response(process.stderr).text()).toContain("not readable");
  });
});

afterAll(async () => {
  await rm(temporaryRoot, { recursive: true, force: true });
});
