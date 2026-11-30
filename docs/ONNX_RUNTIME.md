# iOS ONNX Runtime distribution (1.20.0)

`rn-af-identity-ocr` needs the ONNX Runtime Objective-C/C++ pods for PP-OCRv5
Arabic-script recognition on iOS. Since version **0.1.10** the package ships its
own `onnxruntime-c` and `onnxruntime-objc` podspecs, pointing at SHA-256-pinned
archives hosted in this repository's GitHub releases. Consumers do **not** need
an app-level config plugin, fetch script, EAS hook, vendor directory, or
CocoaPods cache workaround.

## Why

CocoaPods trunk still publishes `onnxruntime-c` / `onnxruntime-objc` 1.20.0 with
sources on `https://download.onnxruntime.ai`. That host is no longer usable:

```text
$ curl -I https://download.onnxruntime.ai/pod-archive-onnxruntime-c-1.20.0.zip
curl: (60) SSL: no alternative certificate subject name matches target host
name 'download.onnxruntime.ai'
```

The host resolves to `onnxruntimepackages.azureedge.net`; the certificate
presented is for `*.azureedge.net`. With verification bypassed only to diagnose
the server response, the 1.20.0 C and Objective-C archives returned
**HTTP 404**. Spot checks across 1.20.0–1.30.0 on 2026-11-30 also returned 404,
as did the Azure blob origin (`403`) and static-web origin (`404`). The
upstream podspecs are unchanged, so `pod install` fails for any app that relies
on them.

Because the original pod archives are unavailable, this package repackages
verified inputs rather than trusting an arbitrary mirror.

## What ships

| File | Purpose |
|------|---------|
| `ios/onnxruntime-c.podspec` | Same pod name/version/API as upstream, `source` points at our pinned C archive. |
| `ios/onnxruntime-objc.podspec` | Same pod name/version/API as upstream, `source` points at our pinned Objective-C archive. |
| `app.plugin.js` | Adds `pod 'onnxruntime-c', :podspec => …` and `pod 'onnxruntime-objc', :podspec => …` to the iOS Podfile. Idempotent across prebuilds. |
| `expo-module.config.json` | `apple.podspecPath` limits Expo autolinking to the main pod, so the two dependency podspecs are not autolinked as local source pods. |
| `internal/onnxruntime/assemble.js` | Reproducible archive assembly and checksum verification (shipped for audit/reproduction; not loaded at runtime). |
| `internal/onnxruntime/ort-1.20.0.json` | Pinned inputs, source file hashes, output hashes (shipped for audit/reproduction). |

0.1.10 was the first published release with this distribution, but its main
podspec still reported `0.1.9`. **0.1.11** aligns `package.json`, the iOS
podspec, and the Android library version; the two ONNX Runtime podspecs remain
version 1.20.0. The version mismatch did not affect ORT resolution.

Using `:podspec` instead of `:path` is required: CocoaPods ignores
`spec.source` for local path pods, so `:path` would try to compile a pod that
has no sources checked into this repository. `:podspec` also makes CocoaPods
verify the archive SHA-256 before extraction.

## Provenance

The archives are **not** Microsoft-published CocoaPods release assets. Their
contents come from Microsoft-signed/signed-source inputs as follows.

### C/C++ xcframework

1. Downloaded `Microsoft.ML.OnnxRuntime` **1.20.0** from
   `https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.20.0/microsoft.ml.onnxruntime.1.20.0.nupkg`
   - SHA-256: `36dbafacb1bc532e92d02371bd70582a61105872561fc9982314854d1c7ebf72`
   - Size: 108,554,809 bytes
2. Verified the NuGet CMS signature block against the NuGet.org root at
   signing time (the signing certificate has since expired). It contains the
   Microsoft author and NuGet.org repository signers, and the signed SHA-256
   digest matches the unsigned package bytes.
3. The signed `.nuspec` records:
   - branch `refs/heads/rel-1.20.0`
   - commit `c4fb724e810bb496165b9015c77f402727392933`
4. That commit carries a GitHub web-flow PGP signature
   (`9684 79A1 AFF9 27E3 7D1A 566B B569 0EEE BB95 2194`). `VERSION_NUMBER` is
   `1.20.0`.
5. Extracted `runtimes/ios/native/onnxruntime.xcframework.zip`
   - SHA-256: `d92cacf2ec95cddff5b4b87695b7772563cba0de6cfa28c81627ed2a8f9c399c`
   - Size: 43,122,339 bytes
