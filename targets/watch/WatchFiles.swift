// Watch の中の控え（pp12-16 §5-6）：`context-v1.json`・`outbox-v1.json`。外へ送らず、バックアップにも入れない。未コンパイル。

import Foundation

struct WatchFiles {
    private let root: URL

    init?() {
        guard let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else { return nil }
        var directory = base.appendingPathComponent("companion", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try directory.setResourceValues(values)
        } catch {
            return nil
        }
        root = directory
    }

    func read(_ name: String) -> Data? {
        try? Data(contentsOf: root.appendingPathComponent(name))
    }

    /// 途中の形を残さない（atomic）。書けない時は、前のファイルがそのまま残る
    func write(_ data: Data, to name: String) -> Bool {
        (try? data.write(to: root.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])) != nil
    }

    func remove(_ name: String) {
        try? FileManager.default.removeItem(at: root.appendingPathComponent(name))
    }
}
