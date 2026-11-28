// Package displays remembers this Mac's multi-display layout and restores it
// after sleep. It never touches the gateway or Control Service.
package displays

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

var (
	ErrNeedTwo    = errors.New("need two displays")
	ErrNotSaved   = errors.New("layout not saved")
	ErrChanged    = errors.New("displays changed")
	ErrNeedAccess = errors.New("need accessibility")
)

const (
	NeededNone     = "none"
	NeededSnapshot = "snapshot"
	NeededRestore  = "restore"
	NeededDisplays = "displays"
)

type Target struct {
	Serial      uint32  `json:"serial"`
	Name        string  `json:"name"`
	Main        bool    `json:"main"`
	OriginX     int32   `json:"originX"`
	OriginY     int32   `json:"originY"`
	PointWidth  int     `json:"pointWidth"`
	PointHeight int     `json:"pointHeight"`
	PixelWidth  int     `json:"pixelWidth"`
	PixelHeight int     `json:"pixelHeight"`
	RefreshHz   float64 `json:"refreshHz"`
}

type Layout struct {
	Displays []Target `json:"displays"`
}

type fileState struct {
	Enabled  bool     `json:"enabled"`
	Displays []Target `json:"displays"`
}

type Status struct {
	Enabled      bool   `json:"enabled"`
	Configured   bool   `json:"configured"`
	Matched      bool   `json:"matched"`
	DisplayCount int    `json:"display_count"`
	Needed       string `json:"needed"`
	Summary      string `json:"summary"`
	SavedSummary string `json:"saved_summary,omitempty"`
	Error        string `json:"error,omitempty"`
	Moved        int    `json:"moved,omitempty"`
}

type Hardware interface {
	Snapshot() ([]Target, error)
	Restore([]Target) error
	WatchWake(func())
	GatherOffscreen() (int, error)
}

type Manager struct {
	dir      string
	hw       Hardware
	mu       sync.Mutex
	file     fileState
	lifetime context.Context
	stop     context.CancelFunc
	loadOnce sync.Once
	wakeMu   sync.Mutex
	pending  *time.Timer
}

func New(directory string) *Manager {
	return NewWithHardware(directory, platformHardware())
}

func NewWithHardware(directory string, hw Hardware) *Manager {
	return &Manager{dir: directory, hw: hw}
}

func Match(a, b Target) bool {
	return a.Serial == b.Serial &&
		a.Main == b.Main &&
		a.OriginX == b.OriginX &&
		a.OriginY == b.OriginY &&
		a.PointWidth == b.PointWidth &&
		a.PointHeight == b.PointHeight &&
		a.PixelWidth == b.PixelWidth &&
		a.PixelHeight == b.PixelHeight &&
		math.Abs(a.RefreshHz-b.RefreshHz) < 1
}

func serialsEqual(saved, current []Target) bool {
	if len(saved) != len(current) {
		return false
	}
	want := map[uint32]struct{}{}
	for _, item := range saved {
		want[item.Serial] = struct{}{}
	}
	for _, item := range current {
		if _, ok := want[item.Serial]; !ok {
			return false
		}
		delete(want, item.Serial)
	}
	return len(want) == 0
}

func layoutsMatch(saved, current []Target) bool {
	if !serialsEqual(saved, current) {
		return false
	}
	bySerial := map[uint32]Target{}
	for _, item := range current {
		bySerial[item.Serial] = item
	}
	for _, item := range saved {
		if !Match(item, bySerial[item.Serial]) {
			return false
		}
	}
	return true
}

func Decide(saved, current []Target) string {
	if len(current) < 2 {
		return NeededDisplays
	}
	if len(saved) < 2 || !serialsEqual(saved, current) {
		return NeededSnapshot
	}
	if !layoutsMatch(saved, current) {
		return NeededRestore
	}
	return NeededNone
}

func Summary(targets []Target) string {
	parts := make([]string, 0, len(targets))
	for _, item := range targets {
		name := item.Name
		if name == "" {
			name = displayName(item.Serial)
		}
		parts = append(parts, fmt.Sprintf("%s %dHz", name, int(math.Round(item.RefreshHz))))
	}
	return strings.Join(parts, " · ")
}

func displayName(serial uint32) string {
	switch serial {
	case 810825025:
		return "Odyssey G5"
	case 811090257:
		return "Odyssey G81SF"
	default:
		return fmt.Sprintf("显示器 %d", serial)
	}
}

func annotate(targets []Target) []Target {
	out := append([]Target(nil), targets...)
	for i := range out {
		if out[i].Name == "" {
			out[i].Name = displayName(out[i].Serial)
		}
	}
	return out
}

func (m *Manager) path() string {
	return filepath.Join(m.dir, "display-restore.json")
}

func (m *Manager) ready() {
	m.loadOnce.Do(func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		m.load()
	})
}

