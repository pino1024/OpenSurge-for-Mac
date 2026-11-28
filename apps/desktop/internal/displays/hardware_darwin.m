#import "hardware_darwin.h"
#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ApplicationServices/ApplicationServices.h>
#include <math.h>
#include <unistd.h>

extern void openSurgeNotifyDisplayWake(void);

static id openSurgeDisplayWakeObserver;
static id openSurgeDisplayScreenWakeObserver;
static id openSurgeDisplayUnlockObserver;

static NSDictionary *openSurgeDisplayModeOptions(void) {
	return @{ (id)kCGDisplayShowDuplicateLowResolutionModes : @YES };
}

static CGDisplayModeRef openSurgeBestMode(CGDirectDisplayID display, const OpenSurgeDisplay *target) {
	NSArray *modes = CFBridgingRelease(CGDisplayCopyAllDisplayModes(display, (__bridge CFDictionaryRef)openSurgeDisplayModeOptions()));
	CGDisplayModeRef best = NULL;
	int bestScore = -1;
	double bestHzDelta = 1e9;
	for (id object in modes) {
		CGDisplayModeRef mode = (__bridge CGDisplayModeRef)object;
		int score = 0;
		if ((int)CGDisplayModeGetWidth(mode) == target->pointW) score += 8;
		if ((int)CGDisplayModeGetHeight(mode) == target->pointH) score += 8;
		if ((int)CGDisplayModeGetPixelWidth(mode) == target->pixelW) score += 16;
		if ((int)CGDisplayModeGetPixelHeight(mode) == target->pixelH) score += 16;
		double hzDelta = fabs(CGDisplayModeGetRefreshRate(mode) - target->refreshHz);
		if (hzDelta < 0.6) score += 6;
		if (score > bestScore || (score == bestScore && hzDelta < bestHzDelta)) {
			bestScore = score;
			bestHzDelta = hzDelta;
			best = mode;
		}
	}
	return best;
}

int openSurgeSnapshotDisplays(OpenSurgeDisplay *out, int capacity) {
	if (!out || capacity <= 0) return 0;
	__block int count = 0;
	dispatch_sync(dispatch_get_main_queue(), ^{
		CGDirectDisplayID ids[16] = {0};
		uint32_t n = 0;
		CGGetActiveDisplayList(16, ids, &n);
		if ((int)n > capacity) n = (uint32_t)capacity;
		for (uint32_t i = 0; i < n; i++) {
			CGRect bounds = CGDisplayBounds(ids[i]);
			CGDisplayModeRef mode = CGDisplayCopyDisplayMode(ids[i]);
			out[i].serial = CGDisplaySerialNumber(ids[i]);
			out[i].originX = (int32_t)lround(bounds.origin.x);
			out[i].originY = (int32_t)lround(bounds.origin.y);
			out[i].pointW = (int)lround(bounds.size.width);
			out[i].pointH = (int)lround(bounds.size.height);
			out[i].pixelW = mode ? (int)CGDisplayModeGetPixelWidth(mode) : (int)CGDisplayPixelsWide(ids[i]);
			out[i].pixelH = mode ? (int)CGDisplayModeGetPixelHeight(mode) : (int)CGDisplayPixelsHigh(ids[i]);
			out[i].refreshHz = mode ? CGDisplayModeGetRefreshRate(mode) : 0;
			out[i].main = CGDisplayIsMain(ids[i]) ? 1 : 0;
			if (mode) CFRelease(mode);
		}
		count = (int)n;
	});
	return count;
}

