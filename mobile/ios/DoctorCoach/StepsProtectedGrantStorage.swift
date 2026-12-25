import Foundation
import Security
import LocalAuthentication

// Native-only immutable release journal (foreground LAB recovery only). Device-only Keychain item, no iCloud sync.
// After-first-unlock is intentional for future locked-screen reconciliation; access
// before first unlock fails closed. This is NOT a Secure Enclave signing key.
enum StepsProtectedGrantStorage {
    static let shared = StepsGrantVault(storage: KeychainSlot())

    private struct KeychainSlot: StepsGrantVault.Storage {
        private var query: [String: Any] {
            [kSecClass as String: kSecClassGenericPassword,
             kSecAttrService as String: "com.doctorcoach.mobile.steps-grant.v1",
             kSecAttrAccount as String: "active",
             kSecAttrSynchronizable as String: false]
        }
        private func requirePasscode() throws {
            // No authentication prompt in a worker. This is a policy check only.
            var error: NSError?
            guard LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
                throw StepsGrantVault.Failure.invalid
            }
        }
        func read() throws -> Data? {
            try requirePasscode()
            var lookup = query
            lookup[kSecReturnData as String] = true
            lookup[kSecReturnAttributes as String] = true
            lookup[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: CFTypeRef?
            let status = SecItemCopyMatching(lookup as CFDictionary, &result)
            if status == errSecItemNotFound { return nil }
            guard status == errSecSuccess, let item = result as? [String: Any],
                  item[kSecAttrAccessible as String] as? String == kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String,
                  let data = item[kSecValueData as String] as? Data, data.count <= 256 else {
                throw StepsGrantVault.Failure.invalid
            }
            return data
        }
        func write(_ bytes: Data) throws {
            try requirePasscode()
            guard !bytes.isEmpty, bytes.count <= 256 else { throw StepsGrantVault.Failure.invalid }
            var item = query
            item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            item[kSecValueData as String] = bytes
            // Only an empty slot is admissible before issue; never overwrite.
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw StepsGrantVault.Failure.invalid }
        }
        func clear() throws {
            let status = SecItemDelete(query as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw StepsGrantVault.Failure.invalid }
        }
    }
}
