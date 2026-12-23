package com.jawsdevelopers.phonesync

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

class PhoneSyncModule : Module() {
  private val store: PhoneStore
    get() = PhoneStore((appContext.reactContext ?: throw Exceptions.ReactContextLost()).applicationContext)

  override fun definition() = ModuleDefinition {
    Name("PhoneSync")

    AsyncFunction("accounts") { store.accounts() }
    AsyncFunction("addAccount") { name: String -> store.addAccount(name) }
    AsyncFunction("removeAccount") { name: String -> store.removeAccount(name) }
    AsyncFunction("query") { account: String, request: String -> store.query(account, JSONObject(request)).toString() }
    AsyncFunction("apply") { account: String, operations: String -> store.apply(account, JSONArray(operations)).toString() }
  }
}
