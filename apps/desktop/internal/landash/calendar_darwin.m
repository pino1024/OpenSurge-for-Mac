#import <EventKit/EventKit.h>
#import <Foundation/Foundation.h>
#include <stdlib.h>
#include <string.h>

static NSString *landashRepeatOf(EKEvent *event);
static NSString *landashSeriesOf(EKEvent *event);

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
		NSMutableSet *dashSeen = [NSMutableSet new];
		for (EKEvent *event in found) {
			if (event.status == EKEventStatusCanceled) {
				continue;
			}
			BOOL dash = [event.notes containsString:@"opensurge:landash"];
			NSString *repeat = landashRepeatOf(event);
			NSString *series = landashSeriesOf(event);
			if (dash && [event.endDate compare:[NSDate date]] != NSOrderedDescending) {
				continue;
			}
			if (dash) {
				NSString *key = series.length ? series : (event.calendarItemIdentifier ?: @"");
				if (key.length) {
					if ([dashSeen containsObject:key]) {
						continue;
					}
					[dashSeen addObject:key];
				}
			}
			[items addObject:@{
				@"id": event.calendarItemIdentifier ?: @"",
				@"title": event.title ?: @"无标题",
				@"start": [iso stringFromDate:event.startDate] ?: @"",
				@"end": [iso stringFromDate:event.endDate] ?: @"",
				@"allDay": @(event.allDay),
				@"calendar": event.calendar.title ?: @"",
				@"dash": @(dash),
				@"alarm": @(event.hasAlarms),
				@"repeat": repeat ?: @"once",
				@"series": series ?: @"",
			}];
			if (items.count >= 400) {
				break;
			}
		}
		body[@"events"] = items;
		NSData *data = [NSJSONSerialization dataWithJSONObject:body options:0 error:nil];
		NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
		return strdup(text.UTF8String ?: "{\"ok\":true,\"authorized\":false,\"events\":[]}");
	}
}

