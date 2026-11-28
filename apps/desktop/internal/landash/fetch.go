package landash

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var httpClient = &http.Client{Timeout: 12 * time.Second}

type cacheEntry struct {
	at   time.Time
	data any
}

var (
	fetchMu      sync.Mutex
	weatherCache = map[string]cacheEntry{}
	geoCache     = map[string]cacheEntry{}
	alarmCache   cacheEntry
)

func cached(store map[string]cacheEntry, key string, ttl time.Duration) (any, bool) {
	fetchMu.Lock()
	defer fetchMu.Unlock()
	hit, ok := store[key]
	if !ok || time.Since(hit.at) > ttl {
		return nil, false
	}
	return hit.data, true
}

func remember(store map[string]cacheEntry, key string, data any) {
	fetchMu.Lock()
	defer fetchMu.Unlock()
	store[key] = cacheEntry{at: time.Now(), data: data}
}

func getJSON(rawURL string, headers map[string]string, dest any) error {
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return err
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return fmt.Errorf("http %d", res.StatusCode)
	}
	return json.Unmarshal(body, dest)
}

func fetchWeather(lat, lon float64) (any, error) {
	key := fmt.Sprintf("%.3f,%.3f:p14f16d3", lat, lon)
	if hit, ok := cached(weatherCache, key, 10*time.Minute); ok {
		return hit, nil
	}
	query := url.Values{
		"latitude":      {strconv.FormatFloat(lat, 'f', -1, 64)},
		"longitude":     {strconv.FormatFloat(lon, 'f', -1, 64)},
		"current":       {"temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day"},
		"hourly":        {"temperature_2m,weather_code,precipitation_probability"},
		"daily":         {"weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max"},
		"timezone":      {"auto"},
		"past_days":     {"14"},
		"forecast_days": {"16"},
	}
	var data any
	if err := getJSON("https://api.open-meteo.com/v1/forecast?"+query.Encode(), nil, &data); err != nil {
		return nil, err
	}
	remember(weatherCache, key, data)
	return data, nil
}

func guessLocation() Place {
	var data struct {
		City   string `json:"city"`
		Region string `json:"region"`
		Loc    string `json:"loc"`
	}
	if getJSON("https://ipinfo.io/json", nil, &data) == nil {
		parts := strings.Split(data.Loc, ",")
		if len(parts) == 2 {
			lat, _ := strconv.ParseFloat(parts[0], 64)
			lon, _ := strconv.ParseFloat(parts[1], 64)
			if lat != 0 || lon != 0 {
				city := data.City
				if city == "Shenzhen" {
					city = "深圳"
				}
				region := data.Region
				if region == "Guangdong" {
					region = "广东"
				}
				name := city
				if region != "" {
					name = strings.Trim(city+" · "+region, " ·")
				}
				if name == "" {
					name = "当前位置"
				}
				return Place{Name: name, Region: region, Lat: lat, Lon: lon}
			}
		}
	}
	return Place{Name: "深圳", Region: "广东", Lat: 22.5431, Lon: 114.0579}
}

func mapRemote(item map[string]any) Place {
	name, _ := item["name"].(string)
	lat, _ := item["latitude"].(float64)
	lon, _ := item["longitude"].(float64)
	admin, _ := item["admin1"].(string)
	country, _ := item["country"].(string)
	region := strings.Trim(strings.Join(filterEmpty(admin, country), " · "), " ·")
	return Place{Name: name, Region: region, Lat: lat, Lon: lon}
}

func filterEmpty(values ...string) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		if value != "" {
			out = append(out, value)
		}
	}
	return out
}

