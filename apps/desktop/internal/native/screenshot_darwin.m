#import <Carbon/Carbon.h>
#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>

static EventHotKeyRef openSurgeScreenshotHotKeyRef;
static EventHotKeyRef openSurgeShotEscapeHotKeyRef;
static EventHandlerRef openSurgeScreenshotHandlerRef;
static EventTargetRef openSurgeScreenshotHotKeyTarget;
static id openSurgeScreenshotLocalMonitor;
static id openSurgeScreenshotGlobalMonitor;
static NSTimeInterval openSurgeScreenshotAt;
static NSMutableArray<NSWindow *> *openSurgeShotWindows;
static id openSurgeShotLocalKeyMonitor;
static id openSurgeShotGlobalKeyMonitor;
static BOOL openSurgeShotActive;

static BOOL openSurgeSmokeActions(void) {
    return [NSProcessInfo.processInfo.arguments containsObject:@"--smoke-actions"];
}

static void openSurgeScreenshotLog(NSString *message) {
    NSLog(@"OpenSurge screenshot: %@", message);
    NSString *line = [NSString stringWithFormat:@"%@ %@\n", NSDate.date, message];
    NSString *path = @"/tmp/opensurge-screenshot.log";
    if (![[NSFileManager defaultManager] fileExistsAtPath:path]) {
        [@"" writeToFile:path atomically:NO encoding:NSUTF8StringEncoding error:nil];
    }
    NSFileHandle *file = [NSFileHandle fileHandleForWritingAtPath:path];
    [file seekToEndOfFile];
    [file writeData:[line dataUsingEncoding:NSUTF8StringEncoding]];
    [file closeFile];
}

static BOOL openSurgeIsScreenshotKey(NSEvent *event) {
    if (event.type != NSEventTypeKeyDown) return NO;
    NSEventModifierFlags mods = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
    BOOL chord = (mods & NSEventModifierFlagCommand) && (mods & NSEventModifierFlagShift);
    if (!chord || (mods & (NSEventModifierFlagOption | NSEventModifierFlagControl))) return NO;
    return event.keyCode == kVK_ANSI_A;
}

static CGFloat openSurgePrimaryHeight(void) {
    for (NSScreen *screen in NSScreen.screens) {
        if (NSEqualPoints(screen.frame.origin, NSZeroPoint)) return NSHeight(screen.frame);
    }
    return NSHeight((NSScreen.screens.firstObject ?: NSScreen.mainScreen).frame);
}

static CGRect openSurgeCGRectFromCocoa(NSRect cocoa) {
    cocoa = NSIntegralRect(cocoa);
    return CGRectMake(NSMinX(cocoa), openSurgePrimaryHeight() - NSMaxY(cocoa), NSWidth(cocoa), NSHeight(cocoa));
}

static NSString *openSurgeAppliedScreenshotDir;

static NSString *openSurgeScreenshotDirectory(void) {
    NSString *documents = NSSearchPathForDirectoriesInDomains(NSDocumentDirectory, NSUserDomainMask, YES).firstObject;
    if (!documents.length) documents = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents"];
    NSDateFormatter *day = [[NSDateFormatter alloc] init];
    day.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    day.calendar = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian];
    day.dateFormat = @"yyyy-MM-dd";
    NSString *dir = [[documents stringByAppendingPathComponent:@"截屏"] stringByAppendingPathComponent:[day stringFromDate:NSDate.date]];
    [[NSFileManager defaultManager] createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    if (![openSurgeAppliedScreenshotDir isEqualToString:dir]) {
        for (NSString *key in @[@"location", @"location-screenshot"]) {
            CFPreferencesSetValue((__bridge CFStringRef)key, (__bridge CFStringRef)dir, CFSTR("com.apple.screencapture"), kCFPreferencesCurrentUser, kCFPreferencesAnyHost);
        }
        CFPreferencesSynchronize(CFSTR("com.apple.screencapture"), kCFPreferencesCurrentUser, kCFPreferencesAnyHost);
        NSTask *reload = [[NSTask alloc] init];
        reload.executableURL = [NSURL fileURLWithPath:@"/usr/bin/killall"];
        reload.arguments = @[@"SystemUIServer"];
        reload.standardOutput = [NSFileHandle fileHandleWithNullDevice];
        reload.standardError = [NSFileHandle fileHandleWithNullDevice];
        [reload launchAndReturnError:nil];
        openSurgeAppliedScreenshotDir = dir;
        openSurgeScreenshotLog([NSString stringWithFormat:@"screenshot dir %@", dir]);
    }
    return dir;
}

