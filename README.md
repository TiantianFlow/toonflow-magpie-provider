# Toonflow Magpie providers

Media-provider adapters that let [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) call a [Magpie](https://github.com/yetone/magpie) OpenAI-compatible gateway for image and video generation.

These are **media providers** (TypeScript files installed into Toonflow's `data/providers/` directory). They are not Plugin Market nodes, tools, skills, agents, or file extensions. The official Plugin Market does not accept provider `.ts` files.

| File | Provider id | Version | Models |
| --- | --- | --- | --- |
| `magpieImage.ts` | `magpieImage` | 1.1.1 | Seedream 5.5, Seedream 5.0, Seedream 5.0 Pro, Seedream 5.0 Flash, Nano Banana 2, Nano Banana 2 Lite, GPT Image 2.0, GPT Image 2.6 Flare / Sunburst |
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

## Image edit geometry

Magpie OpenDesign edits accept only model-specific ratio/tier profiles. The connector sends one `size` field: a standalone supported tier when no ratio is requested, or pixel dimensions that encode the supported ratio/tier pair when a ratio is requested. For models without an edit profile, it omits edit geometry; GPT Image 2.6 Flare and Sunburst can still send supported quality, while Seedream 5.0 Flash omits quality. Seedream 5.5 edits are square-only; use Seedream 5.0, Nano Banana 2, or GPT Image 2 for non-square edits. The output ratio can differ from the requested ratio when it is mapped.

| Model | Edit profiles | Unsupported Toonflow ratios |
| --- | --- | --- |
| Seedream 5.5 | `1K` and `2K`: `1:1` | every non-square ratio maps to `1:1` |
| Seedream 5.0 | `2K`: `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Seedream 5.0 Pro | `1K`: `1:1`; `2K`: `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Seedream 5.0 Flash | none | no geometry or quality is sent |
| Nano Banana 2 | `1K` and `2K`: `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Nano Banana 2 Lite | `1K`: `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| GPT Image 2 | `1K`: `1:1`, `4:3`, `3:4`; `2K`: `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| GPT Image 2.6 Flare / Sunburst | none | no geometry is sent; supported quality is kept |

Reference-image limits for image edits: Seedream 5.5 accepts 1; Seedream 5.0 family and Nano Banana 2 family accept up to 5 except Seedream 5.0 Flash (10); GPT Image 2 accepts up to 5; GPT Image 2.6 Flare and Sunburst accept up to 16. Masks are not supported. MAGI-2 supports 4 or 5 second 1080p clips with native audio, and up to 5 reference images.

## Troubleshooting

- **GPT Image 2 edit returns HTTP 504:** the plugin's edit poll can time out after about 50 seconds, while the edit may still finish on OpenDesign. Check your OpenDesign account before resubmitting; retrying can create a duplicate edit.

## License

MIT
