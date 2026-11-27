import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DeviceAliasField } from '../components/DeviceAliasField'
import { connectionDeviceName, connectionOwnerKey } from '../connections'
import { localeIdentifier, t } from '../i18n'
import { formatBytes, formatRate } from '../trafficFormat'
import type { MenuBarIndicators, TrafficVolumeHistory } from '../types'
import { FanCurve } from './FanCurve'
import { useFanConfig } from './fanConfig'
import { saveTrayLayout, trayLayout, type TrayChart, type TrayTrafficRange } from './trayLayout'
import { useHostMeters, useTrayActivity, type HostMeters } from './useTrayActivity'

const defaultMetrics: MenuBarIndicators = { download: true, cpu: true, gpu: true, memory: true, disk: true, temperature: true }

function formatMeterRate(value: number) {
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1000) return `${Math.round(value)}B`
  if (value < 1_000_000) return `${Math.round(value / 1000)}K`
  if (value < 1_000_000_000) return `${Math.round(value / 1_000_000)}M`
  return `${Math.round(value / 1_000_000_000)}G`
}

function formatTemp(value: number) {
  return value > 0 ? `${Math.round(value)}°` : '—'
}

function formatPercent(ok: boolean, value: number) {
  return ok ? `${Math.round(value)}%` : '—'
}

const CPU_SEGMENTS = 14

function MeterBars({ items, label }: { items: { name?: string; value: number; temp?: number }[]; label: string }) {
  const named = items.some(item => item.name)
  return <div className={named ? 'cpu-bars named' : 'cpu-bars'} role="img" aria-label={label}>
    {items.map((item, index) => {
      const lit = Math.round(Math.min(100, Math.max(0, item.value)) / 100 * CPU_SEGMENTS)
      const temp = item.temp
      const tempLabel = typeof temp === 'number' && temp > 0 ? ` · ${Math.round(temp)}°C` : ''
      const title = `${item.name ?? index + 1} · ${Math.round(item.value)}%${tempLabel}`
      return <div className="cpu-bar" key={item.name ?? index} title={title}>
        <div className="cpu-segs">{Array.from({ length: CPU_SEGMENTS }, (_, segment) => <span key={segment} className={segment < lit ? 'cpu-seg on' : 'cpu-seg'} />)}</div>
        {item.name ? <span className="cpu-name">{item.name}</span> : typeof temp === 'number' && temp > 0 ? <span className="cpu-temp">{Math.round(temp)}°</span> : null}
      </div>
    })}
  </div>
}

function compactMemory(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  const gb = bytes / 1_073_741_824
  return gb >= 10 ? `${Math.round(gb)}GB` : `${gb.toFixed(1)}GB`
}

function compactDisk(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  const gb = bytes / 1_000_000_000
  return gb >= 10 ? `${Math.round(gb)}GB` : `${gb.toFixed(1)}GB`
}

const RING_CX = 59.5
const RING_CY = 61.48715261785473
const RING_R = 51.5
const RING_START = 148.69008689281117 * Math.PI / 180
const RING_SWEEP = 242.6198262143777 * Math.PI / 180
const RING_TOP_GAP = 64

function ringPoint(progress: number) {
  const angle = RING_START + RING_SWEEP * progress
  return { x: RING_CX + RING_R * Math.cos(angle), y: RING_CY + RING_R * Math.sin(angle) }
}

function ringSegment(from: number, to: number) {
  const start = Math.max(0, Math.min(1, from))
  const end = Math.max(0, Math.min(1, to))
  if (end <= start) return ''
  const p0 = ringPoint(start)
  const p1 = ringPoint(end)
  const large = RING_SWEEP * (end - start) > Math.PI ? 1 : 0
  return `M ${p0.x} ${p0.y} A ${RING_R} ${RING_R} 0 ${large} 1 ${p1.x} ${p1.y}`
}

function ringPath(from: number, to: number) {
  const gap = Math.min(1, Math.max(0, RING_TOP_GAP / (RING_R * RING_SWEEP)))
  const gapStart = (1 - gap) / 2
  const gapEnd = gapStart + gap
  return [ringSegment(from, Math.min(to, gapStart)), ringSegment(Math.max(from, gapEnd), to)].filter(Boolean).join(' ')
}

function MeterRing({ name, color, progress, top, center, compact, checked, label, disabled, onChange }: { name: string; color: string; progress: number; top: string; center: string; compact?: boolean; checked?: boolean; label?: string; disabled?: boolean; onChange?: (value: boolean) => void }) {
  const degree = center.endsWith('°') && center.length > 1
  const Tag = label ? 'label' : 'div'
  const fill = ringPath(0, Math.max(0, Math.min(1, progress)))
  return <Tag className="tray-meter tray-ring-card">
    <span className="tray-ring-wrap">
      <svg className="tray-ring" viewBox="0 0 120 120" aria-hidden="true">
        <path className="tray-ring-track" d={ringPath(0, 1)} />
        {fill && <path className="tray-ring-value" d={fill} style={{ color }} />}
      </svg>
      <span className="tray-ring-top">{top}</span>
      <span className={`tray-ring-center${compact ? ' compact' : ''}${degree ? ' degree' : ''}`}>{degree ? center.slice(0, -1) : center}{degree && <small>°</small>}</span>
      <span className="tray-meter-head">
        <span className="tray-meter-name">{name}</span>
        {label && <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={event => onChange?.(event.target.checked)} />}
      </span>
    </span>
  </Tag>
}