func (m *Manager) load() {
	data, err := os.ReadFile(m.path())
	if err == nil {
		var next fileState
		if json.Unmarshal(data, &next) == nil {
			m.file = next
			return
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	if filepath.Clean(m.dir) != filepath.Join(home, "Library", "Application Support", "OpenSurge") {
		return
	}
	legacy := filepath.Join(home, "Library", "Application Support", "restore-displays", "layout.json")
	data, err = os.ReadFile(legacy)
	if err != nil {
		return
	}
	var layout Layout
	if json.Unmarshal(data, &layout) != nil || len(layout.Displays) < 2 {
		return
	}
	m.file = fileState{Enabled: true, Displays: annotate(layout.Displays)}
	_ = m.saveLocked()
}

func (m *Manager) saveLocked() error {
	if err := os.MkdirAll(m.dir, 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(m.file, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(m.path(), append(data, '\n'), 0o600)
}

func (m *Manager) Start(ctx context.Context) {
	m.mu.Lock()
	m.lifetime = ctx
	m.mu.Unlock()
	m.ready()
	m.mu.Lock()
	enabled := m.file.Enabled && len(m.file.Displays) >= 2
	m.mu.Unlock()
	unloadLegacyAgent()
	if enabled {
		m.watch()
	}
}

func (m *Manager) watch() {
	m.mu.Lock()
	if m.stop != nil {
		m.mu.Unlock()
		return
	}
	ctx := m.lifetime
	if ctx == nil {
		ctx = context.Background()
	}
	watchCtx, cancel := context.WithCancel(ctx)
	m.stop = cancel
	m.mu.Unlock()
	m.hw.WatchWake(func() {
		m.wakeMu.Lock()
		if m.pending != nil {
			m.pending.Stop()
		}
		m.pending = time.AfterFunc(2500*time.Millisecond, func() {
			m.restoreWithRetry(watchCtx)
		})
		m.wakeMu.Unlock()
	})
}

func (m *Manager) restoreWithRetry(ctx context.Context) {
	for attempt := 0; attempt < 12; attempt++ {
		if ctx.Err() != nil {
			return
		}
		m.mu.Lock()
		saved := mainFirst(m.file.Displays)
		m.mu.Unlock()
		current, err := m.hw.Snapshot()
		if err == nil && Decide(saved, current) == NeededNone {
			return
		}
		if err == nil && len(current) >= 2 && len(saved) >= 2 && serialsEqual(saved, current) {
			if m.hw.Restore(saved) == nil {
				return
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(1500 * time.Millisecond):
		}
	}
}

func (m *Manager) Status() Status {
	m.ready()
	current, err := m.hw.Snapshot()
	m.mu.Lock()
	defer m.mu.Unlock()
	saved := m.file.Displays
	status := Status{
		Enabled:      m.file.Enabled,
		Configured:   len(saved) >= 2,
		DisplayCount: len(current),
		Needed:       Decide(saved, current),
		Summary:      Summary(current),
		SavedSummary: Summary(saved),
	}
	if err != nil {
		status.Error = err.Error()
	}
	status.Matched = status.Needed == NeededNone
	if status.Needed == NeededDisplays {
		status.Error = "需要两台显示器才能记住布局"
	}
	if status.Summary == "" && len(saved) >= 2 {
		status.Summary = Summary(saved)
	}
	return status
}

func mainFirst(targets []Target) []Target {
	out := append([]Target(nil), targets...)
	sort.SliceStable(out, func(i, j int) bool { return out[i].Main && !out[j].Main })
	return out
}

func (m *Manager) Save(_ context.Context) (Status, error) {
	m.ready()
	current, err := m.hw.Snapshot()
	if err != nil {
		return Status{Error: err.Error()}, err
	}
	if len(current) < 2 {
		return m.Status(), ErrNeedTwo
	}
	m.mu.Lock()
	m.file.Enabled = true
	m.file.Displays = annotate(current)
	err = m.saveLocked()
	m.mu.Unlock()
	if err != nil {
		return m.Status(), err
	}
	m.watch()
	unloadLegacyAgent()
	return m.Status(), nil
}

func (m *Manager) Restore(_ context.Context) (Status, error) {
	m.ready()
	current, err := m.hw.Snapshot()
	if err != nil {
		return Status{Error: err.Error()}, err
	}
	m.mu.Lock()
	saved := mainFirst(m.file.Displays)
	m.mu.Unlock()
	if len(saved) < 2 {
		return m.Status(), ErrNotSaved
	}
	if len(current) < 2 {
		return m.Status(), ErrNeedTwo
	}
	if !serialsEqual(saved, current) {
		return m.Status(), ErrChanged
	}
	if Decide(saved, current) != NeededNone {
		if err := m.hw.Restore(saved); err != nil {
			status := m.Status()
			status.Error = err.Error()
			return status, err
		}
	}
	m.mu.Lock()
	m.file.Enabled = true
	_ = m.saveLocked()
	m.mu.Unlock()
	m.watch()
	unloadLegacyAgent()
	return m.Status(), nil
}

func (m *Manager) Ensure(ctx context.Context) (Status, error) {
	m.ready()
	current, err := m.hw.Snapshot()
	if err != nil {
		return Status{Error: err.Error(), Needed: NeededDisplays}, err
	}
	m.mu.Lock()
	needed := Decide(m.file.Displays, current)
	m.mu.Unlock()
	switch needed {
	case NeededDisplays:
		return m.Status(), ErrNeedTwo
	case NeededSnapshot:
		return m.Save(ctx)
	case NeededRestore:
		return m.Restore(ctx)
	default:
		m.mu.Lock()
		m.file.Enabled = true
		_ = m.saveLocked()
		m.mu.Unlock()
		m.watch()
		unloadLegacyAgent()
		return m.Status(), nil
	}
}

func (m *Manager) Gather() (Status, error) {
	m.ready()
	moved, err := m.hw.GatherOffscreen()
	status := m.Status()
	status.Moved = moved
	return status, err
}

func unloadLegacyAgent() {
	uid := os.Getuid()
	if uid <= 0 {
		return
	}
	_ = exec.Command("launchctl", "bootout", fmt.Sprintf("gui/%d/com.pino.restore-displays", uid)).Run()
}
