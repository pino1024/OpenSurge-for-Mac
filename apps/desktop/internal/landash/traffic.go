package landash

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

type trafficBundle struct {
	OK         bool           `json:"ok"`
	Download   int64          `json:"download"`
	DownloadOK bool           `json:"download_ok"`
	Minute     map[string]any `json:"minute,omitempty"`
	Hour       map[string]any `json:"hour,omitempty"`
	Day        map[string]any `json:"day,omitempty"`
	Month      map[string]any `json:"month,omitempty"`
}

var (
	trafficMu      sync.Mutex
	trafficPacked  trafficBundle
	trafficCancel  chan struct{}
	trafficAtCache = map[string]map[string]any{}
)

func startTrafficPacker() {
	trafficMu.Lock()
	if trafficCancel != nil {
		trafficMu.Unlock()
		return
	}
	done := make(chan struct{})
	trafficCancel = done
	trafficMu.Unlock()
	go runTrafficPacker(done)
}

func stopTrafficPacker() {
	trafficMu.Lock()
	done := trafficCancel
	trafficCancel = nil
	trafficMu.Unlock()
	if done != nil {
		close(done)
	}
}

func runTrafficPacker(done <-chan struct{}) {
	packTrafficNow()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			packTrafficNow()
		}
	}
}

func packTrafficNow() {
	c := currentControl()
	if c.TrafficHistory == nil && c.DownloadRate == nil {
		return
	}
	next := trafficBundle{OK: true}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if c.DownloadRate != nil {
		next.Download = c.DownloadRate(ctx)
		next.DownloadOK = true
	}
	if c.TrafficHistory != nil {
		next.Minute = fetchTrafficObject(ctx, c, "minute", "")
		next.Hour = fetchTrafficObject(ctx, c, "hour", "")
		next.Day = fetchTrafficObject(ctx, c, "day", "")
		next.Month = fetchTrafficObject(ctx, c, "month", "")
		next.OK = next.Minute != nil || next.Hour != nil || next.Day != nil || next.Month != nil
	}
	trafficMu.Lock()
	if next.Minute != nil {
		trafficPacked.Minute = next.Minute
	}
	if next.Hour != nil {
		trafficPacked.Hour = next.Hour
	}
	if next.Day != nil {
		trafficPacked.Day = next.Day
	}
	if next.Month != nil {
		trafficPacked.Month = next.Month
	}
	trafficPacked.Download = next.Download
	trafficPacked.DownloadOK = next.DownloadOK
	trafficPacked.OK = trafficPacked.Minute != nil || trafficPacked.Hour != nil || trafficPacked.Day != nil || trafficPacked.Month != nil || trafficPacked.DownloadOK
	trafficMu.Unlock()
}

func fetchTrafficObject(ctx context.Context, c Control, kind, at string) map[string]any {
	if c.TrafficHistory == nil {
		return nil
	}
	raw, err := c.TrafficHistory(ctx, kind, at)
	if err != nil || len(raw) == 0 {
		return nil
	}
	var out map[string]any
	if json.Unmarshal(raw, &out) != nil {
		return nil
	}
	out["ok"] = true
	return out
}

func currentTraffic() trafficBundle {
	trafficMu.Lock()
	defer trafficMu.Unlock()
	return cloneTraffic(trafficPacked)
}

func cloneTraffic(src trafficBundle) trafficBundle {
	out := src
	out.Minute = cloneMap(src.Minute)
	out.Hour = cloneMap(src.Hour)
	out.Day = cloneMap(src.Day)
	out.Month = cloneMap(src.Month)
	return out
}

func cloneMap(src map[string]any) map[string]any {
	if src == nil {
		return nil
	}
	out := make(map[string]any, len(src))
	for k, v := range src {
		out[k] = v
	}
	return out
}

func trafficFor(kind, at string) map[string]any {
	kind = strings.TrimSpace(kind)
	if kind == "" {
		kind = "hour"
	}
	at = strings.TrimSpace(at)
	pack := currentTraffic()
	out := rangeFromBundle(pack, kind)
	if at != "" {
		if cached := cachedTrafficAt(kind, at); cached != nil {
			out = cached
		}
		c := currentControl()
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if live := fetchTrafficObject(ctx, c, kind, at); live != nil {
			rememberTrafficAt(kind, at, live)
			out = live
		}
	}
	if out == nil {
		out = map[string]any{"ok": false, "points": []any{}, "range": kind}
	} else {
		out["ok"] = true
	}
	out["download"] = pack.Download
	out["download_ok"] = pack.DownloadOK
	return out
}

func rangeFromBundle(pack trafficBundle, kind string) map[string]any {
	switch kind {
	case "minute":
		return pack.Minute
	case "day":
		return pack.Day
	case "month":
		return pack.Month
	default:
		return pack.Hour
	}
}

func cachedTrafficAt(kind, at string) map[string]any {
	trafficMu.Lock()
	defer trafficMu.Unlock()
	return cloneMap(trafficAtCache[kind+"|"+at])
}

func rememberTrafficAt(kind, at string, data map[string]any) {
	trafficMu.Lock()
	defer trafficMu.Unlock()
	if trafficAtCache == nil {
		trafficAtCache = map[string]map[string]any{}
	}
	trafficAtCache[kind+"|"+at] = cloneMap(data)
}
