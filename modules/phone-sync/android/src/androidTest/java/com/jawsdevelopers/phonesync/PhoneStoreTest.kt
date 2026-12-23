package com.jawsdevelopers.phonesync

import android.Manifest
import android.content.ContentUris
import android.content.ContentValues
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.ContactsContract.Data
import android.provider.ContactsContract.RawContacts
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Runs the operations recorded by __tests__/phoneSync.test.ts against Android's own calendar and contacts storage. */
@RunWith(AndroidJUnit4::class)
class PhoneStoreTest {
  @get:Rule
  val permissions: GrantPermissionRule = GrantPermissionRule.grant(
    Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR, Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS,
  )

  private val name = "me@example.test"
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val resolver = instrumentation.targetContext.contentResolver
  private val store = PhoneStore(instrumentation.targetContext)
  private val recorded = JSONObject(instrumentation.context.assets.open("operations.json").bufferedReader().readText())

  @Before
  fun addAccount() = store.addAccount(name)

  @After
  fun removeAccount() = store.removeAccount(name)

  /** Recorded operations with the IDs of this phone. */
  private fun run(operations: String, vararg ids: Pair<String, Long>): JSONArray {
    var json = recorded.getJSONArray(operations).toString()
    for ((key, id) in ids) json = json.replace(recorded.getLong(key).toString(), id.toString())
    return store.apply(name, JSONArray(json))
  }

  private fun insert(table: String, values: String) =
    store.apply(name, JSONArray("""[{"type":"insert","table":"$table","values":$values}]""")).getLong(0)

  private fun rows(table: String, columns: String, where: String): List<JSONObject> {
    val list = columns.split(",").joinToString(",") { "\"$it\"" }
    val result = store.query(name, JSONObject("""{"table":"$table","columns":[$list],"where":$where}"""))
    return List(result.length()) { result.getJSONObject(it) }
  }

  private fun starts(event: Long): List<Long> {
    val range = Instances.CONTENT_URI.buildUpon().appendPath("1767225600000").appendPath("1775001600000").build()
    val found = ArrayList<Long>()
    resolver.query(range, arrayOf(Instances.BEGIN, Instances.EVENT_ID, Events.ORIGINAL_ID), null, null, Instances.BEGIN)!!.use {
      while (it.moveToNext()) if (it.getLong(1) == event || it.getLong(2) == event) found.add(it.getLong(0))
    }
    return found
  }

  @Test
  fun calendar() {
    val calendar = insert(
      "calendars",
      """{"_sync_id":"c","name":"Personal","calendar_displayName":"Personal","calendar_color":-13149305,"calendar_access_level":700,
        "ownerAccount":"$name","visible":1,"sync_events":1,"allowedReminders":"1"}""",
    )
    val id = run("eventInsert", "parentId" to calendar).getLong(0)
    val columns = "title,dirty,deleted,original_id,sync_data1"
    assertEquals(listOf("One", "Moved"), rows("events", columns, """{"calendar_id":$calendar}""").sortedBy { it.optLong("original_id") }.map { it.getString("title") })
    assertEquals(id, rows("events", columns, """{"title":"Moved"}""").single().getLong("original_id"))
    // Weekly, four times from 5 January at 09:00 in Zurich: the 12th is excluded and the 19th moved to 14:00.
    assertEquals(listOf(1767600000000L, 1768827600000L, 1769414400000L), starts(id))
    assertEquals(10, rows("reminders", "minutes", """{"event_id":$id}""").single().getInt("minutes"))

    // What a calendar app does.
    assertEquals(1, resolver.update(ContentUris.withAppendedId(Events.CONTENT_URI, id), ContentValues().apply { put(Events.TITLE, "Edited") }, null, null))
    assertEquals(1, rows("events", columns, """{"_id":$id}""").single().getInt("dirty"))
    run("eventClean", "eventId" to id)
    assertEquals(0, rows("events", columns, """{"_id":$id}""").single().getInt("dirty"))

    run("eventUpdate", "parentId" to calendar, "eventId" to id)
    assertEquals("Two", rows("events", columns, """{"_id":$id}""").single().getString("title"))
    assertEquals(3, starts(id).size)

    // Deleting one occurrence, then the series.
    val exception = ContentUris.withAppendedId(Events.CONTENT_EXCEPTION_URI, id)
    resolver.insert(exception, ContentValues().apply {
      put(Events.ORIGINAL_INSTANCE_TIME, 1767600000000L)
      put(Events.STATUS, Events.STATUS_CANCELED)
    })
    val cancelled = rows("events", "eventStatus,dirty,originalInstanceTime", """{"original_id":$id,"eventStatus":2}""").single()
    assertEquals(1767600000000L, cancelled.getLong("originalInstanceTime"))
    assertEquals(1, cancelled.getInt("dirty"))
    resolver.delete(ContentUris.withAppendedId(Events.CONTENT_URI, id), null, null)
    assertEquals(1, rows("events", columns, """{"_id":$id}""").single().getInt("deleted"))
    run("eventRemove", "eventId" to id)
    assertEquals(0, rows("events", columns, """{"calendar_id":$calendar}""").size)
  }

  @Test
  fun contacts() {
    insert("settings", """{"ungrouped_visible":1,"should_sync":1}""")
    val group = insert("groups", """{"sourceid":"g","title":"Personal","group_visible":1,"group_is_read_only":1}""")
    val id = run("contactInsert", "parentId" to group).getLong(0)
    val columns = "sourceid,sync1,sync2,dirty,deleted"
    assertEquals(0, rows("rawContacts", columns, """{"_id":$id}""").single().getInt("dirty"))
    fun data(kind: String) = rows("data", "data1,data2,data3", """{"raw_contact_id":$id,"mimetype":"vnd.android.cursor.item/$kind"}""")
    assertEquals("Rossi", data("name").single().getString("data3"))
    assertEquals(group, data("group_membership").single().getLong("data1"))

    // What a contacts app does.
    val changed = resolver.update(
      Data.CONTENT_URI, ContentValues().apply { put("data1", "+41790000009") },
      "raw_contact_id=? AND mimetype=?", arrayOf(id.toString(), "vnd.android.cursor.item/phone_v2"),
    )
    assertEquals(1, changed)
    assertEquals(1, rows("rawContacts", columns, """{"_id":$id}""").single().getInt("dirty"))
    run("contactClean", "contactId" to id)
    assertEquals(0, rows("rawContacts", columns, """{"_id":$id}""").single().getInt("dirty"))

    run("contactUpdate", "parentId" to group, "contactId" to id)
    assertEquals("Bianchi", data("name").single().getString("data3"))
    assertEquals("+41790000001", data("phone_v2").single().getString("data1"))
    assertEquals(0, rows("rawContacts", columns, """{"_id":$id}""").single().getInt("dirty"))

    resolver.delete(ContentUris.withAppendedId(RawContacts.CONTENT_URI, id), null, null)
    assertEquals(1, rows("rawContacts", columns, """{"_id":$id}""").single().getInt("deleted"))
    run("contactRemove", "contactId" to id)
    assertTrue(rows("rawContacts", columns, """{"_id":$id}""").isEmpty())
  }
}
