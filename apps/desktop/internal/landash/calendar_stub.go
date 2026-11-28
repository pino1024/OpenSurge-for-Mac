//go:build !darwin

package landash

func readCalendar(fromUnix, toUnix int64) calendarResult {
	return calendarResult{OK: true, Events: []calendarEvent{}}
}

func ensureCouponEvent() {}

func ensureWeekdayAlarm() {}

func EnsureCouponEvent() {}

func writeDashEvent(title string, startUnix int64, minutes float64, alarm bool, repeat, series string) map[string]any {
	return map[string]any{"ok": false, "error": "unsupported"}
}

func writeDeleteEvent(id string) map[string]any {
	return map[string]any{"ok": false, "error": "unsupported"}
}
