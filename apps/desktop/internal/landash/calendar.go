package landash

import (
	"strings"
	"sync"
	"time"
)

type calendarEvent struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Start    string `json:"start"`
	End      string `json:"end"`
	AllDay   bool   `json:"allDay"`
	Calendar string `json:"calendar"`
	Dash     bool   `json:"dash"`
	Alarm    bool   `json:"alarm"`
	Repeat   string `json:"repeat"`
	Series   string `json:"series"`
}

type calendarResult struct {
	OK          bool             `json:"ok"`
	Authorized  bool             `json:"authorized"`
	Events      []calendarEvent  `json:"events"`
}

var (
	calMu    sync.Mutex
	calCache calendarResult
	calAt    time.Time
	calKey   string
)

func loadCalendar(from, to time.Time) calendarResult {
	if from.IsZero() || to.IsZero() || !to.After(from) {
		now := time.Now()
		from = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
		to = from.AddDate(0, 1, 0)
	}
	key := from.Format(time.RFC3339) + "|" + to.Format(time.RFC3339)
	calMu.Lock()
	if calKey == key && time.Since(calAt) < 45*time.Second {
		out := calCache
		calMu.Unlock()
		return out
	}
	calMu.Unlock()
	out := readCalendar(from.Unix(), to.Unix())
	calMu.Lock()
	calCache = out
	calAt = time.Now()
	calKey = key
	calMu.Unlock()
	return out
}

func invalidateCalendar() {
	calMu.Lock()
	calCache = calendarResult{}
	calAt = time.Time{}
	calKey = ""
	calMu.Unlock()
}

func parseEventStart(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	for _, layout := range []string{"2006-01-02T15:04", "2006-01-02T15:04:05", time.RFC3339} {
		if t, err := time.ParseInLocation(layout, raw, time.Local); err == nil {
			return t, nil
		}
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.In(time.Local), nil
	}
	return time.Time{}, errEventStart
}

var errEventStart = errString("bad_start")

type errString string

func (e errString) Error() string { return string(e) }

func normalizeRepeat(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "daily", "weekly", "monthly", "yearly", "lunar-monthly", "lunar-yearly":
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return "once"
	}
}

func parseEventInstant(raw string) (time.Time, error) {
	raw = strings.TrimSpace(raw)
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, raw); err == nil {
			return t.In(time.Local), nil
		}
	}
	return parseEventStart(raw)
}

func collapseDashSeries(events []calendarEvent) []calendarEvent {
	now := time.Now()
	seen := map[string]bool{}
	out := make([]calendarEvent, 0, 40)
	for _, item := range events {
		if !item.Dash {
			continue
		}
		if end, err := parseEventInstant(item.End); err == nil && !end.After(now) {
			continue
		}
		key := strings.TrimSpace(item.Series)
		if key == "" {
			key = item.ID
		}
		if key == "" || seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, item)
	}
	return out
}

func createDashEvent(title string, start time.Time, minutes float64, alarm bool, repeat, series string) map[string]any {
	title = strings.TrimSpace(title)
	if title == "" {
		return map[string]any{"ok": false, "error": "empty_title"}
	}
	runes := []rune(title)
	if len(runes) > 80 {
		title = string(runes[:80])
	}
	if start.IsZero() {
		return map[string]any{"ok": false, "error": "bad_start"}
	}
	if minutes <= 0 {
		minutes = 30
	}
	out := writeDashEvent(title, start.Unix(), minutes, alarm, normalizeRepeat(repeat), strings.TrimSpace(series))
	invalidateCalendar()
	return out
}

func deleteDashEvent(id string) map[string]any {
	id = strings.TrimSpace(id)
	if id == "" {
		return map[string]any{"ok": false, "error": "empty_id"}
	}
	out := writeDeleteEvent(id)
	invalidateCalendar()
	return out
}