static NSString *openSurgeScreenshotPath(void) {
    NSDateFormatter *formatter = [[NSDateFormatter alloc] init];
    formatter.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
    formatter.dateFormat = @"yyyy-MM-dd 'at' HH.mm.ss";
    NSString *name = [NSString stringWithFormat:@"Screenshot %@.png", [formatter stringFromDate:NSDate.date]];
    return [openSurgeScreenshotDirectory() stringByAppendingPathComponent:name];
}

static BOOL openSurgeWriteImage(CGImageRef image) {
    if (!image || CGImageGetWidth(image) < 1 || CGImageGetHeight(image) < 1) return NO;
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:image];
    NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    if (!png.length) return NO;
    NSPasteboard *pb = NSPasteboard.generalPasteboard;
    [pb clearContents];
    [pb setData:png forType:NSPasteboardTypePNG];
    NSData *tiff = [rep TIFFRepresentation];
    if (tiff) [pb setData:tiff forType:NSPasteboardTypeTIFF];
    NSString *path = openSurgeScreenshotPath();
    BOOL saved = [png writeToFile:path atomically:YES];
    openSurgeScreenshotLog([NSString stringWithFormat:@"saved %@ file=%d", path, saved]);
    return YES;
}

static void openSurgeDismissShot(void) {
    if (openSurgeShotEscapeHotKeyRef) {
        UnregisterEventHotKey(openSurgeShotEscapeHotKeyRef);
        openSurgeShotEscapeHotKeyRef = NULL;
    }
    if (openSurgeShotLocalKeyMonitor) {
        [NSEvent removeMonitor:openSurgeShotLocalKeyMonitor];
        openSurgeShotLocalKeyMonitor = nil;
    }
    if (openSurgeShotGlobalKeyMonitor) {
        [NSEvent removeMonitor:openSurgeShotGlobalKeyMonitor];
        openSurgeShotGlobalKeyMonitor = nil;
    }
    for (NSWindow *window in openSurgeShotWindows) {
        [window orderOut:nil];
        window.contentView = nil;
    }
    [openSurgeShotWindows removeAllObjects];
    openSurgeShotActive = NO;
}

static void openSurgeCancelShot(void) {
    if (!openSurgeShotActive) return;
    openSurgeScreenshotLog(@"cancelled");
    openSurgeDismissShot();
}

@interface OpenSurgeShotWindow : NSPanel
@end
@implementation OpenSurgeShotWindow
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

@interface OpenSurgeShotView : NSView
@property (nonatomic) NSPoint anchor;
@property (nonatomic) NSRect selection;
@property (nonatomic) BOOL dragging;
@property (nonatomic, strong) NSBitmapImageRep *snapshot;
@end

static CGImageRef openSurgeSnapshotScreen(NSScreen *screen) {
    return CGWindowListCreateImage(openSurgeCGRectFromCocoa(screen.frame), kCGWindowListOptionOnScreenOnly, kCGNullWindowID, kCGWindowImageBestResolution);
}