export function HostMetersRow({ meters, metrics, metricsReady, onMetricChange }: { meters: HostMeters; metrics: MenuBarIndicators; metricsReady: boolean; onMetricChange?: (key: keyof MenuBarIndicators, value: boolean) => void }) {
  const fan = useFanConfig()
  const cpuTemp = meters.temperature_ok ? formatTemp(meters.temperature) : '—'
  const gpuTemp = formatTemp(meters.gpu_temp)
  const memoryUsed = meters.memory_used > 0 ? meters.memory_used : meters.memory_ok && meters.memory_total > 0 ? meters.memory_total * meters.memory / 100 : 0
  const diskUsed = meters.disk_used > 0 ? meters.disk_used : meters.disk_ok && meters.disk_total > 0 ? meters.disk_total * meters.disk / 100 : 0
  return <>
    <div className="tray-rates tray-rates-host" role="group" aria-label={t('菜单栏指标')}>
      <div className="tray-ring-row">
        <MeterRing name="CPU" color="var(--ring-cpu)" progress={meters.cpu_ok ? meters.cpu / 100 : 0} top={formatPercent(meters.cpu_ok, meters.cpu)} center={cpuTemp} checked={metrics.cpu} label={t('CPU 占用')} disabled={!metricsReady} onChange={value => onMetricChange?.('cpu', value)} />
        <MeterRing name="GPU" color="var(--ring-gpu)" progress={meters.gpu_ok ? meters.gpu / 100 : 0} top={formatPercent(meters.gpu_ok, meters.gpu)} center={gpuTemp} checked={metrics.gpu} label={t('GPU 占用')} disabled={!metricsReady} onChange={value => onMetricChange?.('gpu', value)} />
        <MeterRing name={t('内存')} color="var(--ring-ram)" progress={meters.memory_ok ? meters.memory / 100 : 0} top={formatPercent(meters.memory_ok, meters.memory)} center={compactMemory(memoryUsed)} compact checked={metrics.memory} label={t('内存占用')} disabled={!metricsReady} onChange={value => onMetricChange?.('memory', value)} />
        <MeterRing name={t('磁盘')} color="var(--ring-ssd)" progress={meters.disk_ok ? meters.disk / 100 : 0} top={formatPercent(meters.disk_ok, meters.disk)} center={compactDisk(diskUsed)} compact checked={metrics.disk} label={t('磁盘占用')} disabled={!metricsReady} onChange={value => onMetricChange?.('disk', value)} />
      </div>
      <div className="tray-info-bar">
        <label className="tray-meter tray-info-cell">
          <svg className="tray-info-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M3.5 7.5 6 10l2.5-2.5" /></svg>
          <strong>{meters.download_ok ? formatMeterRate(meters.download) : '—'}</strong>
          <input type="checkbox" role="switch" aria-label={t('下行速率')} checked={metrics.download} disabled={!metricsReady} onChange={event => onMetricChange?.('download', event.target.checked)} />
        </label>
        <label className="tray-meter tray-info-cell">
          <svg className="tray-info-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5v6.2M4.7 9.4h2.6M6 2.5c.7 0 1.2.5 1.2 1.1v2.2c0 .6-.5 1.1-1.2 1.1s-1.2-.5-1.2-1.1V3.6c0-.6.5-1.1 1.2-1.1Z" /></svg>
          <strong>{cpuTemp}</strong>
          <input type="checkbox" role="switch" aria-label={t('CPU 温度')} checked={metrics.temperature} disabled={!metricsReady} onChange={event => onMetricChange?.('temperature', event.target.checked)} />
        </label>
        <label className="tray-meter tray-info-cell">
          <svg className="tray-info-icon tray-fan-icon" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="1.1" /><path d="M6 3.2c1.4 0 2.1.9 2.4 1.6-.8.2-1.5.1-2.4-.4C5.1 3.9 5.2 3.2 6 3.2Zm2.8 2.8c.7.9.4 2.1-.2 2.8-.6-.6-1.1-1.1-.8-2.2.2-1 .8-1.1 1-1.2ZM3.2 6c0-1.4.9-2.1 1.6-2.4.2.8.1 1.5-.4 2.4-.5.9-1.2.8-1.2 0Zm2.8 2.8c-.9.7-2.1.4-2.8-.2.6-.6 1.1-1.1 2.2-.8 1 .2 1.1.8 1.2 1Z" /></svg>
          <strong>{meters.fan_ok ? `${Math.round(meters.fan_rpm)}` : '—'}</strong>
          <input type="checkbox" role="switch" aria-label={t('风扇转速')} checked={fan.config.visible} disabled={fan.busy} onChange={event => void fan.save({ ...fan.config, visible: event.target.checked })} />
        </label>
      </div>
    </div>
    {fan.error && <p className="tray-error" role="alert">{fan.error}</p>}
  </>
}

