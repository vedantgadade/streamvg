package com.streamvg.app

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.streamvg.app.databinding.ActivityPlayerBinding
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import java.util.Locale
import kotlin.math.abs

class PlayerActivity : AppCompatActivity() {
 private lateinit var binding: ActivityPlayerBinding
 private lateinit var libVlc: LibVLC
 private lateinit var mediaPlayer: MediaPlayer
 private lateinit var history: HistoryStore
 private var sourceUrl = ""
 private var movieTitle = "StreamVG Video"
 private var fileDescriptor: ParcelFileDescriptor? = null
 private var controlsVisible = true
 private var touchLocked = false
 private var userSeeking = false
 private var currentSpeed = 1.0f
 private var aspectIndex = 0
 private var loopEnabled = false
 private var cropEnabled = false
 private var openPopover = ""
 private var subView = ""
 private var returnFocusId = 0
 private var hudDelta = 0L
 private var hudLastAt = 0L
 private var lastTapAt = 0L
 private var downX = 0f
 private var downY = 0f
 private val handler = Handler(Looper.getMainLooper())
 private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

 private val hideControls = Runnable {
  if (::mediaPlayer.isInitialized && mediaPlayer.isPlaying && openPopover.isEmpty() && !touchLocked) setControlsVisible(false)
 }
 private val hideHud = Runnable { binding.seekHud.visibility = View.GONE }
 private val hideAspect = Runnable { binding.aspectToast.visibility = View.GONE }
 private val progressUpdate = object : Runnable {
  override fun run() {
   if (::mediaPlayer.isInitialized) {
    val duration = mediaPlayer.length.coerceAtLeast(0L)
    val position = mediaPlayer.time.coerceAtLeast(0L)
    if (!userSeeking && duration > 0L) binding.seekBar.progress = ((position.toDouble() / duration) * binding.seekBar.max).toInt()
    binding.currentTime.text = formatTime(position)
    binding.totalTime.text = formatTime(duration)
    if (position > 0L) history.saveProgress(sourceUrl, movieTitle, position, duration)
   }
   handler.postDelayed(this, 5000L)
  }
 }

