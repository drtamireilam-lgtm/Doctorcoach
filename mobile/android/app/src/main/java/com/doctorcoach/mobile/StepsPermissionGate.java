package com.doctorcoach.mobile;

/** Main-thread-only permission result fence. OS permission UI can outlive a
 * WebView binding; an invalidated result must never run a replacement action.
 * Only the outstanding bit survives Activity recreation, never a scope or data. */
final class StepsPermissionGate {
    private boolean outstanding;
    private Runnable callback;

    boolean begin(Runnable action) {
        if (outstanding || action == null) return false;
        outstanding = true;
        callback = action;
        return true;
    }
    boolean outstanding() { return outstanding; }
    void invalidate() { callback = null; }
    void restore(boolean savedOutstanding) {
        if (savedOutstanding) { outstanding = true; callback = null; }
    }
    Runnable finish() {
        if (!outstanding) return null;
        Runnable action = callback;
        callback = null;
        outstanding = false;
        return action;
    }
}