export function TrayActivity({ gateway, onOpen, metrics = defaultMetrics, metricsReady = false, onMetricChange, meters: metersProp, showMeters = true, beforeProxy }: { gateway?: string; onOpen: (page: string, options?: { owner?: string; section?: 'active-devices' }) => void; metrics?: MenuBarIndicators; metricsReady?: boolean; onMetricChange?: (key: keyof MenuBarIndicators, value: boolean) => void; meters?: HostMeters; showMeters?: boolean; beforeProxy?: ReactNode }) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [devicesOpen, setDevicesOpen] = useState(() => trayLayout().devices)
  const [modeBusy, setModeBusy] = useState(false)
  const [modeError, setModeError] = useState('')
  const [aliasByIP, setAliasByIP] = useState<Record<string, string>>({})
  const detailID = useId()
  const toggle = (key: string) => setExpanded(current => current === key ? null : key)
  const toggleDevices = () => setDevicesOpen(current => { saveTrayLayout({ devices: !current }); return !current })
  const [range, setRange] = useState<TrayTrafficRange>(() => trayLayout().trafficRange)
  const [selectedHour, setSelectedHour] = useState(() => localISOHour(new Date()))
  const [selectedDay, setSelectedDay] = useState(() => localISODate(new Date()))
  const [selectedMonth, setSelectedMonth] = useState(() => localISOMonth(new Date()))
  const [selectedYear, setSelectedYear] = useState(() => String(new Date().getFullYear()))
  const periodAt = range === 'minute' ? selectedHour : range === 'day' ? selectedMonth : range === 'month' ? selectedYear : selectedDay
  const now = currentPeriods()
  const atNow = selectedHour === now.hour && selectedDay === now.day && selectedMonth === now.month && selectedYear === now.year
  const jumpToNow = () => {
    const next = currentPeriods()
    setSelectedHour(next.hour)
    setSelectedDay(next.day)
    setSelectedMonth(next.month)
    setSelectedYear(next.year)
  }
  const { traffic, proxy, history, volume, deviceKeys, trafficFailed, volumeFailed, proxyFailed, applyProxy } = useTrayActivity(gateway, range, periodAt)
  const [chart, setChart] = useState<TrayChart>(() => trayLayout().chart)
  const selectChart = (next: TrayChart) => { setChart(next); saveTrayLayout({ chart: next }) }
  const selectRange = (next: TrayTrafficRange) => {
    setRange(next)
    saveTrayLayout({ trafficRange: next })
    if (next !== range) jumpToNow()
  }
  const localMeters = useHostMeters(!metersProp && (showMeters || chart === 'cpu' || chart === 'gpu' || chart === 'fan'))
  const meters = metersProp ?? localMeters
  const running = gateway === 'running' || gateway === 'degraded'
  const sampled = Boolean(traffic && history.length > 1)
  const volumeReady = Boolean(volume && volume.points.length > 0)
  const setProxy = async (enabled: boolean) => {
    if (!proxy || modeBusy || proxy.enabled === enabled) return
    setModeBusy(true)
    setModeError('')
    try {
      const updated = await applyProxy(enabled)
      if (updated.warning) setModeError(updated.warning)
    } catch (cause) {
      setModeError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setModeBusy(false)
    }
  }
  const devices = traffic ? [traffic.gateway_local, ...deviceKeys.flatMap(key => traffic.devices.filter(device => connectionOwnerKey(device) === key))] : []
  const activeDevices = traffic?.devices.filter(device => device.active_connections > 0).length ?? 0
  const connections = traffic ? traffic.gateway_local.active_connections + traffic.totals.active_connections + (traffic.unclassified_connections ?? 0) : 0
  const chartTitle = chart === 'cpu' ? '本机状态' : chart === 'gpu' ? 'GPU 状态' : chart === 'fan' ? '风扇调控' : '网络流量'
  const chartLabel = chart === 'cpu' ? '本机状态' : chart === 'gpu' ? 'GPU 状态' : chart === 'fan' ? '风扇调控' : '所有代理下载流量'
  const volumeCaption = volumeCaptionFor(gateway, running, volumeFailed, volumeReady, range)
  const currentLabel = range === 'minute' ? '本小时' : range === 'day' ? '当月' : range === 'month' ? '当年' : '当日'
  const periodTotal = volumeReady ? volume!.total : 0
  const bounds = volumeReady ? periodBounds(volume!, range) : defaultPeriodBounds(range)
  return <>
    {showMeters && <HostMetersRow meters={meters} metrics={metrics} metricsReady={metricsReady} onMetricChange={onMetricChange} />}
    <section className="tray-traffic expanded" aria-label={t(chartLabel)}>
      <div className="tray-chart-header">
        <span>{t(chartTitle)}</span>
        <div className="tray-mode-switch tray-chart-switch" role="group" aria-label={t('图表内容')}>
          <button type="button" aria-pressed={chart === 'cpu'} onClick={() => selectChart('cpu')}>CPU</button>
          <button type="button" aria-pressed={chart === 'gpu'} onClick={() => selectChart('gpu')}>GPU</button>
          <button type="button" aria-pressed={chart === 'traffic'} onClick={() => selectChart('traffic')}>{t('流量')}</button>
          <button type="button" aria-pressed={chart === 'fan'} onClick={() => selectChart('fan')}>{t('风扇')}</button>
        </div>
      </div>
      {chart === 'fan' ? <FanCurve meters={meters} /> : chart === 'cpu' ? <div className="tray-cpu">
        <MeterBars items={meters.cores.map((value, index) => ({ value, temp: meters.core_temps[index] }))} label={t('每个核的当前占用')} />
        {meters.cores.length === 0 && <p className="tray-caption" role="status">{t('正在采样 CPU…')}</p>}
        {(meters.power_temp > 0 || meters.gpu_temp > 0 || meters.perf_temp > 0) && <div className="cpu-groups">
          {([[t('供电'), meters.power_temp], ['GPU', meters.gpu_temp], ['CPU', meters.perf_temp]] as const).map(([name, value]) => <span key={name}>{name}<b>{value > 0 ? `${Math.round(value)}°` : '—'}</b></span>)}
        </div>}
      </div> : chart === 'gpu' ? <div className="tray-cpu">
        <MeterBars
          items={[
            ...(meters.gpu_ok ? [
              { name: 'GPU', value: meters.gpu, temp: meters.gpu_temp },
              { name: t('渲染'), value: meters.gpu_renderer },
              { name: t('几何'), value: meters.gpu_tiler },
            ] : []),
            ...(meters.gpu_memory_ok ? [{ name: t('显存'), value: meters.gpu_memory }] : []),
            ...(meters.npu_ok ? [{ name: 'NPU', value: meters.npu }] : []),
          ]}
          label={t('加速器占用')}
        />
        {!meters.gpu_ok && !meters.npu_ok && <p className="tray-caption" role="status">{t('正在采样 GPU…')}</p>}
      </div> : <>
      <div className="tray-traffic-reveal" aria-hidden={false}><div className="tray-detail-inner"><div className="tray-rates">
        <div><span><i className="download-key" />{t('下载')}</span><strong>{sampled ? formatRate(traffic!.gateway_rates.download) : '—'}</strong></div>
        <div><span><i className="download-key" />{t(currentLabel)}</span><strong>{volumeReady ? formatBytes(periodTotal) : '—'}</strong></div>
      </div>
      {volumeReady ? <TrafficVolumeChart volume={volume!} range={range} label={t(chartLabel)} /> : <svg className="tray-chart" viewBox="0 0 100 50" preserveAspectRatio="none" role="img" aria-label={t(chartLabel)}><path className="chart-baseline" d="M 0 46 H 100" /></svg>}
      </div></div>
      <div className="tray-traffic-caption">
        {!volumeReady || volumeFailed
          ? <p className="tray-caption" role="status">{t(volumeCaption)}</p>
          : <TrafficPeriodPicker
              range={range}
              value={range === 'minute' ? selectedHour : range === 'day' ? selectedMonth : range === 'month' ? selectedYear : selectedDay}
              min={bounds.min}
              max={bounds.max}
              atNow={atNow}
              onChange={range === 'minute' ? setSelectedHour : range === 'day' ? setSelectedMonth : range === 'month' ? setSelectedYear : setSelectedDay}
              onJumpToNow={jumpToNow}
            />}
        <div className="tray-traffic-caption-actions">
          {gateway === 'stopped' && <button className="tray-text-button" onClick={() => onOpen('network')}>{t('前往启动')} <span aria-hidden="true">›</span></button>}
          <div className="tray-mode-switch tray-range-switch" role="group" aria-label={t('统计周期')}>
            <button type="button" aria-pressed={range === 'minute'} onClick={() => selectRange('minute')}>{t('分钟')}</button>
            <button type="button" aria-pressed={range === 'hour'} onClick={() => selectRange('hour')}>{t('小时')}</button>
            <button type="button" aria-pressed={range === 'day'} onClick={() => selectRange('day')}>{t('天')}</button>
            <button type="button" aria-pressed={range === 'month'} onClick={() => selectRange('month')}>{t('月')}</button>
          </div>
        </div>
      </div>
      </>}
    </section>
    {beforeProxy}
    <div className={`tray-action-card${proxy?.enabled ? ' on' : ''}`}>
      <div className="tray-action-main">
        <span className="tray-action-icon" aria-hidden="true"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="6.2" /><path d="M2.8 9h12.4M9 2.8c2.2 2.2 3.4 4.2 3.4 6.2s-1.2 4-3.4 6.2C6.8 13 5.6 11 5.6 9s1.2-4 3.4-6.2Z" /></svg></span>
        <span className="tray-action-copy"><strong>{t('代理')}</strong><small>{!proxy ? t(proxyFailed ? '暂不可用' : '正在读取…') : proxy.enabled ? t('已开启') : t('已关闭')}</small></span>
      </div>
      <div className="tray-action-sides" role="group" aria-label={t('代理')}>
        <button type="button" className="tray-action-side" disabled={!proxy || modeBusy || proxy.enabled} aria-pressed={proxy ? proxy.enabled : false} onClick={() => void setProxy(true)}>{t('开启')}</button>
        <button type="button" className="tray-action-side" disabled={!proxy || modeBusy || !proxy.enabled} aria-pressed={proxy ? !proxy.enabled : false} onClick={() => void setProxy(false)}>{t('关闭')}</button>
      </div>
    </div>
    {modeError && <p className="tray-error" role="alert">{modeError}</p>}
    <section className={`tray-devices ${devicesOpen ? 'expanded' : ''}`} aria-label={t('活跃设备')}>
      <div className="tray-section-heading">
        <button type="button" className="tray-network-toggle" aria-expanded={devicesOpen} aria-controls="tray-device-list" onClick={toggleDevices}><h2>{t('活跃设备')}</h2><span className="tray-caption">{t(devicesOpen ? '收起详情' : '查看详情')} <svg className="tray-disclosure" viewBox="0 0 12 12" aria-hidden="true"><path d="m4 2 4 4-4 4" /></svg></span></button>
      </div>
      <div className="tray-network-reveal" id="tray-device-list" aria-hidden={!devicesOpen} inert={!devicesOpen}><div className="tray-network-inner">
      {devices.length ? <div className="tray-device-list">{devices.map((device, index) => {
        const key = connectionOwnerKey(device)
        const name = index === 0 ? t('本机 Mac') : Object.hasOwn(aliasByIP, device.ip) ? aliasByIP[device.ip] || connectionDeviceName({ ...device, name: '' }) : connectionDeviceName(device)
        const open = expanded === key
        return <div className={`tray-device-group ${open ? 'expanded' : ''}`} key={key}><button className="tray-device" onClick={() => toggle(key)} aria-expanded={open} aria-controls={`${detailID}-${index}`} aria-label={t('设备详情：{{name}}', { name })}>
        <span className={`tray-device-glyph ${index === 0 ? 'mac' : 'device'}`} aria-hidden="true"><svg viewBox="0 0 20 20"><rect x={index === 0 ? 2 : 5} y="3" width={index === 0 ? 16 : 10} height="12" rx="2" /><path d={index === 0 ? 'M 7 18 H 13 M 10 15 V 18' : 'M 9 13 H 11'} /></svg></span>
        <span className="tray-device-name">{name}</span><span className="tray-device-rate">↓ {sampled ? formatRate(device.download_rate) : '—'}</span><svg className="tray-disclosure" viewBox="0 0 12 12" aria-hidden="true"><path d="m4 2 4 4-4 4" /></svg>
      </button><div className="tray-detail-reveal" id={`${detailID}-${index}`} aria-hidden={!open} inert={!open}><div className="tray-detail-inner"><div className="tray-device-details">
        <dl className="tray-status">
          <div><dt>{t('设备地址')}</dt><dd title={device.addresses?.join(' · ') || device.ip}>{device.addresses?.join(' · ') || device.ip || '—'}</dd></div>
          <div><dt>{t('活跃连接')}</dt><dd>{device.active_connections}</dd></div>
          <div><dt>{t('上传')}</dt><dd>{sampled ? formatRate(device.upload_rate) : '—'}</dd></div>
          <div><dt>{t('下载')}</dt><dd>{sampled ? formatRate(device.download_rate) : '—'}</dd></div>
          {device.primary_egress && <div><dt>{t('当前出口')}</dt><dd title={device.primary_egress}>{device.primary_egress}</dd></div>}
          {index > 0 && device.ip ? <div><dt>{t('别名')}</dt><dd><DeviceAliasField ip={device.ip} currentName={aliasByIP[device.ip] ?? device.name} onSaved={alias => setAliasByIP(current => ({ ...current, [device.ip]: alias }))} /></dd></div> : null}
        </dl>
        <button className="tray-text-button" onClick={() => onOpen('connections', { owner: key })} aria-label={t('查看 {{name}} 的连接', { name })}>{t('在桌面窗口中查看连接')} <span aria-hidden="true">↗</span></button>
      </div></div></div></div>
      })}</div> : <p className="tray-empty">{t(!running ? '启动网关后显示活跃设备' : trafficFailed ? '设备流量暂不可用' : '正在读取活跃设备…')}</p>}
      <div className="tray-device-footer"><p className="tray-caption">{traffic ? t('活跃下游 {{devices}} 台 · 总连接 {{connections}}', { devices: activeDevices, connections }) : t('本机 Mac 与下游设备分别统计')}</p><button className="tray-text-button" onClick={() => onOpen('dashboard', { section: 'active-devices' })}>{t('查看全部')} <span aria-hidden="true">›</span></button></div>
      </div></div>
    </section>
  </>
}

