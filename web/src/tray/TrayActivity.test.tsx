// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../api'
import { desktopAction } from '../desktop'
import { activateLanguage, prepareLanguage } from '../i18n'
import type { DeviceTraffic, DeviceTrafficRow, TrafficVolumeHistory, TrafficVolumeRange } from '../types'
import { TrayActivity } from './TrayActivity'

vi.mock('../api', () => ({ api: { proxyEnabled: vi.fn(), setProxyEnabled: vi.fn(), setUIPreferences: vi.fn(), trafficHistory: vi.fn() } }))
vi.mock('../desktop', () => ({ desktopAction: vi.fn() }))
const row = (key: string, name: string, rate: number, connections = 1): DeviceTrafficRow => ({ key, name, ip: '192.0.2.20', mac: '', identity_source: 'registered_static', online: true, active_connections: connections, upload: 0, download: 0, upload_rate: 0, download_rate: rate })
const fixture: DeviceTraffic = {
 schema_version: 1, revision: 'sample', sampled_at: '', scope: 'active_sessions',
 gateway_local: { ...row('gateway-local', 'Mac', 1_000_000, 4), identity_source: 'gateway_local' },
 devices: [row('device:tv', 'Apple TV', 8_000_000, 3), row('device:ps5', 'PS5', 3_000_000, 2), row('device:idle', 'Idle phone', 0, 0)],
 totals: { devices: 3, active_connections: 5, upload: 0, download: 0, upload_rate: 0, download_rate: 11_000_000 },
 gateway_rates: { upload: 100_000, download: 12_000_000 }, unidentified_device_connections: 0, unclassified_connections: 1, unmatched_connections: 0,
}
const mebibyte = 1024 * 1024
function volumeFixture(range: TrafficVolumeRange = 'hour', current = 10 * mebibyte): TrafficVolumeHistory {
 const count = range === 'month' ? 12 : range === 'day' ? 30 : range === 'minute' ? 60 : 24
 const step = range === 'month' ? 30 * 86_400_000 : range === 'day' ? 86_400_000 : range === 'minute' ? 60_000 : 3_600_000
 const now = new Date()
 const points = Array.from({ length: count }, (_, index) => ({
  start: new Date(Date.now() - (count - 1 - index) * step).toISOString(),
  download: index === count - 1 ? current : mebibyte,
 }))
 return {
  schema_version: 1, range, unit: range, at: now.toISOString(),
  min_at: (range === 'month' ? new Date(now.getFullYear() - 9, 0, 1) : new Date(now.getFullYear(), now.getMonth() - 11, 1)).toISOString(),
  max_at: now.toISOString(),
  points, total: points.reduce((sum, point) => sum + point.download, 0), current,
 }
}
beforeEach(async () => {
 await prepareLanguage('en'); activateLanguage('en')
 vi.useFakeTimers()
 vi.mocked(desktopAction).mockImplementation(async action => {
  if (action === 'host-meters') return { download: 12_000_000, download_ok: true, cpu: 18, cpu_ok: true, memory: 27, memory_ok: true, disk: 41, disk_ok: true, temperature: 56, temperature_ok: true, fan_rpm: 1200, fan_ok: true, fan_visible: true, fan_min: 1000, fan_max: 4900, cores: [10, 40, 80], core_temps: [41.2, 55.6, 60.4], power_temp: 54.2, gpu_temp: 43.4, perf_temp: 44.1, gpu: 8, gpu_ok: true, gpu_renderer: 6, gpu_tiler: 3, gpu_memory: 29, gpu_memory_ok: true, npu: 0, npu_ok: true, memory_used: 4.5 * 1_073_741_824, memory_total: 16 * 1_073_741_824, disk_used: 205_000_000_000, disk_total: 500_000_000_000 }
  return { traffic: { ...fixture, sampled_at: new Date().toISOString() }, failed: false, history: [
   { time: Date.now() - 2000, ...fixture.gateway_rates }, { time: Date.now(), ...fixture.gateway_rates },
  ] }
 })
 const proxy = { schema_version: 1, enabled: true, mode: 'rule' as const, live: true }
 vi.mocked(api.proxyEnabled).mockResolvedValue(proxy)
 vi.mocked(api.setProxyEnabled).mockImplementation(async enabled => ({ ...proxy, enabled, mode: enabled ? 'rule' as const : 'direct' as const, live: true }))
 vi.mocked(api.setUIPreferences).mockResolvedValue({ schema_version: 1, language: 'en', device_aliases: {} })
 vi.mocked(api.trafficHistory).mockImplementation(async range => volumeFixture(range))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.resetAllMocks(); localStorage.clear(); delete window.__opensurgeWindowVisible; activateLanguage('zh-Hans') })