static NSString *landashNoteValue(NSString *notes, NSString *key) {
	if (notes.length == 0) {
		return @"";
	}
	NSString *prefix = [key stringByAppendingString:@":"];
	for (NSString *line in [notes componentsSeparatedByCharactersInSet:[NSCharacterSet newlineCharacterSet]]) {
		if ([line hasPrefix:prefix]) {
			return [[line substringFromIndex:prefix.length] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
		}
	}
	return @"";
}

static NSString *landashRepeatOf(EKEvent *event) {
	NSString *fromNotes = landashNoteValue(event.notes, @"repeat");
	if (fromNotes.length) {
		return fromNotes;
	}
	EKRecurrenceRule *rule = event.recurrenceRules.firstObject;
	if (!rule) {
		return @"once";
	}
	switch (rule.frequency) {
		case EKRecurrenceFrequencyDaily: return @"daily";
		case EKRecurrenceFrequencyWeekly: return @"weekly";
		case EKRecurrenceFrequencyMonthly: return @"monthly";
		case EKRecurrenceFrequencyYearly: return @"yearly";
		default: return @"once";
	}
}

static NSString *landashSeriesOf(EKEvent *event) {
	NSString *fromNotes = landashNoteValue(event.notes, @"series");
	if (fromNotes.length) {
		return fromNotes;
	}
	return event.calendarItemIdentifier ?: @"";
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

char *landashEnsureCouponEvent(void);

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

static NSString *landashDashNotes(NSString *repeat, NSString *series) {
	return [NSString stringWithFormat:@"opensurge:landash\nrepeat:%@\nseries:%@", repeat, series];
}

static BOOL landashSaveOne(EKEventStore *store, EKCalendar *target, NSString *title, NSString *notes, NSDate *start, double minutes, BOOL alarm, EKRecurrenceRule *rule, NSError **error) {
	EKEvent *event = [EKEvent eventWithEventStore:store];
	event.title = title;
	event.notes = notes;
	event.calendar = target;
	event.startDate = start;
	event.endDate = [start dateByAddingTimeInterval:minutes * 60];
	if (alarm) {
		[event addAlarm:[EKAlarm alarmWithRelativeOffset:0]];
	}
	if (rule) {
		event.recurrenceRules = @[rule];
		return [store saveEvent:event span:EKSpanFutureEvents commit:YES error:error];
	}
	return [store saveEvent:event span:EKSpanThisEvent commit:YES error:error];
}

static NSInteger landashDeleteSeries(EKEventStore *store, NSString *series, NSError **error) {
	if (series.length == 0) {
		return 0;
	}
	NSDate *from = [NSDate dateWithTimeIntervalSinceNow:-30 * 24 * 3600];
	NSDate *to = [NSDate dateWithTimeIntervalSinceNow:8 * 365 * 24 * 3600];
	NSPredicate *predicate = [store predicateForEventsWithStartDate:from endDate:to calendars:nil];
	NSInteger removed = 0;
	NSMutableSet *done = [NSMutableSet new];
	NSString *token = [NSString stringWithFormat:@"series:%@", series];
	for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
		if (![event.notes containsString:@"opensurge:landash"]) {
			continue;
		}
		NSString *ident = event.calendarItemIdentifier ?: @"";
		if (ident.length && [done containsObject:ident]) {
			continue;
		}
		BOOL hit = [event.notes containsString:token] || [ident isEqualToString:series];
		if (!hit) {
			continue;
		}
		EKSpan span = event.hasRecurrenceRules ? EKSpanFutureEvents : EKSpanThisEvent;
		if ([store removeEvent:event span:span commit:NO error:error]) {
			removed += 1;
			if (ident.length) {
				[done addObject:ident];
			}
		} else {
			return -1;
		}
	}
	if (removed > 0 && ![store commit:error]) {
		return -1;
	}
	return removed;
}

static EKRecurrenceRule *landashSolarRule(NSString *repeat, NSDate *start) {
	NSCalendar *greg = NSCalendar.currentCalendar;
	if ([repeat isEqualToString:@"daily"]) {
		return [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyDaily interval:1 end:nil];
	}
	if ([repeat isEqualToString:@"weekly"]) {
		NSInteger weekday = [greg component:NSCalendarUnitWeekday fromDate:start];
		EKRecurrenceDayOfWeek *day = [EKRecurrenceDayOfWeek dayOfWeek:weekday];
		return [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyWeekly interval:1 daysOfTheWeek:@[day] daysOfTheMonth:nil monthsOfTheYear:nil weeksOfTheYear:nil daysOfTheYear:nil setPositions:nil end:nil];
	}
	if ([repeat isEqualToString:@"monthly"]) {
		NSInteger day = [greg component:NSCalendarUnitDay fromDate:start];
		return [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyMonthly interval:1 daysOfTheWeek:nil daysOfTheMonth:@[@(day)] monthsOfTheYear:nil weeksOfTheYear:nil daysOfTheYear:nil setPositions:nil end:nil];
	}
	if ([repeat isEqualToString:@"yearly"]) {
		NSInteger month = [greg component:NSCalendarUnitMonth fromDate:start];
		NSInteger day = [greg component:NSCalendarUnitDay fromDate:start];
		return [[EKRecurrenceRule alloc] initRecurrenceWithFrequency:EKRecurrenceFrequencyYearly interval:1 daysOfTheWeek:nil daysOfTheMonth:@[@(day)] monthsOfTheYear:@[@(month)] weeksOfTheYear:nil daysOfTheYear:nil setPositions:nil end:nil];
	}
	return nil;
}

char *landashEnsureCouponEvent(void) {
	@autoreleasepool {
		if (!landashCalendarReadable()) {
			return strdup("{\"ok\":false,\"error\":\"unauthorized\"}");
		}
		EKEventStore *store = landashStore();
		NSDate *from = [NSDate dateWithTimeIntervalSinceNow:-40 * 24 * 3600];
		NSDate *to = [NSDate dateWithTimeIntervalSinceNow:400 * 24 * 3600];
		NSPredicate *predicate = [store predicateForEventsWithStartDate:from endDate:to calendars:nil];
		BOOL haveDash = NO;
		NSError *error = nil;
		NSMutableSet *done = [NSMutableSet new];
		NSInteger removed = 0;
		for (EKEvent *event in [store eventsMatchingPredicate:predicate]) {
			BOOL dashCoupon = [event.notes containsString:@"opensurge:landash"] && [event.title isEqualToString:@"抢tx云免费卷"];
			if (dashCoupon) {
				haveDash = YES;
				continue;
			}
			BOOL oldCoupon = [event.notes containsString:@"opensurge:tx-coupon"] || ([event.title isEqualToString:@"抢tx云免费卷"] && ![event.notes containsString:@"opensurge:landash"]);
			if (!oldCoupon) {
				continue;
			}
			NSString *ident = event.calendarItemIdentifier ?: @"";
			if (ident.length && [done containsObject:ident]) {
				continue;
			}
			EKSpan span = event.hasRecurrenceRules ? EKSpanFutureEvents : EKSpanThisEvent;
			if (![store removeEvent:event span:span commit:NO error:&error]) {
				NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
				return strdup(json.UTF8String);
			}
			removed += 1;
			if (ident.length) {
				[done addObject:ident];
			}
		}
		if (removed > 0 && ![store commit:&error]) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
			return strdup(json.UTF8String);
		}
		NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
		if (haveDash) {
			[defaults setBool:YES forKey:@"landash.coupon.seeded"];
			return strdup("{\"ok\":true,\"created\":false}");
		}
		if ([defaults boolForKey:@"landash.coupon.seeded"]) {
			return strdup("{\"ok\":true,\"created\":false}");
		}
		EKCalendar *target = landashWritableCalendar(store);
		if (!target) {
			return strdup("{\"ok\":false,\"error\":\"no_calendar\"}");
		}
		NSCalendar *greg = NSCalendar.currentCalendar;
		NSDate *now = [NSDate date];
		NSDateComponents *comp = [greg components:NSCalendarUnitYear | NSCalendarUnitMonth fromDate:now];
		comp.day = 1;
		comp.hour = 9;
		comp.minute = 58;
		comp.second = 0;
		NSDate *start = [greg dateFromComponents:comp];
		if ([start compare:now] != NSOrderedDescending) {
			start = [greg dateByAddingUnit:NSCalendarUnitMonth value:1 toDate:start options:0];
			NSDateComponents *next = [greg components:NSCalendarUnitYear | NSCalendarUnitMonth fromDate:start];
			next.day = 1;
			next.hour = 9;
			next.minute = 58;
			next.second = 0;
			start = [greg dateFromComponents:next];
		}
		NSString *notes = landashDashNotes(@"monthly", NSUUID.UUID.UUIDString);
		EKRecurrenceRule *rule = landashSolarRule(@"monthly", start);
		if (!landashSaveOne(store, target, @"抢tx云免费卷", notes, start, 30, YES, rule, &error)) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"save_failed" });
			return strdup(json.UTF8String);
		}
		[defaults setBool:YES forKey:@"landash.coupon.seeded"];
		return strdup("{\"ok\":true,\"created\":true}");
	}
}

