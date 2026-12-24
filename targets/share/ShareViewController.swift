// PP-09-C の C2：共有メニューの拡張（設計書 pp09 §6-1〜§6-3）。受け取って App Group の受け箱に置くだけ。
// 見分け・権限・確認・保存はアプリの本体。通信しない・アプリを開かない・中身を記録に出さない・Pro+ のデータを読まない。
// まだ Build に入れていない（有効にする手順は design/pp09c-share-target-2026-12.md）。コンパイルは未確認。
import UIKit
import UniformTypeIdentifiers

class ShareViewController: UIViewController {
    // 受け箱の約束（src/lib/proplus/share-inbox-core.ts）と同じ値。静的な試験が一致を見る。件数の 20 は設計の値
    private static let inboxDirectory = "share-inbox"
    private static let formatVersion = 1
    private static let maxBytes = 4096
    private static let maxItems = 20
    private static let timeout: TimeInterval = 10

    private enum Outcome: String {
        case saved = "shareExt.saved"
        case failed = "shareExt.failed"
        case full = "shareExt.full"
    }

    private let label = UILabel()
    private let receivedAt = Int64(Date().timeIntervalSince1970 * 1000)
    // 下の 3 つは main thread だけで読み書きする
    private var started = false
    private var decided = false
    private var closed = false

    override func viewDidLoad() {
        super.viewDidLoad()
        layoutMessage()
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.timeout) { [weak self] in self?.decide(.failed) }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        // URL として受けなかった物（ファイルの URL など）を、文の段で拾い直さない
        let texts = providers.filter { !$0.hasItemConformingToTypeIdentifier(UTType.url.identifier) }
        // 添付が 1 つも無い共有だけ、本文の文を最後の手段にする。複数あってもつながず、最初の 1 つ
        let content = providers.isEmpty ? items.compactMap { Self.usable($0.attributedContentText?.string as NSString?) }.first : nil
        // URL を先に。使える URL が無い・読めない時だけ文を読む。url と text は片方だけ書く
        loadFirst(providers[...], NSURL.self) { [weak self] url in
            if let url {
                self?.save(url: url, text: nil)
                return
            }
            self?.loadFirst(texts[...], NSString.self) { loaded in
                if let text = loaded ?? content { self?.save(url: nil, text: text) } else { self?.decide(.failed) }
            }
        }
    }

    // 利用者が閉じた（下へ払う・VoiceOver の戻る操作）時も、要求を必ず終える
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        finish()
    }

    override func accessibilityPerformEscape() -> Bool {
        finish()
        return true
    }

    private func loadFirst(_ providers: ArraySlice<NSItemProvider>, _ type: NSItemProviderReading.Type, _ done: @escaping (String?) -> Void) {
        guard let provider = providers.first else { return done(nil) }
        let next = { [weak self] () -> Void in self?.loadFirst(providers.dropFirst(), type, done) }
        guard provider.canLoadObject(ofClass: type) else { return next() }
        _ = provider.loadObject(ofClass: type) { object, _ in
            DispatchQueue.main.async {
                if let value = Self.usable(object) { done(value) } else { next() }
            }
        }
    }

    // URL は http / https だけ。空白だけの文は無いものとして扱う（受け箱の側が形の違いにするため）
    private static func usable(_ object: NSItemProviderReading?) -> String? {
        if let url = object as? NSURL {
            guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return nil }
            return url.absoluteString
        }
        guard let text = object as? String, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        return text
    }

    // 時間切れや取り消しの後に遅れて届いた物は書かない
    private func save(url: String?, text: String?) {
        guard !decided else { return }
        decide(write(url: url, text: text))
    }

    private func write(url: String?, text: String?) -> Outcome {
        // Info.plist の値は group.<この拡張の bundle ID>。末尾の .share を外すと本体の App Group（variant ごとに違う）
        guard let value = Bundle.main.object(forInfoDictionaryKey: "TabirateAppGroup") as? String, value.hasSuffix(".share"),
              let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: String(value.dropLast(".share".count)))
        else { return .failed }
        let directory = root.appendingPathComponent(Self.inboxDirectory, isDirectory: true)
        let item: [String: Any] = [
            "v": Self.formatVersion,
            "url": url.map { $0 as Any } ?? NSNull(),
            "text": text.map { $0 as Any } ?? NSNull(),
            "at": receivedAt,
        ]
        do {
            let data = try JSONSerialization.data(withJSONObject: item, options: [.withoutEscapingSlashes])
            // 超える時は書かない（切り詰めない）
            guard data.count <= Self.maxBytes else { return .failed }
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let names = try FileManager.default.contentsOfDirectory(atPath: directory.path)
            // いっぱいの時は書かない。古い物は消さない
            guard names.filter({ $0.lowercased().hasSuffix(".json") }).count < Self.maxItems else { return .full }
            try data.write(to: directory.appendingPathComponent("\(UUID().uuidString).json"), options: .atomic)
            return .saved
        } catch {
            return .failed
        }
    }

    private func decide(_ outcome: Outcome) {
        guard !decided, !closed else { return }
        decided = true
        label.text = NSLocalizedString(outcome.rawValue, comment: "")
        UIAccessibility.post(notification: .screenChanged, argument: label)
        // VoiceOver は読み終わる前に閉じないよう長めに待つ
        let delay: TimeInterval = UIAccessibility.isVoiceOverRunning ? 8 : (outcome == .saved ? 2.5 : 4)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.finish() }
    }

    private func finish() {
        guard !closed else { return }
        closed = true
        decided = true
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }

    // 色と文字の大きさは端末の設定に合わせる。大きい文字であふれる時は縦に送れる
    private func layoutMessage() {
        view.backgroundColor = .systemBackground
        label.textColor = .label
        label.font = .preferredFont(forTextStyle: .body)
        label.adjustsFontForContentSizeCategory = true
        label.textAlignment = .center
        label.numberOfLines = 0
        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scroll)
        scroll.addSubview(label)
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            label.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 32),
            label.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -32),
            label.leadingAnchor.constraint(equalTo: scroll.frameLayoutGuide.leadingAnchor, constant: 24),
            label.trailingAnchor.constraint(equalTo: scroll.frameLayoutGuide.trailingAnchor, constant: -24),
            // 横には動かさない（縦だけ）
            scroll.contentLayoutGuide.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
        ])
    }
}
