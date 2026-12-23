import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
import UIKit

/// Offline document-type classifier using the bundled MobileNetV3 ONNX model.
/// The session is independent from the PP-OCR sessions and is owned by the
/// module's serial classifier queue.
final class DocumentClassifierEngine {
  private let runner: AfDocumentClassifierRunner

  private static let imageSize = 224
  private static let classCount = 5
  private static let mean: [Double] = [0.485, 0.456, 0.406]
  private static let std: [Double] = [0.229, 0.224, 0.225]

  init() throws {
    guard let modelPath = Self.resourcePath(name: "documentClassifier", ext: "onnx") else {
      throw Exception(
        name: "ERR_MODEL_MISSING",
        description: "Bundled document classifier model is missing from the RnAfIdentityOcr pod.",
        code: "ERR_MODEL_MISSING"
      )
    }

    do {
      runner = try AfDocumentClassifierRunner(modelPath: modelPath)
    } catch {
      throw Exception(
        name: "ERR_MODEL_LOAD",
        description: "Failed to load document classifier model.",
        code: "ERR_MODEL_LOAD"
      )
    }
  }

  func classify(image: UIImage) throws -> [Double] {
    guard let cgImage = image.cgImage else {
      throw Exception(
        name: "ERR_IMAGE_LOAD",
        description: "Could not decode image.",
        code: "ERR_IMAGE_LOAD"
      )
    }

    let originalWidth = cgImage.width
    let originalHeight = cgImage.height
    if originalWidth <= 0 || originalHeight <= 0 {
      throw Exception(
        name: "ERR_IMAGE_LOAD",
        description: "Image has invalid dimensions.",
        code: "ERR_IMAGE_LOAD"
      )
    }

    let orientation = Self.exifOrientation(image.imageOrientation)
    let swapsAxes = Self.swapsAxes(orientation)
    let orientedWidth = swapsAxes ? originalHeight : originalWidth
    let orientedHeight = swapsAxes ? originalWidth : originalHeight

    var source = [UInt8](repeating: 0, count: originalWidth * originalHeight * 4)
    let drewImage = source.withUnsafeMutableBytes { raw -> Bool in
      guard let context = CGContext(
        data: raw.baseAddress,
        width: originalWidth,
        height: originalHeight,
        bitsPerComponent: 8,
        bytesPerRow: originalWidth * 4,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: (CGImageAlphaInfo.premultipliedLast.rawValue |
          CGBitmapInfo.byteOrder32Big.rawValue)
      ) else {
        return false
      }
      context.draw(
        cgImage,
        in: CGRect(x: 0, y: 0, width: originalWidth, height: originalHeight)
      )
      return true
    }
    if !drewImage {
      throw Exception(
        name: "ERR_IMAGE_LOAD",
        description: "Could not decode image.",
        code: "ERR_IMAGE_LOAD"
      )
    }

    let nchw = Self.preprocess(
      source: source,
      originalWidth: originalWidth,
      originalHeight: originalHeight,
      orientedWidth: orientedWidth,
      orientedHeight: orientedHeight,
      orientation: orientation
    )

    let rawLogits: [NSNumber]
    do {
      rawLogits = try runner.runClassifier(withNchw: nchw)
    } catch {
      throw Exception(
        name: "ERR_CLASSIFY",
        description: "Document classification inference failed.",
        code: "ERR_CLASSIFY"
      )
    }

    guard rawLogits.count == Self.classCount else {
      throw Exception(
        name: "ERR_MALFORMED_OUTPUT",
        description: "Document classifier returned malformed output.",
        code: "ERR_MALFORMED_OUTPUT"
      )
    }
    let logits = rawLogits.map { $0.doubleValue }
    guard logits.allSatisfy({ $0.isFinite }) else {
      throw Exception(
        name: "ERR_MALFORMED_OUTPUT",
        description: "Document classifier returned malformed output.",
        code: "ERR_MALFORMED_OUTPUT"
      )
    }
    return logits
  }

  private struct AxisWeights {
    let start: Int
    let weights: [Double]
  }

