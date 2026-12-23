# rn-af-identity-ocr

On-device OCR for **Afghan identity documents** in React Native / Expo:

- e-Tazkira front / back
- Paper Tazkira
- Afghan passport
- Offline **document-type classification** (e-Tazkira front/back, paper Tazkira, passport biodata, invalid)
- **Live photo face validation** (signup / liveness-style checks)

Uses the same dual-engine approach as `af-identity-scanner`:

| Script | Engine | Used for |
|--------|--------|----------|
| **Persian** | PP-OCRv5 arabic-family ONNX (includes Persian / Pashto) | e-Tazkira front, paper Tazkira |
| **Latin** | ML Kit (Android) / Vision (iOS) | e-Tazkira back, passport / MRZ |

Optional **native black-and-white preprocess** (`manipulateColors`, default `false`) can run before either engine. Fully offline — no API calls.

> Requires a **development build** / `expo prebuild`. Not available in Expo Go or on web.

---

## Install

```bash
npx expo install rn-af-identity-ocr
# or
pnpm add rn-af-identity-ocr
```

```json
{
  "expo": {
    "plugins": ["rn-af-identity-ocr"]
  }
}
```

```bash
npx expo prebuild
npx expo run:android
# or
npx expo run:ios
```

Bundled assets: PP-OCR det + arabic rec ONNX models (~12 MB), the document classifier ONNX model (~17 MB), and charset dict. Latin models come from ML Kit / system Vision. Face detection uses ML Kit Face Detection on Android (~6 MB bundled model) and Apple Vision on iOS.

The iOS ONNX Runtime 1.20.0 CocoaPods archives are pinned and checksum-verified by this package; no app-level fetch script, vendor directory, or EAS hook is needed. See [docs/ONNX_RUNTIME.md](docs/ONNX_RUNTIME.md) for provenance and release details.

---

## Quick start

```ts
import {
  scanETazkiraFront,
  scanETazkiraBack,
  scanPaperTazkira,
  scanPassport,
  validateLivePhotoFace,
  classifyDocument,
} from 'rn-af-identity-ocr';

const classification = await classifyDocument(imageUri);
console.log(classification.label); // 'af_e_tazkira_front' | ... | 'invalid'
console.log(classification.scores); // all five probabilities, 0..1

const front = await scanETazkiraFront(imageUri);
console.log(front.documentType); // 'e_tazkira_front'
console.log(front.scriptUsed);   // 'persian'
console.log(front.engine);       // 'ppocr'
console.log(front.fullText);
console.log(front.processedImageUri); // file://… after downscale / optional B&W

const livePhoto = await validateLivePhotoFace(selfieUri);
console.log(livePhoto.status);    // 'face' | 'no_face'
console.log(livePhoto.faceCount); // 1 when a face is detected

const passport = await scanPassport(imageUri);
console.log(passport.mrz?.fields.surname?.normalizedValue);
console.log(passport.mrz?.fields.documentNumber?.normalizedValue);
console.log(passport.mrz?.valid);
```

Each scanner:

1. Routes to Latin (passport / e-Tazkira back) or Persian PP-OCR (fronts)
2. Latin (default): full-resolution image with EXIF — same path as `af-identity-scanner` (no downscale)
3. Optionally converts to **black text on white** when `manipulateColors: true` (then may downscale)
4. Writes / returns `processedImageUri` (original URI for default Latin; cache PNG when preprocessed)
5. Runs the script-specific OCR engine
6. Applies Perso-Arabic text normalization only for Persian-script results (Latin/MRZ left raw)
7. **Passport / e-Tazkira back:** locates and parses the MRZ (ICAO TD3 / TD1) into structured fields

---

## API

| Function | `documentType` | Script |
|----------|----------------|--------|
| `scanETazkiraFront(uri, options?)` | `e_tazkira_front` | `persian` (PP-OCR arabic-family) |
| `scanETazkiraBack(uri, options?)` | `e_tazkira_back` | `latin` (ML Kit / Vision) |
| `scanPaperTazkira(uri, options?)` | `paper_tazkira` | `persian` (PP-OCR arabic-family) |
| `scanPassport(uri, options?)` | `passport` | `latin` (ML Kit / Vision) |
| `validateLivePhotoFace(uri, options?)` | — | face detection (ML Kit / Vision) |
| `classifyDocument(uri)` | — | offline ONNX document-type classifier |