function volumeCaptionFor(gateway: string | undefined, running: boolean, volumeFailed: boolean, volumeReady: boolean, range: TrayTrafficRange) {
  if (volumeFailed) return '流量暂不可用'
  if (!volumeReady) {
    if (gateway === 'stopped') return '网关未运行 · 显示已累计下载'
    if (!running) return '等待网关状态…'
    return '正在读取流量统计…'
  }
  if (range === 'month') return '按年 · 近 10 年'
  if (range === 'day') return '按天 · 本地存档'
  if (range === 'minute') return '按分钟 · 近 24 小时'
  return '按小时 · 本地存档'
}

function TrafficPeriodPicker({ range, value, min, max, atNow, onChange, onJumpToNow }: { range: TrayTrafficRange; value: string; min: string; max: string; atNow: boolean; onChange: (value: string) => void; onJumpToNow: () => void }) {
  const year = range === 'month'
  const month = range === 'day'
  const hour = range === 'minute'
  const yearKey = year ? value.slice(0, 4) : ''
  const monthKey = month ? value.slice(0, 7) : ''
  const current = year ? yearKey : month ? (value.length >= 10 ? value.slice(0, 10) : `${monthKey}-01`) : hour ? value.slice(0, 16) : value
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const label = hour ? '选择小时' : month ? '选择月份' : year ? '选择年份' : '选择日期'
  const step = (direction: -1 | 1) => {
    if (year) {
      const next = String(Number(yearKey) + direction)
      if (next < min || next > max) return
      onChange(next)
      return
    }
    if (month) {
      const next = shiftMonth(monthKey, direction)
      if (next < min || next > max) return
      onChange(next)
      return
    }
    const next = hour ? shiftHour(current, direction) : shiftDay(current, direction)
    if (next < min || next > max) return
    onChange(next)
  }
  const canPrev = year ? yearKey > min : month ? monthKey > min : current > min
  const canNext = year ? yearKey < max : month ? monthKey < max : current < max
  useEffect(() => { setOpen(false) }, [range])
  return <div className="tray-period-picker">
    <button type="button" aria-label={t(hour ? '上一小时' : month ? '上一月' : year ? '上一年' : '上一天')} disabled={!canPrev} onClick={() => step(-1)}>‹</button>
    <button
      ref={trigger}
      type="button"
      className="tray-period-trigger"
      aria-label={t(label)}
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => setOpen(currentOpen => !currentOpen)}
    >{formatPeriodTrigger(current, range)}</button>
    <button type="button" aria-label={t(hour ? '下一小时' : month ? '下一月' : year ? '下一年' : '下一天')} disabled={!canNext} onClick={() => step(1)}>›</button>
    <button type="button" className="tray-period-now" aria-label={t('回到当前时间')} disabled={atNow} onClick={() => { setOpen(false); onJumpToNow() }}>{t('现在')}</button>
    {open && <PeriodCalendar range={range} value={current} min={min} max={max} anchor={trigger.current} onClose={() => setOpen(false)} onChange={next => { onChange(next); setOpen(false) }} />}
  </div>
}

