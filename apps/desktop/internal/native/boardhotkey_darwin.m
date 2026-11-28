#import <Carbon/Carbon.h>
#import <Cocoa/Cocoa.h>

extern void openSurgeGoBoardPage(int page);

static EventHotKeyRef openSurgeBoardHotKeys[4];
static EventHandlerRef openSurgeBoardHandlerRef;
static id openSurgeBoardLocalMonitor;
static id openSurgeBoardGlobalMonitor;

static BOOL openSurgeBoardSmokeActions(void) {
	return [NSProcessInfo.processInfo.arguments containsObject:@"--smoke-actions"];
}

static BOOL openSurgeIsBoardKey(NSEvent *event, int *page) {
	if (event.type != NSEventTypeKeyDown) return NO;
	NSEventModifierFlags mods = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
	BOOL chord = (mods & NSEventModifierFlagCommand) && (mods & NSEventModifierFlagShift);
	if (!chord || (mods & (NSEventModifierFlagOption | NSEventModifierFlagControl))) return NO;
	switch (event.keyCode) {
	case kVK_LeftArrow:
	case kVK_UpArrow:
		*page = 0;
		return YES;
	case kVK_RightArrow:
	case kVK_DownArrow:
		*page = 1;
		return YES;
	default:
		return NO;
	}
}

static OSStatus openSurgeBoardHotKeyPressed(EventHandlerCallRef next, EventRef event, void *user) {
	(void)next;
	(void)user;
	EventHotKeyID ident;
	if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(ident), NULL, &ident) != noErr) {
		return eventNotHandledErr;
	}
	if (ident.signature != 'OSbd') return eventNotHandledErr;
	openSurgeGoBoardPage(ident.id == 1 || ident.id == 3 ? 0 : 1);
	return noErr;
}

void registerOpenSurgeBoardHotKey(void) {
	if (openSurgeBoardSmokeActions()) return;
	EventTargetRef target = GetEventDispatcherTarget();
	if (!target) target = GetApplicationEventTarget();
	if (!openSurgeBoardHandlerRef) {
		EventTypeSpec spec = {.eventClass = kEventClassKeyboard, .eventKind = kEventHotKeyPressed};
		InstallEventHandler(target, NewEventHandlerUPP(openSurgeBoardHotKeyPressed), 1, &spec, NULL, &openSurgeBoardHandlerRef);
	}
	const UInt32 keys[4] = {kVK_LeftArrow, kVK_RightArrow, kVK_UpArrow, kVK_DownArrow};
	for (int i = 0; i < 4; i++) {
		if (openSurgeBoardHotKeys[i]) continue;
		EventHotKeyID ident = {.signature = 'OSbd', .id = (UInt32)(i + 1)};
		RegisterEventHotKey(keys[i], cmdKey | shiftKey, ident, target, 0, &openSurgeBoardHotKeys[i]);
	}
	if (!openSurgeBoardLocalMonitor) {
		openSurgeBoardLocalMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
			int page = 0;
			if (!openSurgeIsBoardKey(event, &page)) return event;
			openSurgeGoBoardPage(page);
			return nil;
		}];
	}
	if (!openSurgeBoardGlobalMonitor) {
		openSurgeBoardGlobalMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^(NSEvent *event) {
			int page = 0;
			if (openSurgeIsBoardKey(event, &page)) openSurgeGoBoardPage(page);
		}];
	}
}

void unregisterOpenSurgeBoardHotKey(void) {
	for (int i = 0; i < 4; i++) {
		if (!openSurgeBoardHotKeys[i]) continue;
		UnregisterEventHotKey(openSurgeBoardHotKeys[i]);
		openSurgeBoardHotKeys[i] = NULL;
	}
	if (openSurgeBoardHandlerRef) {
		RemoveEventHandler(openSurgeBoardHandlerRef);
		openSurgeBoardHandlerRef = NULL;
	}
	if (openSurgeBoardLocalMonitor) {
		[NSEvent removeMonitor:openSurgeBoardLocalMonitor];
		openSurgeBoardLocalMonitor = nil;
	}
	if (openSurgeBoardGlobalMonitor) {
		[NSEvent removeMonitor:openSurgeBoardGlobalMonitor];
		openSurgeBoardGlobalMonitor = nil;
	}
}
