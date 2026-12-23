package com.jawsdevelopers.phonesync

import android.accounts.Account
import android.accounts.AccountManager
import android.content.ContentProviderOperation
import android.content.ContentResolver
import android.content.ContentUris
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject

/**
 * Access to the phone's calendars and contacts as the sync adapter of our own account.
 * What to read and write is decided in services/phoneSync.ts; requests are JSON so that
 * numbers and binary values cross the bridge unchanged.
 */
class PhoneStore(private val context: Context) {
  private val accountType = context.getString(R.string.phone_sync_account_type)

  fun accounts(): List<String> = AccountManager.get(context).getAccountsByType(accountType).map { it.name }

  fun addAccount(name: String) {
    if (name in accounts()) return
    val account = Account(name, accountType)
    check(AccountManager.get(context).addAccountExplicitly(account, null, null)) { "The phone refused the account." }
    for (authority in listOf(CalendarContract.AUTHORITY, ContactsContract.AUTHORITY)) {
      ContentResolver.setIsSyncable(account, authority, 1)
      ContentResolver.setSyncAutomatically(account, authority, true)
    }
  }

  /** Android removes the calendars and contacts of the account with it. */
  fun removeAccount(name: String) {
    if (name in accounts()) AccountManager.get(context).removeAccountExplicitly(Account(name, accountType))
  }

  /** `{table, columns, where}` to an array of rows. */
  fun query(account: String, request: JSONObject): JSONArray {
    val columns = request.getJSONArray("columns").let { list -> Array(list.length()) { column(list.getString(it)) } }
    val (selection, arguments) = where(request.optJSONObject("where"))
    val rows = JSONArray()
    val cursor = context.contentResolver.query(uri(account, request.getString("table")), columns, selection, arguments, null)
      ?: error("The phone's storage did not answer.")
    cursor.use {
      while (it.moveToNext()) {
        val row = JSONObject()
        for (index in columns.indices) {
          row.put(
            columns[index],
            when (it.getType(index)) {
              Cursor.FIELD_TYPE_INTEGER -> it.getLong(index)
              Cursor.FIELD_TYPE_FLOAT -> it.getDouble(index)
              Cursor.FIELD_TYPE_STRING -> it.getString(index)
              else -> JSONObject.NULL
            },
          )
        }
        rows.put(row)
      }
    }
    return rows
  }

  /**
   * Apply all operations or none. Each is `{type, table, values, where, refs}`, where `refs` maps a
   * column to the index of an earlier insert whose ID it takes. Returns the ID of each inserted row.
   */
  fun apply(account: String, operations: JSONArray): JSONArray {
    if (operations.length() == 0) return JSONArray()
    val list = ArrayList<ContentProviderOperation>()
    var authority: String? = null
    for (index in 0 until operations.length()) {
      val operation = operations.getJSONObject(index)
      val table = operation.getString("table")
      val uri = uri(account, table)
      require(authority == null || authority == uri.authority) { "One batch cannot change calendars and contacts." }
      authority = uri.authority
      val type = operation.getString("type")
      val builder = when (type) {
        "insert" -> ContentProviderOperation.newInsert(uri)
        "update" -> ContentProviderOperation.newUpdate(uri)
        "delete" -> ContentProviderOperation.newDelete(uri)
        else -> throw IllegalArgumentException("Unknown operation $type")
      }
      if (type == "insert") {
        if (table in OWNED) {
          builder.withValue("account_name", account).withValue("account_type", accountType)
        }
      } else {
        val conditions = operation.optJSONObject("where")
        require(conditions != null && conditions.length() > 0) { "Refusing to change every row." }
        val (selection, arguments) = where(conditions)
        builder.withSelection(selection, arguments)
      }
      operation.optJSONObject("values")?.let { values ->
        for (key in values.keys()) builder.withValue(column(key), value(values.get(key)))
      }
      operation.optJSONObject("refs")?.let { refs ->
        for (key in refs.keys()) builder.withValueBackReference(column(key), refs.getInt(key))
      }
      list.add(builder.build())
    }
    val ids = JSONArray()
    for (result in context.contentResolver.applyBatch(authority!!, list)) {
      ids.put(result.uri?.let { runCatching { ContentUris.parseId(it) }.getOrNull() } ?: JSONObject.NULL)
    }
    return ids
  }

  private fun uri(account: String, table: String): Uri {
    val base = TABLES[table] ?: throw IllegalArgumentException("Unknown table $table")
    // Both providers use the same parameter names.
    return base.buildUpon()
      .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
      .appendQueryParameter("account_name", account)
      .appendQueryParameter("account_type", accountType)
      .build()
  }

  private fun where(conditions: JSONObject?): Pair<String?, Array<String>?> {
    if (conditions == null || conditions.length() == 0) return null to null
    val arguments = ArrayList<String>()
    val parts = conditions.keys().asSequence().map { key ->
      if (conditions.isNull(key)) {
        "${column(key)} IS NULL"
      } else {
        arguments.add(conditions.get(key).toString())
        "${column(key)}=?"
      }
    }.toList()
    return parts.joinToString(" AND ") to arguments.toTypedArray()
  }

  private fun column(name: String): String {
    require(COLUMN.matches(name)) { "Invalid column" }
    return name
  }

  private fun value(value: Any): Any? = when (value) {
    JSONObject.NULL -> null
    is JSONObject -> Base64.decode(value.getString("base64"), Base64.DEFAULT)
    else -> value
  }

  private companion object {
    val COLUMN = Regex("[A-Za-z_0-9]+")
    val OWNED = setOf("calendars", "groups", "rawContacts", "settings")
    val TABLES: Map<String, Uri> = mapOf(
      "calendars" to CalendarContract.Calendars.CONTENT_URI,
      "events" to CalendarContract.Events.CONTENT_URI,
      "reminders" to CalendarContract.Reminders.CONTENT_URI,
      "attendees" to CalendarContract.Attendees.CONTENT_URI,
      "groups" to ContactsContract.Groups.CONTENT_URI,
      "rawContacts" to ContactsContract.RawContacts.CONTENT_URI,
      "data" to ContactsContract.Data.CONTENT_URI,
      "settings" to ContactsContract.Settings.CONTENT_URI,
    )
  }
}
