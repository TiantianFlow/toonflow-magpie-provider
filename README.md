# Toonflow Magpie providers

Toonflow media-provider adapters for a [Magpie](https://github.com/yetone/magpie) OpenAI-compatible gateway backed by OpenDesign models.

These are TypeScript provider files, not Plugin Market nodes, tools, or file extensions. Text-to-image uses `POST /v1/images/generations`; reference-image edits use `POST /v1/images/edits`; video uses `POST /v1/videos` and its status/content endpoints. Image edits require Magpie with the OpenDesign plugin 0.1.22 or compatible.

## Install

Use one of these methods:

1. In Toonflow, open **Settings → Media models** and add a custom provider from `magpieImage.ts` or `magpieVideo.ts`, either by selecting the file or pasting its source.
2. Copy the files to Toonflow's provider directory:

```text
data/providers/magpieImage.ts
data/providers/magpieVideo.ts
```

The filename must match the provider `id`. Existing providers with the same name are not overwritten.

3. In a desktop client, install from a raw GitHub URL:

```text
toonflow://install?type=provider&url=https://raw.githubusercontent.com/TiantianFlow/toonflow-magpie-provider/main/magpieImage.ts
toonflow://install?type=provider&url=https://raw.githubusercontent.com/TiantianFlow/toonflow-magpie-provider/main/magpieVideo.ts
```

Provider files must be under 2 MiB.

## Configure

In each provider, set:

- **Magpie API Base URL:** `http://127.0.0.1:3425/v1`
- **API Key:** your Magpie caller key

The adapter permits HTTP and HTTPS base URLs without credentials or URL fragments. It does not read environment variables.

## Models

The shipped lists are finite and curated so Toonflow gets capabilities immediately. Generation is generic: an image model containing `/` is passed through unchanged; a short image id is prefixed with `opendesign-plugin/`. Video model ids are passed through unchanged and validated by Magpie. For an unknown image model, the adapter uses one reference and omits edit geometry/quality; for an unknown video model, it uses one reference and lets Magpie validate capabilities.

The adapters do not set `modelsUrl`. Toonflow's refresh behavior replaces all models of a returned type, and Magpie `/v1/models` has been observed to omit OpenDesign image models. An empty or mixed response could delete useful static models or mislabel text models. Users can edit the static model array in Toonflow until a safe catalog endpoint is verified.

**Provenance:** Maintainer-verified means the maintainer has used that model through the plugin. Catalogue-only means the row comes from plugin/public catalogue data and still needs a live account check.

### Image models

| Model | Modes | References | Sizes | Ratios | Provenance |
| --- | --- | ---: | --- | --- | --- |
| `seedream-5.5` | text, single image | 1 | `1K`, `2K` | `1:1` | Maintainer-verified |
| `seedream-5.0` | text, images | 5 | `1K`, `2K` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Maintainer-verified |
| `seedream-5.0-pro` | text, images | 5 | `1K`, `2K` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Catalogue-only |
| `seedream-5.0-flash` | text, images | 10 | `1K`, `1.5K`, `2K` | none for edits | Catalogue-only |
| `nano-banana-2` | text, images | 5 | `1K`, `2K` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Maintainer-verified |
| `nano-banana-2-lite` | text, images | 5 | `1K` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Catalogue-only |
| `gpt-image-2` | text, images | 5 | `1K`, `2K` | `1:1`, `4:3`, `3:4`, `16:9`, `9:16` | Maintainer-verified |
| `gpt-image-2.6-flare` | text, images | 16 | `1K` | none for edits | Catalogue-only, live-unconfirmed |
| `gpt-image-2.6-sunburst` | text, images | 16 | `1K` | none for edits | Catalogue-only, live-unconfirmed |

The public catalogue currently reports 5 references for GPT Image 2.6 Flare/Sunburst while the plugin seed reports 16. The adapter ships 16; verify the live account value before relying on the higher cap.

## Image usage

Text-only requests call `/images/generations` and may include `n`, `size`, `ratio`, `quality`, and extra fields passed by Toonflow.

An edit is a prompt plus reference images. It calls `/images/edits` as multipart with `image` for one reference or repeated `image[]` fields for several. Reference images must be PNG, JPEG, or WebP and at most 50 MiB. Masks are not supported.

Text-only requests forward `size` and `ratio` to OpenDesign unchanged. In live checks, Seedream 5.0 text-to-image needs a size tier of `2K` (a request with no size or `1K` returned HTTP 400), and the OpenDesign text endpoint did not honor `ratio` for Seedream 5.0 or Nano Banana 2 (outputs came back square or at the model's default shape). Seedream 5.5, Nano Banana 2, and GPT Image 2 generated with no size. Reference edits are not affected: the adapter resolves their geometry itself, as described below.

### Edit geometry

OpenDesign edit profiles are `ratio@tier` pairs. A supplied `auto` ratio omits geometry. For known profile-bearing short or `opendesign-plugin/` ids, the adapter sends one `size` field: a supported tier alone when no ratio is supplied, or pixel dimensions encoding a valid ratio/tier pair when a ratio is supplied. Unknown model ids use conservative defaults and omit geometry. It never sends both a tier and a ratio and never crops a reference.

| Model | Supported edit pairs | Unsupported Toonflow ratios |
| --- | --- | --- |
| Seedream 5.5 | `1:1@1K`, `1:1@2K` | every non-square ratio maps to `1:1` |
| Seedream 5.0 | all five ratios at `2K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Seedream 5.0 Pro | `1:1@1K`; all five ratios at `2K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Seedream 5.0 Flash | none | no geometry or quality |
| Nano Banana 2 | five ratios at `1K` and `2K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| Nano Banana 2 Lite | five ratios at `1K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| GPT Image 2 | `1:1`, `4:3`, `3:4` at `1K`; five ratios at `2K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| GPT Image 2.6 Flare / Sunburst | none | no geometry; supported quality is kept |

Seedream 5.5 edits are square-only. Use Seedream 5.0, Nano Banana 2, or GPT Image 2 for non-square edits. The output ratio may differ from the requested ratio after mapping.

GPT Image 2, 2.6 Flare, and 2.6 Sunburst support edit quality `high`, `low`, or `medium`. Other image models omit edit quality.

## Video usage

Video requests call `POST /videos`, poll `GET /videos/{id}`, and download `GET /videos/{id}/content`. A first frame is passed as `input_reference`; MAGI-2 can also use `last_frame` and `reference_images`. URLs are not downloaded for references—send base64 or binary image data. Status polling retries up to five consecutive gateway (HTTP 429/502/503/504) or network errors before giving up, and waits up to 15 minutes for a task.

**What Toonflow's canvas offers.** The canvas picks a mode from the number of images wired into the node: `text` for none, `singleImage` for one, `startEndRequired` for exactly two (sent as first and last frame), and a `imageReference:N` mode for up to N reference images. A mode name outside that set is never offered, and a reference mode must be written as an array (`["imageReference:5"]`), not a string.

| Model | Modes advertised | Duration | Resolutions | Ratios | Images | Audio | Provenance |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| Seedance 2.5 | `text`, `singleImage` | 4–30s | 480p/720p/1080p | adaptive, 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 1 (first frame) | unknown | First frame verified live |
| Seedance 2.5 Flash | `text`, `singleImage` | 4–30s | 480p/720p | adaptive, 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 1 (first frame) | unknown | First frame verified live |
| Seedance 2.0 | `text`, `singleImage` | 4–30s | 480p/720p/1080p/4k | 16:9, 9:16, 1:1 | 1 (first frame) | unknown | Catalogue-only |
| Wan 2.7 | `text`, `singleImage` | 2–15s | 720p/1080p | adaptive, 16:9, 9:16, 1:1, 4:3, 3:4 | 1 (first frame) | unknown | First frame verified live |
| MAGI-2 | `text`, `singleImage`, `startEndRequired`, `["imageReference:5"]` | 4–5s | 1080p | 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 5 | native synchronized | Verified live: text, 1 and 2 image references, first+last frame |

**First-frame models (Seedance, Wan).** Toonflow's `singleImage` mode delivers its one still in `images[]`; the adapter sends it as the first frame (`input_reference`). More than one image is refused ("仅支持 1 张首帧图片"), and so is a last frame, because Open Design does not take one for these models. Open Design makes a first-frame video follow the frame's own aspect ratio, and Seedance rejects a fixed ratio next to a first frame (HTTP 400 `invalid_request`). When the node picked a fixed ratio such as 9:16 or 16:9, the adapter therefore sends `adaptive` (or omits `ratio` for a model that has no `adaptive` option); text-to-video keeps the chosen ratio.

**MAGI-2.** `singleImage` and `["imageReference:5"]` send the stills as reference images; `startEndRequired` sends the first and last frame.

### Reference videos and audio are not supported

These providers can use images as references but not videos or audio. Open Design's media API takes only `images` with the roles `first_frame`, `last_frame` and `reference`, and Magpie's OpenDesign plugin has no field for a reference video or reference audio. Toonflow therefore shows "当前模型没有适合这些参考素材的生成模式" (no suitable generation mode for these references) when a video node has a video or audio reference wired in, and the adapter refuses such a request itself if one reaches it. This applies to every shipped model; the modes declared in `magpieVideo.ts` match what Open Design accepts, so none claims video input.

What works today:

- **MAGI-2:** up to 5 image references (`imageReference:5`), or a first and last frame (`startEndRequired`). Use it for "these characters/frames" prompts. It does not follow the motion of a source video.
- **Seedance 2.x and Wan 2.7:** one first-frame image (the `singleImage` mode), plus text.
- **Video-to-video or reference-video generation:** pick a model from another Toonflow provider that declares `videoReference` modes, or connect an upstream that accepts reference videos (for example a Volcengine Ark key behind Magpie for Seedance). This repository does not add that route.

MAGI-2 always generates native synchronized audio; `generate_audio: false` is refused. Other models pass `generate_audio` through when provided.

## Live edit proof

Run this against your own Magpie gateway after putting a small PNG at `reference.png`:

```sh
set -euo pipefail
: "${MAGPIE_BASE_URL:?Set MAGPIE_BASE_URL}"
: "${MAGPIE_API_KEY:?Set MAGPIE_API_KEY}"

curl --fail-with-body -sS "$MAGPIE_BASE_URL/images/edits" \
  -H "Authorization: Bearer $MAGPIE_API_KEY" \
  -F 'model=opendesign-plugin/seedream-5.5' \
  -F 'prompt=smoke test' \
  -F 'size=1024x1024' \
  -F 'image=@reference.png;type=image/png'
```

Repeat for a non-square profile with Seedream 5.0 by replacing the model and `size` with `opendesign-plugin/seedream-5.0` and `2048x1152`.

## Troubleshooting

- **HTTP 401:** check the Magpie caller key. It is not an OpenDesign account credential.
- **HTTP 404 on `/images/edits`:** your Magpie gateway is missing the OpenDesign image-edit plugin or uses a version older than 0.1.22.
- **Redirect or host errors:** use a reachable Magpie base URL with HTTP or HTTPS and no credentials or fragment.
- **HTTP 413 or reference-size errors:** reduce the number or size of references; each image is limited to 50 MiB.
- **Unsupported model:** use a shipped model or a full gateway model id containing `/`.
- **Empty or incorrect model list after refresh:** restore the static models. `modelsUrl` is intentionally disabled because `/v1/models` may omit OpenDesign image models.
- **GPT Image 2 edit HTTP 504:** the plugin's edit poll can time out after about 50 seconds while the edit may still finish on OpenDesign. Check OpenDesign before resubmitting because retrying can create a duplicate edit.

## Validation

With Bun installed:

```sh
bun test
bun run scripts/validate.ts
```

## License

MIT
