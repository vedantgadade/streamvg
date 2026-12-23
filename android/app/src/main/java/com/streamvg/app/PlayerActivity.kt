package com.streamvg.app

import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.view.GestureDetector
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.SeekBar
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import com.streamvg.app.databinding.ActivityPlayerBinding
import kotlinx.coroutines.launch
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import java.util.Locale

class PlayerActivity : AppCompatActivity() {
    private lateinit var binding: ActivityPlayerBinding
    private lateinit var libVlc: LibVLC
    private lateinit var mediaPlayer: MediaPlayer
    private lateinit var history: HistoryStore
    private var sourceUrl = ""
    private var movieTitle = "StreamVG Video"
    private var fileDescriptor: ParcelFileDescriptor? = null
    private var controlsVisible = true
    private var userSeeking = false
    private var currentSpeed = 1.0f
    private var aspectIndex = 0
    private var syncIndex = 1
    private var hudDelta = 0L
    private var hudLastAt = 0L
    private val handler = Handler(Looper.getMainLooper())
    private val playerScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val hideControls = Runnable { if (mediaPlayer.isPlaying) setControlsVisible(false) }
    private val hideHud = Runnable { binding.seekHud.visibility = View.GONE }
    private val progressUpdate = object : Runnable {
        override fun run() {
            if (::mediaPlayer.isInitialized) {
                val duration = mediaPlayer.length.coerceAtLeast(0L)
                val position = mediaPlayer.time.coerceAtLeast(0L)
                if (!userSeeking && duration > 0) binding.seekBar.progress =
                    ((position.toDouble() / duration) * binding.seekBar.max).toInt()
                binding.currentTime.text = formatTime(position)
                binding.totalTime.text = formatTime(duration)
                if (position > 0) history.saveProgress(sourceUrl, movieTitle, position, duration)
            }
            handler.postDelayed(this, 5000L)
        }
    }

