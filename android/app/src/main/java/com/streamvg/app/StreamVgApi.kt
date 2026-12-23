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
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.TimeUnit
data class ResolvedMedia(val url:String,val title:String)
object StreamVgApi {
 const val API_BASE="https://streamvg-web-production-22879f12.up.railway.app"
 const val WEB_BASE="https://streamvg.pages.dev"
 private val client=OkHttpClient.Builder().connectTimeout(15,TimeUnit.SECONDS).readTimeout(45,TimeUnit.SECONDS).followRedirects(true).build()
 private var remoteHost=WEB_BASE
 private val extensions=setOf("mkv","mp4","m4v","mov","webm","ts","m2ts","m3u8","mpd","avi","flv","wmv","vob","mp3","m4a","aac","ogg")
 private val storageHosts=listOf("r2.cloudflarestorage.com","amazonaws.com","backblazeb2.com","storage.googleapis.com","firebasestorage.googleapis.com")
 fun isDirectMedia(input:String)=isDirectMediaUrl(input)
 fun isDirectMediaUrl(input:String):Boolean {
  val value=input.trim()
  if(value.startsWith("content://",true)||value.startsWith("file://",true))return true
  val decoded=decodeUrl(value).lowercase(Locale.ROOT);val uri=runCatching{Uri.parse(value)}.getOrNull()
  val ext=Regex("""\.([a-z0-9]+)$""",RegexOption.IGNORE_CASE).find(uri?.path.orEmpty())?.groupValues?.get(1)
  if(ext?.let { it in extensions } == true)return true
  if(listOf("x-amz-signature","x-amz-credential","googleaccessid","response-content-disposition").any(decoded::contains))return true
  val named=Regex("""(?:[?&;]|^)(?:filename|file|name)=["']?[^&;"'#]*\.([a-z0-9]+)""",RegexOption.IGNORE_CASE).find(decoded)?.groupValues?.getOrNull(1)
  if(named?.let { it in extensions } == true)return true
  val host=uri?.host.orEmpty().lowercase(Locale.ROOT);val tera=host.contains("terabox")||host.contains("1024tera")||decoded.contains("terabox.com")
  val html=tera||Regex("""/(?:s|share|web/share|sharing)/""").containsMatchIn(uri?.encodedPath.orEmpty().lowercase(Locale.ROOT))
  return !html&&storageHosts.any{host==it||host.endsWith(".$it")}
 }
 private fun decodeUrl(value:String):String {var out=value;repeat(2){val next=runCatching{URLDecoder.decode(out,"UTF-8")}.getOrDefault(out);if(next==out)return out;out=next};return out}
 suspend fun resolvePlayableUrl(input:String):ResolvedMedia=withContext(Dispatchers.IO){
  val value=input.trim();require(value.isNotEmpty()){"Enter a URL or choose a video file."}
  if(isDirectMediaUrl(value))return@withContext ResolvedMedia(value,cleanTitle(value))
  runCatching{resolveFromApi(value,1)}.getOrElse{ResolvedMedia(value,cleanTitle(value))}
 }
 private fun resolveFromApi(input:String,depth:Int):ResolvedMedia {
  val endpoint="$API_BASE/api/resolve?url=${URLEncoder.encode(input,"UTF-8")}"
  return try{client.newCall(Request.Builder().url(endpoint).get().build()).execute().use{res->
   if(!res.isSuccessful)return ResolvedMedia(input,cleanTitle(input))
   val json=runCatching{JSONObject(res.body?.string().orEmpty())}.getOrNull()?:return ResolvedMedia(input,cleanTitle(input))
   val media=json.optString("url")
   if(json.optString("kind")=="media"&&media.isNotBlank())return ResolvedMedia(media,json.optString("title").ifBlank{cleanTitle(input)})
   val fallback=sequenceOf("link","iframe","url").map(json::optString).firstOrNull{it.isNotBlank()&&it!=input}
   if(fallback!=null&&depth>0){if(isDirectMediaUrl(fallback))return ResolvedMedia(fallback,cleanTitle(fallback));if(fallback.startsWith("http://",true)||fallback.startsWith("https://",true))return resolveFromApi(fallback,depth-1)}
   ResolvedMedia(input,cleanTitle(input))
  }}catch(_:Exception){ResolvedMedia(input,cleanTitle(input))}
 }
 suspend fun createRemoteSession():String?=withContext(Dispatchers.IO){
  for(host in listOf(WEB_BASE,API_BASE))try{val req=Request.Builder().url("$host/api/remote/create").post(okhttp3.RequestBody.create(null,ByteArray(0))).build();client.newCall(req).execute().use{res->if(res.isSuccessful){val code=JSONObject(res.body?.string().orEmpty()).optString("code");if(code.isNotBlank()){remoteHost=host;return@withContext code}}}}catch(_:Exception){}
  null
 }
 suspend fun pollRemoteSession(code:String):String?=withContext(Dispatchers.IO){try{val req=Request.Builder().url("$remoteHost/api/remote/${Uri.encode(code)}/poll").get().build();client.newCall(req).execute().use{res->if(!res.isSuccessful)null else JSONObject(res.body?.string().orEmpty()).optString("url").takeIf(String::isNotBlank)}}catch(_:Exception){null}}
 fun generateQrBitmap(text:String,sizePx:Int):Bitmap{val matrix=QRCodeWriter().encode(text,BarcodeFormat.QR_CODE,sizePx,sizePx);return Bitmap.createBitmap(sizePx,sizePx,Bitmap.Config.ARGB_8888).also{bmp->for(x in 0 until sizePx)for(y in 0 until sizePx)bmp.setPixel(x,y,if(matrix[x,y])Color.BLACK else Color.WHITE)}}
 fun cleanTitle(raw:String):String{
  val decoded=decodeUrl(raw);val query=decoded.substringAfter('?',"").substringBefore('#')
  val fileName=Regex("""(?i)filename\*=UTF-8''([^&;]+)|filename="?([^"&;]+)"?""").find(query)?.groupValues?.drop(1)?.firstOrNull(String::isNotBlank)?.let{runCatching{URLDecoder.decode(it.replace("+","%2B"),"UTF-8")}.getOrDefault(it)}
  val name=fileName?:decoded.substringBefore('?').substringBefore('#').substringAfterLast('/').substringAfterLast('\\').ifBlank{decoded}
  val tags=Regex("""(?i)\b(2160p|1080p|720p|480p|360p|4k|8k|2k|uhd|fhd|hd|sd|sdr|hdr10?\+?|dolby.?vision|hevc|x265|x264|h\s*\.?\s*265|h\s*\.?\s*264|web.?dl|web.?rip|bluray|blu.?ray|brrip|bdrip|dvdrip|hdrip|ddp\s*\d*\s*\.?\s*\d*|dd\+|dp\s*\d*\s*\.?\s*\d*|eac3|ac3|aac\d*|dts(?:-hd)?|truehd|atmos|proper|repack|extended|remux|10bit|8bit|esub|vegamoviez|hdhub4u)\b.*$""")
  val title=name.replace(Regex("""(?i)\.(mkv|mp4|m4v|mov|webm|ts|m2ts|m3u8|mpd|avi|flv|wmv|vob|mp3|m4a|aac|ogg)$"""),"").replace(Regex("[._]+")," ").replace(tags,"").replace(Regex("""\[[^]]*]""")," ").replace(Regex("""\s+""")," ").trim(' ','-','_','.','[',']','(',')')
  return title.takeIf{it.isNotBlank()&&!it.matches(Regex("""(?i)[a-f0-9]{20,}"""))}?: "StreamVG Video"
 }
}