static BOOL landashCreateLunar(EKEventStore *store, EKCalendar *target, NSString *title, NSString *notes, NSDate *start, double minutes, BOOL alarm, BOOL yearly, NSError **error) {
	NSCalendar *lunar = [NSCalendar calendarWithIdentifier:NSCalendarIdentifierChinese];
	NSCalendarUnit units = NSCalendarUnitEra | NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | NSCalendarUnitHour | NSCalendarUnitMinute;
	NSDateComponents *seed = [lunar components:units fromDate:start];
	seed.second = 0;
	NSInteger limit = yearly ? 8 : 36;
	NSInteger made = 0;
	NSCalendarUnit step = yearly ? NSCalendarUnitYear : NSCalendarUnitMonth;
	for (NSInteger i = 0; i < limit + 6 && made < limit; i++) {
		NSDate *base = [lunar dateFromComponents:seed];
		if (!base) {
			break;
		}
		NSDate *shifted = [lunar dateByAddingUnit:step value:i toDate:base options:0];
		if (!shifted) {
			continue;
		}
		NSDateComponents *next = [lunar components:units fromDate:shifted];
		next.day = seed.day;
		next.hour = seed.hour;
		next.minute = seed.minute;
		next.second = 0;
		if (yearly) {
			next.month = seed.month;
			next.leapMonth = seed.leapMonth;
		}
		NSDate *fire = [lunar dateFromComponents:next];
		if (!fire || [fire compare:start] == NSOrderedAscending) {
			continue;
		}
		if (!landashSaveOne(store, target, title, notes, fire, minutes, alarm, nil, error)) {
			return NO;
		}
		made += 1;
	}
	return made > 0;
}

