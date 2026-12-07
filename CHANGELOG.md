# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Documentation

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
