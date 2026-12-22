/**
 * テスト専用の固定の見本（テストではない）。終わりの時刻帯（`endsTz`）の欄を知らない古い版の予定の検査・計算・表示・保存。
 * 出所：commit 04a071f の `src/lib/proplus/trip-events-core.ts`（全部）と `proplus-store-core.ts`（`checkEventPlace`・`addEvent`・`updateEvent`）。
 * 型の注記とコメントを外しただけで、本文はそのまま（TypeScript の `transpileModule` で作った）。直さない。
 */
export const EVENT_KINDS = ['sightseeing', 'shopping', 'meal', 'reservation', 'transport', 'other'];
export const EVENT_KIND_KEYS = {
    sightseeing: 'proplus.event.kind.sightseeing',
    shopping: 'proplus.event.kind.shopping',
    meal: 'proplus.event.kind.meal',
    reservation: 'proplus.event.kind.reservation',
    transport: 'proplus.event.kind.transport',
    other: 'proplus.event.kind.other',
};
export function eventKindLabel(kind, t) {
    return t(EVENT_KIND_KEYS[kind]);
}
export const EVENT_TITLE_MAX = 80;
export const EVENT_MEMO_MAX = 1000;
export const DEFAULT_DURATION_MIN = 60;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
function validCalendarDate(y, mo, d) {
    if (mo < 1 || mo > 12 || d < 1)
        return false;
    const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return d <= days;
}
export function parseLocal(s, allDay) {
    if (allDay) {
        const m = DATE_RE.exec(s);
        if (!m)
            return null;
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        return validCalendarDate(y, mo, d) ? { y, mo, d, h: 0, mi: 0 } : null;
    }
    const m = DATETIME_RE.exec(s);
    if (!m)
        return null;
    const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
    if (!validCalendarDate(y, mo, d) || h > 23 || mi > 59)
        return null;
    return { y, mo, d, h, mi };
}
export function isValidTimeZone(tz) {
    if (!tz)
        return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    }
    catch {
        return false;
    }
}
function wallClockMs(utcMs, tz) {
    const f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = {};
    for (const part of f.formatToParts(new Date(utcMs)))
        if (part.type !== 'literal')
            p[part.type] = Number(part.value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
export function localToDate(local, tz, allDay = false) {
    const p = parseLocal(local, allDay);
    if (!p || !isValidTimeZone(tz))
        return null;
    const target = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    const offsetAt = (ms) => wallClockMs(ms, tz) - ms;
    const candidates = [target - offsetAt(target - 86400_000), target - offsetAt(target + 86400_000)];
    const valid = candidates.filter((c) => wallClockMs(c, tz) === target);
    return new Date(valid.length ? Math.min(...valid) : Math.max(...candidates));
}
export function validateEventInput(input, t, trip) {
    const errors = [];
    const allDay = input.allDay ?? false;
    const title = (input.title ?? '').trim();
    if (title === '')
        errors.push(t('proplus.event.error.titleRequired'));
    if (title.length > EVENT_TITLE_MAX)
        errors.push(t('proplus.event.error.titleTooLong', { max: EVENT_TITLE_MAX }));
    const memo = (input.memo ?? '').trim();
    if (memo.length > EVENT_MEMO_MAX)
        errors.push(t('proplus.place.error.memoTooLong', { max: EVENT_MEMO_MAX }));
    const kind = input.kind ?? 'other';
    if (!EVENT_KINDS.includes(kind))
        errors.push(t('proplus.event.error.kindInvalid'));
    if (!isValidTimeZone(input.tz))
        errors.push(t('proplus.event.error.tzInvalid'));
    const start = parseLocal(input.startsLocal, allDay);
    if (!start)
        errors.push(allDay ? t('proplus.event.error.dateFormat') : t('proplus.event.error.startFormat'));
    const endsLocal = input.endsLocal?.trim() ? input.endsLocal.trim() : null;
    if (endsLocal !== null) {
        const end = parseLocal(endsLocal, allDay);
        if (!end)
            errors.push(t('proplus.event.error.endFormat'));
        else if (start && endsLocal < input.startsLocal)
            errors.push(t('proplus.event.error.endBeforeStart'));
    }
    if (errors.length)
        return { ok: false, errors };
    const warnings = [];
    const day = input.startsLocal.slice(0, 10);
    if (trip?.startDate && day < trip.startDate)
        warnings.push(t('proplus.event.warning.beforeTrip'));
    if (trip?.endDate && day > trip.endDate)
        warnings.push(t('proplus.event.warning.afterTrip'));
    return {
        ok: true,
        warnings,
        value: {
            tripId: input.tripId, kind, title, startsLocal: input.startsLocal, endsLocal, tz: input.tz, allDay,
            placeId: input.placeId ?? null, memo,
        },
    };
}
function normalizeTitle(s) {
    return s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}
export function findDuplicate(events, candidate, excludeId) {
    const t = normalizeTitle(candidate.title);
    return events.find((e) => e.deletedAt === null && e.id !== excludeId && e.tripId === candidate.tripId &&
        e.startsLocal === candidate.startsLocal && e.tz === candidate.tz && normalizeTitle(e.title) === t) ?? null;
}
export function eventRange(e) {
    const start = localToDate(e.startsLocal, e.tz, e.allDay);
    if (!start)
        return null;
    if (e.allDay) {
        const last = e.endsLocal ?? e.startsLocal;
        const lastStart = localToDate(last, e.tz, true);
        if (!lastStart)
            return null;
        const [y, mo, d] = last.split('-').map(Number);
        const next = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
        return { start, end: localToDate(next, e.tz, true) ?? new Date(lastStart.getTime() + 86400_000) };
    }
    const end = e.endsLocal ? localToDate(e.endsLocal, e.tz) : new Date(start.getTime() + DEFAULT_DURATION_MIN * 60_000);
    return end ? { start, end } : null;
}
export function findOverlaps(events) {
    const timed = events
        .filter((e) => e.deletedAt === null && !e.allDay)
        .map((e) => ({ e, r: eventRange(e) }))
        .filter((x) => x.r !== null)
        .sort((a, b) => a.r.start.getTime() - b.r.start.getTime());
    const pairs = [];
    for (let i = 0; i < timed.length; i++) {
        for (let j = i + 1; j < timed.length && timed[j].r.start < timed[i].r.end; j++)
            pairs.push([timed[i].e, timed[j].e]);
    }
    return pairs;
}
export function groupEventsByDay(events, tripId) {
    const map = new Map();
    for (const e of events) {
        if (e.deletedAt !== null || (tripId !== undefined && e.tripId !== tripId))
            continue;
        const day = e.startsLocal.slice(0, 10);
        const list = map.get(day) ?? [];
        list.push(e);
        map.set(day, list);
    }
    return [...map.keys()].sort().map((date) => ({
        date,
        events: map.get(date).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.startsLocal.localeCompare(b.startsLocal) || a.title.localeCompare(b.title)),
    }));
}
export function formatEventTime(e, t) {
    if (e.allDay)
        return t('proplus.event.allDay');
    const s = e.startsLocal.slice(11, 16);
    if (!e.endsLocal)
        return s;
    const sameDay = e.endsLocal.slice(0, 10) === e.startsLocal.slice(0, 10);
    return t('proplus.event.timeRange', {
        start: s,
        end: sameDay ? e.endsLocal.slice(11, 16) : `${t('date.monthDayShort', { month: e.endsLocal.slice(5, 7), day: e.endsLocal.slice(8, 10) })} ${e.endsLocal.slice(11, 16)}`,
    });
}
export function timeZoneNote(eventTz, deviceTz, t) {
    return eventTz === deviceTz ? null : t('proplus.event.timeZoneNote', { tz: eventTz });
}
export function toCalendarPayload(e, placeName, t) {
    const r = eventRange(e);
    if (!r)
        return null;
    let startDate = r.start;
    let endDate = r.end;
    if (e.allDay) {
        const s = parseLocal(e.startsLocal, true);
        const l = parseLocal(e.endsLocal ?? e.startsLocal, true);
        if (!s || !l)
            return null;
        startDate = new Date(s.y, s.mo - 1, s.d);
        endDate = new Date(l.y, l.mo - 1, l.d);
    }
    return {
        title: e.title,
        startDate,
        endDate,
        allDay: e.allDay,
        timeZone: e.allDay ? null : e.tz,
        location: placeName,
        notes: [e.memo, t('proplus.event.calendarNotes', { app: t('app.name'), kind: eventKindLabel(e.kind, t) })].filter(Boolean).join('\n'),
    };
}
function compact(local, allDay) {
    return allDay ? local.replace(/-/g, '') : `${local.replace(/[-:]/g, '')}00`;
}
export function googleCalendarUrl(e, placeName) {
    const r = eventRange(e);
    if (!r)
        return null;
    let endLocal;
    if (e.allDay) {
        const last = e.endsLocal ?? e.startsLocal;
        const [y, mo, d] = last.split('-').map(Number);
        endLocal = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
    }
    else if (e.endsLocal) {
        endLocal = e.endsLocal;
    }
    else {
        const p = parseLocal(e.startsLocal, false);
        endLocal = new Date(Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi + DEFAULT_DURATION_MIN)).toISOString().slice(0, 16);
    }
    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: e.title,
        dates: `${compact(e.startsLocal, e.allDay)}/${compact(endLocal, e.allDay)}`,
        ctz: e.tz,
    });
    if (e.memo)
        params.set('details', e.memo);
    if (placeName)
        params.set('location', placeName);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