static BOOL openSurgeRepIsBlank(NSBitmapImageRep *rep) {
    if (!rep || rep.pixelsWide < 2 || rep.pixelsHigh < 2) return YES;
    NSInteger samples = 0, blank = 0;
    NSInteger stepX = MAX(1, rep.pixelsWide / 12);
    NSInteger stepY = MAX(1, rep.pixelsHigh / 12);
    for (NSInteger y = 0; y < rep.pixelsHigh; y += stepY) {
        for (NSInteger x = 0; x < rep.pixelsWide; x += stepX) {
            NSColor *color = [[rep colorAtX:x y:y] colorUsingColorSpace:NSColorSpace.sRGBColorSpace];
            if (!color) continue;
            samples++;
            int r = (int)llround(color.redComponent * 255);
            int g = (int)llround(color.greenComponent * 255);
            int b = (int)llround(color.blueComponent * 255);
            BOOL privacy = abs(r - 45) <= 12 && abs(g - 45) <= 12 && abs(b - 49) <= 12;
            BOOL black = r <= 8 && g <= 8 && b <= 8;
            if (privacy || black) blank++;
        }
    }
    return samples == 0 || blank * 10 >= samples * 9;
}

static CGImageRef openSurgeCropSnapshot(CGImageRef image, NSRect sel, NSSize viewSize) {
    if (!image || viewSize.width < 1 || viewSize.height < 1) return NULL;
    size_t pixelW = CGImageGetWidth(image);
    size_t pixelH = CGImageGetHeight(image);
    CGFloat scaleX = (CGFloat)pixelW / viewSize.width;
    CGFloat scaleY = (CGFloat)pixelH / viewSize.height;
    CGRect crop = CGRectMake(NSMinX(sel) * scaleX, (viewSize.height - NSMaxY(sel)) * scaleY, NSWidth(sel) * scaleX, NSHeight(sel) * scaleY);
    crop = CGRectIntersection(CGRectIntegral(crop), CGRectMake(0, 0, pixelW, pixelH));
    if (crop.size.width < 2 || crop.size.height < 2) return NULL;
    return CGImageCreateWithImageInRect(image, crop);
}

static void openSurgeFinishCapture(OpenSurgeShotView *view, NSRect sel) {
    CGImageRef image = NULL;
    if (view.snapshot.CGImage) {
        image = openSurgeCropSnapshot(view.snapshot.CGImage, sel, view.bounds.size);
    } else {
        NSRect cocoa = [view.window convertRectToScreen:[view convertRect:sel toView:nil]];
        image = CGWindowListCreateImage(openSurgeCGRectFromCocoa(cocoa), kCGWindowListOptionOnScreenBelowWindow, (CGWindowID)view.window.windowNumber, kCGWindowImageBestResolution);
    }
    BOOL ok = image && openSurgeWriteImage(image);
    if (image) CGImageRelease(image);
    openSurgeDismissShot();
    if (!ok) {
        openSurgeScreenshotLog(@"capture failed");
        CGRequestScreenCaptureAccess();
        NSBeep();
    }
}

@implementation OpenSurgeShotView
- (BOOL)isOpaque { return self.snapshot != nil; }
- (BOOL)acceptsFirstResponder { return YES; }
- (BOOL)isFlipped { return NO; }

- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];
    for (NSTrackingArea *area in self.trackingAreas) [self removeTrackingArea:area];
    [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseEnteredAndExited | NSTrackingMouseMoved | NSTrackingActiveAlways | NSTrackingInVisibleRect | NSTrackingCursorUpdate owner:self userInfo:nil]];
}

- (void)resetCursorRects {
    [self addCursorRect:self.bounds cursor:NSCursor.crosshairCursor];
}

- (void)cursorUpdate:(NSEvent *)event {
    (void)event;
    [NSCursor.crosshairCursor set];
}

