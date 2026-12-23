# Engines and models

`rn-af-identity-ocr` does **not** use Tesseract. It routes by document type to one of two on-device engines (same approach as `af-identity-scanner`).

## Script routing

| API | Script | Engine |
|-----|--------|--------|
| `scanETazkiraFront` | `persian` | PP-OCRv5 (`arabic_PP-OCRv5_mobile_rec` — includes Persian/Pashto) |
| `scanPaperTazkira` | `persian` | PP-OCRv5 (`arabic_PP-OCRv5_mobile_rec` — includes Persian/Pashto) |
| `scanETazkiraBack` | `latin` | ML Kit (Android) / Vision (iOS) |
| `scanPassport` | `latin` | ML Kit (Android) / Vision (iOS) |
| `classifyDocument` | — | ONNX document classifier |

`ScanOptions.manipulateColors` only toggles native B&W preprocess. It does **not** change which engine runs.

## Latin

- **Android:** `com.google.mlkit:text-recognition` via `InputImage.fromFilePath` (EXIF applied; **no downscale** when `manipulateColors` is off — same as `af-identity-scanner`)
- **iOS:** `VNRecognizeTextRequest` at `.accurate`, `usesLanguageCorrection = false`, full-resolution `UIImage(contentsOfFile:)` + EXIF orientation

Passport / e-Tazkira back use this path. Opting into `{ manipulateColors: true }` still runs B&W (+ optional downscale) before Latin OCR.

## Persian / Pashto (PP-OCR arabic-family)

Paddle does **not** ship a separate `persian_*.onnx`. Persian and Pashto are covered by the official **`arabic_PP-OCRv5_mobile_rec`** model (Arabic-script family: Arabic, Persian, Urdu, Pashto, …).

Front and paper scanners request script `persian`; native still loads that same ONNX + `ppocrv5_arabic_dict.txt` (charset includes `پ چ گ ی` and Pashto letters like `ټ ږ ګ ڼ`).

| File | Role | Approx size |
|------|------|-------------|
| `PP-OCRv5_mobile_det.onnx` | Text detection | ~4.7 MB |
| `arabic_PP-OCRv5_mobile_rec.onnx` | Line recognition (Arabic-script family + English) | ~7.7 MB |
| `ppocrv5_arabic_dict.txt` | CTC charset | small |

Locations in this repo:

- Source / shared (dev only, not shipped in the published package): [`assets/models/`](../assets/models/)
- Android assets (published): `android/src/main/assets/models/`
- iOS pod resources (published): `ios/models/`

Detection uses a probability heatmap (axis-aligned boxes). Recognition crops each box to height 48 and CTC-decodes. RTL lines are whole-string reversed after decode.

## Preprocess (this package only)

Before either engine:

1. Downscale longest side ≤ 2000px
2. Optional grayscale + fixed threshold → black text on white (`manipulateColors`, default `false`)
3. Save PNG → `processedImageUri`

PP-OCR expects ImageNet-normalized RGB. Default leaves color as-is; pass `{ manipulateColors: true }` to force B&W.

## Passport / e-Tazkira back MRZ

`scanPassport` and `scanETazkiraBack` run Latin OCR then the same TS flow as `af-identity-scanner`:

1. `locateMrz` — bottom chevron lines (TD3 = 2×44 passport, TD1 = 3×30 e-Tazkira back), with merges/splits repaired
2. `parseMrz` — `mrz` package + check-digit autocorrect → structured fields
   (TD1 `optional1` is surfaced as `personalNumber`)

See `src/mrz/locate.ts` and `src/mrz/parse.ts`.


There is no tessdata download flow. Latin coverage is fixed by ML Kit / Vision. Arabic coverage is fixed by the bundled PP-OCR arabic rec model and dict. Extending scripts means swapping or fine-tuning those models in a fork — not adding `.traineddata` packs.

## Document classifier

`classifyDocument(imageUri)` runs the bundled `documentClassifier.onnx` through the package's existing ONNX Runtime, with a separate lazily loaded session from the OCR sessions. It returns raw logits to TypeScript, where softmax and label mapping are applied once.

- **Input:** `input`, float32 `[1, 3, 224, 224]`, NCHW
- **Output:** `logits`, float32 `[1, 5]`
- **Preprocessing:** apply orientation, RGB, direct antialiased bilinear resize to 224×224 (no crop), scale to `[0, 1]`, ImageNet normalize
- **Labels:** `af_e_tazkira_front`, `af_e_tazkira_back`, `af_paper_tazkira`, `af_passport_biodata`, `invalid`
- **Android:** `DocumentClassifierEngine.kt`, model in `android/src/main/assets/models/`
- **iOS:** `DocumentClassifierEngine.swift` + `AfDocumentClassifierRunner`, model in `ios/models/`

The model is loaded lazily and reused across calls. Decode, preprocessing, and inference run off the UI thread and honor image orientation. Unreadable images, missing models, inference failures, and malformed output reject the promise.

## Live photo face validation

`validateLivePhotoFace` is separate from document OCR. It answers: “does this image contain at least one face?”

| Platform | API | Notes |
|----------|-----|-------|
| Android | ML Kit `FaceDetection` (`com.google.mlkit:face-detection`) | Fast mode, min face size 15% of frame; bundled model (~6 MB) |
| iOS | `VNDetectFaceRectanglesRequest` | Uses observation confidence vs `minConfidence` (default 0.5) |

Flow:

1. Load image from local URI (EXIF orientation respected on iOS)
2. Run native face detector
3. Return `status: 'face'` when at least one face passes, else `'no_face'`
4. Include optional primary-face `confidence` and normalized `box`

This is **not** liveness detection, face matching, or anti-spoofing — only on-device face presence.

## See also

- [README.md](../README.md) — install, scan APIs, face validation, troubleshooting
- [ONNX_RUNTIME.md](ONNX_RUNTIME.md) — pinned iOS ONNX Runtime 1.20.0 pods, provenance, migration
- [assets/models/README.md](../assets/models/README.md)
