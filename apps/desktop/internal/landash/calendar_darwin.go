//go:build darwin

package landash

/*
#cgo LDFLAGS: -framework EventKit -framework Foundation
#include <stdlib.h>
char *landashCalendarJSON(double fromUnix, double toUnix);
char *landashEnsureCouponEvent(void);
char *landashEnsureWeekdayAlarm(void);
*/
import "C"

import (
	"encoding/json"
	"unsafe"
)

func ensureCouponEvent() {
	raw := C.landashEnsureCouponEvent()
	if raw != nil {
		C.free(unsafe.Pointer(raw))
	}
}

func ensureWeekdayAlarm() {
	raw := C.landashEnsureWeekdayAlarm()
	if raw != nil {
		C.free(unsafe.Pointer(raw))
	}
}

func EnsureCouponEvent() {
	ensureCouponEvent()
	ensureWeekdayAlarm()
}

func readCalendar(fromUnix, toUnix int64) calendarResult {
	raw := C.landashCalendarJSON(C.double(fromUnix), C.double(toUnix))
	if raw == nil {
		return calendarResult{OK: true, Events: []calendarEvent{}}
	}
	defer C.free(unsafe.Pointer(raw))
	var out calendarResult
	if err := json.Unmarshal([]byte(C.GoString(raw)), &out); err != nil {
		return calendarResult{OK: true, Events: []calendarEvent{}}
	}
	if out.Events == nil {
		out.Events = []calendarEvent{}
	}
	out.OK = true
	return out
}