int openSurgeRestoreDisplays(const OpenSurgeDisplay *displays, int count) {
	if (!displays || count < 1) return -1;
	__block int result = -1;
	dispatch_sync(dispatch_get_main_queue(), ^{
		CGDisplayConfigRef config = NULL;
		if (CGBeginDisplayConfiguration(&config) != kCGErrorSuccess || !config) {
			result = -1;
			return;
		}
		CGDirectDisplayID ids[16] = {0};
		uint32_t n = 0;
		CGGetActiveDisplayList(16, ids, &n);
		int order[16];
		int orderCount = 0;
		for (int i = 0; i < count && orderCount < 16; i++) {
			if (displays[i].main) order[orderCount++] = i;
		}
		for (int i = 0; i < count && orderCount < 16; i++) {
			if (!displays[i].main) order[orderCount++] = i;
		}
		for (int k = 0; k < orderCount; k++) {
			const OpenSurgeDisplay *target = &displays[order[k]];
			CGDirectDisplayID found = 0;
			for (uint32_t j = 0; j < n; j++) {
				if (CGDisplaySerialNumber(ids[j]) == target->serial) {
					found = ids[j];
					break;
				}
			}
			if (!found) continue;
			CGDisplayModeRef mode = openSurgeBestMode(found, target);
			if (mode) CGConfigureDisplayWithDisplayMode(config, found, mode, NULL);
			CGConfigureDisplayOrigin(config, found, target->originX, target->originY);
		}
		if (CGCompleteDisplayConfiguration(config, kCGConfigurePermanently) != kCGErrorSuccess) {
			CGCancelDisplayConfiguration(config);
			result = -1;
			return;
		}
		result = 0;
	});
	return result;
}

static BOOL openSurgeCGRectMostlyOnDisplay(CGRect bounds, CGRect display) {
	CGFloat area = bounds.size.width * bounds.size.height;
	if (area < 1) return YES;
	CGRect hit = CGRectIntersection(bounds, display);
	if (CGRectIsNull(hit) || CGRectIsEmpty(hit)) return NO;
	return (hit.size.width * hit.size.height) / area >= 0.8;
}

static BOOL openSurgeCGRectMostlyOnOneDisplay(CGRect bounds) {
	CGDirectDisplayID ids[16] = {0};
	uint32_t n = 0;
	CGGetActiveDisplayList(16, ids, &n);
	for (uint32_t i = 0; i < n; i++) {
		if (openSurgeCGRectMostlyOnDisplay(bounds, CGDisplayBounds(ids[i]))) return YES;
	}
	return NO;
}

static BOOL openSurgeCGRectMostlyOnMain(CGRect bounds) {
	return openSurgeCGRectMostlyOnDisplay(bounds, CGDisplayBounds(CGMainDisplayID()));
}

static BOOL openSurgeIsDockStrip(CGSize size) {
	return (size.width >= 200 && size.height <= 96) || (size.height >= 200 && size.width <= 96);
}

static BOOL openSurgeIsLauncherOwner(NSString *owner, NSString *bundle) {
	if ([bundle isEqual:@"com.apple.dock"] || [bundle isEqual:@"com.apple.campo"] || [bundle isEqual:@"com.apple.apps.launcher"]) return YES;
	return [owner isEqual:@"Siri"] || [owner isEqual:@"程序坞"] || [owner isEqual:@"Dock"] || [owner isEqual:@"Apps"];
}

static BOOL openSurgeGatherableOwner(NSString *owner, NSString *bundle, NSApplicationActivationPolicy policy) {
	if (owner.length == 0) return NO;
	if ([owner isEqual:@"Window Server"] || [owner isEqual:@"WindowManager"] || [owner isEqual:@"loginwindow"] ||
		[owner isEqual:@"MenuBarAgent"] || [owner isEqual:@"控制中心"] || [owner isEqual:@"通知中心"] ||
		[owner isEqual:@"墙纸"] || [owner isEqual:@"CoreLocationAgent"]) return NO;
	if (openSurgeIsLauncherOwner(owner, bundle)) return YES;
	if ([bundle hasPrefix:@"com.apple."] && policy != NSApplicationActivationPolicyRegular) return NO;
	return policy == NSApplicationActivationPolicyRegular;
}