it('shows live rates, counts active downstream devices, and expands details before navigating', async () => {
 const open = vi.fn()
 await act(async () => { render(<TrayActivity gateway="running" onOpen={open} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 expect(screen.getByText('12 MB/s')).toBeTruthy()
 expect(screen.getByText('33 MB')).toBeTruthy()
 expect(document.querySelector('.tray-chart-y')?.textContent).toMatch(/10MB/)
 expect(document.querySelector('.tray-chart-peak-guide')).toBeTruthy()
 expect(screen.getByLabelText('Choose a day')).toBeTruthy()
 expect(screen.queryByText('Idle phone')).toBeNull()
 fireEvent.click(screen.getByRole('button', { name: /Active devices/ }))
 expect(screen.getByText('2 active LAN devices · 10 total connections')).toBeTruthy()
 const devices = screen.getAllByRole('button', { name: /^Device details: / })
 expect(devices[0].textContent).toContain('This Mac')
 fireEvent.click(screen.getByRole('button', { name: /View all/ }))
 expect(open).toHaveBeenCalledWith('dashboard', { section: 'active-devices' })
 open.mockClear()
 expect(screen.getByText('Enabled')).toBeTruthy()
 fireEvent.click(screen.getByRole('button', { name: 'Device details: Apple TV' }))
 expect(open).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button', { name: /connections for Apple TV/ }))
 expect(open).toHaveBeenCalledWith('connections', { owner: 'device:tv' })
 expect(document.body.textContent).not.toMatch(/[\u3400-\u9fff]/)
})

it('switches the chart between CPU, GPU, and network traffic', async () => {
 const open = vi.fn()
 await act(async () => { render(<TrayActivity gateway="running" onOpen={open} />) })
 const traffic = screen.getByRole('button', { name: 'Traffic' }) as HTMLButtonElement
 const cpu = screen.getByRole('button', { name: 'CPU' }) as HTMLButtonElement
 expect(cpu.getAttribute('aria-pressed')).toBe('true')
 expect(traffic.getAttribute('aria-pressed')).toBe('false')
 expect(screen.getByText('18%')).toBeTruthy()
 expect(screen.getByText('27%')).toBeTruthy()
 expect(screen.getByText('41%')).toBeTruthy()
 expect(screen.getByText('8%')).toBeTruthy()
 expect(screen.getByText('4.5GB')).toBeTruthy()
 expect(screen.getByText('205GB')).toBeTruthy()
 expect(screen.getByText('12M')).toBeTruthy()
 expect(screen.getByText('RAM')).toBeTruthy()
 expect(screen.getByText('SSD')).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'CPU usage' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'GPU usage' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'CPU temperature' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'Memory usage' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'Disk usage' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'Download rate' })).toBeTruthy()
 expect(screen.getByRole('switch', { name: 'Fan speed' })).toBeTruthy()
 expect(document.querySelectorAll('.tray-ring-card')).toHaveLength(4)
 expect(document.querySelectorAll('.tray-info-cell')).toHaveLength(3)
 expect(screen.getByRole('img', { name: 'Current usage of each core' })).toBeTruthy()
 expect(document.querySelectorAll('.cpu-bar')).toHaveLength(3)
 expect(screen.queryByText(/Current usage of each core ·/)).toBeNull()
 expect(screen.getByText('41°')).toBeTruthy()
 expect(screen.getAllByText('56°').length).toBeGreaterThanOrEqual(1)
 expect(screen.getByText('60°')).toBeTruthy()
 expect(document.querySelector('.cpu-groups')?.textContent).toBe('Power54°GPU43°CPU44°')
 expect(screen.queryByText('12 MB/s')).toBeNull()
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'GPU' })) })
 expect(screen.getByRole('img', { name: 'Accelerator usage' })).toBeTruthy()
 expect(document.querySelectorAll('.cpu-bar')).toHaveLength(5)
 expect(document.querySelector('.cpu-bars')?.textContent).toBe('GPURenderTilerVRAMNPU')
 expect(document.querySelector('.cpu-groups')).toBeNull()
 await act(async () => { fireEvent.click(traffic) })
 expect(screen.getByText('12 MB/s')).toBeTruthy()
 expect(screen.getByRole('button', { name: 'Hour' }).getAttribute('aria-pressed')).toBe('true')
 expect(screen.getByRole('switch', { name: 'CPU usage' })).toBeTruthy()
 expect(screen.getByText('18%')).toBeTruthy()
 await act(async () => { fireEvent.click(cpu) })
 expect(screen.getByText('18%')).toBeTruthy()
 expect(open).not.toHaveBeenCalled()
})