function PeriodCalendar({ range, value, min, max, anchor, onChange, onClose }: { range: TrayTrafficRange; value: string; min: string; max: string; anchor: HTMLButtonElement | null; onChange: (value: string) => void; onClose: () => void }) {
  const year = range === 'month'
  const month = range === 'day'
  const hour = range === 'minute'
  const panel = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState({ left: 8, top: 0, width: 228 })
  const selected = month ? parseLocalDate(`${value.slice(0, 7)}-01`) : hour ? parseLocalHour(value) : parseLocalDate(year ? `${value.slice(0, 4)}-01-01` : value)
  const [cursor, setCursor] = useState(() => hour
    ? new Date(selected.getFullYear(), selected.getMonth(), selected.getDate())
    : new Date(selected.getFullYear(), selected.getMonth(), 1))
  useLayoutEffect(() => {
    const rect = anchor?.getBoundingClientRect()
    if (!rect) return
    const width = hour ? 252 : year ? 168 : 228
    const height = panel.current?.offsetHeight ?? 220
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
    const top = rect.bottom + 6 + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 6) : rect.bottom + 6
    setStyle({ left, top, width })
  }, [anchor, hour, year, cursor])
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !anchor?.contains(target)) onClose()
    }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [anchor, onClose])
  const shiftCursor = (direction: -1 | 1) => {
    const next = new Date(cursor)
    if (hour) next.setDate(next.getDate() + direction)
    else if (month) next.setFullYear(next.getFullYear() + direction)
    else next.setMonth(next.getMonth() + direction)
    setCursor(next)
  }
  return createPortal(<div ref={panel} className="tray-period-panel" role="dialog" aria-label={t(hour ? '选择小时' : month ? '选择月份' : year ? '选择年份' : '选择日期')} style={style}>
    {year ? <YearGrid value={value} min={min} max={max} onChange={onChange} /> : <>
      <div className="tray-period-panel-head">
        <button type="button" aria-label={t(hour ? '上一天' : month ? '上一年' : '上一月')} onClick={() => shiftCursor(-1)}>‹</button>
        <strong>{hour
          ? cursor.toLocaleDateString(localeIdentifier(), { month: 'short', day: 'numeric' })
          : month
            ? String(cursor.getFullYear())
            : cursor.toLocaleDateString(localeIdentifier(), { year: 'numeric', month: 'long' })}</strong>
        <button type="button" aria-label={t(hour ? '下一天' : month ? '下一年' : '下一月')} onClick={() => shiftCursor(1)}>›</button>
      </div>
      {hour ? <HourGrid value={value} min={min} max={max} day={cursor} onChange={onChange} />
        : month ? <MonthGrid value={value} min={min} max={max} year={cursor.getFullYear()} onChange={onChange} />
          : <DayGrid value={value} min={min} max={max} month={cursor} onChange={onChange} />}
    </>}
  </div>, document.body)
}

