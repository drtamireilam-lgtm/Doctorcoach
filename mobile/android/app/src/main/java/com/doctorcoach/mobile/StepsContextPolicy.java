package com.doctorcoach.mobile;

import java.net.URI;
import java.nio.charset.StandardCharsets;

/** Foreground context only. A receipt is neither enrollment nor authorization. */
public final class StepsContextPolicy {
    static final String COOKIE = "__Host-dc_session", PATH = "/api/native-steps/context";
    static final int MAX_BYTES = 2048;
    static final long MAX_AGE_MS = 20000;
    private static final String UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    static IllegalStateException invalid() { return new IllegalStateException("Invalid native steps context"); }

    // Exact proposed independent steps-LAB origin. This is a build/config
    // safety fence, not evidence that the target is provisioned or trusted.
    // Do not normalize: aliases, explicit ports, paths and placeholders deny.
    static boolean dedicatedLabOrigin(String origin) {
        return "https://doctorcoach-steps-lab.dr-tamireilam.workers.dev".equals(origin);
    }

    // Installation fence, not device attestation or account authorization:
    // no replacement of the ordinary app or reuse of permission-only LAB data.
    static boolean dedicatedLabInstallation(String applicationId, boolean debug) {
        return debug && "com.doctorcoach.mobile.stepslab".equals(applicationId);
    }
    // Both isolated debug installations can independently request the OS
    // permission, but the permission-only package cannot enroll/activate.
    static boolean dedicatedPermissionInstallation(String applicationId, boolean debug) {
        return dedicatedLabInstallation(applicationId, debug) ||
            (debug && "com.doctorcoach.mobile.stepspermissionlab".equals(applicationId));
    }

    static boolean trusted(String origin, String current) {
        try {
            StepsClaimCodec.requireOrigin(origin);
            URI pin = URI.create(origin), page = URI.create(current);
            return "https".equals(page.getScheme()) && pin.getHost().equals(page.getHost())
                && (pin.getPort()==-1?443:pin.getPort()) == (page.getPort()==-1?443:page.getPort())
                && page.getRawUserInfo()==null;
        } catch (RuntimeException e) { return false; }
    }
    // Android's native CookieManager returns a Cookie header, not the cookie attributes.
    // Ignore unrelated cookies; duplicate or malformed target cookies fail closed.
    static String soleCookie(String header) {
        if (header == null) throw invalid();
        String result = null;
        for (String field : header.split(";", -1)) {
            String item = field.trim();
            int equals = item.indexOf('=');
            String name = equals<0 ? item : item.substring(0,equals).trim();
            if (!COOKIE.equals(name)) continue;
            if (result != null || equals<0 || !item.startsWith(COOKIE+"=")) throw invalid();
            result=item.substring(equals+1);
            if (!result.matches(UUID+UUID)) throw invalid();
        }
        if (result==null) throw invalid();
        return result;
    }
    public static final class Context {
        final String origin, ownerId, connectionId, generation, sessionHash;
        final int version, revision;
        private Context(String origin,String owner,String connection,String generation,String hash,int version,int revision) {
            this.origin=origin;
            this.ownerId=owner; this.connectionId=connection; this.generation=generation;
            this.sessionHash=hash; this.version=version; this.revision=revision;
        }
        @Override public String toString() { return "Steps context (redacted)"; }
    }
    static final class Ticket {
        private final String origin,sessionHash;
        private final long started;
        private boolean used;
        Ticket(String origin,String cookie,long monotonicMs,boolean live) throws Exception {
            StepsClaimCodec.requireOrigin(origin);
            if (!live || cookie==null || !cookie.matches(UUID+UUID) || monotonicMs<0) throw invalid();
            this.origin=origin; sessionHash=StepsClaimCodec.sha256(cookie); started=monotonicMs;
        }
        /** Every attempt consumes this ticket. The caller must also check the
         * exact foreground page epoch, navigation and current native cookie. */
        synchronized Context accept(String currentCookie,long monotonicMs,boolean live,
                String owner,String platform,String connection,String generation,
                long version,long revision,String consent) throws Exception {
            if (used) throw invalid();
            used=true;
            if (!live || monotonicMs<started || monotonicMs-started>MAX_AGE_MS ||
                currentCookie==null || !currentCookie.matches(UUID+UUID) ||
                !sessionHash.equals(StepsClaimCodec.sha256(currentCookie)) ||
                owner==null || owner.trim().isEmpty() || owner.getBytes(StandardCharsets.UTF_8).length>255 ||
                owner.codePoints().anyMatch(Character::isISOControl) ||
                !StepsClaimCodec.PLATFORM.equals(platform) || !StepsClaimCodec.CONSENT.equals(consent) ||
                connection==null || !connection.matches(UUID) || generation==null || !generation.matches(UUID) ||
                version<1 || version>2147483646 || revision<0 || revision>2147483646) throw invalid();
            return new Context(origin,owner,connection,generation,sessionHash,(int)version,(int)revision);
        }
    }
    private StepsContextPolicy() {}
}