it('hides the fan speed when fan control is off', async () => {
 vi.mocked(desktopAction).mockImplementation(async action => {
  if (action === 'host-meters') return { cpu: 18, cpu_ok: true, memory: 27, memory_ok: true, temperature: 56, temperature_ok: true, fan_rpm: 1200, fan_ok: true, fan_visible: false, cores: [10, 40, 80] }
  return { traffic: { ...fixture, sampled_at: new Date().toISOString() }, failed: false, history: [] }
 })
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'CPU' })) })
 expect(screen.queryByText(/Current usage of each core ·/)).toBeNull()
 expect(screen.queryByText(/rpm/)).toBeNull()
})

it('turns the proxy on and off for this Mac and LAN devices without opening the desktop window', async () => {
 const open = vi.fn()
 await act(async () => { render(<TrayActivity gateway="running" onOpen={open} />) })
 const on = screen.getByRole('button', { name: 'On' }) as HTMLButtonElement
 const off = screen.getByRole('button', { name: 'Off' }) as HTMLButtonElement
 expect(on.disabled).toBe(true)
 expect(off.disabled).toBe(false)
 expect(on.getAttribute('aria-pressed')).toBe('true')
 await act(async () => { fireEvent.click(off) })
 expect(api.setProxyEnabled).toHaveBeenCalledWith(false)
 expect((screen.getByRole('button', { name: 'Off' }) as HTMLButtonElement).disabled).toBe(true)
 expect((screen.getByRole('button', { name: 'On' }) as HTMLButtonElement).disabled).toBe(false)
 expect(open).not.toHaveBeenCalled()
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'On' })) })
 expect(api.setProxyEnabled).toHaveBeenCalledWith(true)
 expect((screen.getByRole('button', { name: 'On' }) as HTMLButtonElement).disabled).toBe(true)
})