    private val subtitlePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching { contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            val added = runCatching { mediaPlayer.addSlave(IMedia.Slave.Type.Subtitle, uri, true) }.getOrDefault(false)
            Toast.makeText(this, if (added) "Subtitle loaded" else "Could not load subtitle", Toast.LENGTH_SHORT).show()
        }
    }

    private val gestureDetector by lazy {
        GestureDetector(this, object : GestureDetector.SimpleOnGestureListener() {
            override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
                setControlsVisible(!controlsVisible); return true
            }
            override fun onDoubleTap(e: MotionEvent): Boolean {
                val width = binding.touchSurface.width.toFloat().coerceAtLeast(1f)
                when {
                    e.x < width * 0.4f -> seekBy(-10_000L)
                    e.x > width * 0.6f -> seekBy(10_000L)
                    else -> togglePlayback()
                }
                return true
            }
        })
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityPlayerBinding.inflate(layoutInflater)
        setContentView(binding.root)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enterImmersive()
        history = HistoryStore(this)
        sourceUrl = intent.getStringExtra(EXTRA_URL).orEmpty()
        movieTitle = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: StreamVgApi.cleanTitle(sourceUrl)
        binding.movieTitle.text = movieTitle
        binding.backButton.setOnClickListener { finish() }
        binding.playPauseButton.setOnClickListener { togglePlayback() }
        binding.centerPlayButton.setOnClickListener { togglePlayback() }
        binding.seekBackButton.setOnClickListener { seekBy(-10_000L) }
        binding.seekForwardButton.setOnClickListener { seekBy(10_000L) }
        binding.audioButton.setOnClickListener { showAudioTracks() }
        binding.subtitleButton.setOnClickListener { showSubtitleTracks() }
        binding.aspectButton.setOnClickListener { cycleAspect() }
        binding.speedButton.setOnClickListener { chooseSpeed() }
        binding.syncButton.setOnClickListener { cycleAudioSync() }
        binding.touchSurface.setOnTouchListener { _, event -> gestureDetector.onTouchEvent(event); true }
        binding.seekBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onStartTrackingTouch(seekBar: SeekBar) { userSeeking = true; showControlsAndResetTimer() }
            override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
                if (fromUser) binding.currentTime.text =
                    formatTime(mediaPlayer.length.coerceAtLeast(0L) * progress / seekBar.max.coerceAtLeast(1))
            }
            override fun onStopTrackingTouch(seekBar: SeekBar) {
                val duration = mediaPlayer.length.coerceAtLeast(0L)
                if (duration > 0) mediaPlayer.time = duration * seekBar.progress / seekBar.max.coerceAtLeast(1)
                userSeeking = false; showControlsAndResetTimer()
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
                    MediaPlayer.Event.Buffering -> binding.bufferingProgress.visibility =
                        if (event.buffering < 100f) View.VISIBLE else View.GONE
                    MediaPlayer.Event.Playing -> {
                        binding.bufferingProgress.visibility = View.GONE
                        binding.playPauseButton.text = "Pause"
                        binding.centerPlayButton.visibility = View.GONE
                        showControlsAndResetTimer()
                    }
                    MediaPlayer.Event.Paused -> {
                        binding.bufferingProgress.visibility = View.GONE
                        binding.playPauseButton.text = "Play"
                        binding.centerPlayButton.visibility = View.VISIBLE
                        setControlsVisible(true)
                    }
                    MediaPlayer.Event.Stopped, MediaPlayer.Event.EndReached, MediaPlayer.Event.EncounteredError ->
                        binding.bufferingProgress.visibility = View.GONE
                }
            }
        }
        startPlayback()
    }

    private fun startPlayback() {
        if (sourceUrl.isBlank()) { Toast.makeText(this, "No video URL was provided", Toast.LENGTH_LONG).show(); finish(); return }
        playerScope.launch {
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
                val saved = if (requested > 0) requested else history.getResumePosition(sourceUrl)
                if (saved > 5000L) handler.postDelayed({
                    if (::mediaPlayer.isInitialized && mediaPlayer.length > saved) mediaPlayer.time = saved
                }, 900L)
                handler.removeCallbacks(progressUpdate)
                handler.postDelayed(progressUpdate, 5000L)
                showControlsAndResetTimer()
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

    private fun togglePlayback() {
        if (!::mediaPlayer.isInitialized) return
        if (mediaPlayer.isPlaying) mediaPlayer.pause() else mediaPlayer.play()
        showControlsAndResetTimer()
    }

    private fun seekBy(deltaMs: Long) {
        if (!::mediaPlayer.isInitialized) return
        val overlayWasVisible = controlsVisible
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - hudLastAt > 1500L) hudDelta = 0L
        hudDelta += deltaMs; hudLastAt = now
        val target = (mediaPlayer.time + deltaMs).coerceAtLeast(0L)
        val duration = mediaPlayer.length
        mediaPlayer.time = if (duration > 0) target.coerceAtMost(duration) else target
        binding.seekHud.text = (if (hudDelta < 0) "« " else "") + (kotlin.math.abs(hudDelta) / 1000L) +
            "s" + if (hudDelta > 0) " »" else ""
        binding.seekHud.visibility = View.VISIBLE
        handler.removeCallbacks(hideHud); handler.postDelayed(hideHud, 850L)
        if (overlayWasVisible) showControlsAndResetTimer()
    }

    private fun setControlsVisible(visible: Boolean) {
        controlsVisible = visible
        val visibility = if (visible) View.VISIBLE else View.GONE
        binding.topOverlay.visibility = visibility; binding.bottomOverlay.visibility = visibility
        if (!visible) binding.centerPlayButton.visibility = if (mediaPlayer.isPlaying) View.GONE else View.VISIBLE
        else if (mediaPlayer.isPlaying) binding.centerPlayButton.visibility = View.GONE
        handler.removeCallbacks(hideControls)
        if (visible && mediaPlayer.isPlaying) handler.postDelayed(hideControls, 3000L)
    }

    private fun showControlsAndResetTimer() = setControlsVisible(true)

    private fun showAudioTracks() {
        val tracks = mediaPlayer.audioTracks?.toList().orEmpty()
        if (tracks.isEmpty()) { Toast.makeText(this, "No audio tracks found", Toast.LENGTH_SHORT).show(); return }
        val activeIndex = tracks.indexOfFirst { it.id == mediaPlayer.audioTrack }
        val labels = tracks.map { it.name }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Audio Track")
            .setSingleChoiceItems(labels, activeIndex) { dialog, which ->
                mediaPlayer.setAudioTrack(tracks[which].id)
                dialog.dismiss()
                showControlsAndResetTimer()
            }.setNegativeButton("Close", null).show()
    }

    private fun showSubtitleTracks() {
        val tracks = mediaPlayer.spuTracks?.toList().orEmpty()
        val labels = mutableListOf("Off")
        tracks.forEach { labels.add(it.name) }
        labels.add("+ Load .srt / .vtt file")
        val selected = tracks.indexOfFirst { it.id == mediaPlayer.spuTrack } + 1
        AlertDialog.Builder(this).setTitle("Subtitles")
            .setSingleChoiceItems(labels.toTypedArray(), selected) { dialog, which ->
                when {
                    which == 0 -> { mediaPlayer.setSpuTrack(-1); dialog.dismiss() }
                    which == labels.lastIndex -> {
                        dialog.dismiss()
                        subtitlePicker.launch(arrayOf("text/*", "application/x-subrip", "application/octet-stream"))
                    }
                    else -> { mediaPlayer.setSpuTrack(tracks[which - 1].id); dialog.dismiss() }
                }
                showControlsAndResetTimer()
            }.setNegativeButton("Close", null).show()
    }

    private fun cycleAspect() {
        val modes = listOf("FIT", "FILL", "16:9", "21:9", "STRETCH")
        val mode = modes[aspectIndex % modes.size]
        when (mode) {
            "FIT" -> { mediaPlayer.setScale(0f); mediaPlayer.setAspectRatio(null) }
            "FILL" -> { mediaPlayer.setScale(1.15f); mediaPlayer.setAspectRatio(null) }
            "16:9" -> { mediaPlayer.setScale(0f); mediaPlayer.setAspectRatio("16:9") }
            "21:9" -> { mediaPlayer.setScale(0f); mediaPlayer.setAspectRatio("21:9") }
            "STRETCH" -> { mediaPlayer.setScale(0f); mediaPlayer.setAspectRatio("16:9") }
        }
        aspectIndex = (aspectIndex + 1) % modes.size
        Toast.makeText(this, mode, Toast.LENGTH_SHORT).show(); showControlsAndResetTimer()
    }

    private fun chooseSpeed() {
        val speeds = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
        val labels = speeds.map { it.toString() + "x" }.toTypedArray()
        AlertDialog.Builder(this).setTitle("Playback speed").setItems(labels) { _, which ->
            currentSpeed = speeds[which]; mediaPlayer.setRate(currentSpeed)
            binding.speedButton.text = labels[which]; showControlsAndResetTimer()
        }.setNegativeButton("Close", null).show()
    }

    private fun cycleAudioSync() {
        val delays = longArrayOf(-50_000L, 0L, 50_000L)
        syncIndex = (syncIndex + 1) % delays.size
        mediaPlayer.setAudioDelay(delays[syncIndex])
        val label = when (delays[syncIndex]) { -50_000L -> "-50ms"; 50_000L -> "+50ms"; else -> "0ms" }
        binding.syncButton.text = "Sync " + label
        Toast.makeText(this, "Audio sync " + label, Toast.LENGTH_SHORT).show()
        showControlsAndResetTimer()
    }

    private fun formatTime(ms: Long): String {
        val seconds = ms.coerceAtLeast(0L) / 1000L
        val hours = seconds / 3600L
        return if (hours > 0) String.format(Locale.getDefault(), "%02d:%02d:%02d", hours, (seconds / 60) % 60, seconds % 60)
        else String.format(Locale.getDefault(), "%02d:%02d", seconds / 60, seconds % 60)
    }

    private fun enterImmersive() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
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
                if (event.keyCode == KeyEvent.KEYCODE_BACK) { setControlsVisible(false); return true }
                if (event.keyCode == KeyEvent.KEYCODE_MEDIA_REWIND) { seekBy(-10_000L); return true }
                if (event.keyCode == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) { seekBy(10_000L); return true }
                handler.postDelayed(hideControls, 3000L)
            }
        }
        return super.dispatchKeyEvent(event)
    }

    @Deprecated("Use system back dispatcher")
    override fun onBackPressed() {
        if (controlsVisible) setControlsVisible(false) else super.onBackPressed()
    }

    private fun saveCurrentProgress() {
        if (::mediaPlayer.isInitialized && sourceUrl.isNotBlank()) {
            history.saveProgress(sourceUrl, movieTitle, mediaPlayer.time, mediaPlayer.length)
        }
    }

    override fun onPause() { saveCurrentProgress(); super.onPause() }

    override fun onDestroy() {
        playerScope.cancel()
        handler.removeCallbacksAndMessages(null)
        if (::mediaPlayer.isInitialized) {
            saveCurrentProgress(); mediaPlayer.stop(); mediaPlayer.detachViews(); mediaPlayer.release()
        }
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