- (void)drawRect:(NSRect)dirtyRect {
    (void)dirtyRect;
    NSRect bounds = self.bounds;
    if (self.snapshot) [self.snapshot drawInRect:bounds];
    NSColor *dim = [NSColor colorWithWhite:0 alpha:0.5];
    [dim set];
    if (!self.dragging && NSIsEmptyRect(self.selection)) {
        NSRectFillUsingOperation(bounds, NSCompositingOperationSourceOver);
        return;
    }
    NSRect sel = NSIntersectionRect(NSIntegralRect(self.selection), bounds);
    NSRectFillUsingOperation(NSMakeRect(NSMinX(bounds), NSMaxY(sel), NSWidth(bounds), NSMaxY(bounds) - NSMaxY(sel)), NSCompositingOperationSourceOver);
    NSRectFillUsingOperation(NSMakeRect(NSMinX(bounds), NSMinY(bounds), NSWidth(bounds), NSMinY(sel) - NSMinY(bounds)), NSCompositingOperationSourceOver);
    NSRectFillUsingOperation(NSMakeRect(NSMinX(bounds), NSMinY(sel), NSMinX(sel) - NSMinX(bounds), NSHeight(sel)), NSCompositingOperationSourceOver);
    NSRectFillUsingOperation(NSMakeRect(NSMaxX(sel), NSMinY(sel), NSMaxX(bounds) - NSMaxX(sel), NSHeight(sel)), NSCompositingOperationSourceOver);
    if (NSWidth(sel) < 1 || NSHeight(sel) < 1) return;
    [[NSColor colorWithWhite:1 alpha:0.95] set];
    NSFrameRectWithWidth(sel, 1);
    NSString *label = [NSString stringWithFormat:@"%d × %d", (int)NSWidth(sel), (int)NSHeight(sel)];
    NSDictionary *attrs = @{
        NSFontAttributeName: [NSFont monospacedDigitSystemFontOfSize:12 weight:NSFontWeightMedium],
        NSForegroundColorAttributeName: NSColor.whiteColor
    };
    NSSize text = [label sizeWithAttributes:attrs];
    NSPoint point = NSMakePoint(NSMinX(sel) + 6, NSMinY(sel) - text.height - 10);
    if (point.y < 6) point.y = NSMaxY(sel) + 8;
    NSRect badge = NSInsetRect(NSMakeRect(point.x, point.y, text.width, text.height), -6, -3);
    [[NSColor colorWithWhite:0 alpha:0.72] set];
    [[NSBezierPath bezierPathWithRoundedRect:badge xRadius:4 yRadius:4] fill];
    [label drawAtPoint:point withAttributes:attrs];
}

- (NSPoint)clampedPoint:(NSEvent *)event {
    NSPoint point = [self convertPoint:event.locationInWindow fromView:nil];
    point.x = MIN(MAX(point.x, 0), NSWidth(self.bounds));
    point.y = MIN(MAX(point.y, 0), NSHeight(self.bounds));
    return point;
}

- (void)updateSelectionTo:(NSPoint)point {
    self.selection = NSMakeRect(MIN(self.anchor.x, point.x), MIN(self.anchor.y, point.y), fabs(point.x - self.anchor.x), fabs(point.y - self.anchor.y));
    [self setNeedsDisplay:YES];
}

- (void)mouseDown:(NSEvent *)event {
    self.dragging = YES;
    self.anchor = [self clampedPoint:event];
    self.selection = NSMakeRect(self.anchor.x, self.anchor.y, 0, 0);
    [self setNeedsDisplay:YES];
}

- (void)mouseDragged:(NSEvent *)event {
    if (!self.dragging) return;
    [self updateSelectionTo:[self clampedPoint:event]];
}

- (void)mouseUp:(NSEvent *)event {
    if (!self.dragging) return;
    self.dragging = NO;
    [self updateSelectionTo:[self clampedPoint:event]];
    NSRect sel = NSIntersectionRect(NSIntegralRect(self.selection), self.bounds);
    if (NSWidth(sel) < 4 || NSHeight(sel) < 4) {
        openSurgeCancelShot();
        return;
    }
    openSurgeFinishCapture(self, sel);
}

- (void)rightMouseDown:(NSEvent *)event {
    (void)event;
    openSurgeCancelShot();
}

