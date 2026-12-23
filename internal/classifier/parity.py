#!/usr/bin/env python3
"""Desktop ONNX Runtime reference for the bundled document classifier.

Uses the training preprocessing: EXIF orientation applied first, RGB, direct
bilinear resize to 224x224 with no crop, [0, 1] scaling, ImageNet normalization.
Requires Pillow, NumPy, and onnxruntime.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

LABELS = [
    "af_e_tazkira_front",
    "af_e_tazkira_back",
    "af_paper_tazkira",
    "af_passport_biodata",
    "invalid",
]
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def preprocess(image: Image.Image) -> np.ndarray:
    image = ImageOps.exif_transpose(image).convert("RGB")
    image = image.resize((224, 224), Image.Resampling.BILINEAR)
    array = np.asarray(image, dtype=np.float32) / 255.0
    array = (array - MEAN) / STD
    return np.transpose(array, (2, 0, 1))[None, ...].astype(np.float32)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True, type=Path)
    parser.add_argument(
        "--model",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "assets/models/documentClassifier.onnx",
    )
    args = parser.parse_args()

    with Image.open(args.image) as image:
        tensor = preprocess(image)

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(
        str(args.model), options, providers=["CPUExecutionProvider"]
    )
    (logits,) = session.run(["logits"], {"input": tensor})
    if logits.shape != (1, len(LABELS)) or not np.isfinite(logits).all():
        raise SystemExit(f"Invalid model output: {logits.shape}")

    raw = logits[0].astype(np.float64)
    exps = np.exp(raw - raw.max())
    probs = exps / exps.sum()
    index = int(np.argmax(probs))
    result = {
        "label": LABELS[index],
        "logits": [float(value) for value in raw],
        "scores": {label: float(probs[i]) for i, label in enumerate(LABELS)},
    }
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
