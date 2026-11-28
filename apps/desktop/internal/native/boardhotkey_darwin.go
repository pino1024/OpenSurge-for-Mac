package native

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Carbon -framework Cocoa
void registerOpenSurgeBoardHotKey(void);
void unregisterOpenSurgeBoardHotKey(void);
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

var boardHotKeyHandler func(int)

//export openSurgeGoBoardPage
func openSurgeGoBoardPage(page C.int) {
	if boardHotKeyHandler != nil {
		boardHotKeyHandler(int(page))
	}
}

func RegisterBoardHotKey(fn func(int)) {
	boardHotKeyHandler = fn
	application.InvokeSync(func() { C.registerOpenSurgeBoardHotKey() })
}

func UnregisterBoardHotKey() {
	application.InvokeSync(func() { C.unregisterOpenSurgeBoardHotKey() })
}