6. Repacked **unchanged** as `onnxruntime.xcframework`, with the top-level
   `Headers/` copied from the `ios-arm64` framework headers (identical across
   slices). `LICENSE` (MIT) and `ThirdPartyNotices.txt` are included. No binary
   was rebuilt, patched, or re-signed.

Build settings recorded in the source revision
(`tools/ci_build/github/apple/default_full_ios_framework_build_settings.json`
and `tools/ci_build/github/azure-pipelines/c-api-noopenmp-packaging-pipelines.yml`,
stage `iOS_Full_xcframework`):

- `--build_apple_framework --use_coreml --use_xnnpack`
- `CFBundleVersion` / `CFBundleShortVersionString` = `1.20.0`
- iOS deployment target 13.0
- `iphoneos`: arm64
- `iphonesimulator`: arm64 + x86_64
- maccatalyst: arm64 + x86_64 (present in the xcframework; not used by this
  package, which is iOS-only)
- Xcode 14.3.1, macOS 13 build agent

### Objective-C sources

The 24 pod source files under `objectivec/` are copied unchanged from the same
commit (`c4fb724e…`). Per-file SHA-256 values are pinned in
`internal/onnxruntime/ort-1.20.0.json`; the assembly follows Microsoft's
`assemble_objc_pod_package.py` **Full** variant, excluding training-only sources
and the optional test spec. They are compiled by CocoaPods on the consumer
machine. MIT license.

## Archives

| Asset | SHA-256 | Size |
|-------|---------|------|
| `pod-archive-onnxruntime-c-1.20.0.zip` | `e32bcdd6d357be3553890112cd05cc21e9d48daa82101750092e9343b5a9893c` | 45,030,929 |
| `pod-archive-onnxruntime-objc-1.20.0.zip` | `80c8f067c8de31c3b59693fe1d73f8f11f423043d58b10aeca4ebf5b8ac08622` | 56,796 |

Both are published as assets of the `ort-1.20.0` GitHub release at
`https://github.com/Ali-Aref/rn-af-identity-ocr/releases/download/ort-1.20.0/`.

The zips are deterministic: sorted entries, fixed 1980-01-01 timestamps, no
extra fields, Unix modes, symlinks preserved. Re-running
`node internal/onnxruntime/assemble.js` with the same Node/zlib produces the
same SHA-256 values. Node 24.21.0 (zlib 1.3.2.1-motley) was used for the
published values; another zlib build may produce different compressed bytes, so
re-running on a different toolchain should be treated as a new artifact and
reviewed rather than silently updated.

CocoaPods verifies the `:sha256` in each podspec before unzipping
(`cocoapods-downloader` `RemoteFile#verify_checksum`). If a release asset is
ever replaced, `pod install` fails rather than silently accepting new bytes.

## Supported architectures

- iOS device: arm64
- iOS simulator: arm64, x86_64
- iOS deployment target: 13.0 for the ORT pods; `rn-af-identity-ocr` itself
  requires iOS 16.4
- macOS/Catalyst: not supported by these podspecs (the repackaged xcframework
  has a Catalyst slice but no macOS slice). RN/Expo consumers of this package
  target iOS.

## Licenses

ONNX Runtime is MIT-licensed. Both archives include Microsoft's `LICENSE` and
`ThirdPartyNotices.txt` (the latter copied from the signed NuGet package). The
PP-OCR models bundled elsewhere in this package keep their own licenses; this
change does not alter them.

## Rebuilding the archives (maintainers)

```bash
# Optional: reuse a verified local NuGet download / checkout
#   --nuget path/to/microsoft.ml.onnxruntime.1.20.0.nupkg
#   --ort-src path/to/onnxruntime@c4fb724e
node internal/onnxruntime/assemble.js

# First run after an intentional input change:
node internal/onnxruntime/assemble.js --update
```

The script downloads and verifies every input, writes the two archives under
`internal/onnxruntime/dist/`, and fails if the output hashes differ from the
pinned manifest. `internal/onnxruntime/.cache`, `.build`, and `dist` are
gitignored.

## Release checklist

1. Run `node internal/onnxruntime/assemble.js` and confirm it reports that all
   archive checksums match the manifest (no `--update` needed).
2. Create a GitHub release tagged **`ort-1.20.0`** and upload both assets from
   `internal/onnxruntime/dist/`. Enable GitHub immutable releases if available.
   Never replace or delete these assets. Until this release exists, the podspec
   URLs return 404 and `pod install` will fail; do not publish npm first.