function DayGrid({ value, min, max, month, onChange }: { value: string; min: string; max: string; month: Date; onChange: (value: string) => void }) {
  const mondayFirst = localeIdentifier().startsWith('zh')
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const skip = (first.getDay() - (mondayFirst ? 1 : 0) + 7) % 7
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(skip).fill(null), ...Array.from({ length: last }, (_, index) => index + 1)]
  return <div className="tray-period-grid days">
    {weekdayLabels(mondayFirst).map((label, index) => <span key={index} className="tray-period-weekday">{label}</span>)}
    {cells.map((day, index) => {
      if (!day) return <span key={`empty-${index}`} />
      const iso = localISODate(new Date(month.getFullYear(), month.getMonth(), day))
      return <button key={iso} type="button" disabled={iso < min || iso > max} aria-current={iso === value || iso === `${value.slice(0, 10)}` ? 'date' : undefined} onClick={() => onChange(iso)}>{day}</button>
    })}
  </div>
}

function MonthGrid({ value, min, max, year, onChange }: { value: string; min: string; max: string; year: number; onChange: (value: string) => void }) {
  const selected = value.slice(0, 7)
  return <div className="tray-period-grid months">
    {Array.from({ length: 12 }, (_, month) => {
      const date = new Date(year, month, 1)
      const key = localISOMonth(date)
      return <button
        key={key}
        type="button"
        disabled={key < min || key > max}
        aria-current={key === selected ? 'date' : undefined}
        aria-label={date.toLocaleDateString(localeIdentifier(), { month: 'long', year: 'numeric' })}
        onClick={() => onChange(key)}
      >{date.toLocaleDateString(localeIdentifier(), { month: 'short' })}</button>
    })}
  </div>
}

