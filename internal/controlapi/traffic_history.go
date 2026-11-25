package controlapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"open-mihomo-gateway/internal/mihomo"
)

const (
	trafficVolumeRangeMinute     = "minute"
	trafficVolumeRangeHour       = "hour"
	trafficVolumeRangeDay        = "day"
	trafficVolumeRangeMonth      = "month"
	trafficMinuteRetention       = 24 * time.Hour
	trafficHourRetentionMonths   = 3
	trafficHistoryRetentionYears = 10 // calendar years of locally archived daily totals
	trafficHistoryPersist        = 15 * time.Second
)

type trafficHistoryLedger struct {
	path        string
	loc         *time.Location
	now         func() time.Time
	mu          sync.Mutex
	minutes     map[int64]int64
	hours       map[int64]int64
	days        map[int64]int64
	dirty       bool
	lastPersist time.Time
}

type storedTrafficHistory struct {
	SchemaVersion int                 `json:"schema_version"`
	Minutes       []storedTrafficHour `json:"minutes,omitempty"`
	Hours         []storedTrafficHour `json:"hours"`
	Days          []storedTrafficHour `json:"days,omitempty"`
}

type storedTrafficHour struct {
	Start    time.Time `json:"start"`
	Download int64     `json:"download"`
}

func newTrafficHistoryLedger(path string, loc *time.Location) *trafficHistoryLedger {
	if loc == nil {
		loc = time.Local
	}
	ledger := &trafficHistoryLedger{path: path, loc: loc, minutes: map[int64]int64{}, hours: map[int64]int64{}, days: map[int64]int64{}}
	_ = ledger.load()
	ledger.pruneLocked(ledger.clock())
	if ledger.dirty {
		_ = ledger.flushLocked()
	}
	return ledger
}

func (l *trafficHistoryLedger) clock() time.Time {
	if l != nil && l.now != nil {
		return l.now().In(l.loc)
	}
	return time.Now().In(l.loc)
}