static CGPoint openSurgeAXCenterForSize(CGSize size) {
	NSScreen *home = NSScreen.mainScreen ?: NSScreen.screens.firstObject;
	NSScreen *primary = NSScreen.screens.firstObject;
	NSRect visible = home.visibleFrame;
	NSRect dest = NSMakeRect(NSMidX(visible) - size.width / 2, NSMidY(visible) - size.height / 2, size.width, size.height);
	if (NSWidth(dest) > NSWidth(visible)) dest.origin.x = NSMinX(visible);
	else dest.origin.x = MAX(NSMinX(visible), MIN(NSMinX(dest), NSMaxX(visible) - NSWidth(dest)));
	if (NSHeight(dest) > NSHeight(visible)) dest.origin.y = NSMinY(visible);
	else dest.origin.y = MAX(NSMinY(visible), MIN(NSMinY(dest), NSMaxY(visible) - NSHeight(dest)));
	return CGPointMake(NSMinX(dest), NSMaxY(primary.frame) - NSMaxY(dest));
}

static BOOL openSurgeMoveAXWindow(AXUIElementRef win, int *count) {
	CFTypeRef minimizedRef = NULL;
	if (AXUIElementCopyAttributeValue(win, kAXMinimizedAttribute, &minimizedRef) == kAXErrorSuccess && minimizedRef) {
		BOOL minimized = CFBooleanGetValue((CFBooleanRef)minimizedRef);
		CFRelease(minimizedRef);
		if (minimized) return NO;
	}
	CGPoint axPos = {0};
	CGSize axSize = {0};
	CFTypeRef posRef = NULL;
	CFTypeRef sizeRef = NULL;
	if (AXUIElementCopyAttributeValue(win, kAXPositionAttribute, &posRef) != kAXErrorSuccess || posRef == NULL) return NO;
	if (AXUIElementCopyAttributeValue(win, kAXSizeAttribute, &sizeRef) != kAXErrorSuccess || sizeRef == NULL) {
		CFRelease(posRef);
		return NO;
	}
	AXValueGetValue(posRef, kAXValueCGPointType, &axPos);
	AXValueGetValue(sizeRef, kAXValueCGSizeType, &axSize);
	CFRelease(posRef);
	CFRelease(sizeRef);
	if (axSize.width < 160 || axSize.height < 160 || openSurgeIsDockStrip(axSize)) return NO;
	CGRect quartz = CGRectMake(axPos.x, axPos.y, axSize.width, axSize.height);
	if (openSurgeCGRectMostlyOnOneDisplay(quartz)) return NO;
	CGPoint next = openSurgeAXCenterForSize(axSize);
	AXValueRef value = AXValueCreate(kAXValueCGPointType, &next);
	if (!value) return NO;
	BOOL ok = AXUIElementSetAttributeValue(win, kAXPositionAttribute, value) == kAXErrorSuccess;
	CFRelease(value);
	if (ok && count) (*count)++;
	return ok;
}

static void openSurgePostKey(CGKeyCode code) {
	CGEventRef down = CGEventCreateKeyboardEvent(NULL, code, true);
	CGEventRef up = CGEventCreateKeyboardEvent(NULL, code, false);
	if (down) {
		CGEventPost(kCGHIDEventTap, down);
		CFRelease(down);
	}
	if (up) {
		CGEventPost(kCGHIDEventTap, up);
		CFRelease(up);
	}
}

static void openSurgeClickPoint(CGPoint point) {
	CGEventSourceRef src = CGEventSourceCreate(kCGEventSourceStateHIDSystemState);
	CGWarpMouseCursorPosition(point);
	CGEventRef down = CGEventCreateMouseEvent(src, kCGEventLeftMouseDown, point, kCGMouseButtonLeft);
	CGEventRef up = CGEventCreateMouseEvent(src, kCGEventLeftMouseUp, point, kCGMouseButtonLeft);
	if (down) {
		CGEventPost(kCGHIDEventTap, down);
		CFRelease(down);
	}
	if (up) {
		CGEventPost(kCGHIDEventTap, up);
		CFRelease(up);
	}
	if (src) CFRelease(src);
}

