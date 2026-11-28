//go:build darwin

package landash

/*
#cgo LDFLAGS: -framework EventKit -framework Foundation
#include <stdlib.h>
char *landashCalendarJSON(double fromUnix, double toUnix);
char *landashEnsureCouponEvent(void);
char *landashEnsureWeekdayAlarm(void);
char *landashCreateEvent(const char *title, double startUnix, double minutes, int alarm, const char *repeat, const char *series);
char *landashDeleteEvent(const char *ident);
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
	invalidateCalendar()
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

func writeDashEvent(title string, startUnix int64, minutes float64, alarm bool, repeat, series string) map[string]any {
	cTitle := C.CString(title)
	defer C.free(unsafe.Pointer(cTitle))
	cRepeat := C.CString(repeat)
	defer C.free(unsafe.Pointer(cRepeat))
	cSeries := C.CString(series)
	defer C.free(unsafe.Pointer(cSeries))
	flag := C.int(0)
	if alarm {
		flag = 1
	}
	raw := C.landashCreateEvent(cTitle, C.double(startUnix), C.double(minutes), flag, cRepeat, cSeries)
	if raw == nil {
		return map[string]any{"ok": false, "error": "save_failed"}
	}
	defer C.free(unsafe.Pointer(raw))
	var out map[string]any
	if err := json.Unmarshal([]byte(C.GoString(raw)), &out); err != nil {
		return map[string]any{"ok": false, "error": "save_failed"}
	}
	return out
}

func writeDeleteEvent(id string) map[string]any {
	cID := C.CString(id)
	defer C.free(unsafe.Pointer(cID))
	raw := C.landashDeleteEvent(cID)
	if raw == nil {
		return map[string]any{"ok": false, "error": "delete_failed"}
	}
	defer C.free(unsafe.Pointer(raw))
	var out map[string]any
	if err := json.Unmarshal([]byte(C.GoString(raw)), &out); err != nil {
		return map[string]any{"ok": false, "error": "delete_failed"}
	}
	return out
}
