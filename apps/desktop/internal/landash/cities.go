package landash

import (
	_ "embed"
	"encoding/json"
	"sort"
	"strconv"
	"strings"
	"sync"
)

//go:embed cities.json
var citiesJSON []byte

type city struct {
	Name   string  `json:"name"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
	PY     string  `json:"py"`
	ZX     string  `json:"zx"`
	Region string  `json:"region"`
	Rank   int     `json:"rank"`
}

type Place struct {
	Name   string  `json:"name"`
	Region string  `json:"region,omitempty"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
}

var (
	citiesOnce sync.Once
	allCities  []city
)

func cities() []city {
	citiesOnce.Do(func() { _ = json.Unmarshal(citiesJSON, &allCities) })
	return allCities
}

func localMatches(query string) []Place {
	raw := strings.TrimSpace(query)
	if raw == "" {
		return nil
	}
	q := strings.ToLower(raw)
	latin := true
	for _, r := range q {
		if r < 'a' || r > 'z' {
			latin = false
			break
		}
	}
	var hits []city
	for _, item := range cities() {
		if strings.Contains(item.Name, raw) || strings.Contains(item.Region, raw) {
			hits = append(hits, item)
			continue
		}
		if !latin {
			continue
		}
		if item.ZX == q || strings.HasPrefix(item.ZX, q) || strings.HasPrefix(item.PY, q) {
			hits = append(hits, item)
		}
	}
	sort.SliceStable(hits, func(i, j int) bool {
		a, b := hits[i], hits[j]
		aExact := boolNum(a.ZX == q || a.PY == q || a.Name == raw)
		bExact := boolNum(b.ZX == q || b.PY == q || b.Name == raw)
		if aExact != bExact {
			return aExact > bExact
		}
		aPre, bPre := boolNum(strings.HasPrefix(a.ZX, q)), boolNum(strings.HasPrefix(b.ZX, q))
		if aPre != bPre {
			return aPre > bPre
		}
		if a.Rank != b.Rank {
			return a.Rank < b.Rank
		}
		return a.Name < b.Name
	})
	if len(hits) > 12 {
		hits = hits[:12]
	}
	out := make([]Place, 0, len(hits))
	for _, item := range hits {
		out = append(out, Place{Name: item.Name, Region: item.Region, Lat: item.Lat, Lon: item.Lon})
	}
	return out
}

func boolNum(v bool) int {
	if v {
		return 1
	}
	return 0
}

func placeID(p Place) string {
	return p.Name + ":" + strconv.FormatFloat(p.Lat, 'f', 2, 64) + "," + strconv.FormatFloat(p.Lon, 'f', 2, 64)
}

func firstField(name string) string {
	for _, sep := range []string{"·", ",", "，", " "} {
		if i := strings.Index(name, sep); i > 0 {
			return name[:i]
		}
	}
	return name
}

func token(name string) string {
	name = firstField(strings.TrimSpace(name))
	for _, suffix := range []string{"市", "省", "自治区", "特别行政区"} {
		name = strings.TrimSuffix(name, suffix)
	}
	return name
}