 private val subtitlePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
  if (uri != null && ::mediaPlayer.isInitialized) {
   runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
   val added = runCatching { mediaPlayer.addSlave(IMedia.Slave.Type.Subtitle, uri, true) }.getOrDefault(false)
   Toast.makeText(this, if (added) "Subtitle loaded" else "Could not load subtitle", Toast.LENGTH_SHORT).show()
   if (added && openPopover == "SUBTITLES") renderPopover()
  }
 }

 override fun onCreate(savedInstanceState: Bundle?) {
  super.onCreate(savedInstanceState)
  binding = ActivityPlayerBinding.inflate(layoutInflater)
  setContentView(binding.root)
  window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  enterImmersive()
  history = HistoryStore(this)
  sourceUrl = intent.getStringExtra(EXTRA_URL).orEmpty()
  movieTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf(String::isNotBlank) ?: StreamVgApi.cleanTitle(sourceUrl)
  binding.movieTitle.text = movieTitle

  binding.backButton.setOnClickListener { handleBack() }
  binding.playPauseButton.setOnClickListener { togglePlayback(); revealControls() }
  binding.centerPlayButton.setOnClickListener { togglePlayback(); revealControls() }
  binding.seekBackButton.setOnClickListener { seekBy(-10_000L) }
  binding.seekForwardButton.setOnClickListener { seekBy(10_000L) }
  binding.audioButton.setOnClickListener { openPopover("AUDIO TRACK", R.id.audioButton) }
  binding.subtitleButton.setOnClickListener { openPopover("SUBTITLES", R.id.subtitleButton) }
  binding.settingsButton.setOnClickListener { openPopover("SETTINGS", R.id.settingsButton) }
  binding.aspectButton.setOnClickListener { cycleAspect() }
  binding.pipLockButton.setOnClickListener { toggleTouchLock() }
  binding.unlockBtn.setOnClickListener { toggleTouchLock(false) }
  binding.popoverCloseButton.setOnClickListener { closePopover() }
  binding.popoverBackButton.setOnClickListener { subView = ""; renderPopover() }
  binding.touchSurface.setOnTouchListener { _, event -> onTouch(event) }

  binding.seekBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
   override fun onStartTrackingTouch(seekBar: SeekBar) { userSeeking = true; revealControls() }
   override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
    if (fromUser && ::mediaPlayer.isInitialized) binding.currentTime.text =
     formatTime(mediaPlayer.length.coerceAtLeast(0L) * progress / seekBar.max.coerceAtLeast(1))
   }
   override fun onStopTrackingTouch(seekBar: SeekBar) {
    if (::mediaPlayer.isInitialized) {
     val duration = mediaPlayer.length.coerceAtLeast(0L)
     if (duration > 0L) mediaPlayer.time = duration * seekBar.progress / seekBar.max.coerceAtLeast(1)
    }
    userSeeking = false; revealControls()
   }
  })

  val options = arrayListOf(
   "--no-drop-late-frames", "--no-skip-frames", "--network-caching=1500",
   "--file-caching=1500", "--clock-jitter=0", "--avcodec-hw=any",
   "--sub-text-scale=100", "--freetype-color=16777215",
   "--freetype-outline-thickness=4", "--freetype-background-opacity=0"
  )
  libVlc = LibVLC(this, options)
  mediaPlayer = MediaPlayer(libVlc)
  mediaPlayer.attachViews(binding.vlcLayout, null, true, false)
  mediaPlayer.setEventListener { event ->
   runOnUiThread {
    when (event.type) {
     MediaPlayer.Event.Buffering -> binding.bufferingProgress.visibility = if (event.buffering < 100f) View.VISIBLE else View.GONE
     MediaPlayer.Event.Playing -> {
      binding.bufferingProgress.visibility = View.GONE
      updatePlayIcon(true); refreshQualityBadge(); updateCenterPlay()
      scheduleAutoHide()
     }
     MediaPlayer.Event.Paused -> {
      binding.bufferingProgress.visibility = View.GONE
      updatePlayIcon(false); updateCenterPlay()
      handler.removeCallbacks(hideControls)
      setControlsVisible(true)
     }
     MediaPlayer.Event.Vout -> refreshQualityBadge()
     MediaPlayer.Event.EndReached -> {
      binding.bufferingProgress.visibility = View.GONE
      if (loopEnabled) { mediaPlayer.time = 0L; mediaPlayer.play() }
     }
     MediaPlayer.Event.Stopped, MediaPlayer.Event.EncounteredError -> binding.bufferingProgress.visibility = View.GONE
    }
   }
  }
  startPlayback()
 }

 private fun startPlayback() {
  if (sourceUrl.isBlank()) { Toast.makeText(this, "No video URL was provided", Toast.LENGTH_LONG).show(); finish(); return }
  scope.launch {
   try {
    val resolved = StreamVgApi.resolvePlayableUrl(sourceUrl)
    if (isFinishing || isDestroyed) return@launch
    if (movieTitle.isBlank() || movieTitle == "StreamVG Video") movieTitle = resolved.title
    binding.movieTitle.text = movieTitle
    val media = createMedia(resolved.url)
    media.setHWDecoderEnabled(true, false)
    mediaPlayer.media = media
    media.release()
    mediaPlayer.play()
    val requested = intent.getLongExtra(EXTRA_START_POSITION, 0L)
    val resume = if (requested > 0L) requested else history.getResumePosition(sourceUrl)
    if (resume > 5000L) handler.postDelayed({
     if (::mediaPlayer.isInitialized && mediaPlayer.length > resume) mediaPlayer.time = resume
    }, 900L)
    handler.removeCallbacks(progressUpdate)
    handler.postDelayed(progressUpdate, 5000L)
    revealControls()
   } catch (error: Exception) {
    Toast.makeText(this@PlayerActivity, error.message ?: "Unable to open this video", Toast.LENGTH_LONG).show()
    finish()
   }
  }
 }

 private fun createMedia(url: String): Media {
  return if (url.startsWith("content://", true)) {
   fileDescriptor?.close()
   fileDescriptor = contentResolver.openFileDescriptor(Uri.parse(url), "r")
    ?: throw IllegalStateException("Could not open this local video.")
   Media(libVlc, fileDescriptor!!.fileDescriptor)
  } else Media(libVlc, Uri.parse(url))
 }

 private fun updatePlayIcon(playing: Boolean) {
  binding.playPauseButton.setCompoundDrawablesWithIntrinsicBounds(if (playing) R.drawable.ic_pause else R.drawable.ic_play, 0, 0, 0)
  binding.playPauseButton.contentDescription = if (playing) "Pause" else "Play"
 }

 private fun togglePlayback() {
  if (!::mediaPlayer.isInitialized) return
  if (mediaPlayer.isPlaying) mediaPlayer.pause() else mediaPlayer.play()
  revealControls()
 }

 private fun seekBy(delta: Long) {
  if (!::mediaPlayer.isInitialized) return
  val now = android.os.SystemClock.elapsedRealtime()
  if (now - hudLastAt > 1500L) hudDelta = 0L
  hudDelta += delta; hudLastAt = now
  val target = (mediaPlayer.time + delta).coerceAtLeast(0L)
  val duration = mediaPlayer.length
  mediaPlayer.time = if (duration > 0L) target.coerceAtMost(duration) else target
  binding.seekHud.text = (if (hudDelta < 0L) "« " else "") + abs(hudDelta) / 1000L + "s" + if (hudDelta > 0L) " »" else ""
  binding.seekHud.visibility = View.VISIBLE
  handler.removeCallbacks(hideHud); handler.postDelayed(hideHud, 850L)
  revealControls()
 }

 private fun onTouch(event: MotionEvent): Boolean {
  if (touchLocked) return true
  when (event.actionMasked) {
   MotionEvent.ACTION_DOWN -> { downX = event.x; downY = event.y; return true }
   MotionEvent.ACTION_UP -> {
    val dx = abs(event.x - downX); val dy = abs(event.y - downY)
    if (dx < dp(18) && dy < dp(18)) {
     val now = android.os.SystemClock.elapsedRealtime()
     if (now - lastTapAt < 320L) {
      lastTapAt = 0L
      when {
       event.x < binding.touchSurface.width * 0.35f -> seekBy(-10_000L)
       event.x > binding.touchSurface.width * 0.65f -> seekBy(10_000L)
       else -> togglePlayback()
      }
     } else {
      lastTapAt = now
      handler.postDelayed({
       if (lastTapAt == now) {
        if (openPopover.isNotEmpty()) closePopover() else setControlsVisible(!controlsVisible)
       }
      }, 320L)
     }
    } else revealControls()
    return true
   }
  }
  return true
 }

 private fun setControlsVisible(visible: Boolean) {
  controlsVisible = visible
  binding.topOverlay.visibility = if (visible) View.VISIBLE else View.GONE
  binding.bottomOverlay.visibility = if (visible) View.VISIBLE else View.GONE
  binding.popoverCard.visibility = if (visible && openPopover.isNotEmpty()) View.VISIBLE else View.GONE
  updateCenterPlay()
  handler.removeCallbacks(hideControls)
  if (visible) scheduleAutoHide()
 }

 private fun updateCenterPlay() {
  val show = ::mediaPlayer.isInitialized && !mediaPlayer.isPlaying && openPopover.isEmpty() && !touchLocked
  binding.centerPlayButton.visibility = if (show) View.VISIBLE else View.GONE
 }

 private fun revealControls() = setControlsVisible(true)

 private fun scheduleAutoHide() {
  handler.removeCallbacks(hideControls)
  if (controlsVisible && ::mediaPlayer.isInitialized && mediaPlayer.isPlaying && openPopover.isEmpty() && !touchLocked) {
   handler.postDelayed(hideControls, 3000L)
  }
 }

 private fun openPopover(kind: String, focusId: Int) {
  if (touchLocked) return
  openPopover = kind; subView = ""; returnFocusId = focusId
  controlsVisible = true
  binding.topOverlay.visibility = View.VISIBLE
  binding.bottomOverlay.visibility = View.VISIBLE
  binding.popoverCard.visibility = View.VISIBLE
  handler.removeCallbacks(hideControls)
  renderPopover()
 }

 private fun closePopover() {
  if (openPopover.isEmpty()) return
  openPopover = ""; subView = ""
  binding.popoverCard.visibility = View.GONE
  updateCenterPlay()
  findViewById<View>(returnFocusId)?.requestFocus()
  scheduleAutoHide()
 }

 private fun renderPopover() {
  binding.popoverBody.removeAllViews()
  binding.popoverTitle.text = if (subView.isEmpty()) openPopover else subView.replace('_', ' ').uppercase(Locale.ROOT)
  binding.popoverBackButton.visibility = if (subView.isEmpty()) View.GONE else View.VISIBLE
  when {
   subView == "SPEED" -> renderSpeedOptions()
   subView == "ASPECT" -> renderAspectOptions()
   subView == "LIP_SYNC" -> renderLipSyncOptions()
   subView == "SUBTITLE_TIMING" -> renderSubtitleTimingOptions()
   openPopover == "AUDIO TRACK" -> renderAudioTracks()
   openPopover == "SUBTITLES" -> renderSubtitleTracks()
   openPopover == "SETTINGS" -> renderSettings()
  }
  binding.popoverFooter.text = when (openPopover) {
   "AUDIO TRACK" -> audioTracks().size.toString() + " audio track(s) available"
   "SUBTITLES" -> subtitleTracks().size.toString() + " subtitle track(s) available"
   else -> ""
  }
  focusFirstPopoverRow()
  updateCenterPlay()
 }

 private fun audioTracks(): List<MediaPlayer.TrackDescription> = mediaPlayer.audioTracks?.filter { it.id != -1 }?.toList().orEmpty()
 private fun subtitleTracks(): List<MediaPlayer.TrackDescription> = mediaPlayer.spuTracks?.filter { it.id != -1 }?.toList().orEmpty()

 private fun renderAudioTracks() {
  val tracks = audioTracks()
  tracks.forEach { track ->
   addPopoverRow(track.name.ifBlank { "Audio track " + track.id }, R.drawable.ic_music, mediaPlayer.audioTrack == track.id) {
    mediaPlayer.audioTrack = track.id
    renderPopover()
    Toast.makeText(this, "Audio: " + track.name, Toast.LENGTH_SHORT).show()
   }
  }
  if (tracks.isEmpty()) addInfoRow("No audio tracks found")
 }

 private fun renderSubtitleTracks() {
  addPopoverRow("Off", R.drawable.ic_ban, mediaPlayer.spuTrack == -1) {
   mediaPlayer.spuTrack = -1; renderPopover()
  }
  subtitleTracks().forEach { track ->
   addPopoverRow(track.name.ifBlank { "Subtitle " + track.id }, R.drawable.ic_subtitles, mediaPlayer.spuTrack == track.id) {
    mediaPlayer.spuTrack = track.id; renderPopover()
   }
  }
  addPopoverRow("+ Add subtitle...", R.drawable.ic_check, false) {
   subtitlePicker.launch(arrayOf("application/x-subrip", "text/vtt", "text/plain", "*/*"))
  }
  addPopoverRow("Subtitle timing  ›", R.drawable.ic_sliders, false) {
   subView = "SUBTITLE_TIMING"; renderPopover()
  }
 }

 private fun renderSettings() {
  addSection("PLAYBACK")
  addSettingRow("Quality", qualityReadout()) {}
  addSettingRow("Playback speed", currentSpeed.toString() + "x  ›") { subView = "SPEED"; renderPopover() }
  addSettingRow("Audio track", activeAudioName() + "  ›") { returnFocusId = R.id.audioButton; openPopover = "AUDIO TRACK"; subView = ""; renderPopover() }
  addSettingRow("Subtitles", activeSubtitleName() + "  ›") { returnFocusId = R.id.subtitleButton; openPopover = "SUBTITLES"; subView = ""; renderPopover() }
  addSettingRow("Aspect", aspectLabel() + "  ›") { subView = "ASPECT"; renderPopover() }
  addSettingRow("Lip sync", (mediaPlayer.audioDelay / 1000L).toString() + "ms  ›") { subView = "LIP_SYNC"; renderPopover() }
  addSection("ENHANCEMENTS")
  addToggleRow("Crop black bars", cropEnabled) {
   cropEnabled = it
   mediaPlayer.setVideoScale(if (it) MediaPlayer.ScaleType.SURFACE_FILL else MediaPlayer.ScaleType.SURFACE_BEST_FIT)
   renderPopover()
  }
  addToggleRow("Loop", loopEnabled) { loopEnabled = it; renderPopover() }
 }

 private fun renderSpeedOptions() {
  listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f).forEach { speed ->
   addPopoverRow(speed.toString() + "x", null, currentSpeed == speed) {
    currentSpeed = speed; mediaPlayer.rate = speed; subView = ""; renderPopover()
   }
  }
 }
 private fun renderAspectOptions() {
  listOf("Fit", "Fill", "16:9", "21:9", "Stretch").forEachIndexed { index, name ->
   addPopoverRow(name, null, aspectIndex == index) { aspectIndex = index; applyAspect(index); subView = ""; renderPopover() }
  }
 }
 private fun renderLipSyncOptions() {
  listOf(-50L, -25L, 0L, 25L, 50L).forEach { ms ->
   addPopoverRow((if (ms > 0) "+" else "") + ms + "ms", null, mediaPlayer.audioDelay / 1000L == ms) {
    mediaPlayer.audioDelay = ms * 1000L; subView = ""; renderPopover()
   }
  }
 }
 private fun renderSubtitleTimingOptions() {
  listOf(-250L, 0L, 250L).forEach { ms ->
   addPopoverRow((if (ms > 0) "+" else "") + ms + "ms", null, mediaPlayer.spuDelay / 1000L == ms) {
    mediaPlayer.spuDelay = ms * 1000L; renderPopover()
   }
  }
 }

 private fun addSection(label: String) {
  binding.popoverBody.addView(TextView(this).apply {
   text = label; setTextColor(Color.rgb(126,137,158)); textSize = 10f; letterSpacing = 0.12f
   setTypeface(typeface, Typeface.BOLD); setPadding(dp(10), dp(12), dp(10), dp(5))
  })
 }
 private fun addInfoRow(label: String) {
  binding.popoverBody.addView(TextView(this).apply {
   text = label; setTextColor(Color.LTGRAY); textSize = 13f; setPadding(dp(12), dp(14), dp(12), dp(14))
  })
 }
 private fun addSettingRow(label: String, value: String, action: () -> Unit) {
  val row = LinearLayout(this).apply {
   orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
   background = getDrawable(R.drawable.bg_popover_row); isFocusable = true; isClickable = true
   setPadding(dp(12), dp(11), dp(12), dp(11))
   addView(TextView(this@PlayerActivity).apply { text = label; setTextColor(Color.WHITE); textSize = 13f },
    LinearLayout.LayoutParams(0, -2, 1f))
   addView(TextView(this@PlayerActivity).apply { text = value; setTextColor(Color.rgb(174,183,203)); textSize = 12f })
   setOnClickListener { action() }
  }
  addRow(row)
 }
 private fun addToggleRow(label: String, enabled: Boolean, change: (Boolean) -> Unit) {
  val row = LinearLayout(this).apply {
   orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
   background = getDrawable(R.drawable.bg_popover_row); isFocusable = true; isClickable = true
   setPadding(dp(12), dp(10), dp(12), dp(10))
   addView(TextView(this@PlayerActivity).apply { text = label; setTextColor(Color.WHITE); textSize = 13f },
    LinearLayout.LayoutParams(0, -2, 1f))
   addView(View(this@PlayerActivity).apply {
    background = android.graphics.drawable.GradientDrawable().apply {
     cornerRadius = dp(20).toFloat()
     setColor(if (enabled) Color.rgb(109,106,248) else Color.rgb(58,63,79))
    }
    layoutParams = LinearLayout.LayoutParams(dp(34), dp(19))
   })
   setOnClickListener { change(!enabled) }
  }
  addRow(row)
 }
 private fun addPopoverRow(label: String, icon: Int?, selected: Boolean, action: () -> Unit) {
  val row = LinearLayout(this).apply {
   orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
   background = getDrawable(R.drawable.bg_popover_row); isFocusable = true; isFocusableInTouchMode = true; isClickable = true
   setPadding(dp(10), dp(10), dp(10), dp(10))
   if (icon != null) addView(ImageView(this@PlayerActivity).apply {
    setImageResource(icon); imageTintList = android.content.res.ColorStateList.valueOf(Color.WHITE)
   }, LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginEnd = dp(10) })
   addView(TextView(this@PlayerActivity).apply { text = label; setTextColor(Color.WHITE); textSize = 13f },
    LinearLayout.LayoutParams(0, -2, 1f))
   if (selected) addView(ImageView(this@PlayerActivity).apply {
    setImageResource(R.drawable.ic_check)
    imageTintList = android.content.res.ColorStateList.valueOf(Color.rgb(141,138,255))
   }, LinearLayout.LayoutParams(dp(18), dp(18)))
   setOnClickListener { action() }
  }
  addRow(row)
 }
 private fun addRow(row: View) {
  binding.popoverBody.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(3) })
 }

 private fun activeAudioName() = audioTracks().firstOrNull { it.id == mediaPlayer.audioTrack }?.name ?: "Default"
 private fun activeSubtitleName() = if (mediaPlayer.spuTrack == -1) "Off" else subtitleTracks().firstOrNull { it.id == mediaPlayer.spuTrack }?.name ?: "On"
 private fun currentVideoInfo(): IMedia.VideoTrack? = runCatching { mediaPlayer.currentVideoTrack }.getOrNull()
 private fun qualityReadout(): String {
  val height = maxOf(currentVideoInfo()?.height ?: 0, currentVideoInfo()?.width ?: 0)
  return when { height >= 2160 -> "2160p"; height >= 1440 -> "1440p"; height >= 1080 -> "1080p"; height >= 720 -> "720p"; height > 0 -> height.toString() + "p"; else -> "Auto" }
 }
 private fun refreshQualityBadge() {
  val height = maxOf(currentVideoInfo()?.height ?: 0, currentVideoInfo()?.width ?: 0)
  binding.qualityBadge.text = when { height >= 2160 -> "4K"; height >= 1440 -> "2K"; height >= 720 -> "HD"; else -> "" }
  binding.qualityBadge.visibility = if (height >= 720) View.VISIBLE else View.GONE
 }

 private fun applyAspect(index: Int) {
  when (index) {
   0 -> { mediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_BEST_FIT); mediaPlayer.aspectRatio = null }
   1 -> { mediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_FILL); mediaPlayer.aspectRatio = null }
   2 -> mediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_16_9)
   3 -> { mediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_BEST_FIT); mediaPlayer.aspectRatio = "21:9" }
   else -> mediaPlayer.setVideoScale(MediaPlayer.ScaleType.SURFACE_FIT_SCREEN)
  }
  binding.aspectToast.text = listOf("FIT", "FILL", "16:9", "21:9", "STRETCH")[index]
  binding.aspectToast.visibility = View.VISIBLE
  handler.removeCallbacks(hideAspect); handler.postDelayed(hideAspect, 1100L)
 }
 private fun cycleAspect() { applyAspect(aspectIndex); aspectIndex = (aspectIndex + 1) % 5; revealControls() }
 private fun aspectLabel() = listOf("Fit", "Fill", "16:9", "21:9", "Stretch")[aspectIndex]

 private fun toggleTouchLock(force: Boolean? = null) {
  touchLocked = force ?: !touchLocked
  binding.unlockBtn.visibility = if (touchLocked) View.VISIBLE else View.GONE
  if (touchLocked) {
   openPopover = ""; subView = ""; binding.popoverCard.visibility = View.GONE
   setControlsVisible(false)
   Toast.makeText(this, "Touch controls locked", Toast.LENGTH_SHORT).show()
  } else {
   setControlsVisible(true)
   Toast.makeText(this, "Touch controls unlocked", Toast.LENGTH_SHORT).show()
  }
 }

 private fun formatTime(ms: Long): String {
  val seconds = ms.coerceAtLeast(0L) / 1000L
  val hours = seconds / 3600L
  return if (hours > 0L) String.format(Locale.getDefault(), "%02d:%02d:%02d", hours, (seconds / 60L) % 60L, seconds % 60L)
  else String.format(Locale.getDefault(), "%02d:%02d", seconds / 60L, seconds % 60L)
 }
 private fun dp(value: Int) = (resources.displayMetrics.density * value).toInt()
 private fun enterImmersive() {
  WindowCompat.setDecorFitsSystemWindows(window, false)
  val controller = WindowInsetsControllerCompat(window, window.decorView)
  controller.hide(WindowInsetsCompat.Type.systemBars())
  controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
 }

 private fun focusFirstPopoverRow() {
  for (index in 0 until binding.popoverBody.childCount) {
   val child = binding.popoverBody.getChildAt(index)
   if (child.isFocusable) { child.requestFocus(); return }
  }
 }
 override fun dispatchTouchEvent(event: MotionEvent): Boolean {
  if (event.actionMasked == MotionEvent.ACTION_DOWN && controlsVisible && openPopover.isEmpty()) scheduleAutoHide()
  return super.dispatchTouchEvent(event)
 }
 override fun dispatchKeyEvent(event: KeyEvent): Boolean {
  if (event.action == KeyEvent.ACTION_DOWN) {
   if (event.keyCode == KeyEvent.KEYCODE_BACK) { handleBack(); return true }
   if (!controlsVisible) {
    when (event.keyCode) {
     KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { seekBy(-10_000L); return true }
     KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seekBy(10_000L); return true }
     KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
      togglePlayback(); setControlsVisible(true); return true
     }
     KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_MENU -> {
      setControlsVisible(true); binding.playPauseButton.requestFocus(); return true
     }
    }
   } else {
    handler.removeCallbacks(hideControls)
    when (event.keyCode) {
     KeyEvent.KEYCODE_MEDIA_REWIND -> { seekBy(-10_000L); return true }
     KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seekBy(10_000L); return true }
    }
    scheduleAutoHide()
   }
  }
  return super.dispatchKeyEvent(event)
 }
 private fun handleBack() {
  when {
   openPopover.isNotEmpty() -> closePopover()
   controlsVisible -> setControlsVisible(false)
   else -> finish()
  }
 }
 @Deprecated("Use system back dispatcher")
 override fun onBackPressed() { handleBack() }

 private fun saveCurrentProgress() {
  if (::mediaPlayer.isInitialized && sourceUrl.isNotBlank()) history.saveProgress(sourceUrl, movieTitle, mediaPlayer.time, mediaPlayer.length)
 }
 override fun onPause() { saveCurrentProgress(); super.onPause() }
 override fun onDestroy() {
  scope.cancel(); handler.removeCallbacksAndMessages(null)
  if (::mediaPlayer.isInitialized) { saveCurrentProgress(); mediaPlayer.stop(); mediaPlayer.detachViews(); mediaPlayer.release() }
  if (::libVlc.isInitialized) libVlc.release()
  fileDescriptor?.close(); fileDescriptor = null
  super.onDestroy()
 }

 companion object {
  const val EXTRA_URL = "streamvg.url"
  const val EXTRA_TITLE = "streamvg.title"
  const val EXTRA_START_POSITION = "streamvg.start_position"
 }
}