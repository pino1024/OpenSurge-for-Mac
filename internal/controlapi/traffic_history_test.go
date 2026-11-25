package controlapi

import (
	"encoding/json"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"open-mihomo-gateway/internal/mihomo"
)

func TestTrafficHistoryRollsHourDayAndMonth(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	ledger := newTrafficHistoryLedger(filepath.Join(t.TempDir(), "traffic-history.json"), loc)
	now := time.Date(2026, 11, 25, 22, 30, 0, 0, loc)
	ledger.now = func() time.Time { return now }
	ledger.Add(now.Add(-2*time.Hour), 100)
	ledger.Add(now.Add(-time.Hour), 200)
	ledger.Add(now, 50)
	ledger.Add(now.AddDate(0, 0, -2), 1000)
	ledger.Add(time.Date(2026, 10, 3, 8, 0, 0, 0, loc), 5000)

	hour := ledger.Series(trafficVolumeRangeHour, now)
	if hour.Range != trafficVolumeRangeHour || len(hour.Points) != 24 || hour.Current != 50 || hour.Total != 350 {
		t.Fatalf("hour = %#v", hour)
	}
	if got := hour.Points[20].Download; got != 100 {
		t.Fatalf("hour[20]=%d", got)
	}

	pastDay := ledger.Series(trafficVolumeRangeHour, time.Date(2026, 11, 23, 12, 0, 0, 0, loc))
	if len(pastDay.Points) != 24 || pastDay.Total != 1000 || pastDay.Current != 1000 {
		t.Fatalf("selected day = %#v", pastDay)
	}

	day := ledger.Series(trafficVolumeRangeDay, now)
	if len(day.Points) != 30 || day.Current != 350 || day.Total != 1350 {
		t.Fatalf("day = %#v", day)
	}
	if got := day.Points[22].Download; got != 1000 {
		t.Fatalf("day[22]=%d", got)
	}

	october := ledger.Series(trafficVolumeRangeDay, time.Date(2026, 10, 1, 0, 0, 0, 0, loc))
	if len(october.Points) != 31 || october.Total != 5000 || october.Current != 5000 {
		t.Fatalf("selected month = %#v", october)
	}

	month := ledger.Series(trafficVolumeRangeMonth, now)
	if len(month.Points) != 12 || month.Current != 1350 || month.Total != 6350 {
		t.Fatalf("month = %#v", month)
	}
	if got := month.Points[9].Download; got != 5000 {
		t.Fatalf("month[9]=%d", got)
	}
	if month.MinAt.Format("2006") != "2017" || month.At.Year() != 2026 {
		t.Fatalf("year window = %#v", month)
	}
}

func TestTrafficHistoryKeepsTwentyFourHoursOfMinuteDetail(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	ledger := newTrafficHistoryLedger(filepath.Join(t.TempDir(), "traffic-history.json"), loc)
	now := time.Date(2026, 11, 25, 22, 30, 0, 0, loc)
	ledger.now = func() time.Time { return now }
	current := time.Date(2026, 11, 25, 22, 30, 0, 0, loc)
	selected := time.Date(2026, 11, 25, 20, 15, 0, 0, loc)
	older := now.Add(-25 * time.Hour)
	ledger.Add(current, 40)
	ledger.Add(selected, 7)
	ledger.Add(older, 99)

	minute := ledger.Series(trafficVolumeRangeMinute, now)
	if minute.Range != trafficVolumeRangeMinute || len(minute.Points) != 60 || minute.Current != 40 || minute.Total != 40 {
		t.Fatalf("minute = %#v", minute)
	}
	if minute.MinAt.Format("2006-01-02T15:04") != "2026-11-24T22:00" {
		t.Fatalf("minute min = %s", minute.MinAt)
	}
	pastHour := ledger.Series(trafficVolumeRangeMinute, selected)
	if pastHour.Total != 7 || pastHour.Current != 7 || pastHour.Points[15].Download != 7 {
		t.Fatalf("selected hour = %#v", pastHour)
	}
	if _, ok := ledger.minutes[truncateMinute(older).Unix()]; ok {
		t.Fatal("minutes older than 24 hours should be dropped")
	}
	if got := ledger.hours[truncateHour(older).Unix()]; got != 99 {
		t.Fatalf("hourly archive should keep older totals: %d", got)
	}
}

func TestTrafficHistoryKeepsTenYearsOfMonthlyArchive(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	ledger := newTrafficHistoryLedger(filepath.Join(t.TempDir(), "traffic-history.json"), loc)
	now := time.Date(2026, 11, 25, 12, 0, 0, 0, loc)
	ledger.now = func() time.Time { return now }
	kept := time.Date(2017, 3, 8, 10, 0, 0, 0, loc)
	dropped := time.Date(2016, 6, 2, 10, 0, 0, 0, loc)
	ledger.Add(kept, 22)
	ledger.Add(dropped, 11)

	year := ledger.Series(trafficVolumeRangeMonth, kept)
	if year.At.Year() != 2017 || year.Total != 22 || year.Points[2].Download != 22 {
		t.Fatalf("selected year = %#v", year)
	}
	if _, ok := ledger.days[truncateDay(dropped).Unix()]; ok {
		t.Fatal("days older than 10 years should be dropped")
	}
	if _, ok := ledger.hours[truncateHour(dropped).Unix()]; ok {
		t.Fatal("hours older than 10 years should be dropped")
	}
}

