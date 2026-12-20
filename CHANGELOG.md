# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 1.5.2 - 2026-12-19

### Added

- Add Seedance 2.6 reference-video input through provider version 1.4.3. Binary and base64 videos are sent as ordered data URLs with 8,000,000-byte per-video and 16,000,000-byte total decoded limits.

## 1.5.1 - 2026-12-19

### Added

- Add Seedance 2.6 (`doubao-seedance-2-6-261215`, video provider 1.4.2) routed to `opendesign-plugin/doubao-seedance-2-6-261215`, for text and single-image (first frame) generation at 4–30s and 720p/1080p/4K. Reference video is not supported through this adapter.

## 1.5.0 - 2026-12-08

### Added

- Add Nano Banana 3 (image edit only; OpenDesign rejects its text-to-image) and Nano Banana 3 Lite (text-to-image and edit) with `2K`-only edit profiles for five ratios and a five-reference cap.

### Changed

- Send Nano Banana 3 Lite text-to-image geometry as a pixel `size`, because OpenDesign ignores `ratio` for it.
- Refuse reference-free Nano Banana 3 requests locally with an explanatory error.

## 1.4.1 - 2026-12-07

### Added

- Add a mixed MiniMax H3 reference mode for 0–9 binary/base64 images and 0–3 binary/base64 MP4/MOV videos with at least one item, mapped to explicit `reference_image` and `reference_video` roles.

### Fixed

- Keep MiniMax H3 image-only references on their existing `reference_images` route, reject any supplied video in that mode, validate the actual MIME of base64 video data URIs, and accept the mixed-reference count envelope Toonflow's upper-bound matcher offers.

## 1.4.0 - 2026-12-07

### Added

- Add MiniMax H3 for text, first/last-frame, and 1–9 reference-image video generation, with `seconds`, Cephalon resolution casing, concrete text ratios, and an adaptive frame ratio.
- Add fixed reference-only Seedance 2.0 and 2.5 picker rows for Cephalon, accepting only one to nine binary/base64 images.

### Changed

- Route every video request through a fixed allowlisted model table and reject unknown or raw provider IDs before network submission.
- Send provider-qualified OpenDesign IDs for existing Seedance, Wan, and MAGI-2 requests.

### Security

- Validate image roles, media types, modes, and provider-specific request shapes before any network call.
- Look up fixed video models with own properties only and reject H3 frame requests that also contain `images[]` before network call.
- Preserve no-failover behavior across OpenDesign and Cephalon video providers.

### Documentation

- Document the fixed video routes, safety predicate, capability rows, and OpenDesign Seedance last-frame limitation.
- Confirm live Toonflow validation for MiniMax H3 reference images, Cephalon Seedance 2.0/2.5 reference images, and OpenDesign Seedance 2.5 first-frame image-to-video.

## 1.3.0 - 2026-12-07

### Fixed

- Seedance 2.x and Wan 2.7 accept the single still Toonflow's `singleImage` mode puts in `images[]` as their first frame (`input_reference`) instead of refusing it with "仅支持首帧图片". More than one image, or a last frame, still gets a clear error.
- First-frame video no longer sends a fixed ratio to Seedance: Open Design returned HTTP 400 `invalid_request` for a first frame next to `ratio` 16:9 (and any other fixed ratio). The adapter sends `adaptive`, or omits `ratio` for a model without that option.
- MAGI-2 advertised `startEnd`, which Toonflow's canvas does not recognize; it now advertises `startEndRequired`. Its reference mode is now the array `["imageReference:5"]` Toonflow expects, so the canvas can offer it.
- Status polling retries up to five consecutive HTTP 429/502/503/504 or network errors instead of failing a running paid task on one gateway error.

### Documentation

- Document the modes Toonflow's canvas offers, each model's advertised modes, and the first-frame and ratio behavior above.

- Document that reference videos and reference audio are not supported by Open Design's media API, why Toonflow reports no suitable generation mode for them, and the supported image-reference alternatives.

## 1.2.0 - 2026-12-07

### Added

- Curated capability rows for all nine catalogued image models and five routable video models.
- Generic pass-through for full image and video model ids, with safe defaults for unknown image models.
- Offline mock tests for image generation, single- and multi-reference edits, and video submit/poll/content/resume flows.

### Fixed

- Image edit geometry now resolves deterministic ratio/tier profile pairs and never combines a tier with a ratio.
- GPT Image 2 and GPT Image 2.6 edits retain supported quality; Seedream 5.0 Flash remains geometry- and quality-free.

## 1.1.0 - 2026-12-07

### Added

- Image edit support through the multipart `/v1/images/edits` API.

## 1.0.0 - 2026-12-07

### Added

- Initial image and video providers for Magpie.