static BOOL openSurgeClickDockLauncher(void) {
	for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications) {
		if (![app.bundleIdentifier isEqual:@"com.apple.dock"]) continue;
		AXUIElementRef axApp = AXUIElementCreateApplication(app.processIdentifier);
		CFTypeRef listsRef = NULL;
		if (AXUIElementCopyAttributeValue(axApp, kAXChildrenAttribute, &listsRef) != kAXErrorSuccess || listsRef == NULL) {
			CFRelease(axApp);
			continue;
		}
		BOOL clicked = NO;
		for (id listObj in CFBridgingRelease(listsRef)) {
			AXUIElementRef list = (__bridge AXUIElementRef)listObj;
			CFTypeRef itemsRef = NULL;
			if (AXUIElementCopyAttributeValue(list, kAXChildrenAttribute, &itemsRef) != kAXErrorSuccess || itemsRef == NULL) continue;
			for (id itemObj in CFBridgingRelease(itemsRef)) {
				AXUIElementRef item = (__bridge AXUIElementRef)itemObj;
				CFTypeRef titleRef = NULL;
				if (AXUIElementCopyAttributeValue(item, kAXTitleAttribute, &titleRef) != kAXErrorSuccess || titleRef == NULL) continue;
				NSString *title = CFBridgingRelease(titleRef);
				if (![title isEqual:@"App"] && ![title isEqual:@"Apps"] && ![title isEqual:@"Launchpad"] &&
					![title isEqual:@"启动台"] && ![title isEqual:@"应用程序"]) continue;
				CGPoint pos = {0};
				CGSize size = {0};
				CFTypeRef posRef = NULL;
				CFTypeRef sizeRef = NULL;
				if (AXUIElementCopyAttributeValue(item, kAXPositionAttribute, &posRef) == kAXErrorSuccess && posRef) {
					AXValueGetValue(posRef, kAXValueCGPointType, &pos);
					CFRelease(posRef);
				}
				if (AXUIElementCopyAttributeValue(item, kAXSizeAttribute, &sizeRef) == kAXErrorSuccess && sizeRef) {
					AXValueGetValue(sizeRef, kAXValueCGSizeType, &size);
					CFRelease(sizeRef);
				}
				openSurgeClickPoint(CGPointMake(pos.x + size.width / 2, pos.y + size.height / 2));
				clicked = YES;
				break;
			}
			if (clicked) break;
		}
		CFRelease(axApp);
		if (clicked) return YES;
	}
	return NO;
}

static BOOL openSurgeLauncherNeedsHome(void) {
	BOOL needs = NO;
	CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
	for (NSDictionary *info in CFBridgingRelease(list)) {
		if ([info[(id)kCGWindowAlpha] floatValue] < 0.2) continue;
		CGRect bounds = CGRectZero;
		CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)info[(id)kCGWindowBounds], &bounds);
		if (bounds.size.width < 400 || bounds.size.height < 400 || openSurgeIsDockStrip(bounds.size)) continue;
		if (openSurgeCGRectMostlyOnMain(bounds)) continue;
		pid_t pid = [info[(id)kCGWindowOwnerPID] intValue];
		NSRunningApplication *app = pid > 0 ? [NSRunningApplication runningApplicationWithProcessIdentifier:pid] : nil;
		if (!openSurgeIsLauncherOwner(info[(id)kCGWindowOwnerName], app.bundleIdentifier)) continue;
		needs = YES;
		break;
	}
	return needs;
}

static BOOL openSurgeRelocateAppsLauncher(void) {
	openSurgePostKey((CGKeyCode)53);
	usleep(250000);
	CGRect main = CGDisplayBounds(CGMainDisplayID());
	CGWarpMouseCursorPosition(CGPointMake(CGRectGetMidX(main), CGRectGetMidY(main)));
	CGAssociateMouseAndMouseCursorPosition(true);
	usleep(150000);
	return openSurgeClickDockLauncher();
}