func TestTrafficHistoryKeepsThreeMonthsOfHourlyDetail(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	ledger := newTrafficHistoryLedger(filepath.Join(t.TempDir(), "traffic-history.json"), loc)
	now := time.Date(2026, 11, 25, 12, 0, 0, 0, loc)
	ledger.now = func() time.Time { return now }
	within := time.Date(2026, 8, 25, 8, 0, 0, 0, loc)
	older := time.Date(2026, 8, 24, 8, 0, 0, 0, loc)
	ledger.Add(within, 100)
	ledger.Add(older, 200)

	hour := ledger.Series(trafficVolumeRangeHour, within)
	if hour.MinAt.Format("2006-01-02") != "2026-08-25" || hour.Total != 100 {
		t.Fatalf("hourly window = %#v", hour)
	}
	if _, ok := ledger.hours[truncateHour(older).Unix()]; ok {
		t.Fatal("hours older than 3 months should roll into daily totals")
	}
	if got := ledger.days[truncateDay(older).Unix()]; got != 200 {
		t.Fatalf("rolled daily total = %d", got)
	}
}

func TestTrafficHistoryPersistsHourlyBuckets(t *testing.T) {
	path := filepath.Join(t.TempDir(), "traffic-history.json")
	loc := time.UTC
	first := newTrafficHistoryLedger(path, loc)
	now := time.Now().UTC().Truncate(time.Hour)
	first.now = func() time.Time { return now }
	first.Add(now, 42)
	if err := first.Flush(); err != nil {
		t.Fatal(err)
	}
	second := newTrafficHistoryLedger(path, loc)
	second.now = func() time.Time { return now }
	series := second.Series(trafficVolumeRangeHour, now)
	if series.Current != 42 || series.Total != 42 {
		t.Fatalf("reloaded = %#v", series)
	}
}

func TestTrafficHistoryEndpointReturnsRolledSeries(t *testing.T) {
	server := newTestServer(t)
	now := time.Now()
	server.trafficHistory.Add(now, 8_000_000)
	response := performAuthorized(server, http.MethodGet, "/api/v1/traffic-history?range=hour", nil)
	if response.Code != http.StatusOK {
		t.Fatalf("history status=%d body=%s", response.Code, response.Body.String())
	}
	var payload TrafficVolumeHistory
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Range != trafficVolumeRangeHour || len(payload.Points) != 24 || payload.Current != 8_000_000 || payload.Total != 8_000_000 {
		t.Fatalf("history = %#v", payload)
	}
	picked := time.Now().AddDate(0, -1, 0)
	selected := performAuthorized(server, http.MethodGet, "/api/v1/traffic-history?range=day&at="+picked.Format("2006-01"), nil)
	if selected.Code != http.StatusOK {
		t.Fatalf("selected status=%d body=%s", selected.Code, selected.Body.String())
	}
	var month TrafficVolumeHistory
	if err := json.Unmarshal(selected.Body.Bytes(), &month); err != nil {
		t.Fatal(err)
	}
	if month.Range != trafficVolumeRangeDay || month.At.Month() != picked.Month() || len(month.Points) < 28 {
		t.Fatalf("selected month = %#v", month)
	}
	invalid := performAuthorized(server, http.MethodGet, "/api/v1/traffic-history?range=week", nil)
	if invalid.Code != http.StatusBadRequest {
		t.Fatalf("invalid range status=%d", invalid.Code)
	}
}

func TestTrafficRateSamplerCountsProxyDownloadDelta(t *testing.T) {
	sampler := newTrafficRateSampler()
	now := time.Date(2026, 11, 25, 10, 0, 0, 0, time.UTC)
	first := mihomo.ConnectionsSnapshot{Connections: []mihomo.Connection{
		{ID: "proxy", Download: 1000, Chains: []string{"流媒体组", "美国-02"}},
		{ID: "direct", Download: 400, Chains: []string{"DIRECT"}},
	}}
	firstResponse := DeviceTrafficResponse{}
	if got := sampler.annotate(&firstResponse, first, newGatewayLocalIdentity("", mihomo.TUNRuntimeState{}), now); got != 0 {
		t.Fatalf("baseline delta=%d", got)
	}
	second := mihomo.ConnectionsSnapshot{Connections: []mihomo.Connection{
		{ID: "proxy", Download: 6000, Chains: []string{"流媒体组", "美国-02"}},
		{ID: "direct", Download: 1400, Chains: []string{"DIRECT"}},
	}}
	secondResponse := DeviceTrafficResponse{}
	if got := sampler.annotate(&secondResponse, second, newGatewayLocalIdentity("", mihomo.TUNRuntimeState{}), now.Add(2*time.Second)); got != 5000 {
		t.Fatalf("proxy delta=%d", got)
	}
}

func TestIsProxyConnectionUsesLeafOutbound(t *testing.T) {
	if !isProxyConnection(mihomo.Connection{Chains: []string{"Proxy", "edge"}}) {
		t.Fatal("expected proxy leaf")
	}
	if isProxyConnection(mihomo.Connection{Chains: []string{"DIRECT"}}) {
		t.Fatal("DIRECT should be excluded")
	}
	if isProxyConnection(mihomo.Connection{}) {
		t.Fatal("empty chain should be excluded")
	}
}
