# Toonflow Magpie providers

Media-provider adapters that let [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) call a [Magpie](https://github.com/yetone/magpie) OpenAI-compatible gateway for image and video generation.

These are **media providers** (TypeScript files installed into Toonflow's `data/providers/` directory). They are not Plugin Market nodes, tools, skills, agents, or file extensions. The official Plugin Market does not accept provider `.ts` files.

| File | Provider id | Version | Models |
| --- | --- | --- | --- |
| `magpieImage.ts` | `magpieImage` | 1.1.0 | Seedream 5.5, Nano Banana 2, GPT Image 2.0, Seedream 5.0 |
| `magpieVideo.ts` | `magpieVideo` | 1.0.0 | MAGI-2 |

## Install

1. Open Toonflow **Settings → Media models** and add a custom provider from each `.ts` file in this repository.
2. Or copy the files into the Toonflow data directory as `data/providers/magpieImage.ts` and `data/providers/magpieVideo.ts`. The filename must match the provider id (`<id>.ts`). Existing providers with the same name are not overwritten.
3. After this repository is public, a desktop client can also install from a raw file URL:

```text
toonflow://install?type=provider&url=https://raw.githubusercontent.com/<owner>/<repo>/<ref>/magpieImage.ts
```

Provider files must be at most 2 MB.

## Configure

In the provider settings, fill in:

- **Magpie API Base URL:** `http://127.0.0.1:3425/v1` (replace this with your Magpie `/v1` endpoint)
- **API Key:** your Magpie caller key (not stored in this repository)

Image edits (a prompt plus one or more reference images) go to `POST /v1/images/edits` and need a Magpie OpenDesign plugin **0.1.21 or later**. Text-only image generation uses `POST /v1/images/generations`. MAGI-2 video uses `POST /v1/videos` and related status/content endpoints.

Reference-image limits for image edits: Seedream 5.5 accepts 1 reference; the others accept up to 5. Masks are not supported. MAGI-2 supports 4 or 5 second 1080p clips with native audio, and up to 5 reference images.

## License

MIT
