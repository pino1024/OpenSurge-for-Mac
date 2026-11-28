package landash

import (
	"context"
	"embed"
	"encoding/json"
	"io/fs"
	"net/http"
	"strconv"
	"strings"
	"time"

	"open-mihomo-gateway/apps/desktop/internal/fan"
)

//go:embed web
var webFS embed.FS

func (s *Server) handler() http.Handler {
	static, err := fs.Sub(webFS, "web")
	if err != nil {
		static = webFS
	}
	files := http.FileServer(http.FS(static))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		switch r.URL.Path {
		case "/api/health":
			page, seq := boardView()
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "locked": screenLocked(), "page": page, "page_seq": seq})
		case "/api/geo":
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "results": searchPlaces(r.URL.Query().Get("q"))})
		case "/api/state":
			s.writeState(w, r)
		case "/api/calendar":
			s.writeCalendar(w, r)
		case "/api/host":
			writeJSON(w, http.StatusOK, currentHost())
		case "/api/traffic":
			s.writeTraffic(w, r)
		case "/api/proxy":
			s.writeProxy(w, r)
		case "/api/fan":
			s.writeFan(w, r)
		default:
			if r.URL.Path == "/" && r.URL.RawQuery == "" {
				http.Redirect(w, r, "/?v=pack6", http.StatusFound)
				return
			}
			w.Header().Set("Cache-Control", "no-store")
			files.ServeHTTP(w, r)
		}
	})
}

func (s *Server) writeState(w http.ResponseWriter, r *http.Request) {
	lat, _ := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	lon, _ := strconv.ParseFloat(r.URL.Query().Get("lon"), 64)
	place := strings.TrimSpace(r.URL.Query().Get("place"))
	var loc Place
	if lat != 0 || lon != 0 {
		loc = Place{Name: place, Lat: lat, Lon: lon}
		if place == "" {
			named := reversePlace(lat, lon)
			named.Lat, named.Lon = lat, lon
			loc = named
		}
	} else {
		loc = guessLocation()
	}
	var weather any
	weatherError := ""
	if data, err := fetchWeather(loc.Lat, loc.Lon); err != nil {
		weatherError = err.Error()
	} else {
		weather = data
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":           true,
		"location":     loc,
		"weather":      weather,
		"weatherError": weatherError,
		"alerts":       pickAlarms(fetchAlarms(), loc),
		"events":       []any{},
	})
}

func (s *Server) writeCalendar(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodDelete {
		writeJSON(w, http.StatusOK, deleteDashEvent(r.URL.Query().Get("id")))
		return
	}
	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		var payload struct {
			Title   string  `json:"title"`
			Start   string  `json:"start"`
			Minutes float64 `json:"minutes"`
			Alarm   *bool   `json:"alarm"`
			Repeat  string  `json:"repeat"`
			Series  string  `json:"series"`
		}
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
			return
		}
		start, err := parseEventStart(payload.Start)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_start"})
			return
		}
		alarm := true
		if payload.Alarm != nil {
			alarm = *payload.Alarm
		}
		writeJSON(w, http.StatusOK, createDashEvent(payload.Title, start, payload.Minutes, alarm, payload.Repeat, payload.Series))
		return
	}
	from, _ := time.ParseInLocation("2006-01-02", r.URL.Query().Get("from"), time.Local)
	to, _ := time.ParseInLocation("2006-01-02", r.URL.Query().Get("to"), time.Local)
	out := loadCalendar(from, to)
	if r.URL.Query().Get("dash") == "1" {
		out.Events = collapseDashSeries(out.Events)
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) writeTraffic(w http.ResponseWriter, r *http.Request) {
	kind := strings.TrimSpace(r.URL.Query().Get("range"))
	if kind == "" {
		kind = "hour"
	}
	writeJSON(w, http.StatusOK, trafficFor(kind, strings.TrimSpace(r.URL.Query().Get("at"))))
}

func (s *Server) writeProxy(w http.ResponseWriter, r *http.Request) {
	c := currentControl()
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		var payload struct {
			Enabled *bool `json:"enabled"`
		}
		if json.NewDecoder(r.Body).Decode(&payload) != nil || payload.Enabled == nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
			return
		}
		if c.SetProxy == nil {
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": "unavailable"})
			return
		}
		raw, err := c.SetProxy(ctx, *payload.Enabled)
		writeControlJSON(w, raw, err)
		return
	}
	if c.Proxy == nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": "unavailable"})
		return
	}
	raw, err := c.Proxy(ctx)
	writeControlJSON(w, raw, err)
}

func (s *Server) writeFan(w http.ResponseWriter, r *http.Request) {
	path, err := fan.Path()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": "unavailable"})
		return
	}
	if r.Method == http.MethodPost {
		r.Body = http.MaxBytesReader(w, r.Body, 4096)
		var payload fan.Config
		if json.NewDecoder(r.Body).Decode(&payload) != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "bad_json"})
			return
		}
		if err := fan.Save(path, payload); err != nil {
			writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": err.Error()})
			return
		}
	}
	cfg, err := fan.Load(path)
	if err != nil {
		cfg = fan.Default()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"visible": cfg.Visible,
		"enabled": cfg.Enabled,
		"points":  cfg.Points,
	})
}

func writeControlJSON(w http.ResponseWriter, raw json.RawMessage, err error) {
	if err != nil || len(raw) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": "unavailable"})
		return
	}
	var out map[string]any
	if json.Unmarshal(raw, &out) != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": "unavailable"})
		return
	}
	out["ok"] = true
	writeJSON(w, http.StatusOK, out)
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
