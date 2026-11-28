//go:build darwin

package landash

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Foundation -framework ApplicationServices
#include <stdbool.h>
void landashWatchScreenLock(void);
bool landashScreenLocked(void);
*/
import "C"

func startScreenLockWatch() {
	C.landashWatchScreenLock()
}

func screenLocked() bool {
	return bool(C.landashScreenLocked())
}
