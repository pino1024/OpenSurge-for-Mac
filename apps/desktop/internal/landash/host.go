package landash

import (
	"sync"
	"time"
)

type HostSnapshot struct {
	OK             bool      `json:"ok"`
	Download       int64     `json:"download"`
	DownloadOK     bool      `json:"download_ok"`
	DownloadHist   []int64   `json:"download_history"`
	CPU            float64   `json:"cpu"`
	CPUOK          bool      `json:"cpu_ok"`
	Memory         float64   `json:"memory"`
	MemoryOK       bool      `json:"memory_ok"`
	Disk           float64   `json:"disk"`
	DiskOK         bool      `json:"disk_ok"`
	Temperature    float64   `json:"temperature"`
	TempOK         bool      `json:"temperature_ok"`
	FanRPM         float64   `json:"fan_rpm"`
	FanOK          bool      `json:"fan_ok"`
	FanMin         float64   `json:"fan_min"`
	FanMax         float64   `json:"fan_max"`
	ControlTemp    float64   `json:"control_temp"`
	ControlPercent float64   `json:"control_percent"`
	ControlOK      bool      `json:"control_ok"`
	ControlActive  bool      `json:"control_active"`
	Cores          []float64 `json:"cores"`
	CoreTemps      []float64 `json:"core_temps"`
	PowerTemp      float64   `json:"power_temp"`
	GPUTemp        float64   `json:"gpu_temp"`
	PerfTemp       float64   `json:"perf_temp"`
	GPU            float64   `json:"gpu"`
	GPUOK          bool      `json:"gpu_ok"`
	GPURenderer    float64   `json:"gpu_renderer"`
	GPUTiler       float64   `json:"gpu_tiler"`
	GPUMemory      float64   `json:"gpu_memory"`
	GPUMemoryOK    bool      `json:"gpu_memory_ok"`
	NPU            float64   `json:"npu"`
	NPUOK          bool      `json:"npu_ok"`
	MemoryUsed     int64     `json:"memory_used"`
	MemoryTotal    int64     `json:"memory_total"`
	DiskUsed       int64     `json:"disk_used"`
	DiskTotal      int64     `json:"disk_total"`
	Traffic        any       `json:"traffic,omitempty"`
}

var (
	hostMu     sync.Mutex
	hostSnap   = HostSnapshot{OK: false, Cores: []float64{}, CoreTemps: []float64{}, DownloadHist: []int64{}}
	hostCancel chan struct{}
	hostSource func() HostSnapshot
)

func SetHostSource(fn func() HostSnapshot) {
	hostMu.Lock()
	hostSource = fn
	hostMu.Unlock()
}

func currentHost() HostSnapshot {
	hostMu.Lock()
	out := copyHost(hostSnap)
	hostMu.Unlock()
	out.Traffic = currentTraffic()
	return out
}

func copyHost(sample HostSnapshot) HostSnapshot {
	out := sample
	out.Cores = append([]float64(nil), sample.Cores...)
	out.CoreTemps = append([]float64(nil), sample.CoreTemps...)
	out.DownloadHist = append([]int64(nil), sample.DownloadHist...)
	if out.Cores == nil {
		out.Cores = []float64{}
	}
	if out.CoreTemps == nil {
		out.CoreTemps = []float64{}
	}
	if out.DownloadHist == nil {
		out.DownloadHist = []int64{}
	}
	return out
}

func startHostSampler() {
	hostMu.Lock()
	if hostCancel != nil {
		hostMu.Unlock()
		return
	}
	done := make(chan struct{})
	hostCancel = done
	hostMu.Unlock()
	go runHostSampler(done)
}

func stopHostSampler() {
	hostMu.Lock()
	done := hostCancel
	hostCancel = nil
	hostMu.Unlock()
	if done != nil {
		close(done)
	}
}

func runHostSampler(done <-chan struct{}) {
	hist := make([]int64, 0, 60)
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			hostMu.Lock()
			src := hostSource
			hostMu.Unlock()
			if src == nil {
				continue
			}
			sample := src()
			if sample.DownloadOK {
				hist = append(hist, sample.Download)
				if len(hist) > 60 {
					hist = append([]int64(nil), hist[len(hist)-60:]...)
				}
			}
			sample.DownloadHist = hist
			hostMu.Lock()
			hostSnap = copyHost(sample)
			hostMu.Unlock()
		}
	}
}