char *landashCreateEvent(const char *titleC, double startUnix, double minutes, int alarm, const char *repeatC, const char *seriesC) {
	@autoreleasepool {
		if (!landashCalendarReadable()) {
			return strdup("{\"ok\":false,\"error\":\"unauthorized\"}");
		}
		NSString *title = titleC ? [NSString stringWithUTF8String:titleC] : @"";
		title = [title stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
		if (title.length == 0) {
			return strdup("{\"ok\":false,\"error\":\"empty_title\"}");
		}
		NSString *repeat = repeatC ? [NSString stringWithUTF8String:repeatC] : @"once";
		if (repeat.length == 0) {
			repeat = @"once";
		}
		NSString *series = seriesC ? [NSString stringWithUTF8String:seriesC] : @"";
		series = [series stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
		EKEventStore *store = landashStore();
		EKCalendar *target = landashWritableCalendar(store);
		if (!target) {
			return strdup("{\"ok\":false,\"error\":\"no_calendar\"}");
		}
		NSError *error = nil;
		if (series.length) {
			if (landashDeleteSeries(store, series, &error) < 0) {
				NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
				return strdup(json.UTF8String);
			}
		} else {
			series = NSUUID.UUID.UUIDString;
		}
		NSDate *start = [NSDate dateWithTimeIntervalSince1970:startUnix];
		double span = minutes > 0 ? minutes : 30;
		NSString *notes = landashDashNotes(repeat, series);
		BOOL ok = NO;
		if ([repeat hasPrefix:@"lunar-"]) {
			ok = landashCreateLunar(store, target, title, notes, start, span, alarm != 0, [repeat isEqualToString:@"lunar-yearly"], &error);
		} else {
			EKRecurrenceRule *rule = landashSolarRule(repeat, start);
			ok = landashSaveOne(store, target, title, notes, start, span, alarm != 0, rule, &error);
		}
		if (!ok) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"save_failed" });
			return strdup(json.UTF8String);
		}
		return strdup("{\"ok\":true,\"created\":true}");
	}
}

char *landashDeleteEvent(const char *identC) {
	@autoreleasepool {
		if (!landashCalendarReadable()) {
			return strdup("{\"ok\":false,\"error\":\"unauthorized\"}");
		}
		NSString *ident = identC ? [NSString stringWithUTF8String:identC] : @"";
		ident = [ident stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
		if (ident.length == 0) {
			return strdup("{\"ok\":false,\"error\":\"empty_id\"}");
		}
		EKEventStore *store = landashStore();
		NSError *error = nil;
		NSInteger removed = landashDeleteSeries(store, ident, &error);
		if (removed < 0) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
			return strdup(json.UTF8String);
		}
		if (removed > 0) {
			return strdup("{\"ok\":true,\"deleted\":true}");
		}
		EKCalendarItem *item = [store calendarItemWithIdentifier:ident];
		if (![item isKindOfClass:[EKEvent class]]) {
			return strdup("{\"ok\":false,\"error\":\"not_found\"}");
		}
		EKEvent *event = (EKEvent *)item;
		if (![event.notes containsString:@"opensurge:landash"]) {
			return strdup("{\"ok\":false,\"error\":\"forbidden\"}");
		}
		NSString *series = landashSeriesOf(event);
		if (series.length && ![series isEqualToString:ident]) {
			removed = landashDeleteSeries(store, series, &error);
			if (removed < 0) {
				NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
				return strdup(json.UTF8String);
			}
			if (removed > 0) {
				return strdup("{\"ok\":true,\"deleted\":true}");
			}
		}
		EKSpan span = event.hasRecurrenceRules ? EKSpanFutureEvents : EKSpanThisEvent;
		if (![store removeEvent:event span:span commit:YES error:&error]) {
			NSString *json = landashJSONObject(@{ @"ok": @NO, @"error": error.localizedDescription ?: @"delete_failed" });
			return strdup(json.UTF8String);
		}
		return strdup("{\"ok\":true,\"deleted\":true}");
	}
}
