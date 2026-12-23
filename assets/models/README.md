# Models

Dev source copies for the bundled ONNX models in `rn-af-identity-ocr`.

- `PP-OCRv5_mobile_det.onnx` — OCR detection
- `arabic_PP-OCRv5_mobile_rec.onnx` — OCR recognition
- `ppocrv5_arabic_dict.txt` — charset for CTC decode
- `documentClassifier.onnx` — offline document-type classifier (MobileNetV3-Large, 5 classes)

Runtime copies (what the npm tarball ships):

- `android/src/main/assets/models/`
- `ios/models/`

This folder is **not** included in the published package — keep android/ios in sync after changing models. When replacing `documentClassifier.onnx`, verify both runtime copies match the source checksum:

```bash
sha256sum assets/models/documentClassifier.onnx \
  android/src/main/assets/models/documentClassifier.onnx \
  ios/models/documentClassifier.onnx
```

See [docs/ENGINES.md](../../docs/ENGINES.md).
