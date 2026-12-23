package com.streamvg.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.inputmethod.EditorInfo
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import com.streamvg.app.databinding.ActivityMainBinding
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {
    private lateinit var binding: ActivityMainBinding
    private lateinit var history: HistoryStore
    private var remoteCode: String? = null
    private var pollingJob: Job? = null
    private val mainScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var isResumed = false

    private val openVideo = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            openPlayer(uri.toString(), uri.lastPathSegment ?: "Local video")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        history = HistoryStore(this)
        binding.playButton.setOnClickListener { playEnteredUrl() }
        binding.pastePlayButton.setOnClickListener { pasteAndPlay() }
        binding.localFileButton.setOnClickListener { openVideo.launch(arrayOf("video/*", "*/*")) }
        binding.refreshQrButton.setOnClickListener { createRemote() }
        binding.clearHistoryButton.setOnClickListener { history.clear(); renderHistory() }
        binding.urlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) { playEnteredUrl(); true } else false
        }
        adaptSections()
        handleIncomingIntent(intent)
        renderHistory()
        createRemote()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent); setIntent(intent); handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val shared = if (intent.action == Intent.ACTION_SEND) intent.getStringExtra(Intent.EXTRA_TEXT)?.trim() else null
        @Suppress("DEPRECATION")
        val sharedUri = intent.data ?: (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
        when {
            !shared.isNullOrBlank() -> openPlayer(shared, StreamVgApi.cleanTitle(shared))
            intent.action == Intent.ACTION_VIEW && sharedUri != null -> openPlayer(sharedUri.toString(), sharedUri.lastPathSegment ?: "Video")
            sharedUri != null -> openPlayer(sharedUri.toString(), sharedUri.lastPathSegment ?: "Video")
        }
    }

    private fun playEnteredUrl() {
        val value = binding.urlInput.text?.toString()?.trim().orEmpty()
        if (value.isBlank()) { binding.urlInput.error = "Enter a video URL"; return }
        openPlayer(value, StreamVgApi.cleanTitle(value))
    }

    private fun pasteAndPlay() {
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip: ClipData? = clipboard.primaryClip
        val value = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString()?.trim().orEmpty()
        if (value.isBlank()) { Toast.makeText(this, "Clipboard is empty", Toast.LENGTH_SHORT).show(); return }
        binding.urlInput.setText(value); openPlayer(value, StreamVgApi.cleanTitle(value))
    }

    private fun openPlayer(url: String, title: String, positionMs: Long = 0L) {
        startActivity(Intent(this, PlayerActivity::class.java).apply {
            putExtra(PlayerActivity.EXTRA_URL, url); putExtra(PlayerActivity.EXTRA_TITLE, title)
            putExtra(PlayerActivity.EXTRA_START_POSITION, positionMs)
        })
    }

    private fun adaptSections() {
        val wide = resources.configuration.screenWidthDp >= 700 ||
            resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE
        val remote = binding.remoteCard.layoutParams as LinearLayout.LayoutParams
        if (wide) {
            binding.sectionsRow.orientation = LinearLayout.HORIZONTAL
            remote.width = 0; remote.weight = 1f; remote.marginEnd = (resources.displayMetrics.density * 8).toInt()
            binding.remoteCard.layoutParams = remote
            val recent = binding.recentCard.layoutParams as LinearLayout.LayoutParams
            recent.width = 0; recent.weight = 1f; recent.marginStart = (resources.displayMetrics.density * 8).toInt(); recent.topMargin = 0
            binding.recentCard.layoutParams = recent
        } else {
            binding.sectionsRow.orientation = LinearLayout.VERTICAL
            remote.width = LinearLayout.LayoutParams.MATCH_PARENT; remote.weight = 0f; remote.marginEnd = 0
            binding.remoteCard.layoutParams = remote
        }
    }

    private fun createRemote() {
        pollingJob?.cancel()
        binding.remoteCodeText.text = "Creating a secure remote session..."
        mainScope.launch {
            val code = StreamVgApi.createRemoteSession()
            remoteCode = code
            if (code == null) {
                binding.remoteCodeText.text = "Remote connection unavailable. Tap Refresh QR."
                binding.qrImage.setImageDrawable(null); return@launch
            }
            val remoteUrl = StreamVgApi.WEB_BASE + "/?remote=" + code
            binding.qrImage.setImageBitmap(StreamVgApi.generateQrBitmap(remoteUrl, 420))
            binding.remoteCodeText.text = "Ready • Scan with your phone"
            if (isResumed) startPolling(code)
        }
    }

    private fun startPolling(code: String) {
        if (pollingJob?.isActive == true && remoteCode == code) return
        pollingJob?.cancel()
        pollingJob = mainScope.launch {
            while (isActive && remoteCode == code) {
                val url = StreamVgApi.pollRemoteSession(code)
                if (!url.isNullOrBlank()) {
                    remoteCode = null; pollingJob = null
                    openPlayer(url, StreamVgApi.cleanTitle(url)); break
                }
                delay(1800)
            }
        }
    }

    override fun onResume() {
        super.onResume(); isResumed = true; remoteCode?.let { startPolling(it) }; renderHistory()
    }

    override fun onPause() {
        isResumed = false; pollingJob?.cancel(); pollingJob = null; super.onPause()
    }

    private fun renderHistory() {
        binding.historyList.removeAllViews()
        val items = history.getAll()
        binding.emptyHistoryText.visibility = if (items.isEmpty()) android.view.View.VISIBLE else android.view.View.GONE
        val formatter = SimpleDateFormat("dd MMM, HH:mm", Locale.getDefault())
        items.forEach { item ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL; background = getDrawable(R.drawable.bg_focus_card)
                isFocusable = true; isClickable = true; setPadding(14, 12, 14, 12)
                addView(TextView(this@MainActivity).apply {
                    text = item.title; setTextColor(android.graphics.Color.WHITE); textSize = 14f; maxLines = 1
                })
                addView(TextView(this@MainActivity).apply {
                    val resume = if (item.positionMs > 0) "Resume " + formatTime(item.positionMs) else "Start from beginning"
                    text = resume + "  •  " + formatter.format(Date(item.updatedAt))
                    setTextColor(android.graphics.Color.rgb(160, 166, 185)); textSize = 11f; setPadding(0, 5, 0, 0)
                })
                setOnClickListener { openPlayer(item.url, item.title, item.positionMs) }
            }
            val params = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            params.topMargin = (resources.displayMetrics.density * 8).toInt()
            binding.historyList.addView(row, params)
        }
    }

    override fun onDestroy() { mainScope.cancel(); super.onDestroy() }

    private fun formatTime(ms: Long): String {
        val total = ms / 1000
        return "%02d:%02d".format(Locale.getDefault(), total / 3600, (total / 60) % 60)
    }
}