3. Confirm the asset URLs in both podspecs return `200` and the downloaded
   files match the SHA-256 values above.
4. `pnpm pack`/`npm pack`; confirm the tarball contains `app.plugin.js`,
   `expo-module.config.json`, both ORT podspecs, the main podspec, `ios/models`,
   `docs/ONNX_RUNTIME.md`, the assembly script/manifest, and `LICENSE`.
5. Publish the npm version only after approval. The GitHub assets must exist
   before the npm release, because `pod install` downloads them.
6. Smoke-test a clean consumer app (prebuild, `pod install`, iOS build,
   Persian/Arabic OCR, simulator and device).

If a new archive is ever required, publish a **new** release tag (for example
`ort-1.20.0-r2`), update both podspec URLs and `:sha256` values plus the
manifest, and release a new npm version. Do not reuse `ort-1.20.0`.

## Migrating from the temporary app-level workaround

After upgrading to `rn-af-identity-ocr@0.1.10` or later:

1. Remove the app-level ONNX config plugin from `app.json` / `app.config.*`
   (the entry whose module fetches or vendors ONNX Runtime). Keep only
   `"rn-af-identity-ocr"` in `plugins`.
2. Remove the fetch script (for example `scripts/fetch-onnxruntime.*`) and any
   `postinstall`, `preinstall`, or `eas-build-pre-install` command that calls
   it, from `package.json` and `eas.json`.
3. Delete app-owned vendor copies, for example `vendor/onnxruntime/`,
   `ios/vendor/onnxruntime/`, or `patches/onnxruntime*`.
4. Remove manual Podfile lines that add `onnxruntime-c` / `onnxruntime-objc`
   with `:path`, `:git`, or `:podspec` pointing at the app. The package's
   config plugin now adds the correct lines.
5. Regenerate and reinstall:

   ```bash
   pnpm install
   npx expo prebuild --clean
   npx pod-install        # or: cd ios && pod install
   ```

To find leftovers:

```bash
grep -RIn --exclude-dir=node_modules --exclude-dir=Pods -e onnxruntime .
```

The only expected references are `rn-af-identity-ocr` in `package.json`, its
plugin entry in the app config, and the generated Podfile block.

## Validation status

Verified during development (Linux):

- upstream failure reproduced (TLS mismatch, then 404 with `-k`) for 1.20.0
- NuGet package, xcframework zip, license and notices checksums verified
- NuGet CMS signatures verified against the NuGet.org root, at signing time
- source commit signature verified; Objective-C file hashes match the commit
- both archives built twice; identical SHA-256; `unzip -t` passes
- extracted C archive is byte-identical to the NuGet xcframework; symlinks
  survive extraction
- exactly the 24 Objective-C source files from the official podspec are present
- C archive contents match Microsoft's `assemble_c_pod_package.py` staging
  (apart from the added `ThirdPartyNotices.txt` and our external podspec);
  Objective-C source selection matches `assemble_objc_pod_package.py`, with the
  optional test spec intentionally omitted
- packed `rn-af-identity-ocr@0.1.11` installed into a clean Expo 57 app with pnpm
- `expo prebuild --platform ios` run twice on that app: Podfile byte-identical,
  exactly one generated block, one `onnxruntime-c` and one `onnxruntime-objc`
  declaration
- Expo autolinking resolves only `RnAfIdentityOcr` from this package (the two
  dependency podspecs are not autolinked as local pods)
- `expo prebuild --platform android` succeeds on the same app; no iOS archive
  download is involved
- podspec fields and source/header lists checked against the official 1.20.0
  podspecs
- `npm pack` contents include both podspecs, `app.plugin.js`,
  `expo-module.config.json`, the main podspec, docs, models, and license
- clean pod install against the public `ort-1.20.0` release assets on macOS
  GitHub Actions (run 46382179052): `onnxruntime-c (1.20.0)` and
  `onnxruntime-objc (1.20.0)` installed, their sources were present, and a
  minimal iOS simulator app using `ORTEnv` compiled and linked successfully
  against the shipped xcframework

Remaining validation (not possible in this session):

- full Expo app iOS build on EAS
- on-device OCR with the bundled models, including Persian/Pashto/Arabic text
  on real identity documents

The remaining items need a full app build and real document images; the pod
install and link path is verified.
