# Toonflow Magpie providers

Toonflow media-provider adapters for a [Magpie](https://github.com/yetone/magpie) OpenAI-compatible gateway backed by OpenDesign and Cephalon video models.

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

The shipped lists are finite and curated so Toonflow gets capabilities immediately. Image generation keeps its existing curated/pass-through behavior. Video generation is allowlisted: every shipped video ID has one fixed Magpie destination, and unknown or raw provider IDs are rejected locally. This prevents a bare `seedance-2.0`, arbitrary `cephalon-plugin/...`, `group/...`, or other unknown ID from bypassing the image-role checks.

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
| `nano-banana-3` | images (edit only) | 5 | `2K` (edits) | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Maintainer-verified (edit); text-to-image returns HTTP 400 upstream |
| `nano-banana-3-lite` | text, images | 5 | text `1K`, `2K`; edits `2K` | `1:1`, `16:9`, `9:16`, `4:3`, `3:4` | Maintainer-verified |
| `gpt-image-2` | text, images | 5 | `1K`, `2K` | `1:1`, `4:3`, `3:4`, `16:9`, `9:16` | Maintainer-verified |
| `gpt-image-2.6-flare` | text, images | 16 | `1K` | none for edits | Catalogue-only, live-unconfirmed |
| `gpt-image-2.6-sunburst` | text, images | 16 | `1K` | none for edits | Catalogue-only, live-unconfirmed |

The public catalogue currently reports 5 references for GPT Image 2.6 Flare/Sunburst while the plugin seed reports 16. The adapter ships 16; verify the live account value before relying on the higher cap.

## Image usage

Text-only requests call `/images/generations` and may include `n`, `size`, `ratio`, `quality`, and extra fields passed by Toonflow.

An edit is a prompt plus reference images. It calls `/images/edits` as multipart with `image` for one reference or repeated `image[]` fields for several. Reference images must be PNG, JPEG, or WebP and at most 50 MiB. Masks are not supported.

Text-only requests forward `size` and `ratio` to OpenDesign unchanged. In live checks, Seedream 5.0 text-to-image needs a size tier of `2K` (a request with no size or `1K` returned HTTP 400), and the OpenDesign text endpoint did not honor `ratio` for Seedream 5.0 or Nano Banana 2 (outputs came back square or at the model's default shape). Seedream 5.5, Nano Banana 2, and GPT Image 2 generated with no size. Reference edits are not affected: the adapter resolves their geometry itself, as described below.

Nano Banana 3 text-to-image is rejected upstream by OpenDesign (HTTP 400 for every size/ratio tried), so the adapter lists it for image modes only and refuses a reference-free request locally. Nano Banana 3 Lite text-to-image ignores `ratio`, so the adapter converts ratio plus tier (`1K` = 1024 px long side, `2K` = 2048 px) into a pixel `size`; OpenDesign snaps it to a multiple of 32. Output sizes of Nano Banana 3 edits can exceed the request (a 16:9 request returned 2816x1584).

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
| Nano Banana 3 / 3 Lite | five ratios at `2K` only (`1K` pixel sizes are rejected) | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9`; a `1K` request is sent at `2K` |
| GPT Image 2 | `1:1`, `4:3`, `3:4` at `1K`; five ratios at `2K` | `3:2` → `4:3`, `2:3` → `3:4`, `21:9` → `16:9` |
| GPT Image 2.6 Flare / Sunburst | none | no geometry; supported quality is kept |

Seedream 5.5 edits are square-only. Use Seedream 5.0, Nano Banana 2, or GPT Image 2 for non-square edits. The output ratio may differ from the requested ratio after mapping.

GPT Image 2, 2.6 Flare, and 2.6 Sunburst support edit quality `high`, `low`, or `medium`. Other image models omit edit quality.

### Video routing

Video requests call `POST /videos`, poll `GET /videos/{id}`, and download `GET /videos/{id}/content`. Each video model is routed by this fixed table before a request is submitted:

| Toonflow model | Magpie destination | Modes |
| --- | --- | --- |
| `minimax-h3` | `cephalon/minimax-h3` | text, first/last frame, up to 9 references |
| `seedance-2.0-ref` | `cephalon/seedance-2.0` | up to 9 references only |
| `seedance-2.5-ref` | `cephalon/seedance-2.5` | up to 9 references only |
| `doubao-seedance-2-6-261215` | `opendesign-plugin/doubao-seedance-2-6-261215` | text, single image, up to 10 reference videos |
| `doubao-seedance-2-5-260628` | `opendesign-plugin/doubao-seedance-2-5-260628` | text, single image |
| `doubao-seedance-2-5-flash-261115` | `opendesign-plugin/doubao-seedance-2-5-flash-261115` | text, single image |
| `doubao-seedance-2-0-260128` | `opendesign-plugin/doubao-seedance-2-0-260128` | text, single image |
| `wan-2.7` | `opendesign-plugin/wan-2.7` | text, single image |
| `magi-2` | `opendesign-plugin/magi-2` | text, single image, start/end, up to 5 references |

The connector validates model, mode, media roles, duration, resolution, and ratio before calling Magpie. Reference media must be binary or base64 data; URLs are not downloaded. H3 image-only references and the Cephalon Seedance reference routes send only `reference_images`, never `input_reference`, `last_frame`, or a generic `content` array, and reject mixed image/frame inputs. H3 mixed references instead send `content` with explicit `reference_image` and `reference_video` roles and still refuse frames. A first/last-frame route sends only `input_reference` and `last_frame`, never `reference_images`. There is no provider failover: a failed Cephalon reference request is never resubmitted as plain image-to-video or to OpenDesign, and a failed OpenDesign request is never resubmitted to Cephalon.

## Video usage

A first frame is passed as `input_reference`; MAGI-2 and MiniMax H3 can also use `last_frame` and `reference_images` in their matching modes. MiniMax H3 refuses any mixture of `firstFrame` or `lastFrame` with `images[]`. URLs are not downloaded for references—send base64 or binary image data. Status polling retries up to five consecutive gateway (HTTP 429/502/503/504) or network errors before giving up, and waits up to 15 minutes for a task.

**What Toonflow's canvas offers.** The canvas picks a mode from the number of images wired into the node: `text` for none, `singleImage` for one, `startEndRequired` for exactly two (sent as first and last frame), and a `imageReference:N` mode for up to N reference images. A mode name outside that set is never offered, and a reference mode must be written as an array (`["imageReference:5"]`), not a string.

| Model | Modes advertised | Duration | Resolutions | Ratios | Images | Audio | Provenance |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| Seedance 2.6 | `text`, `singleImage`, `["videoReference:10"]` | 4–30s | 720p/1080p/4K | adaptive, 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 1 (first frame) | unknown | Binary/base64 reference videos only, up to 10 |
| Seedance 2.5 | `text`, `singleImage` | 4–30s | 480p/720p/1080p | adaptive, 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 1 (first frame) | unknown | OpenDesign first-frame image-to-video verified live |
| Seedance 2.5 Flash | `text`, `singleImage` | 4–30s | 480p/720p | adaptive, 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 1 (first frame) | unknown | First frame verified live |
| Seedance 2.0 | `text`, `singleImage` | 4–30s | 480p/720p/1080p/4k | 16:9, 9:16, 1:1 | 1 (first frame) | unknown | Catalogue-only |
| Wan 2.7 | `text`, `singleImage` | 2–15s | 720p/1080p | adaptive, 16:9, 9:16, 1:1, 4:3, 3:4 | 1 (first frame) | unknown | First frame verified live |
| MAGI-2 | `text`, `singleImage`, `startEndRequired`, `["imageReference:5"]` | 4–5s | 1080p | 16:9, 4:3, 1:1, 3:4, 9:16, 21:9 | 5 | native synchronized | Verified live: text, 1 and 2 image references, first+last frame |

| Reference model | Modes advertised | Duration | Resolutions | Ratios | Images | Videos | Notes |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| MiniMax H3 | `text`, `singleImage`, `startEndRequired`, `["imageReference:9"]`, `["imageReference:9", "videoReference:3"]` | 4–15s | `768P`, `2K` | `adaptive`, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16` | 9 | 3 | Text sends `seconds` and a concrete ratio; frame requests force `adaptive`; image-only and mixed image/video references allow all ratios. |
| Seedance 2.0 (Reference) | `["imageReference:9"]` | 4–15s | `720P`, `1080P`, `4K` | `adaptive`, `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9` | 9 | 0 | Reference-only; sends `seconds`. |
| Seedance 2.5 (Reference) | `["imageReference:9"]` | 4–30s | `720P`, `1080P` | `adaptive`, `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9` | 9 | 0 | Reference-only; sends `seconds`. |

**First-frame models (Seedance, Wan).** Toonflow's `singleImage` mode delivers its one still in `images[]`; the adapter sends it as the first frame (`input_reference`). More than one image is refused ("仅支持 1 张首帧图片"), and so is a last frame, because Open Design does not take one for these models. Open Design makes a first-frame video follow the frame's own aspect ratio, and Seedance rejects a fixed ratio next to a first frame (HTTP 400 `invalid_request`). When the node picked a fixed ratio such as 9:16 or 16:9, the adapter therefore sends `adaptive` (or omits `ratio` for a model that has no `adaptive` option); text-to-video keeps the chosen ratio.

**MAGI-2.** `singleImage` and `["imageReference:5"]` send the stills as reference images; `startEndRequired` sends the first and last frame.

**MiniMax H3.** Text sends `seconds` (never `duration`) and a concrete ratio, never `adaptive`. First/last-frame requests force `adaptive` and reject identical first/last bytes. The image-only reference mode sends `reference_images` in input order and does not accept videos. Toonflow's mixed reference mode checks upper bounds only, so the connector accepts the full 0–9 image × 0–3 video envelope with at least one item. It sends `content` with explicit `reference_image` and `reference_video` roles and cannot be mixed with frames. Reference videos must be base64 or binary MP4/MOV; when a base64 video uses a `data:` URI, its actual MIME must also be MP4/MOV and must agree with any declared `mimeType`. Audio is still refused because Toonflow cannot supply the audio duration this connector requires.

**Cephalon Seedance reference rows.** The two extra picker rows accept only `["imageReference:9"]` and 1–9 binary/base64 images. They never accept first/last frames, videos, audio, or arbitrary `other` fields. They send `seconds`, `reference_images`, and the exact uppercase Cephalon resolution.

### Reference videos and audio outside H3 mixed references

These OpenDesign/plain-model providers can use images as references but not videos or audio, except Seedance 2.6's standalone reference-video mode. Seedance 2.6 accepts one to ten binary or base64 videos in a top-level `videos` array. Each decoded video is limited to 8,000,000 bytes and the decoded total is limited to 16,000,000 bytes. Inline reference-video values require Magpie redaction to be disabled because they are carried in `Extra`. The plugin owns the `@Video` prompt policy. It appends a missing `@Video 1` marker for one video and refuses multiple videos when the prompt names none. URL media inputs remain refused in this Toonflow adapter. Existing first-frame image fields can be sent alongside videos. MiniMax H3 remains the other shipped exception with its mixed-reference image/video envelope, while H3 audio remains unsupported. Open Design's Seedance currently refuses a last frame, so plain Seedance rows other than 2.6 remain text/single-image only.

What the current connector offers:

- **MAGI-2:** up to 5 image references (`imageReference:5`), or a first and last frame (`startEndRequired`). Use it for "these characters/frames" prompts. It does not follow the motion of a source video.
- **MiniMax H3:** text, first/last frame, up to 9 image references (`imageReference:9`), or the full Toonflow mixed-reference envelope of 0–9 images plus 0–3 videos with at least one item. Live Toonflow validation passed for one image reference at 768P and four seconds.
- **Seedance 2.0/2.5 (Reference):** up to 9 image references (`imageReference:9`). Live Toonflow validation passed for one image reference at 720P, four seconds, and 16:9.
- **Seedance 2.0/2.5 and Wan 2.7:** one first-frame image (the `singleImage` mode), plus text.
- **Video-to-video or reference-video generation outside H3 and Seedance 2.6:** pick a model from another Toonflow provider that declares `videoReference` modes, or connect an upstream that accepts reference videos (for example a Volcengine Ark key behind Magpie for Seedance). Other routes in this repository do not add that capability.

MAGI-2 always generates native synchronized audio; `generate_audio: false` is refused. Other plain models pass `generate_audio` through when provided. MiniMax H3 and Cephalon reference rows reject `generateAudio` because their connector route does not advertise audio control.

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
- **Unsupported model:** use a shipped video model. Direct video model passthrough is disabled on purpose.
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
