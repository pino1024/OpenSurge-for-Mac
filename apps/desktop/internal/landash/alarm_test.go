package landash

import "testing"

func TestAlarmAreaSplitsCityAndDistrict(t *testing.T) {
	loc := Place{Name: "深圳", Region: "广东"}
	cityWide := alarmArea(cmaAlarm{Title: "广东省深圳市发布森林火险黄色预警", Headline: "深圳市气象台发布森林火险黄色预警[III级/较重]"}, loc)
	if cityWide != "全市" {
		t.Fatalf("city=%s", cityWide)
	}
	nanshan := alarmArea(cmaAlarm{Title: "广东省深圳市南山区发布暴雨橙色预警", Headline: "南山区气象台发布暴雨橙色预警[II级/严重]"}, loc)
	if nanshan != "南山区" {
		t.Fatalf("nanshan=%s", nanshan)
	}
}

func TestPickAlarmsGroupsDistricts(t *testing.T) {
	loc := Place{Name: "深圳", Region: "广东"}
	board := pickAlarms([]cmaAlarm{
		{Title: "广东省深圳市发布森林火险黄色预警", Headline: "深圳市气象台发布森林火险黄色预警", Effective: "2026/11/28 12:00"},
		{Title: "广东省深圳市南山区发布暴雨橙色预警", Headline: "南山区气象台发布暴雨橙色预警", Effective: "2026/11/28 18:00"},
		{Title: "广东省广州市发布大风蓝色预警", Headline: "广州市气象台发布大风蓝色预警", Effective: "2026/11/28 18:00"},
	}, loc)
	if board.Level != "orange" || board.Text == "无预警" {
		t.Fatalf("summary=%+v", board)
	}
	byName := map[string]AlertArea{}
	for _, area := range board.Areas {
		byName[area.Name] = area
	}
	if byName["南山区"].Level != "orange" || len(byName["南山区"].Items) != 1 {
		t.Fatalf("nanshan=%+v", byName["南山区"])
	}
	if byName["全市"].Level != "yellow" {
		t.Fatalf("city=%+v", byName["全市"])
	}
	if byName["福田区"].Level != "" {
		t.Fatalf("empty futian should have no level: %+v", byName["福田区"])
	}
	if _, ok := byName["广州市"]; ok {
		t.Fatal("guangzhou leaked into shenzhen board")
	}
}
