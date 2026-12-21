package com.doctorcoach.mobile;

/** Distinct one-use foreground activation consent, not enrollment or a grant.
 * UI supplies the independently resolved context before and after its dialog.
 * The activation transport still repeats live checks before any issuance. */
final class StepsActivationConsent {
    private static final long MAX_MS=90000;
    private final StepsContextPolicy.Context reviewed;
    private final long started;
    private final StepsContextCancellation root;
    private boolean used;
    StepsActivationConsent(StepsContextPolicy.Context reviewed,long started,StepsContextCancellation root) {
        if(reviewed==null||started<0||root==null||root.isCancelled()) throw StepsContextPolicy.invalid();
        this.reviewed=reviewed; this.started=started; this.root=root;
    }
    synchronized StepsContextPolicy.Context accept(StepsContextPolicy.Context fresh,long now,boolean live,boolean confirmed) {
        if(used) throw StepsContextPolicy.invalid();
        used=true;
        if(!confirmed||!live||root.isCancelled()||now<started||now-started>MAX_MS||
           fresh==null||!reviewed.origin.equals(fresh.origin)||!StepsEnrollmentReview.matches(reviewed,fresh)) throw StepsContextPolicy.invalid();
        return fresh;
    }
    synchronized void cancel(){used=true; root.cancel();}
}
