package com.doctorcoach.mobile;

/** One-use, memory-only review. A successful review permits local public-key
 * preparation only; it does not authorize operator enrollment or grants. */
final class StepsEnrollmentReview {
    private static final long MAX_REVIEW_MS=120000;
    private final StepsContextPolicy.Context first;
    private final long started;
    private boolean used;
    StepsEnrollmentReview(StepsContextPolicy.Context context,long monotonic,boolean live) {
        if(context==null || !live || monotonic<0) throw StepsContextPolicy.invalid();
        first=context; started=monotonic;
    }
    synchronized void cancel() { used=true; }
    synchronized StepsContextPolicy.Context accept(StepsContextPolicy.Context fresh,long monotonic,boolean live,boolean confirmed) {
        if(used) throw StepsContextPolicy.invalid();
        used=true;
        if(!confirmed || !live || monotonic<started || monotonic-started>MAX_REVIEW_MS || !matches(first,fresh))
            throw StepsContextPolicy.invalid();
        return fresh;
    }
    static boolean matches(StepsContextPolicy.Context a,StepsContextPolicy.Context b) {
        return a!=null && b!=null && a.ownerId.equals(b.ownerId) && a.sessionHash.equals(b.sessionHash) &&
            a.connectionId.equals(b.connectionId) && a.generation.equals(b.generation) &&
            a.version==b.version && a.revision==b.revision;
    }
    // Fingerprint of public coordinates only. Not an account ID or proof of
    // consent. Independent operator must compare it to the actual reviewed key.
    static String fingerprint(String x,String y) throws Exception {
        if(!coordinate(x)||!coordinate(y)) throw StepsContextPolicy.invalid();
        return StepsClaimCodec.sha256("doctorcoach/steps/pin/v1\n"+x+"\n"+y);
    }
    private static boolean coordinate(String v) {
        return v!=null && v.matches("[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]");
    }
    // Display only; no account identifiers or credential leave this policy.
    static String handoff(String origin,StepsContextPolicy.Context context,String x,String y) throws Exception {
        StepsClaimCodec.requireOrigin(origin);
        if(context==null) throw StepsContextPolicy.invalid();
        String pin=fingerprint(x,y);
        String binding=StepsClaimCodec.sha256(String.join("\n","doctorcoach/steps/handoff/v1",origin,StepsClaimCodec.PLATFORM,
            context.sessionHash,context.connectionId,context.generation,Integer.toString(context.version),Integer.toString(context.revision),pin,context.ownerId));
        return String.join("\n","DCSTEPS-PIN-1",x,y,binding);
    }
}