- (void)keyDown:(NSEvent *)event {
    if (event.keyCode == kVK_Escape) {
        openSurgeCancelShot();
        return;
    }
    [super keyDown:event];
}
@end

static void openSurgeBeginShot(void) {
    if (openSurgeShotActive) {
        openSurgeCancelShot();
        return;
    }
    if (!openSurgeShotWindows) openSurgeShotWindows = [NSMutableArray new];
    NSArray<NSScreen *> *screens = NSScreen.screens;
    NSMutableArray *snapshots = [NSMutableArray array];
    BOOL freeze = NO;
    for (NSScreen *screen in screens) {
        CGImageRef image = openSurgeSnapshotScreen(screen);
        NSBitmapImageRep *rep = image ? [[NSBitmapImageRep alloc] initWithCGImage:image] : nil;
        if (image) CGImageRelease(image);
        BOOL blank = openSurgeRepIsBlank(rep);
        openSurgeScreenshotLog([NSString stringWithFormat:@"snapshot %@ blank=%d %ldx%ld", screen.localizedName, blank, (long)rep.pixelsWide, (long)rep.pixelsHigh]);
        [snapshots addObject:(rep && !blank) ? rep : [NSNull null]];
        if (rep && !blank) freeze = YES;
    }
    if (!freeze) CGRequestScreenCaptureAccess();
    openSurgeShotActive = YES;
    NSWindowStyleMask mask = NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel;
    [screens enumerateObjectsUsingBlock:^(NSScreen *screen, NSUInteger i, BOOL *stop) {
        (void)stop;
        OpenSurgeShotWindow *window = [[OpenSurgeShotWindow alloc] initWithContentRect:screen.frame styleMask:mask backing:NSBackingStoreBuffered defer:NO screen:screen];
        BOOL frozen = snapshots[i] != [NSNull null];
        window.opaque = frozen;
        window.backgroundColor = frozen ? NSColor.blackColor : NSColor.clearColor;
        window.hasShadow = NO;
        window.level = NSScreenSaverWindowLevel;
        window.ignoresMouseEvents = NO;
        window.hidesOnDeactivate = NO;
        window.floatingPanel = YES;
        window.becomesKeyOnlyIfNeeded = NO;
        window.worksWhenModal = YES;
        window.releasedWhenClosed = NO;
        window.excludedFromWindowsMenu = YES;
        window.animationBehavior = NSWindowAnimationBehaviorNone;
        window.acceptsMouseMovedEvents = YES;
        window.sharingType = NSWindowSharingNone;
        window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary | NSWindowCollectionBehaviorTransient | NSWindowCollectionBehaviorIgnoresCycle | NSWindowCollectionBehaviorStationary;
        OpenSurgeShotView *view = [[OpenSurgeShotView alloc] initWithFrame:window.contentView.bounds];
        view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        if (snapshots[i] != [NSNull null]) view.snapshot = snapshots[i];
        window.contentView = view;
        [window setFrame:screen.frame display:YES];
        [window orderFrontRegardless];
        [openSurgeShotWindows addObject:window];
    }];
    [NSCursor.crosshairCursor set];
    void (^cancelOnKey)(NSEvent *) = ^(NSEvent *event) {
        if (event.keyCode == kVK_Escape || openSurgeIsScreenshotKey(event)) openSurgeCancelShot();
    };
    openSurgeShotLocalKeyMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
        if (event.keyCode == kVK_Escape || openSurgeIsScreenshotKey(event)) {
            openSurgeCancelShot();
            return nil;
        }
        return event;
    }];
    openSurgeShotGlobalKeyMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:cancelOnKey];
    EventTargetRef target = openSurgeScreenshotHotKeyTarget ?: GetEventDispatcherTarget();
    if (target && !openSurgeShotEscapeHotKeyRef) {
        EventHotKeyID ident = {.signature = 'OSsc', .id = 2};
        OSStatus status = RegisterEventHotKey(kVK_Escape, 0, ident, target, 0, &openSurgeShotEscapeHotKeyRef);
        openSurgeScreenshotLog([NSString stringWithFormat:@"escape status=%d", (int)status]);
        if (status != noErr) openSurgeShotEscapeHotKeyRef = NULL;
    }
    openSurgeScreenshotLog(freeze ? @"overlay freeze" : @"overlay live");
}

