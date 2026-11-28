//go:build darwin

package displays

/*
#cgo CFLAGS: -x objective-c -fobjc-arc -I${SRCDIR}
#cgo LDFLAGS: -framework Cocoa -framework CoreGraphics -framework ApplicationServices
#include "hardware_darwin.h"
*/
import "C"

import (
	"errors"
	"sync/atomic"
)

var wakeHandler atomic.Value

type darwinHardware struct{}

func platformHardware() Hardware { return darwinHardware{} }

func (darwinHardware) Snapshot() ([]Target, error) {
	var raw [16]C.OpenSurgeDisplay
	n := int(C.openSurgeSnapshotDisplays(&raw[0], 16))
	out := make([]Target, 0, n)
	for i := 0; i < n; i++ {
		item := raw[i]
		out = append(out, Target{
			Serial:      uint32(item.serial),
			Name:        displayName(uint32(item.serial)),
			Main:        item.main != 0,
			OriginX:     int32(item.originX),
			OriginY:     int32(item.originY),
			PointWidth:  int(item.pointW),
			PointHeight: int(item.pointH),
			PixelWidth:  int(item.pixelW),
			PixelHeight: int(item.pixelH),
			RefreshHz:   float64(item.refreshHz),
		})
	}
	return out, nil
}

func (darwinHardware) Restore(targets []Target) error {
	if len(targets) == 0 {
		return errors.New("没有可恢复的显示器布局")
	}
	raw := make([]C.OpenSurgeDisplay, len(targets))
	for i, item := range targets {
		main := C.int(0)
		if item.Main {
			main = 1
		}
		raw[i] = C.OpenSurgeDisplay{
			serial:    C.uint32_t(item.Serial),
			originX:   C.int32_t(item.OriginX),
			originY:   C.int32_t(item.OriginY),
			pointW:    C.int(item.PointWidth),
			pointH:    C.int(item.PointHeight),
			pixelW:    C.int(item.PixelWidth),
			pixelH:    C.int(item.PixelHeight),
			refreshHz: C.double(item.RefreshHz),
			main:      main,
		}
	}
	if C.openSurgeRestoreDisplays(&raw[0], C.int(len(raw))) != 0 {
		return errors.New("无法应用显示器布局")
	}
	return nil
}

func (darwinHardware) WatchWake(fn func()) {
	wakeHandler.Store(fn)
	C.openSurgeWatchDisplayWake()
}

func (darwinHardware) GatherOffscreen() (int, error) {
	var moved C.int
	switch C.openSurgeGatherOffscreenWindows(&moved) {
	case 0:
		return int(moved), nil
	case 1:
		return 0, ErrNeedAccess
	default:
		return 0, errors.New("无法移动屏外窗口")
	}
}

func darwinWake() {
	if fn, ok := wakeHandler.Load().(func()); ok && fn != nil {
		fn()
	}
}

//export openSurgeNotifyDisplayWake
func openSurgeNotifyDisplayWake() {
	darwinWake()
}
