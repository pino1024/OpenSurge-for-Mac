package landash

import (
	"context"
	"encoding/json"
	"sync"
)

type Control struct {
	TrafficHistory func(ctx context.Context, kind, at string) (json.RawMessage, error)
	Proxy          func(ctx context.Context) (json.RawMessage, error)
	SetProxy       func(ctx context.Context, enabled bool) (json.RawMessage, error)
	DownloadRate   func(ctx context.Context) int64
}

var (
	controlMu sync.Mutex
	control   Control
)

func SetControl(next Control) {
	controlMu.Lock()
	control = next
	controlMu.Unlock()
}

func currentControl() Control {
	controlMu.Lock()
	defer controlMu.Unlock()
	return control
}
