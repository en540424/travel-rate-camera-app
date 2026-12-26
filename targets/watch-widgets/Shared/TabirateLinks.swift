// 行き先の URL（pp12-16 §4-5・§5-4）。射影が読める時は JS が作った `links` をそのまま使う（§4-2）。
// 射影が無い時だけ `scheme://x/...` を組み立てる（§4-4「射影がまだ無い」）。scheme は呼び手が Info.plist から渡す。

import Foundation

/// `rawValue` は射影の `links` の鍵
enum TabirateRoute: String, CaseIterable {
    case camera
    case translate
    case history
    case calendar
    case plans
    case schedule
    case reminders
    case packing
    case shopping

    var path: String {
        switch self {
        case .camera: return "camera"
        case .translate: return "translate"
        case .history: return "history"
        case .calendar: return "calendar"
        case .plans: return "plans"
        case .schedule: return "trip/schedule"
        case .reminders: return "trip/reminders"
        case .packing: return "trip/packing"
        case .shopping: return "trip/shopping"
        }
    }
}

enum TabirateShoppingScope: String {
    case trip
    case daily
}

/// Watch アプリの中だけの行き先（文字盤の `widgetURL`）。ページの名前は案
enum TabirateWatchPage: String, CaseIterable {
    case today
    case events
    case reminders
    case packing
    case shopping

    static let scheme = "travelratecameraapp-watch"

    var url: URL? { URL(string: "\(TabirateWatchPage.scheme)://\(rawValue)") }

    static func from(_ url: URL) -> TabirateWatchPage? {
        url.scheme == scheme ? url.host.flatMap(TabirateWatchPage.init(rawValue:)) : nil
    }
}

enum TabirateLinks {
    static func url(_ route: TabirateRoute, links: [String: String]?, scheme: String) -> URL? {
        URL(string: links?[route.rawValue] ?? "\(scheme)://x/\(route.path)")
    }

    /// 買い物リストの「今の旅行／日常」（§4-1・§4-5 の `?list=`）
    static func shopping(_ scope: TabirateShoppingScope, links: [String: String]?, scheme: String) -> URL? {
        guard let base = url(.shopping, links: links, scheme: scheme) else { return nil }
        return URL(string: "\(base.absoluteString)?list=\(scope.rawValue)")
    }
}