void openSurgeCaptureScreenshot(void) {
    NSTimeInterval now = NSDate.date.timeIntervalSince1970;
    if (now - openSurgeScreenshotAt < 0.4) return;
    openSurgeScreenshotAt = now;
    openSurgeScreenshotLog(@"capture");
    openSurgeBeginShot();
}

static OSStatus openSurgeScreenshotHotKeyPressed(EventHandlerCallRef next, EventRef event, void *userData) {
    (void)next;
    (void)userData;
    EventHotKeyID ident = {0};
    GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL, sizeof(ident), NULL, &ident);
    UInt32 hotKeyID = ident.id;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (hotKeyID == 2) openSurgeCancelShot();
        else openSurgeCaptureScreenshot();
    });
    return noErr;
}

void registerOpenSurgeScreenshotHotKey(void) {
    if (![NSThread isMainThread]) {
        dispatch_async(dispatch_get_main_queue(), ^{ registerOpenSurgeScreenshotHotKey(); });
        return;
    }
    if (openSurgeSmokeActions()) return;
    openSurgeScreenshotDirectory();

    if (!openSurgeScreenshotHotKeyRef) {
        EventTypeSpec spec = {.eventClass = kEventClassKeyboard, .eventKind = kEventHotKeyPressed};
        EventTargetRef target = GetEventDispatcherTarget();
        if (!target) target = GetApplicationEventTarget();
        openSurgeScreenshotHotKeyTarget = target;
        OSStatus status = InstallEventHandler(target, NewEventHandlerUPP(openSurgeScreenshotHotKeyPressed), 1, &spec, NULL, &openSurgeScreenshotHandlerRef);
        if (status == noErr) {
            EventHotKeyID ident = {.signature = 'OSsc', .id = 1};
            status = RegisterEventHotKey(kVK_ANSI_A, cmdKey | shiftKey, ident, target, 0, &openSurgeScreenshotHotKeyRef);
        }
        openSurgeScreenshotLog([NSString stringWithFormat:@"carbon status=%d", (int)status]);
        if (status != noErr) openSurgeScreenshotHotKeyRef = NULL;
    }

    if (!openSurgeScreenshotLocalMonitor) {
        openSurgeScreenshotLocalMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
            if (!openSurgeIsScreenshotKey(event)) return event;
            openSurgeCaptureScreenshot();
            return nil;
        }];
    }
    if (!openSurgeScreenshotGlobalMonitor) {
        openSurgeScreenshotGlobalMonitor = [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^(NSEvent *event) {
            if (openSurgeIsScreenshotKey(event)) openSurgeCaptureScreenshot();
        }];
    }
}

void unregisterOpenSurgeScreenshotHotKey(void) {
    openSurgeDismissShot();
    if (openSurgeScreenshotHotKeyRef) {
        UnregisterEventHotKey(openSurgeScreenshotHotKeyRef);
        openSurgeScreenshotHotKeyRef = NULL;
    }
    if (openSurgeScreenshotHandlerRef) {
        RemoveEventHandler(openSurgeScreenshotHandlerRef);
        openSurgeScreenshotHandlerRef = NULL;
    }
    if (openSurgeScreenshotLocalMonitor) {
        [NSEvent removeMonitor:openSurgeScreenshotLocalMonitor];
        openSurgeScreenshotLocalMonitor = nil;
    }
    if (openSurgeScreenshotGlobalMonitor) {
        [NSEvent removeMonitor:openSurgeScreenshotGlobalMonitor];
        openSurgeScreenshotGlobalMonitor = nil;
    }
}