func searchPlaces(query string) []Place {
	q := strings.TrimSpace(query)
	if q == "" {
		return nil
	}
	if hit, ok := cached(geoCache, "s:"+q, 6*time.Hour); ok {
		return hit.([]Place)
	}
	local := localMatches(q)
	latin := true
	for _, r := range strings.ToLower(q) {
		if r < 'a' || r > 'z' {
			latin = false
			break
		}
	}
	var remote []Place
	if !latin {
		u := "https://geocoding-api.open-meteo.com/v1/search?" + url.Values{"name": {q}, "count": {"8"}, "language": {"zh"}, "format": {"json"}}.Encode()
		var data struct {
			Results []map[string]any `json:"results"`
		}
		if getJSON(u, nil, &data) == nil {
			for _, item := range data.Results {
				place := mapRemote(item)
				if place.Name != "" {
					remote = append(remote, place)
				}
			}
		}
	}
	seen := map[string]bool{}
	out := make([]Place, 0, 12)
	for _, item := range append(local, remote...) {
		id := placeID(item)
		if seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, item)
		if len(out) == 12 {
			break
		}
	}
	remember(geoCache, "s:"+q, out)
	return out
}

func reversePlace(lat, lon float64) Place {
	key := fmt.Sprintf("r:%.3f,%.3f", lat, lon)
	if hit, ok := cached(geoCache, key, 6*time.Hour); ok {
		return hit.(Place)
	}
	u := "https://geocoding-api.open-meteo.com/v1/reverse?" + url.Values{
		"latitude":  {strconv.FormatFloat(lat, 'f', -1, 64)},
		"longitude": {strconv.FormatFloat(lon, 'f', -1, 64)},
		"language":  {"zh"},
		"format":    {"json"},
	}.Encode()
	var data struct {
		Results []map[string]any `json:"results"`
	}
	place := Place{Name: "当前位置", Lat: lat, Lon: lon}
	if getJSON(u, nil, &data) == nil && len(data.Results) > 0 {
		mapped := mapRemote(data.Results[0])
		if mapped.Name != "" {
			mapped.Lat, mapped.Lon = lat, lon
			place = mapped
		}
	}
	remember(geoCache, key, place)
	return place
}

type AlertItem struct {
	Text  string `json:"text"`
	Level string `json:"level"`
	At    string `json:"at,omitempty"`
}

type AlertArea struct {
	Name  string      `json:"name"`
	Level string      `json:"level"`
	Items []AlertItem `json:"items"`
}

type AlertBoard struct {
	Text  string      `json:"text"`
	Level string      `json:"level"`
	Areas []AlertArea `json:"areas"`
}

