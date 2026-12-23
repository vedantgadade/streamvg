package com.streamvg.app

import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class ResolvedMedia(val url: String, val title: String)

object StreamVgApi {
    const val API_BASE = "https://streamvg-web-production-22879f12.up.railway.app"
    const val WEB_BASE = "https://streamvg.pages.dev"
    private val client = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS).followRedirects(true).build()
    private var remoteHost = WEB_BASE

    fun isDirectMedia(input: String): Boolean {
        val value = input.trim()
        if (value.startsWith("content://", true) || value.startsWith("file://", true)) return true
        val path = runCatching { Uri.parse(value).path.orEmpty() }.getOrDefault(value)
        return Regex("""(?i)\.(mkv|mp4|m4v|mov|webm|ts|m3u8|mpd|avi|flv)$""").containsMatchIn(path)
    }

    suspend fun resolvePlayableUrl(input: String): ResolvedMedia = withContext(Dispatchers.IO) {
        val value = input.trim()
        require(value.isNotEmpty()) { "Enter a URL or choose a video file." }
        if (isDirectMedia(value)) return@withContext ResolvedMedia(value, cleanTitle(value))
        resolveFromApi(value, 1)
    }

    private fun resolveFromApi(input: String, fallbackDepth: Int): ResolvedMedia {
        val endpoint = "$API_BASE/api/resolve?url=\${URLEncoder.encode(input, "UTF-8")}"
        client.newCall(Request.Builder().url(endpoint).get().build()).execute().use { response ->
            if (!response.isSuccessful) throw IllegalStateException("Could not resolve this link (HTTP \${response.code}).")
            val json = JSONObject(response.body?.string().orEmpty())
            val mediaUrl = json.optString("url")
            if (json.optString("kind") == "media" && mediaUrl.isNotBlank()) {
                return ResolvedMedia(mediaUrl, json.optString("title").ifBlank { cleanTitle(input) })
            }
            val fallback = sequenceOf("link", "iframe", "url").map { json.optString(it) }
                .firstOrNull { it.isNotBlank() && it != input }
            if (fallback != null && fallbackDepth > 0) {
                if (isDirectMedia(fallback)) return ResolvedMedia(fallback, cleanTitle(fallback))
                if (fallback.startsWith("http://", true) || fallback.startsWith("https://", true)) {
                    return resolveFromApi(fallback, fallbackDepth - 1)
                }
            }
            throw IllegalStateException(json.optString("error").ifBlank { "No playable video was found." })
        }
    }

    suspend fun createRemoteSession(): String? = withContext(Dispatchers.IO) {
        for (host in listOf(WEB_BASE, API_BASE)) {
            try {
                val request = Request.Builder().url("$host/api/remote/create")
                    .post(okhttp3.RequestBody.create(null, ByteArray(0))).build()
                client.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        val code = JSONObject(response.body?.string().orEmpty()).optString("code")
                        if (code.isNotBlank()) {
                            remoteHost = host
                            return@withContext code
                        }
                    }
                }
            } catch (_: Exception) { }
        }
        null
    }

    suspend fun pollRemoteSession(code: String): String? = withContext(Dispatchers.IO) {
        try {
            val request = Request.Builder().url("$remoteHost/api/remote/\${Uri.encode(code)}/poll").get().build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) null
                else JSONObject(response.body?.string().orEmpty()).optString("url").takeIf { it.isNotBlank() }
            }
        } catch (_: Exception) { null }
    }

    fun generateQrBitmap(text: String, sizePx: Int): Bitmap {
        val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, sizePx, sizePx)
        return Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888).also { bitmap ->
            for (x in 0 until sizePx) for (y in 0 until sizePx) {
                bitmap.setPixel(x, y, if (matrix[x, y]) Color.BLACK else Color.WHITE)
            }
        }
    }

    fun cleanTitle(raw: String): String {
        var title = raw.substringAfterLast('/').substringBefore('?').substringBefore('#')
            .replace(Regex("""(?i)\.(mkv|mp4|m4v|mov|webm|ts|m3u8|mpd|avi|flv)$"""), "")
            .replace(Regex("[._]+"), " ")
        title = title.replace(
            Regex("""(?i)\b(2160p|1080p|720p|480p|4k|8k|uhd|fhd|hd|sdr|hdr10?\+?|dolby.?vision|hevc|x265|x264|h\.?265|h\.?264|web.?dl|web.?rip|bluray|blu.?ray|brrip|bdrip|dvdrip|hdrip|ddp\d*|dd\+|eac3|ac3|aac\d*|dts(?:-hd)?|truehd|atmos|proper|repack|extended|remux|10bit|8bit)\b.*$"""), ""
        ).replace(Regex("""\s+"""), " ").trim()
        return title.ifBlank { "StreamVG Video" }
    }
}
