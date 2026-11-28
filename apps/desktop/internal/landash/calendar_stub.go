//go:build !darwin

package landash

func readCalendar(fromUnix, toUnix int64) calendarResult {
	return calendarResult{OK: true, Events: []calendarEvent{}}
}

func ensureCouponEvent() {}

func ensureWeekdayAlarm() {}

func EnsureCouponEvent() {}