type cmaAlarm struct {
	Title     string  `json:"title"`
	Headline  string  `json:"headline"`
	Type      string  `json:"type"`
	Effective string  `json:"effective"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

func fetchAlarms() []cmaAlarm {
	fetchMu.Lock()
	if time.Since(alarmCache.at) < 5*time.Minute {
		if list, ok := alarmCache.data.([]cmaAlarm); ok {
			fetchMu.Unlock()
			return list
		}
	}
	fetchMu.Unlock()
	var data struct {
		Data []cmaAlarm `json:"data"`
	}
	headers := map[string]string{
		"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
		"Referer":    "https://weather.cma.cn/",
	}
	if getJSON("https://weather.cma.cn/api/map/alarm", headers, &data) != nil {
		fetchMu.Lock()
		list, _ := alarmCache.data.([]cmaAlarm)
		fetchMu.Unlock()
		return list
	}
	fetchMu.Lock()
	alarmCache = cacheEntry{at: time.Now(), data: data.Data}
	fetchMu.Unlock()
	return data.Data
}

var (
	labelRe    = regexp.MustCompile(`发布(.{2,16}?(?:红|橙|黄|蓝)色(?:预警)?)`)
	kindRe     = regexp.MustCompile(`台风|暴雨|暴雪|大风|大雾|寒潮|高温|霜冻|冰雹|雷电|沙尘暴|霾|道路结冰|森林火险|干旱`)
	areaTailRe = regexp.MustCompile(`^(.{1,12}?(?:新区|矿区|自治县|区|县|旗|市|镇|街道))`)
)

func alarmLabel(item cmaAlarm) string {
	src := item.Headline + " " + item.Title
	if hit := labelRe.FindStringSubmatch(src); len(hit) > 1 {
		text := strings.TrimSpace(hit[1])
		text = strings.Split(text, "信号")[0]
		text = strings.Split(text, "[")[0]
		text = strings.ReplaceAll(text, "预警预警", "预警")
		return strings.TrimSpace(text)
	}
	color := levelColorCN(alarmLevel(item))
	kind := "气象"
	if hit := kindRe.FindString(src); hit != "" {
		kind = hit
	}
	return kind + color + "预警"
}

func alarmLevel(item cmaAlarm) string {
	src := item.Headline + item.Title
	switch {
	case strings.Contains(src, "红色"):
		return "red"
	case strings.Contains(src, "橙色"):
		return "orange"
	case strings.Contains(src, "黄色"):
		return "yellow"
	case strings.Contains(src, "蓝色"):
		return "blue"
	}
	if n := len(item.Type); n > 0 {
		switch item.Type[n-1] {
		case '1':
			return "red"
		case '2':
			return "orange"
		case '3':
			return "yellow"
		case '4':
			return "blue"
		}
	}
	return "yellow"
}

func levelRank(level string) int {
	switch level {
	case "red":
		return 4
	case "orange":
		return 3
	case "yellow":
		return 2
	case "blue":
		return 1
	default:
		return 0
	}
}

func levelColorCN(level string) string {
	switch level {
	case "red":
		return "红色"
	case "orange":
		return "橙色"
	case "blue":
		return "蓝色"
	default:
		return "黄色"
	}
}

func alarmRelated(item cmaAlarm, loc Place) bool {
	title := item.Title + item.Headline
	city := token(loc.Name)
	return len([]rune(city)) >= 2 && strings.Contains(title, city)
}

func alarmArea(item cmaAlarm, loc Place) string {
	city := token(loc.Name)
	src := item.Title + item.Headline
	idx := strings.Index(src, city)
	if idx < 0 {
		return "全市"
	}
	rest := src[idx+len(city):]
	rest = strings.TrimPrefix(rest, "市")
	if strings.HasPrefix(rest, "发布") || strings.HasPrefix(rest, "气象台") || strings.HasPrefix(rest, "气象局") {
		return "全市"
	}
	if hit := areaTailRe.FindStringSubmatch(rest); len(hit) > 1 {
		return canonicalArea(loc.Name, hit[1])
	}
	return "全市"
}

func pickAlarms(list []cmaAlarm, loc Place) AlertBoard {
	grouped := map[string]map[string]AlertItem{}
	for _, item := range list {
		if !alarmRelated(item, loc) {
			continue
		}
		area := alarmArea(item, loc)
		level := alarmLevel(item)
		text := alarmLabel(item)
		byKind := grouped[area]
		if byKind == nil {
			byKind = map[string]AlertItem{}
			grouped[area] = byKind
		}
		prev, ok := byKind[text]
		if !ok || item.Effective > prev.At {
			byKind[text] = AlertItem{Text: text, Level: level, At: item.Effective}
		}
	}
	names := append([]string{"全市"}, cityDistricts[token(loc.Name)]...)
	seen := map[string]bool{"全市": true}
	for _, name := range names {
		seen[name] = true
	}
	for name := range grouped {
		if !seen[name] {
			names = append(names, name)
			seen[name] = true
		}
	}
	areas := make([]AlertArea, 0, len(names))
	var worst AlertItem
	hitAreas := 0
	for _, name := range names {
		items := mapValues(grouped[name])
		sort.Slice(items, func(i, j int) bool { return levelRank(items[i].Level) > levelRank(items[j].Level) })
		level := ""
		if len(items) > 0 {
			level = items[0].Level
			hitAreas++
			if levelRank(level) > levelRank(worst.Level) {
				worst = items[0]
			}
		}
		if name == "全市" && len(items) == 0 && len(cityDistricts[token(loc.Name)]) > 0 {
			continue
		}
		areas = append(areas, AlertArea{Name: name, Level: level, Items: items})
	}
	text, level := "无预警", ""
	if worst.Text != "" {
		level = worst.Level
		text = worst.Text
		if hitAreas > 1 {
			text = worst.Text + " · " + strconv.Itoa(hitAreas) + "区"
		}
	}
	return AlertBoard{Text: text, Level: level, Areas: areas}
}

func mapValues(in map[string]AlertItem) []AlertItem {
	if len(in) == 0 {
		return nil
	}
	out := make([]AlertItem, 0, len(in))
	for _, item := range in {
		out = append(out, item)
	}
	return out
}