func (s *Server) handleTrafficHistory(w http.ResponseWriter, r *http.Request) {
	kind := strings.TrimSpace(r.URL.Query().Get("range"))
	if kind == "" {
		kind = trafficVolumeRangeHour
	}
	switch kind {
	case trafficVolumeRangeMinute, trafficVolumeRangeHour, trafficVolumeRangeDay, trafficVolumeRangeMonth:
	default:
		writeError(w, http.StatusBadRequest, "invalid_request", "range must be minute, hour, day, or month")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	loc := time.Local
	now := time.Now()
	if s.trafficHistory != nil {
		loc = s.trafficHistory.loc
		now = s.trafficHistory.clock()
	}
	writeJSON(w, http.StatusOK, s.trafficHistory.Series(kind, parseTrafficAt(r.URL.Query().Get("at"), loc, now)))
}

func parseTrafficAt(raw string, loc *time.Location, now time.Time) time.Time {
	raw = strings.TrimSpace(raw)
	if loc == nil {
		loc = time.Local
	}
	if raw == "" {
		return now
	}
	if parsed, err := time.ParseInLocation("2006-01-02T15:04", raw, loc); err == nil {
		return parsed
	}
	if parsed, err := time.ParseInLocation("2006-01-02T15:04:05", raw, loc); err == nil {
		return parsed
	}
	if parsed, err := time.ParseInLocation("2006-01-02", raw, loc); err == nil {
		return parsed
	}
	if parsed, err := time.ParseInLocation("2006-01", raw, loc); err == nil {
		return parsed
	}
	if parsed, err := time.ParseInLocation("2006", raw, loc); err == nil {
		return parsed
	}
	if parsed, err := time.Parse(time.RFC3339, raw); err == nil {
		return parsed.In(loc)
	}
	return now
}

func (l *trafficHistoryLedger) Add(at time.Time, download int64) {
	if l == nil || download <= 0 || at.IsZero() {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	local := at.In(l.loc)
	minuteKey := truncateMinute(local).Unix()
	previousMinute := l.minutes[minuteKey]
	l.minutes[minuteKey] = previousMinute + download
	hourKey := truncateHour(local).Unix()
	previousHour := l.hours[hourKey]
	l.hours[hourKey] = previousHour + download
	l.pruneLocked(l.clock())
	l.dirty = true
	bucketChanged := previousMinute == 0 || previousHour == 0
	if bucketChanged || l.lastPersist.IsZero() || at.Sub(l.lastPersist) >= trafficHistoryPersist {
		_ = l.flushLocked()
	}
}

func (l *trafficHistoryLedger) Series(kind string, at time.Time) TrafficVolumeHistory {
	if l == nil {
		return emptyTrafficVolumeHistory(kind)
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.clock()
	if at.IsZero() {
		at = now
	}
	at = at.In(l.loc)
	minAt, maxAt := l.boundsLocked(kind, now)
	if at.Before(minAt) {
		at = minAt
	}
	if at.After(maxAt) {
		at = maxAt
	}
	switch kind {
	case trafficVolumeRangeMinute:
		return l.hourMinutesLocked(at, now, minAt, maxAt)
	case trafficVolumeRangeDay:
		return l.monthDaysLocked(at, now, minAt, maxAt)
	case trafficVolumeRangeMonth:
		return l.yearMonthsLocked(at, now, minAt, maxAt)
	default:
		return l.dayHoursLocked(at, now, minAt, maxAt)
	}
}

func emptyTrafficVolumeHistory(kind string) TrafficVolumeHistory {
	switch kind {
	case trafficVolumeRangeMinute, trafficVolumeRangeDay, trafficVolumeRangeMonth:
	default:
		kind = trafficVolumeRangeHour
	}
	return TrafficVolumeHistory{SchemaVersion: SchemaVersion, Range: kind, Unit: kind, Points: []TrafficVolumePoint{}}
}

func (l *trafficHistoryLedger) hourMinutesLocked(at, now, minAt, maxAt time.Time) TrafficVolumeHistory {
	hour := truncateHour(at)
	points := make([]TrafficVolumePoint, 60)
	var total, current int64
	currentMinute := truncateMinute(now)
	for minute := 0; minute < 60; minute++ {
		start := hour.Add(time.Duration(minute) * time.Minute)
		download := l.sumMinutesLocked(start, start.Add(time.Minute))
		points[minute] = TrafficVolumePoint{Start: start, Download: download}
		total += download
		if start.Equal(currentMinute) {
			current = download
		}
	}
	if !hour.Equal(truncateHour(now)) {
		current = total
	}
	return TrafficVolumeHistory{SchemaVersion: SchemaVersion, Range: trafficVolumeRangeMinute, Unit: trafficVolumeRangeMinute, At: hour, MinAt: truncateHour(minAt), MaxAt: truncateHour(maxAt), Points: points, Total: total, Current: current}
}

func (l *trafficHistoryLedger) dayHoursLocked(at, now, minAt, maxAt time.Time) TrafficVolumeHistory {
	day := truncateDay(at)
	points := make([]TrafficVolumePoint, 24)
	var total, current int64
	currentHour := truncateHour(now)
	for hour := 0; hour < 24; hour++ {
		start := day.Add(time.Duration(hour) * time.Hour)
		download := l.sumLocked(start, start.Add(time.Hour))
		points[hour] = TrafficVolumePoint{Start: start, Download: download}
		total += download
		if start.Equal(currentHour) {
			current = download
		}
	}
	if !day.Equal(truncateDay(now)) {
		current = total
	}
	return TrafficVolumeHistory{SchemaVersion: SchemaVersion, Range: trafficVolumeRangeHour, Unit: trafficVolumeRangeHour, At: day, MinAt: truncateDay(minAt), MaxAt: truncateDay(maxAt), Points: points, Total: total, Current: current}
}

func (l *trafficHistoryLedger) monthDaysLocked(at, now, minAt, maxAt time.Time) TrafficVolumeHistory {
	month := truncateMonth(at)
	next := month.AddDate(0, 1, 0)
	points := make([]TrafficVolumePoint, 0, 31)
	var total, current int64
	today := truncateDay(now)
	for day := month; day.Before(next); day = day.AddDate(0, 0, 1) {
		download := l.sumLocked(day, day.AddDate(0, 0, 1))
		points = append(points, TrafficVolumePoint{Start: day, Download: download})
		total += download
		if day.Equal(today) {
			current = download
		}
	}
	if !month.Equal(truncateMonth(now)) {
		current = total
	}
	return TrafficVolumeHistory{SchemaVersion: SchemaVersion, Range: trafficVolumeRangeDay, Unit: trafficVolumeRangeDay, At: month, MinAt: truncateMonth(minAt), MaxAt: truncateMonth(maxAt), Points: points, Total: total, Current: current}
}

func (l *trafficHistoryLedger) yearMonthsLocked(at, now, minAt, maxAt time.Time) TrafficVolumeHistory {
	year := truncateYear(at)
	points := make([]TrafficVolumePoint, 12)
	var total, current int64
	thisMonth := truncateMonth(now)
	for month := 0; month < 12; month++ {
		start := time.Date(year.Year(), time.Month(month+1), 1, 0, 0, 0, 0, year.Location())
		download := l.sumLocked(start, start.AddDate(0, 1, 0))
		points[month] = TrafficVolumePoint{Start: start, Download: download}
		total += download
		if start.Equal(thisMonth) {
			current = download
		}
	}
	if year.Year() != now.Year() {
		current = total
	}
	return TrafficVolumeHistory{SchemaVersion: SchemaVersion, Range: trafficVolumeRangeMonth, Unit: trafficVolumeRangeMonth, At: year, MinAt: truncateYear(minAt), MaxAt: truncateYear(maxAt), Points: points, Total: total, Current: current}
}

func (l *trafficHistoryLedger) boundsLocked(kind string, now time.Time) (time.Time, time.Time) {
	switch kind {
	case trafficVolumeRangeMinute:
		return l.minuteMinLocked(now), now
	case trafficVolumeRangeHour:
		return l.hourMinLocked(now), now
	default:
		return l.monthMinLocked(now), now
	}
}

func (l *trafficHistoryLedger) minuteMinLocked(now time.Time) time.Time {
	return truncateMinute(now).Add(-trafficMinuteRetention)
}

func (l *trafficHistoryLedger) hourMinLocked(now time.Time) time.Time {
	return truncateDay(now).AddDate(0, -trafficHourRetentionMonths, 0)
}

func (l *trafficHistoryLedger) monthMinLocked(now time.Time) time.Time {
	return truncateYear(now).AddDate(-(trafficHistoryRetentionYears - 1), 0, 0)
}

func (l *trafficHistoryLedger) sumLocked(from, to time.Time) int64 {
	start, end := from.Unix(), to.Unix()
	var total int64
	for hour, download := range l.hours {
		if hour >= start && hour < end {
			total += download
		}
	}
	for day, download := range l.days {
		if day >= start && day < end {
			total += download
		}
	}
	return total
}

func (l *trafficHistoryLedger) sumMinutesLocked(from, to time.Time) int64 {
	start, end := from.Unix(), to.Unix()
	var total int64
	for minute, download := range l.minutes {
		if minute >= start && minute < end {
			total += download
		}
	}
	return total
}

func (l *trafficHistoryLedger) pruneLocked(now time.Time) {
	if l.minutes == nil {
		l.minutes = map[int64]int64{}
	}
	if l.hours == nil {
		l.hours = map[int64]int64{}
	}
	if l.days == nil {
		l.days = map[int64]int64{}
	}
	minuteCutoff := l.minuteMinLocked(now).Unix()
	for minute := range l.minutes {
		if minute < minuteCutoff {
			delete(l.minutes, minute)
			l.dirty = true
		}
	}
	hourCutoff := l.hourMinLocked(now).Unix()
	for hour, download := range l.hours {
		if hour >= hourCutoff {
			continue
		}
		day := truncateDay(time.Unix(hour, 0).In(l.loc)).Unix()
		l.days[day] += download
		delete(l.hours, hour)
		l.dirty = true
	}
	monthCutoff := l.monthMinLocked(now).Unix()
	for day := range l.days {
		if day < monthCutoff {
			delete(l.days, day)
			l.dirty = true
		}
	}
}

func (l *trafficHistoryLedger) Flush() error {
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.flushLocked()
}

func (l *trafficHistoryLedger) flushLocked() error {
	if !l.dirty && l.lastPersist.IsZero() && len(l.minutes) == 0 && len(l.hours) == 0 {
		return nil
	}
	stored := storedTrafficHistory{
		SchemaVersion: SchemaVersion,
		Minutes:       make([]storedTrafficHour, 0, len(l.minutes)),
		Hours:         make([]storedTrafficHour, 0, len(l.hours)),
		Days:          make([]storedTrafficHour, 0, len(l.days)),
	}
	for minute, download := range l.minutes {
		stored.Minutes = append(stored.Minutes, storedTrafficHour{Start: time.Unix(minute, 0).In(l.loc), Download: download})
	}
	for hour, download := range l.hours {
		stored.Hours = append(stored.Hours, storedTrafficHour{Start: time.Unix(hour, 0).In(l.loc), Download: download})
	}
	for day, download := range l.days {
		stored.Days = append(stored.Days, storedTrafficHour{Start: time.Unix(day, 0).In(l.loc), Download: download})
	}
	data, err := json.MarshalIndent(stored, "", "  ")
	if err != nil {
		return err
	}
	if err := writeAtomic(l.path, append(data, '\n'), 0o600); err != nil {
		return err
	}
	l.dirty = false
	l.lastPersist = time.Now()
	return nil
}

func (l *trafficHistoryLedger) load() error {
	data, err := os.ReadFile(l.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var stored storedTrafficHistory
	if err := json.Unmarshal(data, &stored); err != nil {
		return err
	}
	minutes := make(map[int64]int64, len(stored.Minutes))
	for _, minute := range stored.Minutes {
		if minute.Download <= 0 || minute.Start.IsZero() {
			continue
		}
		key := truncateMinute(minute.Start.In(l.loc)).Unix()
		minutes[key] += minute.Download
	}
	hours := make(map[int64]int64, len(stored.Hours))
	for _, hour := range stored.Hours {
		if hour.Download <= 0 || hour.Start.IsZero() {
			continue
		}
		key := truncateHour(hour.Start.In(l.loc)).Unix()
		hours[key] += hour.Download
	}
	days := make(map[int64]int64, len(stored.Days))
	for _, day := range stored.Days {
		if day.Download <= 0 || day.Start.IsZero() {
			continue
		}
		key := truncateDay(day.Start.In(l.loc)).Unix()
		days[key] += day.Download
	}
	l.minutes, l.hours, l.days = minutes, hours, days
	l.dirty = false
	return nil
}

func isProxyConnection(connection mihomo.Connection) bool {
	if len(connection.Chains) == 0 {
		return false
	}
	return !isBuiltInOutbound(connection.Chains[len(connection.Chains)-1])
}

func isBuiltInOutbound(name string) bool {
	switch strings.ToUpper(strings.TrimSpace(name)) {
	case "", "DIRECT", "REJECT", "REJECT-DROP", "PASS", "COMPATIBLE", "BLACKHOLE":
		return true
	default:
		return false
	}
}

func truncateMinute(t time.Time) time.Time {
	t = t.In(t.Location())
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), t.Minute(), 0, 0, t.Location())
}

func truncateHour(t time.Time) time.Time {
	t = t.In(t.Location())
	return time.Date(t.Year(), t.Month(), t.Day(), t.Hour(), 0, 0, 0, t.Location())
}

func truncateDay(t time.Time) time.Time {
	t = t.In(t.Location())
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, t.Location())
}

func truncateMonth(t time.Time) time.Time {
	t = t.In(t.Location())
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, t.Location())
}

func truncateYear(t time.Time) time.Time {
	t = t.In(t.Location())
	return time.Date(t.Year(), 1, 1, 0, 0, 0, 0, t.Location())
}
