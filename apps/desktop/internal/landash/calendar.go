package landash

import (
	"sync"
	"time"
)

type calendarEvent struct {
	Title    string `json:"title"`
	Start    string `json:"start"`
	End      string `json:"end"`
	AllDay   bool   `json:"allDay"`
	Calendar string `json:"calendar"`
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
