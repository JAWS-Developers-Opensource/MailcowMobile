package com.jawsdevelopers.phonesync

import android.accounts.AbstractAccountAuthenticator
import android.accounts.Account
import android.accounts.AccountAuthenticatorResponse
import android.accounts.AccountManager
import android.app.Service
import android.content.AbstractThreadedSyncAdapter
import android.content.ContentProviderClient
import android.content.Context
import android.content.Intent
import android.content.SyncResult
import android.os.Bundle
import android.os.IBinder

/** Declares our account type to Android. Signing in happens in the app, and no password is stored here. */
class AuthenticatorService : Service() {
  private val authenticator by lazy { Authenticator(this) }

  override fun onBind(intent: Intent?): IBinder? = authenticator.iBinder
}

private class Authenticator(private val context: Context) : AbstractAccountAuthenticator(context) {
  /** "Add account" in the system settings opens the app. */
  override fun addAccount(
    response: AccountAuthenticatorResponse?, accountType: String?, authTokenType: String?, requiredFeatures: Array<out String>?, options: Bundle?,
  ) = Bundle().apply {
    putParcelable(AccountManager.KEY_INTENT, context.packageManager.getLaunchIntentForPackage(context.packageName))
  }

  override fun editProperties(response: AccountAuthenticatorResponse?, accountType: String?): Bundle? = null
  override fun confirmCredentials(response: AccountAuthenticatorResponse?, account: Account?, options: Bundle?): Bundle? = null
  override fun getAuthToken(response: AccountAuthenticatorResponse?, account: Account?, authTokenType: String?, options: Bundle?): Bundle? = null
  override fun getAuthTokenLabel(authTokenType: String?): String? = null
  override fun updateCredentials(response: AccountAuthenticatorResponse?, account: Account?, authTokenType: String?, options: Bundle?): Bundle? = null
  override fun hasFeatures(response: AccountAuthenticatorResponse?, account: Account?, features: Array<out String>?) =
    Bundle().apply { putBoolean(AccountManager.KEY_BOOLEAN_RESULT, false) }
}

/**
 * Calendar and contact apps only let people edit accounts that have a sync adapter.
 * The work itself is done in TypeScript by the background task in services/phoneSyncTask.ts.
 */
abstract class SyncService : Service() {
  private val adapter by lazy {
    object : AbstractThreadedSyncAdapter(this, true) {
      override fun onPerformSync(account: Account, extras: Bundle, authority: String, provider: ContentProviderClient, result: SyncResult) = Unit
    }
  }

  override fun onBind(intent: Intent?): IBinder? = adapter.syncAdapterBinder
}

class CalendarSyncService : SyncService()

class ContactsSyncService : SyncService()
