#import "hardware_darwin.h"
#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#include <math.h>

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