  private static func preprocess(
    source: [UInt8],
    originalWidth: Int,
    originalHeight: Int,
    orientedWidth: Int,
    orientedHeight: Int,
    orientation: CGImagePropertyOrientation
  ) -> Data {
    let xWeights = axisWeights(srcSize: orientedWidth, dstSize: imageSize)
    let yWeights = axisWeights(srcSize: orientedHeight, dstSize: imageSize)

    // Two-pass separable bilinear resize with antialiasing, matching Pillow's
    // default resize used by the training transform. Intermediate is 8-bit RGB.
    var horizontal = [UInt8](repeating: 0, count: orientedHeight * imageSize * 3)
    for oy in 0..<orientedHeight {
      for x in 0..<imageSize {
        let axis = xWeights[x]
        var red = 0.0
        var green = 0.0
        var blue = 0.0
        for i in axis.weights.indices {
          let ox = axis.start + i
          let (sx, sy) = sourcePoint(
            orientedX: ox,
            orientedY: oy,
            originalWidth: originalWidth,
            originalHeight: originalHeight,
            orientation: orientation
          )
          let index = (sy * originalWidth + sx) * 4
          let alpha = Double(source[index + 3])
          let alphaScale = alpha > 0 ? 255.0 / alpha : 0.0
          let weight = axis.weights[i]
          red += Double(source[index]) * alphaScale * weight
          green += Double(source[index + 1]) * alphaScale * weight
          blue += Double(source[index + 2]) * alphaScale * weight
        }
        let out = (oy * imageSize + x) * 3
        horizontal[out] = clip8(red)
        horizontal[out + 1] = clip8(green)
        horizontal[out + 2] = clip8(blue)
      }
    }

    var rgb = [UInt8](repeating: 0, count: imageSize * imageSize * 3)
    for y in 0..<imageSize {
      let axis = yWeights[y]
      for x in 0..<imageSize {
        for channel in 0..<3 {
          var value = 0.0
          for i in axis.weights.indices {
            let row = axis.start + i
            let index = (row * imageSize + x) * 3 + channel
            value += Double(horizontal[index]) * axis.weights[i]
          }
          rgb[(y * imageSize + x) * 3 + channel] = clip8(value)
        }
      }
    }

    var floats = [Float](repeating: 0, count: 3 * imageSize * imageSize)
    let plane = imageSize * imageSize
    for channel in 0..<3 {
      for y in 0..<imageSize {
        for x in 0..<imageSize {
          let pixel = Double(rgb[(y * imageSize + x) * 3 + channel]) / 255.0
          let normalized = (pixel - mean[channel]) / std[channel]
          floats[channel * plane + y * imageSize + x] = Float(normalized)
        }
      }
    }
    return floats.withUnsafeBufferPointer { Data(buffer: $0) }
  }

  private static func axisWeights(srcSize: Int, dstSize: Int) -> [AxisWeights] {
    let scale = Double(srcSize) / Double(dstSize)
    let support = max(1.0, scale)
    let inverse = 1.0 / support
    return (0..<dstSize).map { destination in
      let center = (Double(destination) + 0.5) * scale
      let start = max(0, Int(floor(center - support + 0.5)))
      let end = min(srcSize, Int(floor(center + support + 0.5)))
      var weights = [Double](repeating: 0, count: max(0, end - start))
      var total = 0.0
      for index in weights.indices {
        let distance = abs((Double(start + index) - center + 0.5) * inverse)
        let weight = distance < 1.0 ? 1.0 - distance : 0.0
        weights[index] = weight
        total += weight
      }
      if total > 0 {
        for index in weights.indices {
          weights[index] /= total
        }
      }
      return AxisWeights(start: start, weights: weights)
    }
  }

  private static func sourcePoint(
    orientedX: Int,
    orientedY: Int,
    originalWidth: Int,
    originalHeight: Int,
    orientation: CGImagePropertyOrientation
  ) -> (Int, Int) {
    switch orientation {
    case .up:
      return (orientedX, orientedY)
    case .upMirrored:
      return (originalWidth - 1 - orientedX, orientedY)
    case .down:
      return (originalWidth - 1 - orientedX, originalHeight - 1 - orientedY)
    case .downMirrored:
      return (orientedX, originalHeight - 1 - orientedY)
    case .leftMirrored:
      return (orientedY, orientedX)
    case .right:
      return (orientedY, originalHeight - 1 - orientedX)
    case .rightMirrored:
      return (originalWidth - 1 - orientedY, originalHeight - 1 - orientedX)
    case .left:
      return (originalWidth - 1 - orientedY, orientedX)
    @unknown default:
      return (orientedX, orientedY)
    }
  }

  private static func exifOrientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .upMirrored: return .upMirrored
    case .down: return .down
    case .downMirrored: return .downMirrored
    case .left: return .left
    case .leftMirrored: return .leftMirrored
    case .right: return .right
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }

  private static func swapsAxes(_ orientation: CGImagePropertyOrientation) -> Bool {
    switch orientation {
    case .left, .leftMirrored, .right, .rightMirrored:
      return true
    default:
      return false
    }
  }

  private static func clip8(_ value: Double) -> UInt8 {
    if value <= 0 { return 0 }
    if value >= 255 { return 255 }
    return UInt8(Int(value + 0.5))
  }

  private static func resourcePath(name: String, ext: String) -> String? {
    let bundles: [Bundle] = [Bundle(for: DocumentClassifierEngine.self), Bundle.main]
    for bundle in bundles {
      if let path = bundle.path(forResource: name, ofType: ext) {
        return path
      }
      if let path = bundle.path(forResource: name, ofType: ext, inDirectory: "models") {
        return path
      }
    }
    return nil
  }
}
