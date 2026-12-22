package com.doctorcoach.mobile;

final class StepsPermissionGateTest {
    static void check(boolean condition) { if (!condition) throw new AssertionError("permission fence"); }
    public static void main(String[] args) {
        int[] old = {0}, current = {0};
        StepsPermissionGate gate = new StepsPermissionGate();
        check(gate.begin(() -> old[0]++));
        check(gate.outstanding());
        check(!gate.begin(() -> current[0]++));
        gate.invalidate();
        check(gate.outstanding());
        // New account cannot overwrite pending OS permission callback.
        check(!gate.begin(() -> current[0]++));
        check(gate.finish() == null);
        check(!gate.outstanding() && old[0] == 0 && current[0] == 0);
        check(gate.begin(() -> current[0]++));
        Runnable result = gate.finish();
        check(result != null); result.run();
        check(current[0] == 1 && gate.finish() == null);
        // Recreation retains only the outstanding bit: old response runs nothing.
        StepsPermissionGate restored = new StepsPermissionGate();
        restored.restore(true);
        check(restored.outstanding() && !restored.begin(() -> current[0]++));
        check(restored.finish() == null);
        check(restored.begin(() -> current[0]++));
        restored.invalidate();
        check(restored.finish() == null && current[0] == 1);
        check(!restored.outstanding());
        System.out.println("Synthetic permission fence: duplicate, invalidation, account replacement, completion and Activity recreation passed");
    }
}
