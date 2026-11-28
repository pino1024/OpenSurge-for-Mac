#import <ApplicationServices/ApplicationServices.h>
#import <Foundation/Foundation.h>
#include <stdatomic.h>
#include <stdbool.h>

static atomic_bool gLocked = false;
static dispatch_once_t gOnce;

static bool sessionLocked(void) {
	CFDictionaryRef dict = CGSessionCopyCurrentDictionary();
	if (!dict) {
		return atomic_load(&gLocked);
	}
	const void *value = CFDictionaryGetValue(dict, CFSTR("CGSSessionScreenIsLocked"));
	bool locked = value && CFBooleanGetValue((CFBooleanRef)value);
	CFRelease(dict);
	return locked;
}

void landashWatchScreenLock(void) {
	dispatch_once(&gOnce, ^{
		atomic_store(&gLocked, sessionLocked());
		NSDistributedNotificationCenter *center = [NSDistributedNotificationCenter defaultCenter];
		[center addObserverForName:@"com.apple.screenIsLocked"
		                    object:nil
		                     queue:nil
		                usingBlock:^(NSNotification *note) {
			                  (void)note;
			                  atomic_store(&gLocked, true);
		                }];
		[center addObserverForName:@"com.apple.screenIsUnlocked"
		                    object:nil
		                     queue:nil
		                usingBlock:^(NSNotification *note) {
			                  (void)note;
			                  atomic_store(&gLocked, false);
		                }];
	});
}

bool landashScreenLocked(void) {
	return sessionLocked();
}
