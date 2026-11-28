package displays

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func sample(main bool, serial uint32, x int32, hz float64) Target {
	w, h := 1280, 720
	if !main {
		w, h = 1920, 1080
	}
	return Target{
		Serial: serial, Main: main, OriginX: x, OriginY: 0,
		PointWidth: w, PointHeight: h, PixelWidth: w * 2, PixelHeight: h * 2, RefreshHz: hz,
	}
}

type fakeHardware struct {
	mu       sync.Mutex
	current  []Target
	restored []Target
	wakes    int
}

func (f *fakeHardware) Snapshot() ([]Target, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]Target(nil), f.current...), nil
}
func (f *fakeHardware) Restore(targets []Target) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.restored = append([]Target(nil), targets...)
	f.current = append([]Target(nil), targets...)
	return nil
}
func (f *fakeHardware) WatchWake(func())              { f.wakes++ }
func (f *fakeHardware) GatherOffscreen() (int, error) { return 2, nil }

func TestDecideSnapshotRestoreAndMatch(t *testing.T) {
	g5 := sample(true, 810825025, 0, 180)
	g8 := sample(false, 811090257, 1280, 120)
	if got := Decide(nil, []Target{g5}); got != NeededDisplays {
		t.Fatalf("one display: %s", got)
	}
	if got := Decide(nil, []Target{g5, g8}); got != NeededSnapshot {
		t.Fatalf("no save: %s", got)
	}
	saved := []Target{g5, g8}
	if got := Decide(saved, []Target{g5, g8}); got != NeededNone {
		t.Fatalf("match: %s", got)
	}
	moved := g8
	moved.OriginX = -335
	if got := Decide(saved, []Target{g5, moved}); got != NeededRestore {
		t.Fatalf("moved: %s", got)
	}
	other := g8
	other.Serial = 1
	if got := Decide(saved, []Target{g5, other}); got != NeededSnapshot {
		t.Fatalf("new serial: %s", got)
	}
}

func TestEnsureSnapshotsThenRestores(t *testing.T) {
	dir := t.TempDir()
	g5 := sample(true, 810825025, 0, 180)
	g8 := sample(false, 811090257, 1280, 120)
	hw := &fakeHardware{current: []Target{g5, g8}}
	m := NewWithHardware(dir, hw)
	status, err := m.Save(context.Background())
	if err != nil || status.Needed != NeededNone || !status.Configured || hw.wakes != 1 {
		t.Fatalf("save: %+v %v wakes=%d", status, err, hw.wakes)
	}
	if _, err := os.Stat(filepath.Join(dir, "display-restore.json")); err != nil {
		t.Fatal(err)
	}
	moved := g8
	moved.OriginX = -10
	moved.RefreshHz = 60
	hw.current = []Target{g5, moved}
	status, err = m.Restore(context.Background())
	if err != nil || status.Needed != NeededNone || len(hw.restored) != 2 || hw.restored[1].OriginX != 1280 {
		t.Fatalf("restore: %+v %v restored=%+v", status, err, hw.restored)
	}
}

func TestEnsureRequiresTwoDisplays(t *testing.T) {
	hw := &fakeHardware{current: []Target{sample(true, 810825025, 0, 180)}}
	_, err := NewWithHardware(t.TempDir(), hw).Save(context.Background())
	if !errors.Is(err, ErrNeedTwo) {
		t.Fatalf("expected two-display error, got %v", err)
	}
}

func TestGatherMovesOffscreenWindows(t *testing.T) {
	g5 := sample(true, 810825025, 0, 180)
	g8 := sample(false, 811090257, 1280, 120)
	status, err := NewWithHardware(t.TempDir(), &fakeHardware{current: []Target{g5, g8}}).Gather()
	if err != nil || status.Moved != 2 {
		t.Fatalf("gather: %+v %v", status, err)
	}
}

func TestRestoreRequiresSavedLayout(t *testing.T) {
	g5 := sample(true, 810825025, 0, 180)
	g8 := sample(false, 811090257, 1280, 120)
	hw := &fakeHardware{current: []Target{g5, g8}}
	_, err := NewWithHardware(t.TempDir(), hw).Restore(context.Background())
	if !errors.Is(err, ErrNotSaved) {
		t.Fatalf("expected not-saved error, got %v", err)
	}
}