function checkEventPlace(s, placeId, t) {
    if (!placeId)
        return [];
    return s.places.some((p) => p.id === placeId && p.deletedAt === null) ? [] : [t('proplus.error.eventPlaceNotFound')];
}
export function addEvent(s, input, clock, trip) {
    const v = validateEventInput(input, clock.t, trip);
    if (!v.ok)
        return v;
    const placeErrors = checkEventPlace(s, v.value.placeId, clock.t);
    if (placeErrors.length)
        return { ok: false, errors: placeErrors };
    const now = clock.now();
    const ev = { ...v.value, id: clock.newId(), createdAt: now, updatedAt: now, deletedAt: null };
    return { ok: true, state: { ...s, events: [...s.events, ev] }, value: ev, warnings: v.warnings };
}
export function updateEvent(s, id, input, clock, trip) {
    const cur = s.events.find((e) => e.id === id && e.deletedAt === null);
    if (!cur)
        return { ok: false, errors: [clock.t('proplus.error.eventNotFound')] };
    const v = validateEventInput({ ...input, tripId: cur.tripId }, clock.t, trip);
    if (!v.ok)
        return v;
    const placeErrors = checkEventPlace(s, v.value.placeId, clock.t);
    if (placeErrors.length)
        return { ok: false, errors: placeErrors };
    const next = { ...cur, ...v.value, updatedAt: clock.now() };
    return { ok: true, state: { ...s, events: s.events.map((e) => (e.id === id ? next : e)) }, value: next, warnings: v.warnings };
}