it('pauses renderer reads but displays retained native history immediately on reopening', async () => {
 const view = render(<TrayActivity gateway="running" onOpen={vi.fn()} showMeters={false} />)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
 expect(screen.getByText('12 MB/s')).toBeTruthy()
 window.__opensurgeWindowVisible = false
 const calls = vi.mocked(desktopAction).mock.calls.length
 await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
 expect(desktopAction).toHaveBeenCalledTimes(calls)
 window.__opensurgeWindowVisible = true
 await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
 expect(screen.queryByText('Loading traffic totals…')).toBeNull()
 expect(screen.getByText('12 MB/s')).toBeTruthy()
 expect(document.querySelectorAll('.download-bar').length).toBe(24)
 vi.mocked(desktopAction).mockResolvedValue({ traffic: null, history: null, failed: true })
 vi.mocked(api.trafficHistory).mockRejectedValue(new Error('offline'))
 await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
 expect(screen.getByText('Traffic unavailable')).toBeTruthy()
 expect(screen.queryByText('Apple TV')).toBeNull()
 expect(screen.queryByText('12 MB/s')).toBeNull()
 view.rerender(<TrayActivity gateway="stopped" onOpen={vi.fn()} showMeters={false} />)
 const stoppedCalls = vi.mocked(desktopAction).mock.calls.length
 await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
 expect(desktopAction).toHaveBeenCalledTimes(stoppedCalls)
})

it('renders cached traffic without waiting for a stalled proxy request', async () => {
 vi.mocked(api.proxyEnabled).mockReturnValue(new Promise(() => {}))
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} showMeters={false} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 expect(screen.getByText('12 MB/s')).toBeTruthy()
 expect(screen.getByText('Loading…')).toBeTruthy()
 await act(async () => { await vi.advanceTimersByTimeAsync(4000) })
  expect(desktopAction).toHaveBeenCalledTimes(4)
 expect(api.proxyEnabled).toHaveBeenCalledOnce()
})

it('does not turn the first baseline sample into a zero rate', async () => {
 let historyReads = 0
 vi.mocked(api.trafficHistory).mockImplementation(async range => {
  historyReads++
  if (historyReads === 1) return { schema_version: 1, range, unit: range, at: '', min_at: '', max_at: '', points: [], total: 0, current: 0 }
  return volumeFixture(range)
 })
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 expect(screen.getByText('Loading traffic totals…')).toBeTruthy()
 expect(screen.queryByText('33 MB')).toBeNull()
 await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
 expect(screen.getByText('33 MB')).toBeTruthy()
 expect(document.querySelector('.tray-traffic-reveal')?.getAttribute('aria-hidden')).toBe('false')
})

it('keeps recorded download totals after the gateway stops and switches hour day month buckets', async () => {
 const open = vi.fn()
 const view = render(<TrayActivity gateway="stopped" onOpen={open} />)
 expect(screen.getByText('Sampling CPU…')).toBeTruthy()
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 expect(screen.getByLabelText('Choose a day')).toBeTruthy()
 expect(screen.getByText('33 MB')).toBeTruthy()
 expect(screen.queryByText('12 MB/s')).toBeNull()
 expect(vi.mocked(desktopAction).mock.calls.every(([action]) => action === 'host-meters' || action === 'fan-control')).toBe(true)
 fireEvent.click(screen.getByRole('button', { name: 'Open controls' }))
 expect(open).toHaveBeenCalledWith('network')
 view.rerender(<TrayActivity onOpen={open} />)
 expect(screen.getByLabelText('Choose a day')).toBeTruthy()
 expect(screen.queryByRole('button', { name: 'Open controls' })).toBeNull()
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Minute' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('minute', expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/))
 expect(screen.getByLabelText('Choose an hour')).toBeTruthy()
 expect(document.querySelectorAll('.download-bar').length).toBe(60)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous hour' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('minute', expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/))
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Day' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('day', expect.stringMatching(/^\d{4}-\d{2}$/))
 expect(screen.getByLabelText('Choose a month')).toBeTruthy()
 await act(async () => { fireEvent.click(screen.getByLabelText('Choose a month')) })
 expect(screen.getByRole('dialog', { name: 'Choose a month' })).toBeTruthy()
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous month' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('day', expect.stringMatching(/^\d{4}-\d{2}$/))
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Month' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('month', expect.stringMatching(/^\d{4}$/))
 expect(screen.getByLabelText('Choose a year')).toBeTruthy()
 await act(async () => { fireEvent.click(screen.getByLabelText('Choose a year')) })
 expect(screen.getByRole('dialog', { name: 'Choose a year' })).toBeTruthy()
 expect(document.querySelectorAll('.download-bar').length).toBe(12)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous year' })) })
 expect(api.trafficHistory).toHaveBeenCalledWith('month', expect.stringMatching(/^\d{4}$/))
})

