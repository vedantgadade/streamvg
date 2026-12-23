package com.streamvg.app
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.streamvg.app.databinding.ActivityMainBinding
import kotlinx.coroutines.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
class MainActivity : AppCompatActivity() {
 private lateinit var binding: ActivityMainBinding
 private lateinit var history: HistoryStore
 private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
 private var remoteCode: String? = null
 private var pollingJob: Job? = null
 private var isResumed = false
 private var launchingPlayer = false
 private val openVideo = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
  if (uri != null) {
   runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
   openPlayer(uri.toString(), StreamVgApi.cleanTitle(uri.toString()))
  }
 }
 override fun onCreate(savedInstanceState: Bundle?) {
  super.onCreate(savedInstanceState)
  binding = ActivityMainBinding.inflate(layoutInflater); setContentView(binding.root); history = HistoryStore(this)
  binding.playButton.setOnClickListener { playEnteredUrl() }
  binding.pastePlayButton.setOnClickListener { pasteAndPlay() }
  binding.localFileButton.setOnClickListener { openVideo.launch(arrayOf("*/*", "video/*")) }
  binding.refreshQrButton.setOnClickListener { createRemote() }
  binding.clearHistoryButton.setOnClickListener { history.clear(); renderHistory() }
  binding.urlInput.setOnEditorActionListener { _, actionId, event ->
   val enter = event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_UP
   if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE || enter) { playEnteredUrl(); true } else false
  }
  adaptSections(); renderHistory(); handleIncomingIntent(intent); createRemote()
  binding.root.post {
   if ((resources.configuration.uiMode and 0x0f) == 0x03) { binding.urlInput.clearFocus(); binding.playButton.requestFocus() }
  }
 }
 override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent); handleIncomingIntent(intent) }
 private fun handleIncomingIntent(incoming: Intent?) {
  if (incoming == null) return
  val shared = if (incoming.action == Intent.ACTION_SEND) incoming.getStringExtra(Intent.EXTRA_TEXT)?.trim() else null
  @Suppress("DEPRECATION")
  val uri = incoming.data ?: (incoming.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
  when {
   !shared.isNullOrBlank() -> openPlayer(shared, StreamVgApi.cleanTitle(shared))
   incoming.action == Intent.ACTION_VIEW && uri != null -> openPlayer(uri.toString(), StreamVgApi.cleanTitle(uri.toString()))
   uri != null -> openPlayer(uri.toString(), StreamVgApi.cleanTitle(uri.toString()))
  }
 }
 private fun playEnteredUrl() {
  val value = binding.urlInput.text?.toString()?.trim().orEmpty()
  if (value.isBlank()) { binding.urlInput.error = "Enter a video URL"; return }
  resolveAndPlay(value)
 }
 private fun pasteAndPlay() {
  val clip: ClipData? = (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
  val value = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
  if (value.isBlank()) { Toast.makeText(this, "Clipboard is empty", Toast.LENGTH_SHORT).show(); return }
  binding.urlInput.setText(value); resolveAndPlay(value)
 }
 private fun resolveAndPlay(value: String) {
  if (launchingPlayer) return
  launchingPlayer = true; binding.playButton.isEnabled = false; binding.pastePlayButton.isEnabled = false
  binding.statusText.text = "Preparing your stream..."
  scope.launch {
   try {
    val result = StreamVgApi.resolvePlayableUrl(value)
    if (!isFinishing && !isDestroyed) { binding.statusText.text = "Ready • " + result.title; openPlayer(result.url, result.title) }
   } catch (e: Exception) {
    binding.statusText.text = e.message ?: "Could not prepare this link."
    Toast.makeText(this@MainActivity, binding.statusText.text, Toast.LENGTH_LONG).show()
   } finally { launchingPlayer = false; binding.playButton.isEnabled = true; binding.pastePlayButton.isEnabled = true }
  }
 }
 private fun openPlayer(url: String, title: String, position: Long = 0L) {
  startActivity(Intent(this, PlayerActivity::class.java).apply {
   putExtra(PlayerActivity.EXTRA_URL, url); putExtra(PlayerActivity.EXTRA_TITLE, title); putExtra(PlayerActivity.EXTRA_START_POSITION, position)
  })
 }
 private fun adaptSections() {
  val wide = resources.configuration.screenWidthDp >= 700 || resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE
  val remote = binding.remoteCard.layoutParams as LinearLayout.LayoutParams
  val recent = binding.recentCard.layoutParams as LinearLayout.LayoutParams
  if (wide) {
   binding.sectionsRow.orientation = LinearLayout.HORIZONTAL
   remote.width = 0; remote.weight = 1f; remote.marginEnd = dp(8); remote.marginTop = 0
   recent.width = 0; recent.weight = 1f; recent.marginStart = dp(8); recent.marginTop = 0
  } else {
   binding.sectionsRow.orientation = LinearLayout.VERTICAL
   remote.width = -1; remote.weight = 0f; remote.marginEnd = 0
   recent.width = -1; recent.weight = 0f; recent.marginStart = 0; recent.marginTop = dp(14)
  }
  binding.remoteCard.layoutParams = remote; binding.recentCard.layoutParams = recent
 }
 private fun createRemote() {
  pollingJob?.cancel(); remoteCode = null
  binding.remoteCodeText.text = "Creating a secure remote session..."; binding.qrImage.setImageDrawable(null)
  scope.launch {
   val code = StreamVgApi.createRemoteSession()
   if (isFinishing || isDestroyed) return@launch
   remoteCode = code
   if (code == null) {
    binding.remoteCodeText.text = "Remote connection unavailable. Tap Refresh QR."; binding.qrImage.setImageDrawable(null); return@launch
   }
   binding.qrImage.setImageBitmap(StreamVgApi.generateQrBitmap(StreamVgApi.WEB_BASE + "/?remote=" + code, 420))
   binding.remoteCodeText.text = "Ready • Scan with your phone"
   if (isResumed) startPolling(code)
  }
 }
 private fun startPolling(code: String) {
  if (pollingJob?.isActive == true && remoteCode == code) return
  pollingJob?.cancel()
  pollingJob = scope.launch {
   while (isActive && remoteCode == code) {
    val url = StreamVgApi.pollRemoteSession(code)
    if (!url.isNullOrBlank()) { remoteCode = null; pollingJob = null; openPlayer(url, StreamVgApi.cleanTitle(url)); break }
    delay(1800L)
   }
  }
 }
 override fun onResume() { super.onResume(); isResumed = true; remoteCode?.let(::startPolling); renderHistory() }
 override fun onPause() { isResumed = false; pollingJob?.cancel(); pollingJob = null; super.onPause() }
 private fun renderHistory() {
  binding.historyList.removeAllViews()
  val items = history.getAll()
  binding.emptyHistoryText.visibility = if (items.isEmpty()) View.VISIBLE else View.GONE
  val date = SimpleDateFormat("dd MMM, HH:mm", Locale.getDefault())
  items.forEach { item ->
   val row = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL; background = getDrawable(R.drawable.bg_popover_row)
    isFocusable = true; isFocusableInTouchMode = true; isClickable = true; setPadding(dp(14), dp(12), dp(14), dp(12))
    addView(TextView(this@MainActivity).apply { text = StreamVgApi.cleanTitle(item.title); setTextColor(android.graphics.Color.WHITE); textSize = 14f; maxLines = 1 })
    addView(TextView(this@MainActivity).apply {
     text = (if (item.positionMs > 0) "Resume " + formatTime(item.positionMs) else "Start from beginning") + " • " + date.format(Date(item.updatedAt))
     setTextColor(android.graphics.Color.rgb(160,166,185)); textSize = 11f; setPadding(0, dp(5), 0, 0)
    })
    setOnClickListener { openPlayer(item.url, StreamVgApi.cleanTitle(item.title), item.positionMs) }
   }
   binding.historyList.addView(row, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
  }
 }
 private fun formatTime(ms: Long): String { val s = ms.coerceAtLeast(0L) / 1000L; return "%02d:%02d".format(Locale.getDefault(), s / 3600L, (s / 60L) % 60L) }
 private fun dp(v: Int) = (resources.displayMetrics.density * v).toInt()
 override fun onDestroy() { scope.cancel(); super.onDestroy() }
}