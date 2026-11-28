#import <EventKit/EventKit.h>
#import <Foundation/Foundation.h>
#include <stdlib.h>
#include <string.h>

static EKEventStore *landashStore(void) {
	static EKEventStore *store;
	static dispatch_once_t once;
	dispatch_once(&once, ^{ store = [EKEventStore new]; });
	return store;
}

static BOOL landashCalendarReadable(void) {
	EKAuthorizationStatus status = [EKEventStore authorizationStatusForEntityType:EKEntityTypeEvent];
	if (status == EKAuthorizationStatusFullAccess) {
		return YES;
	}
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	if (status == EKAuthorizationStatusAuthorized) {
		return YES;
	}
#pragma clang diagnostic pop
	if (status != EKAuthorizationStatusNotDetermined) {
		return NO;
	}
	dispatch_semaphore_t done = dispatch_semaphore_create(0);
	__block BOOL ok = NO;
	if (@available(macOS 14.0, *)) {
		[landashStore() requestFullAccessToEventsWithCompletion:^(BOOL granted, NSError *error) {
			ok = granted;
			dispatch_semaphore_signal(done);
		}];
	} else {
		[landashStore() requestAccessToEntityType:EKEntityTypeEvent completion:^(BOOL granted, NSError *error) {
			ok = granted;
			dispatch_semaphore_signal(done);
		}];
	}
	dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 12 * NSEC_PER_SEC));
	return ok;
}

char *landashCalendarJSON(double fromUnix, double toUnix) {
	@autoreleasepool {
		NSMutableDictionary *body = [@{
			@"ok": @YES,
			@"authorized": @NO,
			@"events": @[],
		} mutableCopy];
		if (!landashCalendarReadable()) {
			NSData *denied = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
			NSString *text = [[NSString alloc] initWithData:denied encoding:NSUTF8StringEncoding];
			return strdup(text.UTF8String);
		}
		body[@"authorized"] = @YES;
		NSDate *from = [NSDate dateWithTimeIntervalSince1970:fromUnix];
		NSDate *to = [NSDate dateWithTimeIntervalSince1970:toUnix];
		NSPredicate *predicate = [landashStore() predicateForEventsWithStartDate:from endDate:to calendars:nil];
		NSArray<EKEvent *> *found = [[landashStore() eventsMatchingPredicate:predicate]
			sortedArrayUsingComparator:^NSComparisonResult(EKEvent *a, EKEvent *b) {
				return [a.startDate compare:b.startDate];
			}];
		NSISO8601DateFormatter *iso = [NSISO8601DateFormatter new];
		iso.formatOptions = NSISO8601DateFormatWithInternetDateTime | NSISO8601DateFormatWithFractionalSeconds;
		iso.timeZone = NSTimeZone.localTimeZone;
		NSMutableArray *items = [NSMutableArray array];
		for (EKEvent *event in found) {
			if (event.status == EKEventStatusCanceled) {
				continue;
			}
			[items addObject:@{
				@"title": event.title ?: @"无标题",
				@"start": [iso stringFromDate:event.startDate] ?: @"",
				@"end": [iso stringFromDate:event.endDate] ?: @"",
				@"allDay": @(event.allDay),
				@"calendar": event.calendar.title ?: @"",
			}];
			if (items.count >= 120) {
				break;
			}
		}
		body[@"events"] = items;
		NSData *data = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
		NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
		return strdup(text.UTF8String ?: "{\"ok\":true,\"authorized\":false,\"events\":[]}");
	}
}

static NSString *landashJSONObject(NSDictionary *body) {
	NSData *data = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
	NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
	return text ?: @"{\"ok\":false}";
}

static EKCalendar *landashWritableCalendar(EKEventStore *store) {
	EKCalendar *target = nil;
	for (EKCalendar *item in [store calendarsForEntityType:EKEntityTypeEvent]) {
		if (!item.allowsContentModifications) {
			continue;
		}
		EKSourceType kind = item.source.sourceType;
		if (kind == EKSourceTypeCalDAV || kind == EKSourceTypeExchange) {
			target = item;
			if ([item.source.title localizedCaseInsensitiveContainsString:@"icloud"]) {
				break;
			}
		}
	}
	if (!target) {
		target = store.defaultCalendarForNewEvents;
	}
	if (!target) {
		for (EKCalendar *item in [store calendarsForEntityType:EKEntityTypeEvent]) {
			if (item.allowsContentModifications) {
				return item;
			}
		}
	}
	return target;
}

