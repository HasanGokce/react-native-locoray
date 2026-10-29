package dev.openlocation

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

internal class LocationStore(context: Context) : SQLiteOpenHelper(context, "open-location.db", null, 1) {
  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL("CREATE TABLE locations (sequence INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)")
    db.execSQL("CREATE TABLE history (sequence INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL)")
  }
  override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit
  @Synchronized fun append(table: String, payload: JSONObject, max: Int) {
    require(table == "locations" || table == "history")
    val db = writableDatabase
    db.beginTransaction()
    try {
      db.execSQL("INSERT INTO $table(payload) VALUES (?)", arrayOf(payload.toString()))
      db.execSQL("DELETE FROM $table WHERE sequence NOT IN (SELECT sequence FROM $table ORDER BY sequence DESC LIMIT ?)", arrayOf(max))
      db.setTransactionSuccessful()
    } finally { db.endTransaction() }
  }
  @Synchronized fun read(table: String, limit: Int): List<Map<String, Any?>> {
    require(table == "locations" || table == "history")
    require(limit in 1..1000)
    return readableDatabase.rawQuery("SELECT payload FROM $table ORDER BY sequence DESC LIMIT ?", arrayOf(limit.toString())).use { cursor ->
      buildList {
        while (cursor.moveToNext()) {
          val item = JSONObject(cursor.getString(0))
          add(item.keys().asSequence().associateWith { key -> item.get(key).let { if (it == JSONObject.NULL) null else it } })
        }
      }
    }
  }
  @Synchronized fun clear() { writableDatabase.execSQL("DELETE FROM locations") }
}
