// XCTest の下書き（AW-10）。**この PC では流せない。コンパイルも一度もしていない。**
// 流す時（AW-11）は、`apple-shared/Logic` と一緒にテストの target へ入れ、`-D TABIRATE_APPLE_TESTS` を付ける。
// この印が無い所（本体や拡張に自動でつながれた時）では、中身は空になる。
// 見本は `scripts/apple/gen-fixtures.mjs` が本物の TS の関数から作る。

#if TABIRATE_APPLE_TESTS
import Foundation
import XCTest

private struct FixtureCase: Decodable {
    let file: String
    let kind: String
    let now: String
    let state: String
    let nextEventId: String?
}

final class TabirateSharedTests: XCTestCase {
    private let zone = TimeZone(identifier: "Europe/Paris")!

    private func fixture(_ name: String) throws -> Data {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("fixtures").appendingPathComponent("\(name).json")
        return try Data(contentsOf: url)
    }

    private func date(_ text: String) throws -> Date {
        try XCTUnwrap(TabirateTime.parse(text))
    }

    private func widget(_ name: String) throws -> TabirateRead<TabirateWidgetSnapshot> {
        TabirateReader.read(try fixture(name))
    }

    private func watch(_ name: String) throws -> TabirateRead<TabirateWatchContext> {
        TabirateReader.read(try fixture(name))
    }

    func testCases() throws {
        let cases = try JSONDecoder().decode([FixtureCase].self, from: fixture("cases"))
        XCTAssertFalse(cases.isEmpty)
        for c in cases {
            let now = try date(c.now)
            if c.kind == "widget" {
                let read = try widget(c.file)
                XCTAssertEqual(TabirateDisplay.state(read, now: now).rawValue, c.state, c.file)
                if case .ok(let s) = read, TabirateDisplay.state(read, now: now) == .full {
                    XCTAssertEqual(TabirateDisplay.nextEvent(s.events, now: now)?.id, c.nextEventId, "\(c.file) \(c.now)")
                }
            } else {
                let read = try watch(c.file)
                XCTAssertEqual(TabirateDisplay.state(read, now: now).rawValue, c.state, c.file)
                if case .ok(let w) = read, TabirateDisplay.state(read, now: now) == .full {
                    XCTAssertEqual(TabirateDisplay.nextEvent(w.events, now: now)?.id, c.nextEventId, "\(c.file) \(c.now)")
                }
            }
        }
    }

    func testMissingAndTooLarge() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        let none: TabirateRead<TabirateWidgetSnapshot> = TabirateReader.read(nil)
        XCTAssertEqual(TabirateDisplay.state(none, now: now), .noSnapshot)

