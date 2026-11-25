package native

/*
#cgo LDFLAGS: -framework Carbon -framework Cocoa -framework CoreGraphics
void openSurgeCaptureScreenshot(void);
void registerOpenSurgeScreenshotHotKey(void);
void unregisterOpenSurgeScreenshotHotKey(void);
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

func CaptureScreenshot() {
	application.InvokeSync(func() { C.openSurgeCaptureScreenshot() })
}

func RegisterScreenshotHotKey() {
	application.InvokeSync(func() { C.registerOpenSurgeScreenshotHotKey() })
}

func UnregisterScreenshotHotKey() {
	application.InvokeSync(func() { C.unregisterOpenSurgeScreenshotHotKey() })
}