function YearGrid({ value, min, max, onChange }: { value: string; min: string; max: string; onChange: (value: string) => void }) {
  const selected = value.slice(0, 4)
  const start = Number(min.slice(0, 4))
  const end = Number(max.slice(0, 4))
  const years = []
  for (let year = start; year <= end; year++) years.push(year)
  return <div className="tray-period-grid years">
    {years.map(year => {
      const key = String(year)
      return <button key={key} type="button" disabled={key < min || key > max} aria-current={key === selected ? 'date' : undefined} onClick={() => onChange(key)}>{key}</button>
    })}
  </div>
}

function HourGrid({ value, min, max, day, onChange }: { value: string; min: string; max: string; day: Date; onChange: (value: string) => void }) {
  const prefix = localISODate(day)
  return <div className="tray-period-grid hours">
    {Array.from({ length: 24 }, (_, hour) => {
      const iso = `${prefix}T${String(hour).padStart(2, '0')}:00`
      return <button key={iso} type="button" disabled={iso < min || iso > max} aria-current={iso === value ? 'date' : undefined} onClick={() => onChange(iso)}>{String(hour).padStart(2, '0')}:00</button>
    })}
  </div>
}

function currentPeriods(now = new Date()) {
  return { hour: localISOHour(now), day: localISODate(now), month: localISOMonth(now), year: String(now.getFullYear()) }
}

function weekdayLabels(mondayFirst: boolean) {
  const start = mondayFirst ? 2 : 1
  return Array.from({ length: 7 }, (_, index) => new Date(2026, 10, start + index).toLocaleDateString(localeIdentifier(), { weekday: 'narrow' }))
}

function formatPeriodTrigger(value: string, range: TrayTrafficRange) {
  if (range === 'minute') {
    const date = parseLocalHour(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString(localeIdentifier(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }
  if (range === 'month') return value.slice(0, 4)
  if (range === 'day') {
    const date = parseLocalDate(`${value.slice(0, 7)}-01`)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(localeIdentifier(), { year: 'numeric', month: 'short' })
  }
  const date = parseLocalDate(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(localeIdentifier(), { year: 'numeric', month: 'short', day: 'numeric' })
}

function periodBounds(volume: TrafficVolumeHistory, range: TrayTrafficRange) {
  const min = parseBound(volume.min_at, range)
  const max = parseBound(volume.max_at, range)
  if (min && max) return { min, max }
  return defaultPeriodBounds(range)
}

function defaultPeriodBounds(range: TrayTrafficRange = 'hour') {
  const max = new Date()
  if (range === 'minute') {
    const min = new Date(max.getTime() - 24 * 60 * 60 * 1000)
    return { min: localISOHour(min), max: localISOHour(max) }
  }
  if (range === 'hour') {
    const min = new Date(max.getFullYear(), max.getMonth() - 3, max.getDate())
    return { min: localISODate(min), max: localISODate(max) }
  }
  if (range === 'month') {
    return { min: String(max.getFullYear() - 9), max: String(max.getFullYear()) }
  }
  const min = new Date(max.getFullYear(), max.getMonth() - 11, 1)
  return { min: localISODate(min), max: localISODate(max) }
}

function parseBound(value: string | undefined, range: TrayTrafficRange) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    if (range === 'minute') return value.slice(0, 16)
    if (range === 'month') return value.slice(0, 4)
    return value.slice(0, range === 'day' ? 7 : 10)
  }
  if (range === 'minute') return localISOHour(date)
  if (range === 'month') return String(date.getFullYear())
  return range === 'day' ? localISOMonth(date) : localISODate(date)
}

function shiftHour(value: string, direction: -1 | 1) {
  const date = parseLocalHour(value)
  date.setHours(date.getHours() + direction)
  return localISOHour(date)
}

function shiftDay(value: string, direction: -1 | 1) {
  const date = parseLocalDate(value)
  date.setDate(date.getDate() + direction)
  return localISODate(date)
}

function shiftMonth(value: string, direction: -1 | 1) {
  const date = parseLocalDate(`${value}-01`)
  date.setMonth(date.getMonth() + direction)
  return localISOMonth(date)
}

function parseLocalDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function parseLocalHour(value: string) {
  const [datePart, timePart = '00:00'] = value.split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour] = timePart.split(':').map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hour || 0)
}

