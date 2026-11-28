//go:build darwin

package displays

import (
	"errors"
	"testing"
)

func TestGatherOffscreenNative(t *testing.T) {
	moved, err := darwinHardware{}.GatherOffscreen()
	if err != nil && !errors.Is(err, ErrNeedAccess) {
		t.Fatalf("gather: %v moved=%d", err, moved)
	}
	if moved < 0 {
		t.Fatalf("negative moved %d", moved)
	}
	t.Logf("moved %d windows err=%v", moved, err)
}
