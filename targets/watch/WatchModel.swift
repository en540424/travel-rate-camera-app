// Watch の状態：iPhone から受けた控え・まだ反映されていない操作・文字盤の要約（pp12-16 §5-5・§5-6）。未コンパイル。
// Watch は自分で購読を確かめない。控えの `access`・`locked`・`validUntil` だけで、出してよいかを決める（§5-7）。

import Combine
import Foundation
import SwiftUI
import WatchKit
import WidgetKit

@MainActor
final class WatchModel: ObservableObject {
    @Published private(set) var read: TabirateRead<TabirateWatchContext> = .missing
    @Published private(set) var outbox = TabirateOutbox()
    @Published private(set) var isReachable = false

    private let files = WatchFiles()
    /// expo-target.config.js の `bundleIdentifier` と同じ
    private let shared = TabirateStore(suffix: ".watchkitapp")
    private let link = WatchLink()
    private static let deliveryTries = 20
    private static let deliveryNanoseconds: UInt64 = 250_000_000

    init() {
        read = TabirateReader.read(files?.read(TabirateFiles.watchContext))
        if let data = files?.read(TabirateFiles.watchOutbox), let saved = try? JSONDecoder().decode(TabirateOutbox.self, from: data) { outbox = saved }
        dropExpired(now: Date())
        link.start { [weak self] event in self?.handle(event) }
    }

    // MARK: - 表示

    var strings: TabirateStrings { TabirateStrings(language: read.language) }

    /// 中身。出せない時は nil。まだ反映されていない操作を重ねる
    func content(at now: Date) -> TabirateVisible<TabirateWatchContext>? {
        TabirateDisplay.visible(read, now: now).map { TabirateOps.overlay($0, pending: outbox.ops) }
    }

    func notice(at now: Date) -> String {
        TabirateNotice.text(read, now: now, strings: strings) ?? ""
    }

    // MARK: - 操作（§5-2 の 4 種類だけ）

    func toggle(_ item: TabirateListItem) {
        record(item.checked ? .uncheckListItem : .checkListItem, targetId: item.id)
    }

    func toggle(_ reminder: TabirateReminder) {
        record(reminder.done ? .uncompleteReminder : .completeReminder, targetId: reminder.id)
    }

    /// 送る前に保存する（送る途中でアプリが終わっても、操作が残る）
    private func record(_ kind: TabirateOpKind, targetId: String) {
        let now = Date()
        guard let shared, let current = content(at: now), TabirateOps.canAccept(kind, targetId: targetId, in: current),
              outbox.add(TabirateOps.make(kind, targetId: targetId, at: now, deviceId: shared.deviceId(.watch), opId: UUID())) else {
            WKInterfaceDevice.current().play(.failure)
            return
        }
        saveOutbox()
        WKInterfaceDevice.current().play(kind == .checkListItem || kind == .completeReminder ? .success : .click)
        send(outbox.takeUnsent())
        publishComplication(now: now)
    }

    // MARK: - 受け渡し

    /// 起動・前面に戻った時
    func resume() {
        dropExpired(now: Date())
        if link.isActivated { resend() }
    }

    /// 後ろに居る間の受け取り。OS の待ちの分が無くなるまで（最長 5 秒）
    func finishDelivery() async {
        for _ in 0..<Self.deliveryTries where !link.isActivated || link.hasContentPending {
            try? await Task.sleep(nanoseconds: Self.deliveryNanoseconds)
        }
        // 届いた物の処理（この画面の列に並んでいる）を先に終わらせる
        try? await Task.sleep(nanoseconds: Self.deliveryNanoseconds)
    }

    private func handle(_ event: WatchLink.Event) {
        switch event {
        case .activated: resend()
        case .context(let text): receive(Data(text.utf8))
        case .reachability(let value): isReachable = value
        case .sendFailed(let opId):
            outbox.markFailed(opId)
            saveOutbox()
        }
    }

    /// 順番：版の確認 → 控えの保存 → `ack` の反映 → 文字盤の要約 → 送り直し（§5-5）
    private func receive(_ data: Data) {
        let now = Date()
        let incoming = TabirateReader.read(data, as: TabirateWatchContext.self)
        switch incoming {
        case .missing, .tooLarge, .broken:
            return // 読めない控えで、今の控えを消さない
        case .newerVersion:
            files?.remove(TabirateFiles.watchContext) // 形が分からないので、前の中身も残さない
            read = incoming
        case .ok:
            // 出してよい時だけ全体を持つ。ほか（未契約・解約後・期限切れ）は外枠と案内の文だけ
            if TabirateDisplay.visible(incoming, now: now) != nil {
                store(data)
            } else if let empty = TabirateNotice.emptyContext(incoming), let frame = Self.encoded(empty) {
                store(frame)
            }
        }
        // 「iPhone 側の値を使った」と知らせる文は、まだ辞書に無い（H-AW17）。値は次の表示で iPhone の物に変わる
        _ = outbox.receive(incoming)
        saveOutbox()
        publishComplication(now: now)
        resend()
    }

    /// 控えを替える。書けない時は前の控えを消す（消すつもりの中身が残るより、次の同期を待つ方を選ぶ）
    private func store(_ data: Data) {
        if files?.write(data, to: TabirateFiles.watchContext) != true { files?.remove(TabirateFiles.watchContext) }
        read = TabirateReader.read(data)
    }

    private func resend() {
        send(outbox.takeResend(outstanding: link.outstanding))
    }

    private func send(_ ops: [TabirateWatchOp]) {
        for opId in link.send(ops) { outbox.markFailed(opId) }
        saveOutbox()
    }

    // MARK: - 保存

    private func saveOutbox() {
        guard let data = try? JSONEncoder().encode(outbox) else { return }
        _ = files?.write(data, to: TabirateFiles.watchOutbox)
    }

    /// 期限が過ぎた控えの中身を、ファイルからも消す。操作は残す（iPhone はまだ反映できる）
    private func dropExpired(now: Date) {
        guard let empty = TabirateNotice.expiredContext(read, now: now), let data = Self.encoded(empty) else { return }
        store(data)
        publishComplication(now: now)
    }

    /// 文字盤の要約。中身が同じなら書かず、読み直しも頼まない
    private func publishComplication(now: Date) {
        guard let shared else { return }
        guard let summary = content(at: now)?.value.complication() ?? TabirateNotice.emptyContext(read), let data = Self.encoded(summary) else {
            // 出せる物が無い（版が新しい・まだ同期していない）：前の要約を残さない
            if shared.read(TabirateFiles.complication) != nil {
                shared.remove(TabirateFiles.complication)
                WidgetCenter.shared.reloadAllTimelines()
            }
            return
        }
        guard data != shared.read(TabirateFiles.complication) else { return }
        do {
            try shared.write(data, to: TabirateFiles.complication)
        } catch {
            shared.remove(TabirateFiles.complication)
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// 中身が同じなら同じ並びになる（前の要約と比べるため）
    private static func encoded<Value: Encodable>(_ value: Value) -> Data? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        return try? encoder.encode(value)
    }
}