        // 上限ちょうどは読む・1 バイト超えたら読まない（末尾の空白は JSON として正しい）
        var data = try fixture("watch-full-ja")
        data.append(Data(repeating: 0x20, count: TabirateLimits.watchMaxBytes - data.count))
        let atLimit: TabirateRead<TabirateWatchContext> = TabirateReader.read(data)
        XCTAssertEqual(TabirateDisplay.state(atLimit, now: now), .full)
        data.append(0x20)
        let over: TabirateRead<TabirateWatchContext> = TabirateReader.read(data)
        guard case .tooLarge = over else { return XCTFail("tooLarge") }
    }

    func testTimeline() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        let read = try widget("widget-full-ja")
        let dates = TabirateDisplay.timelineDates(read, now: now)
        XCTAssertEqual(dates.first, now)
        XCTAssertEqual(dates.last, try date("2026-12-27T07:00:00.000Z"))
        XCTAssertEqual(dates, dates.sorted())
        XCTAssertEqual(TabirateDisplay.state(read, now: try XCTUnwrap(dates.last)), .expired)
        XCTAssertEqual(TabirateDisplay.timelineDates(try widget("widget-upsell-en"), now: now), [now])
    }

    /// 「今日」は射影の時刻帯（Europe/Paris）で決める。2026-12-20T23:30Z はパリでは 12-21（端末が UTC なら 12-20）
    func testTodayUsesTheSnapshotZone() throws {
        guard case .ok(let s) = try widget("widget-full-ja") else { return XCTFail("widget-full-ja") }
        XCTAssertEqual(TabirateDisplay.todayEvents(s, now: try date("2026-12-20T07:00:00.000Z")).map { $0.id }, ["e1", "e2"])
        XCTAssertEqual(TabirateDisplay.todayEvents(s, now: try date("2026-12-20T23:30:00.000Z")).map { $0.id }, ["e3"])
    }

    func testRemainingText() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        func text(_ seconds: TimeInterval) -> TabirateText? { TabirateRemaining.text(start: now.addingTimeInterval(seconds), now: now) }
        XCTAssertNil(text(0))
        XCTAssertEqual(text(1), TabirateText(key: .inMinutes, params: ["count": "1"]))
        XCTAssertEqual(text(3599), TabirateText(key: .inMinutes, params: ["count": "59"]))
        XCTAssertEqual(text(7200), TabirateText(key: .inHoursMinutes, params: ["h": "2", "m": "0"]))
        XCTAssertEqual(text(7200)?.fill("あと{h}時間{m}分"), "あと2時間0分")
    }

    func testDayKey() throws {
        guard case .ok(let c) = try watch("watch-full-ja") else { return XCTFail("watch-full-ja") }
        for event in c.events {
            XCTAssertNotNil(TabirateDisplay.dayKey(event, days: c.days, zone: zone), event.id)
        }
        XCTAssertNil(TabirateDisplay.dayKey(c.events[0], days: [], zone: zone))
    }

    func testLinks() throws {
        guard case .ok(let s) = try widget("widget-full-ja") else { return XCTFail("widget-full-ja") }
        for route in TabirateRoute.allCases {
            XCTAssertEqual(TabirateLinks.url(route, links: s.links, scheme: "travelratecameraapp"),
                           TabirateLinks.url(route, links: nil, scheme: "travelratecameraapp"), route.rawValue)
        }
        XCTAssertEqual(TabirateLinks.shopping(.daily, links: nil, scheme: "travelratecameraappdev")?.absoluteString,
                       "travelratecameraappdev://x/trip/shopping?list=daily")
        XCTAssertEqual(TabirateWatchPage.from(try XCTUnwrap(TabirateWatchPage.packing.url)), .packing)
    }

    func testOpsAreAcceptedOnlyForShownItems() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        let read = try widget("widget-full-ja")
        XCTAssertTrue(TabirateOps.canAccept(.checkListItem, targetId: "p1", snapshot: read, now: now))
        XCTAssertTrue(TabirateOps.canAccept(.completeReminder, targetId: "r1", snapshot: read, now: now))
        XCTAssertFalse(TabirateOps.canAccept(.completeReminder, targetId: "p1", snapshot: read, now: now))
        XCTAssertFalse(TabirateOps.canAccept(.checkListItem, targetId: "gone", snapshot: read, now: now))
        XCTAssertFalse(TabirateOps.canAccept(.checkListItem, targetId: "p1", snapshot: read, now: try date("2026-12-27T07:00:00.000Z")))
    }

    func testOpShape() throws {
        let op = TabirateOps.make(.checkListItem, targetId: "p1", at: try date("2026-12-20T09:02:11.000Z"),
                                  deviceId: TabirateOps.deviceId(.watch, UUID()), opId: UUID())
        XCTAssertEqual(op.at, "2026-12-20T09:02:11.000Z")
        XCTAssertTrue(op.deviceId.hasPrefix("watch-"))
        XCTAssertEqual(TabirateOps.fileName(op), "\(op.at)-\(op.opId).json")
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(op)) as? [String: String])
        XCTAssertEqual(Set(object.keys), ["opId", "kind", "targetId", "at", "deviceId"])
    }

    func testOutboxAndAck() throws {
        let ops = try JSONDecoder().decode([TabirateWatchOp].self, from: fixture("ops"))
        var outbox = TabirateOutbox()
        for op in ops { XCTAssertTrue(outbox.add(op)) }
        XCTAssertFalse(outbox.add(ops[0]))
        XCTAssertEqual(outbox.takeUnsent().count, ops.count)
        XCTAssertTrue(outbox.takeUnsent().isEmpty)
        XCTAssertEqual(outbox.takeResend(outstanding: [ops[0].opId]).count, ops.count - 1)
        outbox.markFailed(ops[0].opId)
        XCTAssertEqual(outbox.takeUnsent().map { $0.opId }, [ops[0].opId])

        // 読めない・新しい版の context では何も変えない
        XCTAssertTrue(outbox.receive(.broken).isEmpty)
        XCTAssertTrue(outbox.receive(.newerVersion).isEmpty)
        XCTAssertEqual(outbox.ops.count, ops.count)

        // 空の context（ack なし）では捨てない
        _ = outbox.receive(try watch("watch-empty-ja"))
        XCTAssertEqual(outbox.ops.count, ops.count)

        let notices = outbox.receive(try watch("watch-ack-ja"))
        XCTAssertTrue(outbox.ops.isEmpty)
        XCTAssertEqual(Set(notices.map { $0.result }), ["stale", "missing"])

        for op in ops { _ = outbox.add(op) }
        _ = outbox.receive(try watch("watch-read-only-ja"))
        XCTAssertTrue(outbox.ops.isEmpty)
    }

    func testSendWindow() throws {
        let at = try date("2026-12-20T07:00:00.000Z")
        func make() -> TabirateWatchOp { TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "watch-x", opId: UUID()) }
        var outbox = TabirateOutbox()
        for _ in 0..<TabirateLimits.outboxMax {
            XCTAssertTrue(outbox.add(make()))
        }
        XCTAssertFalse(outbox.add(make()))
        XCTAssertEqual(outbox.takeUnsent().map { $0.opId }, outbox.ops.prefix(TabirateLimits.ackMax).map { $0.opId })
        XCTAssertTrue(outbox.takeUnsent().isEmpty)
        XCTAssertEqual(outbox.takeResend(outstanding: []).count, TabirateLimits.ackMax)
    }

    func testWidgetOverlayFromOpsFiles() throws {
        guard case .ok(let s) = try widget("widget-full-ja") else { return XCTFail("widget-full-ja") }
        let at = try date("2026-12-20T07:00:00.000Z")
        let check = TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "widget-x", opId: UUID())
        let uncheck = TabirateOps.make(.uncheckListItem, targetId: "p1", at: at.addingTimeInterval(1), deviceId: "widget-x", opId: UUID())
        let done = TabirateOps.make(.completeReminder, targetId: "r1", at: at, deviceId: "watch-x", opId: UUID())
        let files = try [done, check].map { try JSONEncoder().encode($0) } + [Data("{broken".utf8)]
        let shown = TabirateOps.overlay(s, pending: TabirateOps.pending(from: files))
        XCTAssertEqual(shown.packing.items.first { $0.id == "p1" }?.checked, true)
        XCTAssertEqual(shown.packing.unchecked, s.packing.unchecked - 1)
        XCTAssertNil(shown.labels["list.packing.unchecked"])
        XCTAssertEqual(shown.labels["list.shopping.unchecked"], s.labels["list.shopping.unchecked"])
        XCTAssertEqual(shown.reminders.first { $0.id == "r1" }?.done, true)
        // ファイルの並びに依らず、後の時刻の操作が勝つ
        let both = TabirateOps.pending(from: try [uncheck, check].map { try JSONEncoder().encode($0) })
        XCTAssertEqual(both.map { $0.opId }, [check.opId, uncheck.opId])
        XCTAssertEqual(TabirateOps.overlay(s, pending: both).packing, s.packing)
        XCTAssertEqual(TabirateOps.overlay(s, pending: both).labels, s.labels)
    }

    func testOverlayAndScrub() throws {
        guard case .ok(let c) = try watch("watch-full-ja") else { return XCTFail("watch-full-ja") }
        let item = try XCTUnwrap(c.packing.first { $0.id == "p1" })
        let op = TabirateOps.make(.checkListItem, targetId: "p1", at: try date("2026-12-20T07:00:00.000Z"), deviceId: "watch-x", opId: UUID())
        XCTAssertTrue(TabirateOps.checked(item, pending: [op]))
        XCTAssertEqual(TabirateOps.uncheckedCount(1, visible: c.packing, pending: [op]), 0)

        let scrubbed = c.scrubbed()
        XCTAssertTrue(scrubbed.events.isEmpty && scrubbed.packing.isEmpty && scrubbed.labels.isEmpty)
        XCTAssertNil(scrubbed.totals)
        XCTAssertEqual(TabirateDisplay.state(TabirateRead.ok(scrubbed), now: try date("2027-01-01T00:00:00.000Z")), .expired)
    }
}
#endif
