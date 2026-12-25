// Serialized by the scheduler's main actor. No platform data or persistent
// authority: each process begins without proof that the previous delivery
// registration was disabled. An unconfirmed disable quarantines that slot.
final class StepsObserverRegistrationFence {
    final class Ticket: @unchecked Sendable {
        fileprivate init() {}
    }
    private enum Phase {
        case needsCleanup
        case cleaning(Ticket)
        case ready
        case registered(Ticket)
        case disabling(Ticket)
    }
    private var phase:Phase = .needsCleanup
    var ready:Bool {
        if case .ready = phase { return true }
        return false
    }
    func beginStartupCleanup()->Ticket? {
        guard case .needsCleanup = phase else { return nil }
        let exact=Ticket()
        phase = .cleaning(exact)
        return exact
    }
    @discardableResult func finishStartupCleanup(_ exact:Ticket,success:Bool)->Bool {
        guard case .cleaning(let current) = phase,current === exact else { return false }
        phase = success ? .ready : .needsCleanup
        return true
    }
    func reserveRegistration()->Ticket? {
        guard case .ready = phase else { return nil }
        let exact=Ticket()
        phase = .registered(exact)
        return exact
    }
    func beginDisable(_ exact:Ticket)->Bool {
        guard case .registered(let current) = phase,current === exact else { return false }
        phase = .disabling(exact)
        return true
    }
    @discardableResult func finishDisable(_ exact:Ticket,success:Bool)->Bool {
        guard case .disabling(let current) = phase,current === exact else { return false }
        phase = success ? .ready : .needsCleanup
        return true
    }
}
