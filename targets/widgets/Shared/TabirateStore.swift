// App Group の中のファイルの読み書き（ウィジェット・Watch・文字盤・iPhone の橋渡しの部品で共通）。未コンパイル。
// 中身をログに出さない。読めない時は nil（中身を出さない側）。

import Foundation

struct TabirateStore {
    enum Failure: Error {
        case invalidOp
    }

    /// Info.plist の鍵。値は `group.<その bundle の ID>`（本体は app.config.js が入れる）
    static let infoKey = "TabirateAppGroup"
    /// 控え（Watch）と操作の端末の名前
    static let deviceFile = "device-id-v1.txt"
    private static let opMaxBytes = 2048

    let appGroup: String
    private let root: URL

    /// `suffix` はこの bundle の ID のうち本体に足した分（例 `.widgets`）。外すと本体の App Group になる。
    /// 印の無い Build（Info.plist に値が無い）・App Group が使えない時は nil
    init?(suffix: String, bundle: Bundle = .main) {
        guard let value = bundle.object(forInfoDictionaryKey: Self.infoKey) as? String, value.hasPrefix("group."),
              suffix.isEmpty || value.hasSuffix(suffix) else { return nil }
        let group = String(value.dropLast(suffix.count))
        guard let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return nil }
        appGroup = group
        root = url
    }

    /// 射影がまだ無い時に使う URL の scheme（射影が在れば、JS が作った `links` を使う）
    var scheme: String { appGroup.hasSuffix(".dev") ? "travelratecameraappdev" : "travelratecameraapp" }

    func read(_ name: String) -> Data? {
        try? Data(contentsOf: root.appendingPathComponent(name))
    }

    /// 途中の形を残さない（atomic）。最初のロック解除の後は、ロック中も読める
    func write(_ data: Data, to name: String) throws {
        try data.write(to: root.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func remove(_ name: String) {
        try? FileManager.default.removeItem(at: root.appendingPathComponent(name))
    }

    /// 1 回だけ作る端末の名前（`widget-<UUID>`・`watch-<UUID>`）。書けない時も名前は返す（次の回は別の名前になる）
    func deviceId(_ kind: TabirateDeviceKind) -> String {
        if let data = read(Self.deviceFile), let text = String(data: data, encoding: .utf8), text.hasPrefix("\(kind.rawValue)-") { return text }
        let made = TabirateOps.deviceId(kind, UUID())
        try? write(Data(made.utf8), to: Self.deviceFile)
        return made
    }
}

// MARK: - `ops/`（iPhone の App Group。§3-5・§3-8）

extension TabirateStore {
    private var opsRoot: URL { root.appendingPathComponent(TabirateFiles.opsDirectory, isDirectory: true) }

    /// まだ iPhone のアプリが反映していない操作（古い順）
    func pendingOps() -> [TabirateWatchOp] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: opsRoot.path)) ?? []
        return TabirateOps.pending(from: names.filter { $0.hasSuffix(".json") }.compactMap { try? Data(contentsOf: opsRoot.appendingPathComponent($0)) })
    }

    /// 1 操作 1 ファイル。`.tmp` に書いてから `.json` へ改名する（書きかけを JS が読まない）。同じ操作がもう在れば何もしない
    func writeOp(_ op: TabirateWatchOp) throws {
        guard Self.isWritable(op) else { throw Failure.invalidOp }
        let data = try JSONEncoder().encode(op)
        guard data.count <= Self.opMaxBytes else { throw Failure.invalidOp }
        let manager = FileManager.default
        try manager.createDirectory(at: opsRoot, withIntermediateDirectories: true)
        let final = opsRoot.appendingPathComponent(TabirateOps.fileName(op))
        guard !manager.fileExists(atPath: final.path) else { return }
        let temporary = opsRoot.appendingPathComponent(TabirateOps.temporaryFileName(op))
        try data.write(to: temporary, options: [.completeFileProtectionUntilFirstUserAuthentication])
        try manager.moveItem(at: temporary, to: final)
    }

    /// ファイル名に使う `at`・`opId` は、名前に使える字だけの時に受ける（`/` や `..` で外へ出ない）。種類は決めた 4 つだけ
    static func isWritable(_ op: TabirateWatchOp) -> Bool {
        guard op.opId.range(of: TabirateLimits.ackOpIdPattern, options: .regularExpression) != nil,
              op.at.range(of: "^[0-9TZ:.+-]{1,40}$", options: .regularExpression) != nil,
              TabirateTime().parse(op.at) != nil,
              TabirateOpKind(rawValue: op.kind) != nil else { return false }
        return !op.targetId.isEmpty
    }
}