### `classifyDocument(imageUri)`

Returns all five class probabilities and chooses the highest-scoring label. The native implementation returns raw model logits and TypeScript applies softmax once. There is no confidence threshold: if the model predicts `invalid`, the result has `label: 'invalid'`.

```ts
import { classifyDocument } from 'rn-af-identity-ocr';

const result = await classifyDocument(imageUri);
// result.label: DocumentClass
// result.scores: Record<DocumentClass, number>
```

| Index | Label |
|---|---|
| 0 | `af_e_tazkira_front` |
| 1 | `af_e_tazkira_back` |
| 2 | `af_paper_tazkira` |
| 3 | `af_passport_biodata` |
| 4 | `invalid` |

Model contract:

- Input: `input`, float32 `[1, 3, 224, 224]`, NCHW
- Output: `logits`, float32 `[1, 5]` (raw logits; softmax is applied in TypeScript)
- Preprocessing: apply image orientation, convert to RGB, resize directly to 224×224 with bilinear interpolation (no crop), scale to `[0, 1]`, normalize with ImageNet mean `[0.485, 0.456, 0.406]` and std `[0.229, 0.224, 0.225]`
- The model session is loaded lazily and kept separate from OCR sessions. Unreadable images, missing models, inference failures, and malformed output reject the promise.

Replacing the bundled classifier model:

1. Replace `assets/models/documentClassifier.onnx` and verify its SHA-256.
2. Confirm the model has input `input` float32 `[1, 3, 224, 224]` and output `logits` float32 `[1, 5]`, and check whether its output is logits or probabilities. If probabilities, update the shared conversion in `src/documentClassifier.ts` so softmax is not applied twice.
3. Update `DOCUMENT_CLASSES` in `src/documentClassifier.ts` if the label order changes.
4. Copy the same file to `android/src/main/assets/models/documentClassifier.onnx` and `ios/models/documentClassifier.onnx`.
5. Rebuild the native app (`expo prebuild` / `expo run:*`) and re-run the classifier tests and desktop/device parity checks.

### `ScanOptions`

| Option | Default | Meaning |
|--------|---------|---------|
| `manipulateColors` | `false` | Native B&W (grayscale + threshold) before OCR. Pass `true` to enable. |

```ts
await scanETazkiraFront(uri, { manipulateColors: true });
await scanPassport(uri, { manipulateColors: true });
```

### `FaceValidationOptions`

| Option | Default | Meaning |
|--------|---------|---------|
| `minConfidence` | `0.5` | Minimum primary-face confidence (0–1). Used on iOS; Android treats any detected face as valid. |

```ts
const result = await validateLivePhotoFace(uri, { minConfidence: 0.6 });
if (result.status === 'face') {
  // keep image for upload
}
```

### `FaceValidationResult`

```ts
type FaceValidationResult = {
  status: 'face' | 'no_face';
  faceCount: number;
  confidence?: number; // primary face, 0–1 when available
  box?: { x: number; y: number; width: number; height: number }; // normalized 0–1
  durationMs: number;
};
```

Use after capturing a portrait / live photo (typically front camera). This is **face detection**, not liveness or anti-spoofing.

### `ScanResult`

```ts
type ScanResult = {
  documentType: AfDocumentType;
  fullText: string;
  blocks: OcrBlock[];
  meanConfidence: number; // 0–100
  engine: 'mlkit' | 'vision' | 'ppocr';
  scriptUsed: 'latin' | 'arabic' | 'persian';
  durationMs: number;
  processedImageUri: string | null;
  /** Passport (TD3) / e-Tazkira back (TD1); null if not located. Narrow on `format`. */
  mrz?: DocumentMrz | null;
};

// Discriminated on format:
type Td1Mrz = { format: 'TD1'; lines: [string, string, string]; fields: MrzIdentityFields & { personalNumber?: MrzField }; ... };
type Td3Mrz = { format: 'TD3'; lines: [string, string]; fields: MrzIdentityFields & { personalNumber?: MrzField }; ... };
type DocumentMrz = Td1Mrz | Td3Mrz;
// PassportMrz is a deprecated alias of DocumentMrz.
```

