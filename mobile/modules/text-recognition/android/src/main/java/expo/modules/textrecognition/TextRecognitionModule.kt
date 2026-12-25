package expo.modules.textrecognition

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Rect
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class TextRecognitionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TextRecognition")

    AsyncFunction("recognize") Coroutine { path: String ->
      withContext(Dispatchers.IO) {
        val image = try {
          loadImage(path)
        } catch (e: CodedException) {
          throw e
        } catch (_: Exception) {
          throw unreadable()
        }
        try {
          TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).use { client ->
            val text = Tasks.await(client.process(InputImage.fromBitmap(image, 0)))
            describe(text, image.width, image.height)
          }
        } catch (_: Exception) {
          throw CodedException("failed", "Cannot recognize text", null)
        } finally {
          image.recycle()
        }
      }
    }
  }

  private fun unreadable() = CodedException("unreadable", "Cannot decode picture", null)

  private fun loadImage(path: String): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, options)
    val width = options.outWidth
    val height = options.outHeight
    if (width <= 0 || height <= 0) throw unreadable()
    if (width.toLong() * height > 120_000_000) {
      throw CodedException("too_large", "Picture exceeds the pixel limit", null)
    }

    // BitmapFactory rounds the sample size down to a power of two.
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (maxOf(width, height) > 4096 * options.inSampleSize) options.inSampleSize *= 2
    val bitmap = BitmapFactory.decodeFile(path, options) ?: throw unreadable()
    val exif = ExifInterface(path)
    if (!exif.isFlipped && exif.rotationDegrees == 0) return bitmap
    val transform = Matrix().apply {
      if (exif.isFlipped) postScale(-1f, 1f)
      postRotate(exif.rotationDegrees.toFloat())
    }
    val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, transform, false)
    if (upright !== bitmap) bitmap.recycle()
    return upright
  }

  private fun describe(text: Text, width: Int, height: Int): Map<String, Any> {
    fun box(value: String, rect: Rect): Map<String, Any> = mapOf(
      "text" to value,
      "x" to rect.left.toDouble() / width,
      "y" to rect.top.toDouble() / height,
      "w" to rect.width().toDouble() / width,
      "h" to rect.height().toDouble() / height
    )

    val lines = text.textBlocks.flatMap { it.lines }.mapNotNull { line ->
      val bounds = line.boundingBox ?: return@mapNotNull null
      val words = line.elements.mapNotNull { word ->
        word.boundingBox?.let { box(word.text, it) }
      }
      box(line.text, bounds) + mapOf("confidence" to line.confidence, "words" to words)
    }
    return mapOf("width" to width, "height" to height, "lines" to lines)
  }
}
