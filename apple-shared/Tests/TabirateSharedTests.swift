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
        try XCTUnwrap(TabirateTime().parse(text))
    }

    private func visibleWidget(_ name: String, _ now: String = "2026-12-20T07:00:00.000Z") throws -> TabirateVisible<TabirateWidgetSnapshot> {
        try XCTUnwrap(TabirateDisplay.visible(try widget(name), now: try date(now)), "\(name) \(now)")
    }

    private func visibleWatch(_ name: String, _ now: String = "2026-12-20T07:00:00.000Z") throws -> TabirateVisible<TabirateWatchContext> {
        try XCTUnwrap(TabirateDisplay.visible(try watch(name), now: try date(now)), "\(name) \(now)")
    }

    private func ids<E: Equatable>(_ list: TabirateDayList<E>, _ id: (E) -> String) -> [String]? {
        if case .listed(let elements) = list { return elements.map(id) }
        return nil
    }

    /// 見本の文字を一部だけ書き換えた物
    private func rewritten(_ name: String, _ from: String, _ to: String) throws -> Data {
        let text = String(decoding: try fixture(name), as: UTF8.self)
        XCTAssertTrue(text.contains(from), "\(name) \(from)")
        return Data(text.replacingOccurrences(of: from, with: to).utf8)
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
                if let v = TabirateDisplay.visible(read, now: now) {
                    XCTAssertEqual(ids(TabirateDisplay.nextEvent(v)) { $0.id }?.first, c.nextEventId, "\(c.file) \(c.now)")
                }
            } else {
                let read = try watch(c.file)
                XCTAssertEqual(TabirateDisplay.state(read, now: now).rawValue, c.state, c.file)
                if let v = TabirateDisplay.visible(read, now: now) {
                    XCTAssertEqual(ids(TabirateDisplay.nextEvent(v)) { $0.id }?.first, c.nextEventId, "\(c.file) \(c.now)")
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
        XCTAssertEqual(ids(TabirateDisplay.todayEvents(try visibleWidget("widget-full-ja"))) { $0.id }, ["e1", "e2"])
        XCTAssertEqual(ids(TabirateDisplay.todayEvents(try visibleWidget("widget-full-ja", "2026-12-20T23:30:00.000Z"))) { $0.id }, ["e3"])
    }

    func testLaterDays() throws {
        func events(_ name: String, _ now: String) throws -> [String]? { ids(TabirateDisplay.todayEvents(try visibleWidget(name, now))) { $0.id } }
        // 削られていない：後の日も「全部」。予定の無い日は空の一覧（「ありません」）
        XCTAssertEqual(try events("widget-days-ja", "2026-12-21T12:00:00.000Z"), [])
        XCTAssertEqual(try events("widget-days-ja", "2026-12-22T12:00:00.000Z"), ["e2"])
        XCTAssertEqual(try events("widget-days-ja", "2026-12-24T12:00:00.000Z"), ["e4"])
        // 削られている：その日より後の日の予定が在る日だけ
        XCTAssertEqual(try events("widget-crowded-ja", "2026-12-21T00:00:00.000Z"), ["e5", "e6", "e7", "e8"])
        XCTAssertNil(try events("widget-crowded-ja", "2026-12-22T00:00:00.000Z"))
        XCTAssertNil(try events("widget-crowded-ja", "2026-12-24T00:00:00.000Z"))
        XCTAssertEqual(TabirateDisplay.nextEvent(try visibleWidget("widget-crowded-ja", "2026-12-23T00:00:00.000Z")), .outdated)
        XCTAssertEqual(TabirateDisplay.nextEvent(try visibleWidget("widget-days-ja", "2026-12-25T00:00:00.000Z")), .listed([]))
        // 上限まで載っていて次が無い：11 件目が期限の日より後に在る（`trimmed.events` は false）
        XCTAssertFalse(try visibleWidget("widget-far-tail-ja").value.trimmed.events)
        XCTAssertEqual(TabirateDisplay.nextEvent(try visibleWidget("widget-far-tail-ja", "2026-12-23T00:00:00.000Z")), .outdated)
        XCTAssertEqual(try events("widget-far-tail-ja", "2026-12-23T00:00:00.000Z"), [])
        // リマインダーは作った日の分だけ
        func rems(_ name: String, _ now: String) throws -> [String]? { ids(TabirateDisplay.todayReminders(try visibleWidget(name, now))) { $0.id } }
        XCTAssertEqual(try rems("widget-days-ja", "2026-12-20T07:00:00.000Z"), ["r1"])
        // 次に鳴る日（12-23）より前は「ありません」、それ以後は出せない
        XCTAssertEqual(try rems("widget-days-ja", "2026-12-22T12:00:00.000Z"), [])
        XCTAssertNil(try rems("widget-days-ja", "2026-12-23T12:00:00.000Z"))
        XCTAssertNil(try rems("widget-days-ja", "2026-12-24T12:00:00.000Z"))
        // 後の分が無い・旅行が無い
        XCTAssertEqual(try rems("widget-full-ja", "2026-12-21T12:00:00.000Z"), [])
        XCTAssertEqual(try rems("widget-no-trip-ja", "2026-12-21T12:00:00.000Z"), [])
        // 作った日より前（射影はパリの 12-21 0:30 に作った。今は 12-20 23:45）
        XCTAssertNil(try events("widget-midnight-ja", "2026-12-20T22:45:00.000Z"))
        XCTAssertNil(try rems("widget-midnight-ja", "2026-12-20T22:45:00.000Z"))
    }

    func testMidnightsOnTheTimeline() throws {
        let days = TabirateDisplay.timelineDates(try widget("widget-days-ja"), now: try date("2026-12-20T07:00:00.000Z"))
        for day in 20...26 {
            XCTAssertTrue(days.contains(try date("2026-12-\(day)T23:00:00.000Z")), "\(day)")
        }
        // 夏時間の始まる日は 23 時間
        let dst = TabirateDisplay.timelineDates(try widget("widget-dst-ja"), now: try date("2027-03-27T07:00:00.000Z"))
        XCTAssertTrue(dst.contains(try date("2027-03-27T23:00:00.000Z")))
        XCTAssertTrue(dst.contains(try date("2027-03-28T22:00:00.000Z")))
        XCTAssertFalse(dst.contains(try date("2027-03-28T23:00:00.000Z")))
        XCTAssertEqual(ids(TabirateDisplay.todayEvents(try visibleWidget("widget-dst-ja", "2027-03-28T21:59:59.000Z"))) { $0.id }, ["e2"])
        XCTAssertEqual(ids(TabirateDisplay.todayEvents(try visibleWidget("widget-dst-ja", "2027-03-28T22:00:00.000Z"))) { $0.id }, ["e3"])
    }

    func testWatchReminders() throws {
        func reminders(_ now: String) throws -> [String]? { ids(TabirateDisplay.todayReminders(try visibleWatch("watch-edge-ja", now), zone: zone)) { $0.id } }
        // 鳴る時刻の無い完了済みは、作った日にだけ
        XCTAssertEqual(try reminders("2026-12-20T07:00:00.000Z"), ["r2", "r1"])
        XCTAssertEqual(try reminders("2026-12-21T07:00:00.000Z"), [])
        // 全部は載っていず後の分も無い後の日・作った日より前（アリゾナの 0:00 に作り、今は前の日の 23:30）
        let short: TabirateRead<TabirateWatchContext> = TabirateReader.read(try rewritten("watch-edge-ja", "\"reminders\":2,", "\"reminders\":3,"))
        let later = try XCTUnwrap(TabirateDisplay.visible(short, now: try date("2026-12-21T07:00:00.000Z")))
        XCTAssertEqual(TabirateDisplay.todayReminders(later, zone: zone), .outdated)
        // 作った日でも、大きさの上限で全部削られた物（件数は 5・一覧は空）は「ありません」と言わない
        let cut: TabirateRead<TabirateWatchContext> = TabirateReader.read(try rewritten("watch-empty-ja", "\"reminders\":0,", "\"reminders\":5,"))
        let made = try XCTUnwrap(TabirateDisplay.visible(cut, now: try date("2026-12-20T07:00:00.000Z")))
        XCTAssertEqual(TabirateDisplay.todayReminders(made, zone: zone), .outdated)
        XCTAssertEqual(TabirateDisplay.todayReminders(try visibleWatch("watch-empty-ja"), zone: zone), .listed([]))
        let phoenix = try XCTUnwrap(TimeZone(identifier: "America/Phoenix"))
        XCTAssertEqual(TabirateDisplay.todayReminders(try visibleWatch("watch-edge-ja", "2026-12-20T06:30:00.000Z"), zone: phoenix), .outdated)
    }

    /// 次の予定が「無い」と言えるのは、これから始まる予定が落ちていない時だけ
    /// 質問票 73-8 A：今日でない予定は日付だけ。古い版のデータ（先の日にも時刻の文が残っている）でも、時刻と残り時間を渡さない
    func testNextTimeIsDateOnlyOnLaterDays() throws {
        func event(_ startsAt: String, _ dateLocal: String, _ timeText: String, allDay: Bool = false, tz: String = "Europe/Paris") -> TabirateEvent {
            TabirateEvent(id: "e", title: "t", startsAt: startsAt, endsAt: nil, allDay: allDay, timeText: timeText, dateLocal: dateLocal, tz: tz, link: "")
        }
        let now = try date("2026-12-20T07:00:00.000Z")
        for text in ["19:00", ""] {
            let later = try XCTUnwrap(TabirateDisplay.nextTime(event("2026-12-22T18:00:00.000Z", "2026-12-22", text), now: now, zone: zone))
            XCTAssertNil(later.timeText, text)
            XCTAssertFalse(later.showsRemaining, text)
            XCTAssertTrue(later.showsDay, text)
        }
        let today = try XCTUnwrap(TabirateDisplay.nextTime(event("2026-12-20T18:00:00.000Z", "2026-12-20", "19:00"), now: now, zone: zone))
        XCTAssertEqual(today.timeText, "19:00")
        XCTAssertTrue(today.showsRemaining)
        XCTAssertFalse(today.showsDay)
        // 同じ予定でも、当日になれば時刻を出す。終日の予定に残り時間は出さない
        let onTheDay = try date("2026-12-22T07:00:00.000Z")
        XCTAssertEqual(TabirateDisplay.nextTime(event("2026-12-22T18:00:00.000Z", "2026-12-22", "19:00"), now: onTheDay, zone: zone)?.timeText, "19:00")
        XCTAssertEqual(TabirateDisplay.nextTime(event("2026-12-20T18:00:00.000Z", "2026-12-20", "終日", allDay: true), now: now, zone: zone)?.showsRemaining, false)
        // この端末では今日、予定の時刻帯では明日：時刻に日付を添える
        let tokyo = try XCTUnwrap(TabirateDisplay.nextTime(event("2026-12-20T20:00:00.000Z", "2026-12-21", "05:00", tz: "Asia/Tokyo"), now: now, zone: zone))
        XCTAssertEqual(tokyo.timeText, "05:00")
        XCTAssertTrue(tokyo.showsDay)
        // 時刻帯が読めない時は、今日と言えないので日付だけ
        XCTAssertNil(TabirateDisplay.nextTime(event("2026-12-20T18:00:00.000Z", "2026-12-20", "19:00"), now: now, zone: nil)?.timeText)
    }

    /// 文字盤：期限の entry は必ず入り、件数で切った時は切った所で作り直す
    func testFaceTimeline() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        let all = TabirateDisplay.timelineDates(try watch("watch-full-ja"), now: now, zone: zone, lead: 3600, max: 60)
        XCTAssertEqual(all.dates.first, now)
        XCTAssertEqual(all.dates, all.dates.sorted())
        XCTAssertEqual(all.reload, all.dates.last)
        XCTAssertTrue(all.dates.contains(try date("2026-12-20T17:00:00.000Z"))) // e2 の 1 時間前
        XCTAssertTrue(all.dates.contains(try date("2026-12-20T18:00:00.000Z")))
        let cut = TabirateDisplay.timelineDates(try watch("watch-full-ja"), now: now, zone: zone, lead: 3600, max: 2)
        XCTAssertEqual(cut.dates.count, 4)
        XCTAssertEqual(cut.dates.last, all.dates.last)
        XCTAssertEqual(cut.reload, cut.dates[2])
        XCTAssertNil(TabirateDisplay.timelineDates(try watch("watch-read-only-ja"), now: now, zone: zone, lead: 3600, max: 60).reload)
    }

    func testNextEventOutdated() throws {
        let past: TabirateRead<TabirateWatchContext> = TabirateReader.read(try rewritten("watch-full-ja", "\"upcoming\":false", "\"upcoming\":true"))
        let now = try date("2026-12-21T12:00:00.000Z")
        XCTAssertEqual(TabirateDisplay.nextEvent(try XCTUnwrap(TabirateDisplay.visible(past, now: now))), .outdated)
        XCTAssertEqual(TabirateDisplay.nextEvent(try visibleWatch("watch-full-ja", "2026-12-21T12:00:00.000Z")), .listed([]))
    }

    func testWatchOverlaySortsAndAccepts() throws {
        let v = try visibleWatch("watch-full-ja")
        let at = try date("2026-12-20T07:00:00.000Z")
        let check = TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "watch-x", opId: UUID())
        let uncheck = TabirateOps.make(.uncheckListItem, targetId: "p1", at: at.addingTimeInterval(1), deviceId: "watch-x", opId: UUID())
        // 渡す順に依らず、後の時刻の操作が勝つ
        XCTAssertEqual(TabirateOps.overlay(v, pending: [uncheck, check]).value.packing.first { $0.id == "p1" }?.checked, false)
        XCTAssertTrue(TabirateOps.canAccept(.checkListItem, targetId: "p1", in: v))
        XCTAssertTrue(TabirateOps.canAccept(.completeReminder, targetId: "r1", in: v))
        XCTAssertFalse(TabirateOps.canAccept(.completeReminder, targetId: "p1", in: v))
        XCTAssertFalse(TabirateOps.canAccept(.checkListItem, targetId: "gone", in: v))
        XCTAssertTrue(TabirateOps.canAccept(.checkListItem, targetId: "s1", in: v))
    }

    func testLockedMessage() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        for (name, key) in [("widget-upsell-en", "locked.upsell"), ("widget-read-only-de", "locked.expired"), ("widget-hidden-ja", "locked.hidden")] {
            guard case .ok(let s) = try widget(name) else { return XCTFail(name) }
            XCTAssertNotNil(s.labels[key], name)
            XCTAssertEqual(TabirateDisplay.lockedMessage(try widget(name), now: now), s.labels[key], name)
        }
        XCTAssertNil(TabirateDisplay.lockedMessage(try widget("widget-full-ja"), now: now))
    }

    /// `state` が `full` でなければ、中身の入口は何も返さない。欄の片方だけが違う物・種類が違う物も同じ
    func testVisibleIsOnlyForFull() throws {
        let now = try date("2026-12-20T07:00:00.000Z")
        for name in ["widget-upsell-en", "widget-read-only-de", "widget-hidden-ja", "widget-newer-version", "widget-broken"] {
            XCTAssertNil(TabirateDisplay.visible(try widget(name), now: now), name)
        }
        let lockedOnly: TabirateRead<TabirateWidgetSnapshot> = TabirateReader.read(try rewritten("widget-full-ja", "\"locked\":false", "\"locked\":true"))
        XCTAssertEqual(TabirateDisplay.state(lockedOnly, now: now), .hidden)
        let accessOnly: TabirateRead<TabirateWidgetSnapshot> = TabirateReader.read(try rewritten("widget-full-ja", "\"access\":\"full\"", "\"access\":\"upsell\""))
        XCTAssertEqual(TabirateDisplay.state(accessOnly, now: now), .hidden)
        let wrongKind: TabirateRead<TabirateWidgetSnapshot> = TabirateReader.read(try rewritten("widget-full-ja", "\"kind\":\"widget\"", "\"kind\":\"watch\""))
        XCTAssertEqual(TabirateDisplay.state(wrongKind, now: now), .noSnapshot)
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
        let v = try visibleWatch("watch-edge-ja")
        for event in v.value.events {
            XCTAssertNotNil(TabirateDisplay.dayKey(eventId: event.id, in: v, zone: zone), event.id)
        }
        // 予定の日付（12-21）が端末の日付（12-20）より先
        XCTAssertEqual(TabirateDisplay.dayKey(eventId: "e4", in: v, zone: zone), "2026-12-21")
        XCTAssertNil(TabirateDisplay.dayKey(eventId: "gone", in: v, zone: zone))
        // どちらの日も無い時は、いちばん近い日
        func days(_ list: [String]) -> TabirateVisible<TabirateWatchContext> {
            v.map { context in
                var copy = context
                copy.days = list.map { TabirateDay(dateLocal: $0, label: $0) }
                return copy
            }
        }
        XCTAssertEqual(TabirateDisplay.dayKey(eventId: "e4", in: days(["2026-12-18", "2026-12-23"]), zone: zone), "2026-12-23")
        XCTAssertEqual(TabirateDisplay.dayKey(eventId: "e4", in: days(["2026-12-23", "2026-12-19"]), zone: zone), "2026-12-19")
        XCTAssertNil(TabirateDisplay.dayKey(eventId: "e4", in: days([]), zone: zone))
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
        XCTAssertEqual(TabirateWatchPage.packing.url?.absoluteString, "travelratecameraapp-watch://packing")
    }

    /// 値の正は TS の側（node の試験が照合する）。ここは、書き間違いをテストの実行でも止める
    func testNamesAndLimits() {
        XCTAssertEqual(TabirateLimits.widgetMaxBytes, 32768)
        XCTAssertEqual(TabirateFiles.watchContext, "context-v1.json")
        XCTAssertEqual(TabirateFiles.watchOutbox, "outbox-v1.json")
        var outbox = TabirateOutbox()
        func op(_ opId: String) -> TabirateWatchOp { TabirateWatchOp(opId: opId, kind: "check_list_item", targetId: "p1", at: "2026-12-20T07:00:00.000Z", deviceId: "watch-x") }
        XCTAssertTrue(outbox.add(op(String(repeating: "a", count: 64))))
        XCTAssertFalse(outbox.add(op(String(repeating: "a", count: 65))))
    }

    func testOpsAreAcceptedOnlyForShownItems() throws {
        let v = try visibleWidget("widget-full-ja")
        XCTAssertTrue(TabirateOps.canAccept(.checkListItem, targetId: "p1", in: v))
        XCTAssertTrue(TabirateOps.canAccept(.completeReminder, targetId: "r1", in: v))
        XCTAssertFalse(TabirateOps.canAccept(.completeReminder, targetId: "p1", in: v))
        XCTAssertFalse(TabirateOps.canAccept(.checkListItem, targetId: "gone", in: v))
        XCTAssertNil(TabirateDisplay.visible(try widget("widget-full-ja"), now: try date("2026-12-27T07:00:00.000Z")))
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
        // `ack` に出せない形の `opId` は足さない
        XCTAssertFalse(outbox.add(TabirateWatchOp(opId: "{bad}", kind: ops[0].kind, targetId: "p1", at: ops[0].at, deviceId: "watch-x")))

        XCTAssertTrue(outbox.receive(.broken).isEmpty)
        XCTAssertTrue(outbox.receive(.newerVersion).isEmpty)
        XCTAssertEqual(outbox.ops.count, ops.count)

        // 空の context（ack なし）では捨てない
        _ = outbox.receive(try watch("watch-empty-ja"))
        XCTAssertEqual(outbox.ops.count, ops.count)

        let notices = outbox.receive(try watch("watch-ack-ja"))
        XCTAssertTrue(outbox.ops.isEmpty)
        XCTAssertEqual(Set(notices.map { $0.result }), ["stale", "missing"])
        // `ack` で外した物は「送った」の控えにも残らない（同じ物を足し直すと、また送る）
        XCTAssertTrue(outbox.add(ops[0]))
        XCTAssertEqual(outbox.takeUnsent().map { $0.opId }, [ops[0].opId])
        _ = outbox.receive(try watch("watch-ack-ja"))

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

    /// context を受けた後は `takeResend` だけを呼ぶ：`ack` で枠が空いた分の未送信が出て、OS が持っている物は出ない
    func testResendAfterReceivingAContext() throws {
        let at = try date("2026-12-20T07:00:00.000Z")
        var outbox = TabirateOutbox()
        let ops = try JSONDecoder().decode([TabirateWatchOp].self, from: fixture("ops"))
        for op in ops { XCTAssertTrue(outbox.add(op)) }
        let extra = (0..<TabirateLimits.ackMax).map { _ in TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "watch-x", opId: UUID()) }
        for op in extra { XCTAssertTrue(outbox.add(op)) }
        let first = outbox.takeUnsent()
        XCTAssertEqual(first.count, TabirateLimits.ackMax)
        _ = outbox.receive(try watch("watch-ack-ja"))
        let outstanding = Set(first.dropFirst(ops.count).map { $0.opId })
        XCTAssertEqual(outbox.takeResend(outstanding: outstanding).map { $0.opId }, extra.suffix(ops.count).map { $0.opId })
        XCTAssertTrue(outbox.takeUnsent().isEmpty)
    }

    func testWidgetOverlayFromOpsFiles() throws {
        let v = try visibleWidget("widget-full-ja")
        let s = v.value
        let at = try date("2026-12-20T07:00:00.000Z")
        let check = TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "widget-x", opId: UUID())
        let uncheck = TabirateOps.make(.uncheckListItem, targetId: "p1", at: at.addingTimeInterval(1), deviceId: "widget-x", opId: UUID())
        let done = TabirateOps.make(.completeReminder, targetId: "r1", at: at, deviceId: "watch-x", opId: UUID())
        let files = try [done, check].map { try JSONEncoder().encode($0) } + [Data("{broken".utf8)]
        let shown = TabirateOps.overlay(v, pending: TabirateOps.pending(from: files)).value
        XCTAssertEqual(shown.packing.items.first { $0.id == "p1" }?.checked, true)
        XCTAssertEqual(shown.packing.unchecked, s.packing.unchecked - 1)
        XCTAssertNil(shown.labels["list.packing.unchecked"])
        XCTAssertEqual(shown.labels["list.shopping.unchecked"], s.labels["list.shopping.unchecked"])
        XCTAssertEqual(shown.reminders.first { $0.id == "r1" }?.done, true)
        // ファイルの並びに依らず、後の時刻の操作が勝つ
        let both = TabirateOps.pending(from: try [uncheck, check].map { try JSONEncoder().encode($0) })
        XCTAssertEqual(both.map { $0.opId }, [check.opId, uncheck.opId])
        XCTAssertEqual(TabirateOps.overlay(v, pending: both).value.packing, s.packing)
        XCTAssertEqual(TabirateOps.overlay(v, pending: [uncheck, check]).value.labels, s.labels)
    }

    func testWatchOverlayAndScrub() throws {
        let v = try visibleWatch("watch-full-ja")
        let c = v.value
        let at = try date("2026-12-20T07:00:00.000Z")
        let check = TabirateOps.make(.checkListItem, targetId: "p1", at: at, deviceId: "watch-x", opId: UUID())
        let done = TabirateOps.make(.completeReminder, targetId: "r1", at: at, deviceId: "watch-x", opId: UUID())
        let shown = TabirateOps.overlay(v, pending: [check, done]).value
        XCTAssertEqual(shown.packing.first { $0.id == "p1" }?.checked, true)
        XCTAssertEqual(shown.reminders.first { $0.id == "r1" }?.done, true)
        XCTAssertEqual(shown.totals?.packing.unchecked, (c.totals?.packing.unchecked ?? 0) - 1)
        XCTAssertNil(shown.labels["list.packing.unchecked"])
        XCTAssertEqual(shown.labels["list.shopping.unchecked"], c.labels["list.shopping.unchecked"])

        let scrubbed = c.scrubbed()
        XCTAssertTrue(scrubbed.events.isEmpty && scrubbed.packing.isEmpty && scrubbed.labels.isEmpty)
        XCTAssertNil(scrubbed.totals)
        XCTAssertEqual(TabirateDisplay.state(TabirateRead.ok(scrubbed), now: try date("2027-01-01T00:00:00.000Z")), .expired)
    }
}
#endif