Also exported: `validateLivePhotoFace`, `classifyDocument`, `normalizePersoArabicText`, `locateMrz`, `parseMrz`, types.

`imageUri` must be a local `file://` or `content://` URI.

Passport and e-Tazkira back return raw OCR **plus** on-device MRZ parse (same `locateMrz` → `parseMrz` flow as `af-identity-scanner`, using the `mrz` package with check-digit autocorrect). Locate also resegments merged/split OCR lines, which is common on device.

Shared MRZ fields: `documentNumber`, `surname`, `givenNames`, `nationality`, `dateOfBirth`, `sex`, `dateOfExpiry`.  
`personalNumber` is optional on both: on TD1 it is the e-Tazkira ID suffix (`optional1`); on TD3 it is the personal-number zone (often empty on AF passports).

---

## Engines and models

See **[docs/ENGINES.md](docs/ENGINES.md)** for Latin vs Arabic details and bundled ONNX files.

---

## Accuracy tips

- Sharp, well-lit photos; crop to the document when possible
- Keep the card/passport roughly upright
- Passport / e-Tazkira back: leave `manipulateColors` off (default) so Latin OCR matches `af-identity-scanner`
- For Persian fronts, try `{ manipulateColors: true }` only if color OCR is weak; compare `processedImageUri`

---

## Example app

```bash
cd example
pnpm install
pnpm android   # or pnpm ios
```

After changing native engines, run a clean native rebuild (`expo prebuild` / `expo run:*`).

Pick a document type, then Gallery or Camera, then **Scan**. The result shows the processed image OCR received.

---

## Platform notes

| Platform | Latin | Arabic | Face | Classifier | Preprocess |
|----------|-------|--------|------|------------|------------|
| Android | ML Kit Text Recognition (bundled) | PP-OCRv5 via ONNX Runtime | ML Kit Face Detection (bundled) | ONNX Runtime (bundled) | Optional B&W |
| iOS | Apple Vision (`.accurate`) | PP-OCRv5 via onnxruntime-objc | `VNDetectFaceRectanglesRequest` | onnxruntime-objc (bundled) | Optional B&W |
| Web | — | — | — | — | Unsupported |

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Module not found | Use `expo prebuild` + `expo run:*` (not Expo Go) |
| Missing PP-OCR or classifier models | Ensure `android/.../assets/models/` and `ios/models/` are present; rebuild native |
| Poor OCR with B&W | Leave default (`manipulateColors` off) or pass `{ manipulateColors: false }` |
| Could not load/decode image | Use `file://` / `content://` from a picker |
| `SSL: no alternative certificate subject name matches ... download.onnxruntime.ai` or 404 for `pod-archive-onnxruntime-*` | Upgrade to `rn-af-identity-ocr` 0.1.10+, remove app-level ONNX fetch/vendor workarounds, then `npx expo prebuild --clean` and reinstall pods. See [docs/ONNX_RUNTIME.md](docs/ONNX_RUNTIME.md#migrating-from-the-temporary-app-level-workaround). |
| No face detected on a clear selfie | Use front camera, good lighting; lower `minConfidence` on iOS if needed |
| `property is not writable` | Clear Metro cache; example metro pins a single Expo singleton |

---

## Development

```bash
pnpm install
pnpm run build
pnpm test
```

Desktop reference for classifier parity (requires Pillow, NumPy, and ONNX Runtime; uses the training preprocessing and EXIF orientation):

```bash
python internal/classifier/parity.py \
  --image internal/classifier/fixtures/synthetic-upright.png
```

Repo: [Ali-Aref/rn-af-identity-ocr](https://github.com/Ali-Aref/rn-af-identity-ocr).

### Publish (npm)

The iOS pods download checksum-pinned archives from the GitHub release tagged
`ort-1.20.0`. Create that release first; see
[docs/ONNX_RUNTIME.md](docs/ONNX_RUNTIME.md#release-checklist).

```bash
node internal/onnxruntime/assemble.js   # verify pinned archives (no --update)
npm login
pnpm pack --dry-run   # verify allowlist (build + android/src + ios + plugin + docs; no src/)
pnpm publish
```

---

## License

MIT. ML Kit, Apple Vision, ONNX Runtime, and PP-OCR models have their own licenses — see Google ML Kit, Apple, [ONNX Runtime](https://onnxruntime.ai/), and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR).
