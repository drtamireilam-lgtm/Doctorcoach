package com.doctorcoach.mobile

import android.webkit.CookieManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** Process-local handoff from the native activation transaction, never page
 * identity. Android has no cookie change observer; reread the pinned native
 * cookie store before every captured read and dispatch. Only its validated
 * digest enters the vault. No cookie is persisted, sent or exposed to JS. */
internal class StepsExecutionIdentity(
    private val vault: StepsGrantVault,
    private val owner: StepsGrantVault.ExecutionOwner,
) {
    private val origin=BuildConfig.APP_ORIGIN
    fun belongsTo(vault:StepsGrantVault,owner:StepsGrantVault.ExecutionOwner):Boolean =
        this.vault === vault && this.owner === owner && vault.executionOwnerCurrent(owner)

    suspend fun current():Boolean {
        currentCoroutineContext().ensureActive()
        if(!belongsTo(vault,owner)) return false
        val hash=try {
            StepsBoundedRead.call(5_000L) {
                withContext(Dispatchers.IO) {
                    // A noncooperative provider call can finish late. The
                    // bounded gate discards late results rather than trusting
                    // them or claiming that the underlying call was cancelled.
                    val header=CookieManager.getInstance().getCookie(origin+StepsContextPolicy.PATH)
                    StepsClaimCodec.sha256(StepsContextPolicy.soleCookie(header))
                }
            }
        } catch (cancelled:CancellationException) {
            throw cancelled
        } catch (_:Exception) {
            null
        }
        currentCoroutineContext().ensureActive()
        return vault.observeExecutionSession(owner,origin,hash)
    }
}