it('draws occupied hourly bars and shows a tip immediately', async () => {
 const now = new Date()
 const hourPoints = Array.from({ length: 24 }, (_, hour) => ({
  start: new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour).toISOString(),
  download: hour === 21 || hour === 22 ? 4 * mebibyte : 0,
 }))
 vi.mocked(api.trafficHistory).mockImplementation(async range => {
  if (range !== 'hour') return volumeFixture(range)
  return { ...volumeFixture('hour'), points: hourPoints, total: 8 * mebibyte, current: 4 * mebibyte }
 })
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 expect(document.querySelectorAll('.download-bar').length).toBe(5)
 expect([...document.querySelectorAll('.download-bar')].filter(bar => (bar as HTMLElement).style.height !== '0%')).toHaveLength(2)
 const plot = document.querySelector('.tray-chart-plot') as HTMLElement
 plot.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, bottom: 52, right: 200, width: 200, height: 52, toJSON: () => ({}) })
 fireEvent.pointerMove(plot, { clientX: 180, clientY: 20 })
 expect(document.querySelector('.tray-chart-tip')?.textContent).toMatch(/MB/)
})

it('returns every period picker to now when switching ranges', async () => {
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 const today = screen.getByLabelText('Choose a day').textContent
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous day' })) })
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(false)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Day' })) })
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(true)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous month' })) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hour' })) })
 expect(screen.getByLabelText('Choose a day').textContent).toBe(today)
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(true)
})

it('resets every period picker to now', async () => {
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 const today = screen.getByLabelText('Choose a day').textContent
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(true)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous day' })) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Day' })) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Previous month' })) })
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(false)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Jump to now' })) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Hour' })) })
 expect(screen.getByLabelText('Choose a day').textContent).toBe(today)
 expect((screen.getByRole('button', { name: 'Jump to now' }) as HTMLButtonElement).disabled).toBe(true)
})

it('shows the fan curve axis in rpm', async () => {
 await act(async () => { render(<TrayActivity gateway="running" onOpen={vi.fn()} />) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Fan' })) })
 expect(screen.getByText('1000')).toBeTruthy()
 expect(screen.getByText('2950')).toBeTruthy()
 expect(screen.getByText('4900')).toBeTruthy()
 expect(screen.getByRole('slider', { name: 'Curve point 1' }).getAttribute('aria-valuetext')).toBe('60°C 1000 rpm')
 expect(screen.getByRole('slider', { name: 'Curve point 2' }).getAttribute('aria-valuetext')).toBe('72°C 2014 rpm')
 expect(screen.getByRole('slider', { name: 'Curve point 3' }).getAttribute('aria-valuetext')).toBe('85°C 4900 rpm')
 expect(screen.queryByText('72°C · 2014 rpm')).toBeNull()
 fireEvent.pointerDown(screen.getByRole('slider', { name: 'Curve point 2' }))
 expect(screen.getByText('72°C · 2014 rpm')).toBeTruthy()
})

it('remembers the selected chart, traffic range, and the open device list', async () => {
 const view = render(<TrayActivity gateway="running" onOpen={vi.fn()} />)
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Traffic' })) })
 await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Day' })) })
 fireEvent.click(screen.getByRole('button', { name: /Active devices/ }))
 view.unmount()
 render(<TrayActivity gateway="running" onOpen={vi.fn()} />)
 expect((screen.getByRole('button', { name: 'Traffic' }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')
 expect((screen.getByRole('button', { name: 'Day' }) as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')
 expect(screen.getByRole('button', { name: /Active devices/ }).getAttribute('aria-expanded')).toBe('true')
})
