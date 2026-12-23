package expo.modules.rnafidentityocr

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.nio.FloatBuffer
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

internal class DocumentClassifierException(
  val code: String,
  message: String,
  cause: Throwable? = null
) : Exception(message, cause)

/**
 * Offline document-type classifier using the bundled MobileNetV3 ONNX model.
 * The session is independent from the PP-OCR sessions and owned by a serial
 * executor in the Expo module.
 */
internal class DocumentClassifierEngine(private val context: Context) {
  private val env: OrtEnvironment = OrtEnvironment.getEnvironment()
  private var session: OrtSession? = null

  fun classify(imageUri: String): List<Double> {
    val oriented = decodeOrientedBitmap(imageUri)
    val width = oriented.width
    val height = oriented.height
    val pixels = IntArray(width * height)
    try {
      oriented.getPixels(pixels, 0, width, 0, 0, width, height)
    } finally {
      oriented.recycle()
    }

    val input = preprocess(pixels, width, height)
    input.use { tensor ->
      val activeSession = session ?: createSession().also { session = it }
      try {
        activeSession.run(mapOf(INPUT_NAME to tensor), setOf(OUTPUT_NAME)).use { results ->
          return extractLogits(results)
        }
      } catch (e: DocumentClassifierException) {
        throw e
      } catch (e: Exception) {
        throw DocumentClassifierException(
          "ERR_CLASSIFY",
          "Document classification inference failed",
          e
        )
      }
    }
  }

  fun close() {
    runCatching { session?.close() }
    session = null
  }

  private fun createSession(): OrtSession {
    val modelBytes = try {
      context.assets.open(MODEL_ASSET).use { it.readBytes() }
    } catch (e: FileNotFoundException) {
      throw DocumentClassifierException(
        "ERR_MODEL_MISSING",
        "Bundled document classifier model is missing",
        e
      )
    } catch (e: Exception) {
      throw DocumentClassifierException(
        "ERR_MODEL_MISSING",
        "Failed to read bundled document classifier model",
        e
      )
    }

    return try {
      env.createSession(modelBytes)
    } catch (e: Exception) {
      throw DocumentClassifierException(
        "ERR_MODEL_LOAD",
        "Failed to load document classifier model",
        e
      )
    }
  }

  private fun extractLogits(results: OrtSession.Result): List<Double> {
    val iterator = results.iterator()
    if (!iterator.hasNext()) malformedOutput()
    val entry = iterator.next()
    if (iterator.hasNext() || entry.key != OUTPUT_NAME) malformedOutput()

    val tensor = entry.value as? OnnxTensor ?: malformedOutput()
    val info = tensor.info as? TensorInfo ?: malformedOutput()
    if (info.type != OnnxJavaType.FLOAT) malformedOutput()

    val shape = info.shape
    if (shape.size != 2 || shape[0] != 1L || shape[1] != CLASS_COUNT.toLong()) {
      malformedOutput()
    }

    val buffer = tensor.floatBuffer ?: malformedOutput()
    if (buffer.remaining() < CLASS_COUNT) malformedOutput()
    return (0 until CLASS_COUNT).map { index ->
      val value = buffer.get(index).toDouble()
      if (!value.isFinite()) malformedOutput()
      value
    }
  }

  private fun malformedOutput(): Nothing {
    throw DocumentClassifierException(
      "ERR_MALFORMED_OUTPUT",
      "Document classifier returned malformed output"
    )
  }

