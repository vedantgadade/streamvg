package com.streamvg.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class HistoryItem(
    val url: String,
    val title: String,
    val positionMs: Long,
    val durationMs: Long,
    val updatedAt: Long
)

class HistoryStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("streamvg_history", Context.MODE_PRIVATE)

    @Synchronized
    fun saveProgress(url: String, title: String, posMs: Long, durMs: Long) {
        if (url.isBlank()) return
        val items = getAll().filterNot { it.url == url }.toMutableList()
        items.add(0, HistoryItem(url, title, posMs.coerceAtLeast(0), durMs.coerceAtLeast(0), System.currentTimeMillis()))
        val json = JSONArray()
        items.take(20).forEach { item ->
            json.put(JSONObject().apply {
                put("url", item.url); put("title", item.title)
                put("positionMs", item.positionMs); put("durationMs", item.durationMs)
                put("updatedAt", item.updatedAt)
            })
        }
        prefs.edit().putString(KEY_HISTORY, json.toString()).apply()
    }

    @Synchronized
    fun getResumePosition(url: String): Long = getAll().firstOrNull { it.url == url }?.positionMs ?: 0L

    @Synchronized
    fun getAll(): List<HistoryItem> {
        val raw = prefs.getString(KEY_HISTORY, null) ?: return emptyList()
        return runCatching {
            val array = JSONArray(raw)
            buildList {
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    val url = item.optString("url")
                    if (url.isNotBlank()) add(HistoryItem(url, item.optString("title").ifBlank { "StreamVG Video" },
                        item.optLong("positionMs"), item.optLong("durationMs"), item.optLong("updatedAt")))
                }
            }
        }.getOrDefault(emptyList())
    }

    fun clear() { prefs.edit().remove(KEY_HISTORY).apply() }
    companion object { private const val KEY_HISTORY = "items" }
}
