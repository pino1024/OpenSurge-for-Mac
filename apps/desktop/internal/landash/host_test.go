package landash

import "testing"

func TestCurrentHostStartsEmpty(t *testing.T) {
	snap := currentHost()
	if snap.OK {
		t.Fatal(snap)
	}
	if snap.Cores == nil || snap.DownloadHist == nil {
		t.Fatal(snap)
	}
}