char *landashEnsureCouponEvent(void) {
	@autoreleasepool {
		if (!landashCalendarReadable()) {
			return strdup("{\"ok\":false,\"error\":\"unauthorized\"}");
		}
		EKEventStore *store = landashStore();
		NSCalendar *calendar = NSCalendar.currentCalendar;
		NSDateComponents *startComp = [NSDateComponents new];
		startComp.year = 2026;
		startComp.month = 1;
		startComp.day = 1;
		startComp.hour = 9;
		startComp.minute = 58;
		NSDate *start = [calendar dateFromComponents:startComp];
		NSDateComponents *endComp = [NSDateComponents new];
		endComp.year = 2028;
		endComp.month = 1;
		endComp.day = 1;
		NSDate *until = [calendar dateFromComponents:endComp];
		NSPredicate *predicate = [store predicateForEventsWithStartDate:start endDate:until calendars:nil];
		for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
			if ([event.title isEqualToString:@"抢tx云免费卷"] || [event.notes containsString:@"opensurge:tx-coupon"]) {
				return strdup("{\"ok\":true,\"created\":false}");
			}
		}
		EKCalendar *target = landashWritableCalendar(store);
		if (!target) {
			return strdup("{\"ok\":false,\"error\":\"no_calendar\"}");
		}
		EKEvent *event = [EKEvent eventWithEventStore:store];
		event.title = @"抢tx云免费卷";
		event.notes = @"opensurge:tx-coupon\n2026-2027 每月1号 9:58";
		event.calendar = target;
		event.startDate = start;
		event.endDate = [start dateByAddingTimeInterval:10 * 60];
		NSDateComponents *lastComp = [NSDateComponents new];
		lastComp.year = 2027;
		lastComp.month = 12;
		lastComp.day = 1;
		lastComp.hour = 23;
		lastComp.minute = 59;
		EKRecurrenceEnd *end = [EKRecurrenceEnd recurrenceEndWithEndDate:[calendar dateFromComponents:lastComp]];
		EKRecurrenceRule *rule = [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyMonthly interval:1 daysOfTheWeek:nil daysOfTheMonth:@[@1] monthsOfTheYear:nil weeksOfTheYear:nil daysOfTheYear:nil setPositions:nil end:end];
		event.recurrenceRules = @[rule];
		[event addAlarm:[EKAlarm alarmWithRelativeOffset:0]];
		NSError *error = nil;
		if (![store saveEvent:event span:EKSpanFutureEvents commit:YES error:&error]) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"save_failed" });
			return strdup(json.UTF8String);
		}
		return strdup("{\"ok\":true,\"created\":true}");
	}
}

char *landashEnsureWeekdayAlarm(void) {
	@autoreleasepool {
		if (!landashCalendarReadable()) {
			return strdup("{\"ok\":false,\"error\":\"unauthorized\"}");
		}
		EKEventStore *store = landashStore();
		NSCalendar *calendar = NSCalendar.currentCalendar;
		NSDate *from = [NSDate dateWithTimeIntervalSinceNow:-7 * 24 * 3600];
		NSDate *to = [NSDate dateWithTimeIntervalSinceNow:400 * 24 * 3600];
		NSPredicate *predicate = [store predicateForEventsWithStartDate:from endDate:to calendars:nil];
		for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
			if ([event.title isEqualToString:@"工作日 8:15"] || [event.notes containsString:@"opensurge:weekday-815"]) {
				return strdup("{\"ok\":true,\"created\":false}");
			}
		}
		EKCalendar *target = landashWritableCalendar(store);
		if (!target) {
			return strdup("{\"ok\":false,\"error\":\"no_calendar\"}");
		}
		NSDateComponents *comp = [calendar components:NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | NSCalendarUnitWeekday fromDate:[NSDate date]];
		comp.hour = 8;
		comp.minute = 15;
		comp.second = 0;
		NSDate *start = [calendar dateFromComponents:comp];
		NSInteger weekday = comp.weekday;
		if (weekday == 1 || weekday == 7 || [start compare:[NSDate date]] != NSOrderedDescending) {
			NSInteger add = 1;
			if (weekday == 7) {
				add = 2;
			} else if (weekday == 1) {
				add = 1;
			} else if ([start compare:[NSDate date]] != NSOrderedDescending) {
				add = (weekday == 6) ? 3 : 1;
			}
			start = [calendar dateByAddingUnit:NSCalendarUnitDay value:add toDate:start options:0];
		}
		EKEvent *event = [EKEvent eventWithEventStore:store];
		event.title = @"工作日 8:15";
		event.notes = @"opensurge:weekday-815";
		event.calendar = target;
		event.startDate = start;
		event.endDate = [start dateByAddingTimeInterval:10 * 60];
		NSArray *days = @[
			[EKRecurrenceDayOfWeek dayOfWeek:EKMonday],
			[EKRecurrenceDayOfWeek dayOfWeek:EKTuesday],
			[EKRecurrenceDayOfWeek dayOfWeek:EKWednesday],
			[EKRecurrenceDayOfWeek dayOfWeek:EKThursday],
			[EKRecurrenceDayOfWeek dayOfWeek:EKFriday],
		];
		EKRecurrenceRule *rule = [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyWeekly interval:1 daysOfTheWeek:days daysOfTheMonth:nil monthsOfTheYear:nil weeksOfTheYear:nil daysOfTheYear:nil setPositions:nil end:nil];
		event.recurrenceRules = @[rule];
		[event addAlarm:[EKAlarm alarmWithRelativeOffset:0]];
		NSError *error = nil;
		if (![store saveEvent:event span:EKSpanFutureEvents commit:YES error:&error]) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"save_failed" });
			return strdup(json.UTF8String);
		}
		return strdup("{\"ok\":true,\"created\":true}");
	}
}