function localISODate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function localISOHour(date: Date) {
  return `${localISODate(date)}T${String(date.getHours()).padStart(2, '0')}:00`
}

function localISOMonth(date: Date) {
  return localISODate(date).slice(0, 7)
}

function visibleChartPoints<T extends { download: number }>(points: T[], minSlots = 5) {
  if (points.length <= minSlots) return points
  let start = 0
  let end = points.length - 1
  while (start < points.length && points[start].download <= 0) start++
  while (end > start && points[end].download <= 0) end--
  if (start >= points.length) return points.slice(Math.max(0, points.length - minSlots))
  let extra = minSlots - (end - start + 1)
  while (extra > 0 && start > 0) {
    start--
    extra--
  }
  while (extra > 0 && end < points.length - 1) {
    end++
    extra--
  }
  return points.slice(start, end + 1)
}

function TrafficVolumeChart({ volume, range, label }: { volume: TrafficVolumeHistory; range: TrayTrafficRange; label: string }) {
  const [tipIndex, setTipIndex] = useState<number | null>(null)
  const points = visibleChartPoints(volume.points)
  const values = points.map(point => point.download)
  const peak = Math.max(0, ...values)
  const scale = Math.max(1, peak)
  const count = Math.max(1, points.length)
  const peakIndex = values.findIndex(value => value === peak)
  const peakPct = peak / scale * 100
  const mid = peak / 2
  const midLabel = formatAxisBytes(mid)
  const peakLabel = formatAxisBytes(peak)
  const showMid = mid > 0 && midLabel !== peakLabel && midLabel !== '0'
  const tip = tipIndex == null ? null : points[tipIndex]
  const tipAt = tipIndex == null ? 50 : (tipIndex + 0.5) / count * 100
  const pickBar = (event: { currentTarget: HTMLElement; clientX: number }) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = Math.min(0.999, Math.max(0, (event.clientX - rect.left) / rect.width))
    setTipIndex(Math.floor(ratio * count))
  }
  return <div className="tray-chart-frame">
    <div className="tray-chart-y" aria-hidden="true">
      <div className="tray-chart-scale">
        {peak > 0 && <span className="peak" style={{ bottom: `${peakPct}%` }}>{peakLabel}</span>}
        {showMid && <span style={{ bottom: `${peakPct / 2}%` }}>{midLabel}</span>}
        <span className="zero">0</span>
      </div>
    </div>
    <div
      className="tray-chart-plot"
      role="img"
      aria-label={label}
      onPointerMove={pickBar}
      onPointerEnter={pickBar}
      onPointerLeave={() => setTipIndex(null)}
    >
      <div className="tray-chart-scale">
        {peak > 0 && <div className="tray-chart-peak-guide" style={{ bottom: `${peakPct}%`, width: `${(peakIndex + 0.5) / count * 100}%` }} />}
        <div className="tray-chart-bars" style={{ gap: count <= 12 ? 3 : 1, gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
          {points.map((point, index) => {
            const current = isCurrentBucket(point.start, range)
            const height = point.download > 0 ? Math.max(point.download / scale * 100, 4) : 0
            return <div key={`${point.start}-${index}`} className={current ? 'tray-chart-slot current' : 'tray-chart-slot'}>
              <span className={current ? 'download-bar current' : 'download-bar'} style={{ height: `${height}%` }} />
            </div>
          })}
        </div>
        {tip && <div
          className="tray-chart-tip"
          role="tooltip"
          style={{
            left: `${tipAt}%`,
            transform: tipIndex === 0 ? 'translateX(0)' : tipIndex === count - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
          }}
        >{`${formatBucketLabel(tip.start, range)} · ${formatBytes(tip.download)}`}</div>}
      </div>
    </div>
  </div>
}

function formatAxisBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0'
  return formatBytes(value).replace(' ', '')
}

function isCurrentBucket(start: string, range: TrayTrafficRange) {
  const date = new Date(start)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  if (range === 'month') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()
  if (range === 'day') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  if (range === 'hour') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate() && date.getHours() === now.getHours()
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate() && date.getHours() === now.getHours() && date.getMinutes() === now.getMinutes()
}

function formatBucketLabel(start: string, range: TrayTrafficRange) {
  const date = new Date(start)
  if (Number.isNaN(date.getTime())) return '—'
  if (range === 'day') return date.toLocaleDateString(localeIdentifier(), { month: 'numeric', day: 'numeric' })
  if (range === 'month') return date.toLocaleDateString(localeIdentifier(), { year: 'numeric', month: 'short' })
  return date.toLocaleTimeString(localeIdentifier(), { hour: '2-digit', minute: '2-digit' })
}