  private fun decodeOrientedBitmap(imageUri: String): Bitmap {
    val bytes = try {
      openUri(imageUri).use { it.readBytes() }
    } catch (e: Exception) {
      throw DocumentClassifierException("ERR_IMAGE_LOAD", "Could not load image", e)
    }
    if (bytes.isEmpty()) {
      throw DocumentClassifierException("ERR_IMAGE_LOAD", "Could not load image")
    }

    val decoded = try {
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
    } catch (e: Exception) {
      throw DocumentClassifierException("ERR_IMAGE_LOAD", "Could not decode image", e)
    } ?: throw DocumentClassifierException("ERR_IMAGE_LOAD", "Could not decode image")

    if (decoded.width <= 0 || decoded.height <= 0) {
      decoded.recycle()
      throw DocumentClassifierException("ERR_IMAGE_LOAD", "Image has invalid dimensions")
    }

    val orientation = try {
      ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
        ExifInterface.TAG_ORIENTATION,
        ExifInterface.ORIENTATION_NORMAL
      )
    } catch (_: Exception) {
      ExifInterface.ORIENTATION_NORMAL
    }

    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> {
        matrix.setRotate(180f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.setRotate(90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.setRotate(-90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
      else -> return decoded
    }

    return try {
      val oriented = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
      if (oriented !== decoded) decoded.recycle()
      oriented
    } catch (e: Exception) {
      decoded.recycle()
      throw DocumentClassifierException("ERR_IMAGE_LOAD", "Could not orient image", e)
    }
  }

  private fun openUri(imageUri: String): java.io.InputStream {
    val stream = when {
      imageUri.startsWith("content://") || imageUri.startsWith("file://") -> {
        context.contentResolver.openInputStream(Uri.parse(imageUri))
      }
      imageUri.startsWith("/") -> FileInputStream(File(imageUri))
      else -> {
        context.contentResolver.openInputStream(Uri.parse(imageUri))
          ?: runCatching { FileInputStream(File(imageUri)) }.getOrNull()
      }
    }
    return stream ?: throw FileNotFoundException("Could not open image")
  }

  private fun preprocess(pixels: IntArray, width: Int, height: Int): OnnxTensor {
    val xWeights = axisWeights(width, IMAGE_SIZE)
    val yWeights = axisWeights(height, IMAGE_SIZE)

    // Two-pass separable bilinear resize with antialiasing, matching Pillow's
    // default resize used by the training transform. Intermediate is 8-bit RGB.
    val horizontal = ByteArray(height * IMAGE_SIZE * 3)
    for (y in 0 until height) {
      val rowOffset = y * width
      val outRow = y * IMAGE_SIZE * 3
      for (x in 0 until IMAGE_SIZE) {
        val axis = xWeights[x]
        var red = 0.0
        var green = 0.0
        var blue = 0.0
        for (i in axis.weights.indices) {
          val pixel = pixels[rowOffset + axis.start + i]
          val weight = axis.weights[i]
          red += ((pixel shr 16) and 0xff) * weight
          green += ((pixel shr 8) and 0xff) * weight
          blue += (pixel and 0xff) * weight
        }
        val out = outRow + x * 3
        horizontal[out] = clip8(red)
        horizontal[out + 1] = clip8(green)
        horizontal[out + 2] = clip8(blue)
      }
    }

    val buffer = FloatBuffer.allocate(3 * IMAGE_SIZE * IMAGE_SIZE)
    val channelPlane = IMAGE_SIZE * IMAGE_SIZE
    for (c in 0..2) {
      val mean = MEAN[c]
      val std = STD[c]
      for (y in 0 until IMAGE_SIZE) {
        val axis = yWeights[y]
        for (x in 0 until IMAGE_SIZE) {
          var value = 0.0
          for (i in axis.weights.indices) {
            val row = axis.start + i
            val index = (row * IMAGE_SIZE + x) * 3 + c
            value += (horizontal[index].toInt() and 0xff) * axis.weights[i]
          }
          val pixel = clip8(value).toInt() and 0xff
          val normalized = (pixel / 255.0 - mean) / std
          buffer.put(c * channelPlane + y * IMAGE_SIZE + x, normalized.toFloat())
        }
      }
    }
    buffer.rewind()
    return OnnxTensor.createTensor(env, buffer, longArrayOf(1, 3, IMAGE_SIZE.toLong(), IMAGE_SIZE.toLong()))
  }

  private data class AxisWeights(val start: Int, val weights: DoubleArray)

  private fun axisWeights(srcSize: Int, dstSize: Int): Array<AxisWeights> {
    val scale = srcSize.toDouble() / dstSize
    val support = max(1.0, scale)
    val inv = 1.0 / support
    return Array(dstSize) { dst ->
      val center = (dst + 0.5) * scale
      val start = max(0, floor(center - support + 0.5).toInt())
      val end = min(srcSize, floor(center + support + 0.5).toInt())
      val raw = DoubleArray(max(0, end - start))
      var total = 0.0
      for (i in raw.indices) {
        val distance = abs((start + i - center + 0.5) * inv)
        val weight = if (distance < 1.0) 1.0 - distance else 0.0
        raw[i] = weight
        total += weight
      }
      if (total > 0.0) {
        for (i in raw.indices) raw[i] /= total
      }
      AxisWeights(start, raw)
    }
  }

  private fun clip8(value: Double): Byte {
    if (value <= 0.0) return 0
    if (value >= 255.0) return 255.toByte()
    return (value + 0.5).toInt().toByte()
  }

  companion object {
    private const val MODEL_ASSET = "models/documentClassifier.onnx"
    private const val INPUT_NAME = "input"
    private const val OUTPUT_NAME = "logits"
    private const val IMAGE_SIZE = 224
    private const val CLASS_COUNT = 5
    private val MEAN = doubleArrayOf(0.485, 0.456, 0.406)
    private val STD = doubleArrayOf(0.229, 0.224, 0.225)
  }
}
