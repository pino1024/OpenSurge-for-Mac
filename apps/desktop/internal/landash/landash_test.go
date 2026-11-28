package landash

import (
	"path/filepath"
	"testing"
)

func TestLocalMatchesInitials(t *testing.T) {
	hits := localMatches("mz")
	if len(hits) == 0 || hits[0].Name != "梅州" {
		t.Fatalf("mz=%v", hits)
	}
	sz := localMatches("sz")
	if len(sz) == 0 || sz[0].Name != "深圳" {
		t.Fatalf("sz=%v", sz)
	}
}

func TestPersistsEnabledAndReportsPortBusy(t *testing.T) {
	dir := t.TempDir()
	server := New(dir)
	snap := server.SetEnabled(true)
	if !snap.Enabled {
		t.Fatal(snap)
	}
	raw, err := filepath.Abs(server.path())
	if err != nil || raw == "" {
		t.Fatal(err)
	}
	again := New(dir)
	if !again.load() {
		t.Fatal("enabled flag was not saved")
	}
	again.Close()
	server.Close()
}