int openSurgeGatherOffscreenWindows(int *moved) {
	if (moved) *moved = 0;
	if (NSApp == nil) return 1;
	__block int result = -1;
	__block int count = 0;
	dispatch_sync(dispatch_get_main_queue(), ^{
		if (!AXIsProcessTrusted()) {
			NSDictionary *options = @{ (__bridge id)kAXTrustedCheckOptionPrompt : @YES };
			AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)options);
			if (!AXIsProcessTrusted()) {
				result = 1;
				return;
			}
		}
		if (NSScreen.screens.count == 0) {
			result = -1;
			return;
		}
		BOOL relocateLauncher = openSurgeLauncherNeedsHome();
		NSMutableSet<NSNumber *> *pids = [NSMutableSet set];
		CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionAll | kCGWindowListExcludeDesktopElements, kCGNullWindowID);
		for (NSDictionary *info in CFBridgingRelease(list)) {
			int layer = [info[(id)kCGWindowLayer] intValue];
			if (layer < 0 || layer > 25) continue;
			if ([info[(id)kCGWindowAlpha] floatValue] < 0.2) continue;
			pid_t pid = [info[(id)kCGWindowOwnerPID] intValue];
			if (pid <= 0) continue;
			CGRect bounds = CGRectZero;
			CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)info[(id)kCGWindowBounds], &bounds);
			if (bounds.size.width < 160 || bounds.size.height < 160 || openSurgeIsDockStrip(bounds.size)) continue;
			if (openSurgeCGRectMostlyOnOneDisplay(bounds)) continue;
			NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
			if (openSurgeIsLauncherOwner(info[(id)kCGWindowOwnerName], app.bundleIdentifier)) continue;
			if (!openSurgeGatherableOwner(info[(id)kCGWindowOwnerName], app.bundleIdentifier, app.activationPolicy)) continue;
			[pids addObject:@(pid)];
		}
		for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications) {
			if (app.processIdentifier <= 0) continue;
			if (openSurgeIsLauncherOwner(app.localizedName, app.bundleIdentifier)) continue;
			if (!openSurgeGatherableOwner(app.localizedName, app.bundleIdentifier, app.activationPolicy)) continue;
			if (app.activationPolicy != NSApplicationActivationPolicyRegular && ![pids containsObject:@(app.processIdentifier)]) continue;
			AXUIElementRef axApp = AXUIElementCreateApplication(app.processIdentifier);
			CFTypeRef windowsRef = NULL;
			if (AXUIElementCopyAttributeValue(axApp, kAXWindowsAttribute, &windowsRef) != kAXErrorSuccess || windowsRef == NULL) {
				CFRelease(axApp);
				continue;
			}
			for (id object in CFBridgingRelease(windowsRef)) {
				openSurgeMoveAXWindow((__bridge AXUIElementRef)object, &count);
			}
			CFRelease(axApp);
		}
		if (relocateLauncher && openSurgeRelocateAppsLauncher()) count++;
		result = 0;
	});
	if (moved) *moved = count;
	return result;
}

void openSurgeWatchDisplayWake(void) {
	dispatch_async(dispatch_get_main_queue(), ^{
		if (openSurgeDisplayWakeObserver) return;
		NSNotificationCenter *center = NSWorkspace.sharedWorkspace.notificationCenter;
		openSurgeDisplayWakeObserver = [center addObserverForName:NSWorkspaceDidWakeNotification object:nil queue:nil usingBlock:^(__unused NSNotification *note) {
			openSurgeNotifyDisplayWake();
		}];
		openSurgeDisplayScreenWakeObserver = [center addObserverForName:NSWorkspaceScreensDidWakeNotification object:nil queue:nil usingBlock:^(__unused NSNotification *note) {
			openSurgeNotifyDisplayWake();
		}];
		openSurgeDisplayUnlockObserver = [[NSDistributedNotificationCenter defaultCenter] addObserverForName:@"com.apple.screenIsUnlocked" object:nil queue:nil usingBlock:^(__unused NSNotification *note) {
			openSurgeNotifyDisplayWake();
		}];
	});
}
