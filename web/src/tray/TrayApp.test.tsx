// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TrayApp, TrayMenuApp, diagnosticSummary, bypassControl, headerIndicator } from './TrayApp'
import { resetFanConfig } from './fanConfig'
import { desktopAction, copyText, isDesktop } from '../desktop'
import { api, waitForOperation } from '../api'
import { activateLanguage, prepareLanguage } from '../i18n'
import type { TraySnapshot } from './types'

vi.mock('../desktop', () => ({ desktopAction: vi.fn(), copyText: vi.fn(), isDesktop: vi.fn() }))
vi.mock('../api', () => ({ api: { setUIPreferences: vi.fn(), gateway: vi.fn(), setLocalRouting: vi.fn(), refreshLocalConnections: vi.fn(), proxyEnabled: vi.fn(), setProxyEnabled: vi.fn() }, waitForOperation: vi.fn() }))
const fixture: TraySnapshot = { indicator: 'stopped', sequence: 1, can_quit: true, notebook: true, status: {
 schema_version: 1, revision: 'test', gateway: 'stopped', topology: 'same_lan', lan_ip: '192.0.2.10', dhcp: 'stopped', mihomo: 'stopped', tun: 'stopped', pf_anchor: 'unloaded', forwarding: 'disabled', ipv4_takeover: 'stopped', ipv6_takeover: 'disabled', client_count: 0, drift: false, doctor_healthy: false, recovery_required: false, warnings: [], sleep_prevention: { enabled: false, active: false }, ui_preferences: { schema_version: 1, language: 'en' },
} }
beforeEach(async () => {
 resetFanConfig()
 await prepareLanguage('en'); activateLanguage('en')
 vi.mocked(isDesktop).mockReturnValue(false)
 vi.mocked(desktopAction).mockImplementation(async () => fixture)
 vi.mocked(api.setUIPreferences).mockImplementation(async value => ({ schema_version: 1, language: 'en', menu_bar: { download: true, cpu: true, gpu: true, memory: true, disk: true, temperature: true, ...value.menu_bar } }))
 vi.mocked(api.gateway).mockImplementation(async action => ({ id: `op-${action}`, kind: action, state: 'running' }))
 vi.mocked(api.setLocalRouting).mockResolvedValue({ mode: 'rule', udp_behavior: 'rules', consistent: true, new_connections_only: true } as never)
 vi.mocked(api.refreshLocalConnections).mockResolvedValue({ matched_connections: 0, closed_connections: 0 } as never)
 vi.mocked(api.proxyEnabled).mockResolvedValue({ schema_version: 1, enabled: true, mode: 'rule', live: true })
 vi.mocked(api.setProxyEnabled).mockImplementation(async enabled => ({ schema_version: 1, enabled, mode: enabled ? 'rule' : 'direct', live: true }))
 vi.mocked(waitForOperation).mockImplementation(async id => ({ id, kind: id.replace('op-', ''), state: 'succeeded' }))
})
afterEach(() => { cleanup(); vi.clearAllMocks(); activateLanguage('zh-Hans'); localStorage.clear(); delete window.__opensurgeWindowVisible })

it('marks incomplete device observations without hiding the gateway status', async () => {
 const status = { ...fixture.status!, devices_error: 'read DHCP leases: invalid line', client_count: 1 }
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, status })
 render(<TrayApp />)
 expect(await screen.findByText('Incomplete data')).toBeTruthy()
 expect(screen.getAllByText('Stopped').length).toBeGreaterThan(0)
 expect(diagnosticSummary(status)).toContain('Clients: 1 (incomplete: read DHCP leases: invalid line)')
})

it('opens a separate native menu without mounting its content in the overview', async () => {
 vi.mocked(isDesktop).mockReturnValue(true)
 render(<TrayApp />)
 expect(screen.queryByRole('button', { name: /Open OpenSurge/ })).toBeNull()
 expect(screen.queryByRole('button', { name: /Network status/ })).toBeNull()
 const trigger = screen.getByRole('button', { name: 'More actions' })
 await userEvent.click(trigger)
 expect(desktopAction).toHaveBeenCalledWith('toggle-tray-menu')
 expect(screen.queryByText('Quit Desktop App Only…')).toBeNull()
 act(() => window.dispatchEvent(new CustomEvent('opensurge:tray-menu', { detail: true })))
 expect(trigger.getAttribute('aria-expanded')).toBe('true')
 act(() => window.dispatchEvent(new CustomEvent('opensurge:tray-menu', { detail: false })))
 expect(trigger.getAttribute('aria-expanded')).toBe('false')
})

it('shares action eligibility and native confirmation in the standalone menu', async () => {
 vi.mocked(isDesktop).mockReturnValue(true)
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, can_quit: false, service_actions: true })
 render(<TrayMenuApp />)
 await screen.findByRole('dialog', { name: 'More actions' })
 expect(screen.getByRole('button', { name: /Open OpenSurge/ })).toBeTruthy()
 expect((screen.getByRole('button', { name: 'Quit OpenSurge…' }) as HTMLButtonElement).disabled).toBe(true)
 await userEvent.click(screen.getByRole('button', { name: 'Quit Desktop App Only…' }))
 expect(desktopAction).toHaveBeenCalledWith('quit', { full: false })
})

it('presents pending configuration and cached diagnostics without a runtime alarm', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'running', status: { ...fixture.status!, gateway: 'running', drift: true,
  presentation: { state: 'running', busy: false, config_pending: true, diagnosis_warning: true },
 } })
 render(<TrayApp />)
 await screen.findByText('Configuration changes are pending; the previous configuration is still in use')
 expect(screen.queryByRole('alert')).toBeNull()
 expect(screen.getByText('The last diagnostic run found items to review')).toBeTruthy()
 expect(document.querySelector('.tray-dot.running')).toBeTruthy()
})

it('shows startup progress instead of a fault for incomplete runtime components', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'starting', can_quit: false, status: { ...fixture.status!, gateway: 'degraded',
  presentation: { state: 'starting', phase: 'starting_mihomo', busy: true, config_pending: false, diagnosis_warning: false },
 } })
 render(<TrayApp />)
 await screen.findByText('Starting Mihomo and waiting for readiness')
 expect(screen.queryByRole('alert')).toBeNull()
 expect(document.querySelector('.tray-dot.transition')).toBeTruthy()
 expect(screen.getByRole('main').textContent).not.toMatch(/[\u3400-\u9fff]/)
})

it('uses the concrete runtime failure reason rather than an unrelated warning', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'degraded', can_quit: false, status: { ...fixture.status!, gateway: 'degraded', warnings: ['unrelated policy observation'],
  presentation: { state: 'degraded', reason: 'dns_stopped', busy: false, config_pending: false, diagnosis_warning: false },
 } })
 render(<TrayApp />)
 await screen.findByText('DHCP / DNS service has stopped')
 expect(screen.getByRole('alert').textContent).not.toContain('unrelated policy observation')
})

it('focuses the panel on reopen without stealing existing keyboard focus', async () => {
 render(<TrayApp />)
 const panel = screen.getByRole('main')
 expect(document.activeElement).toBe(panel)
 screen.getByLabelText('More actions').focus()
 expect(document.activeElement).toBe(screen.getByLabelText('More actions'))
 document.dispatchEvent(new Event('visibilitychange'))
 expect(document.activeElement).toBe(screen.getByLabelText('More actions'))
 window.__opensurgeWindowVisible = false
 document.dispatchEvent(new Event('visibilitychange'))
 window.__opensurgeWindowVisible = true
 document.dispatchEvent(new Event('visibilitychange'))
 expect(document.activeElement).toBe(panel)
})

it('opens the browser through a native grant action and makes failures retryable', async () => {
 let finish: () => void = () => {}
 vi.mocked(desktopAction).mockImplementation(async action => {
  if (action === 'open-browser') return new Promise<void>(resolve => { finish = resolve })
  return fixture
 })
 render(<TrayApp />)
 await userEvent.click(screen.getByLabelText('More actions'))
 await userEvent.click(screen.getByRole('button', { name: 'Open in browser' }))
 expect(desktopAction).toHaveBeenCalledWith('open-browser')
 expect((screen.getByRole('button', { name: 'Opening browser…' }) as HTMLButtonElement).disabled).toBe(true)
 finish()
 await waitFor(() => expect((screen.getByRole('button', { name: 'Open in browser' }) as HTMLButtonElement).disabled).toBe(false))
 vi.mocked(desktopAction).mockRejectedValueOnce(new Error('Browser could not be opened'))
 await userEvent.click(screen.getByRole('button', { name: 'Open in browser' }))
 expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Browser could not be opened')
 expect((screen.getByRole('button', { name: 'Open in browser' }) as HTMLButtonElement).disabled).toBe(false)
 expect(vi.mocked(desktopAction).mock.calls.some(([action]) => action === 'open-external')).toBe(false)
})

it('opens the existing main window and copies a credential-free diagnostic summary', async () => {
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 await userEvent.click(screen.getByLabelText('More actions'))
 await userEvent.click(screen.getByRole('button', { name: /Open OpenSurge/ }))
 expect(desktopAction).toHaveBeenCalledWith('show-main', { page: 'dashboard' })
 await userEvent.click(screen.getByRole('button', { name: /Active devices/ }))
 await userEvent.click(screen.getByRole('button', { name: /View all/ }))
 expect(desktopAction).toHaveBeenCalledWith('show-main', { page: 'dashboard', section: 'active-devices' })
 await userEvent.click(screen.getByLabelText('More actions'))
 await userEvent.click(screen.getByRole('button', { name: 'Copy diagnostic summary' }))
 expect(copyText).toHaveBeenCalledWith(diagnosticSummary(fixture.status))
 expect(diagnosticSummary(fixture.status)).toContain('PF: unloaded')
})

it('keeps network details out of keyboard navigation until the disclosure opens', async () => {
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 await userEvent.click(screen.getByLabelText('More actions'))
 const disclosure = screen.getByRole('button', { name: /Network status/ })
 expect(disclosure.getAttribute('aria-expanded')).toBe('false')
 expect(screen.queryByRole('button', { name: /View network settings/i })).toBeNull()
 disclosure.focus()
 await userEvent.keyboard('{Enter}')
 expect(disclosure.getAttribute('aria-expanded')).toBe('true')
 expect(screen.getByRole('button', { name: /View network settings/i })).toBeTruthy()
 expect(document.getElementById('tray-network-details')?.hasAttribute('inert')).toBe(false)
 await userEvent.keyboard(' ')
 expect(disclosure.getAttribute('aria-expanded')).toBe('false')
 expect(document.getElementById('tray-network-details')?.hasAttribute('inert')).toBe(true)
})

it('presents recovery before runtime state and clears actionable controls on disconnection', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'recovery', can_quit: false, status: { ...fixture.status!, recovery_required: true, recovery_stage: 'gateway_stopped_waiting_router_dhcp' } })
 render(<TrayApp />)
 await screen.findByRole('button', { name: 'Continue recovery' })
 expect(screen.getByRole('alert').textContent).toContain('Network recovery')
 await userEvent.click(screen.getByLabelText('More actions'))
 expect((screen.getByRole('button', { name: 'Quit OpenSurge…' }) as HTMLButtonElement).disabled).toBe(true)
 expect((screen.getByRole('button', { name: 'Quit Desktop App Only…' }) as HTMLButtonElement).disabled).toBe(false)
 vi.mocked(desktopAction).mockResolvedValue({ status: null, sequence: 2, indicator: 'unreachable', can_quit: false, notebook: true })
 await userEvent.click(screen.getByRole('button', { name: 'Refresh status' }))
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title') ?? '').not.toBe('192.0.2.10'))
 expect((screen.getByRole('switch', { name: 'Keep running with lid closed' }) as HTMLInputElement).disabled).toBe(true)
 expect(screen.queryByRole('button', { name: 'Continue recovery' })).toBeNull()
})

it('routes full exit to native confirmation only when the service snapshot permits it', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, service_actions: true })
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 await userEvent.click(screen.getByLabelText('More actions'))
 await userEvent.click(screen.getByRole('button', { name: 'Quit OpenSurge…' }))
 expect(desktopAction).toHaveBeenCalledWith('quit', { full: true })
})

it('keeps host meters outside the chart tabs', async () => {
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 expect(document.querySelector('.tray-host-meters .tray-rates-host')).toBeTruthy()
 expect(document.querySelector('.tray-cpu .tray-rates-host')).toBeNull()
 expect(screen.getByRole('switch', { name: 'CPU usage' })).toBeTruthy()
 await userEvent.click(screen.getByRole('button', { name: 'Traffic' }))
 expect(screen.getByRole('switch', { name: 'CPU usage' })).toBeTruthy()
 await userEvent.click(screen.getByRole('button', { name: 'Fan' }))
 expect(screen.getByRole('switch', { name: 'Fan speed' })).toBeTruthy()
})

it('toggles menu bar meters from the host status switches', async () => {
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 const cpu = screen.getByRole('switch', { name: 'CPU usage' }) as HTMLInputElement
 expect(cpu.checked).toBe(true)
 await userEvent.click(cpu)
 await waitFor(() => expect(api.setUIPreferences).toHaveBeenCalledWith({ menu_bar: { download: true, cpu: false, gpu: true, memory: true, disk: true, temperature: true } }))
 expect(desktopAction).toHaveBeenCalledWith('menubar-status', { refresh: true })
})

it('acknowledges sleep changes once and shows the heat warning', async () => {
 let enabled = false
 vi.mocked(desktopAction).mockImplementation(async (action) => {
  if (action === 'sleep-prevention') { enabled = true; return { enabled: true, active: true } }
  return { ...fixture, sequence: enabled ? 2 : 1, status: { ...fixture.status!, sleep_prevention: { enabled, active: enabled } } }
 })
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 await userEvent.click(screen.getByRole('switch', { name: 'Keep running with lid closed' }))
 await waitFor(() => expect((screen.getByRole('switch', { name: 'Keep running with lid closed' }) as HTMLInputElement).checked).toBe(true))
 expect(vi.mocked(desktopAction).mock.calls.filter(([action]) => action === 'sleep-prevention')).toEqual([['sleep-prevention', { enabled: true }]])
 expect(await screen.findByText(/unventilated bag/)).toBeTruthy()
})

it('hides lid-closed running on a desktop Mac', async () => {
 vi.mocked(desktopAction).mockImplementation(async () => ({ ...fixture, notebook: false }))
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 expect(screen.queryByRole('switch', { name: 'Keep running with lid closed' })).toBeNull()
 expect(screen.getByRole('switch', { name: 'Fan speed' })).toBeTruthy()
})

it('starts bypass routing from the title-bar control', async () => {
 render(<TrayApp />)
 await userEvent.click(await screen.findByRole('button', { name: 'Start bypass routing' }))
 await waitFor(() => expect(api.gateway).toHaveBeenCalledWith('start'))
 expect(waitForOperation).toHaveBeenCalledWith('op-start')
 expect(api.setLocalRouting).toHaveBeenCalledWith('rule')
 expect(api.refreshLocalConnections).toHaveBeenCalled()
 expect(desktopAction).toHaveBeenCalledWith('menubar-status', { refresh: true })
})

it('stops bypass routing from the title-bar control without a confirmation dialog', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'running', status: { ...fixture.status!, gateway: 'running' } })
 const confirm = vi.spyOn(window, 'confirm')
 render(<TrayApp />)
 await userEvent.click(await screen.findByRole('button', { name: 'Stop bypass routing' }))
 await waitFor(() => expect(api.gateway).toHaveBeenCalledWith('stop'))
 expect(waitForOperation).toHaveBeenCalledWith('op-stop')
 expect(api.setLocalRouting).not.toHaveBeenCalled()
 expect(confirm).not.toHaveBeenCalled()
})

it('cleans leftover reboot state then starts bypass routing in one title-bar action', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'interrupted', status: { ...fixture.status!, gateway: 'stopped' } })
 render(<TrayApp />)
 expect(await screen.findByText(/Use Clean up & start in the title bar/)).toBeTruthy()
 await userEvent.click(screen.getByRole('button', { name: 'Clean leftover runtime and start bypass routing' }))
 await waitFor(() => expect(api.gateway).toHaveBeenCalledWith('start'))
 expect(vi.mocked(api.gateway).mock.calls.map(([action]) => action)).toEqual(['stop', 'start'])
 expect(vi.mocked(waitForOperation).mock.calls.map(([id]) => id)).toEqual(['op-stop', 'op-start'])
 expect(api.setLocalRouting).toHaveBeenCalledWith('rule')
})

it('shows bypass mode in the header with the LAN IP as a tooltip', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'running', status: { ...fixture.status!, gateway: 'running' } })
 render(<TrayApp />)
 const indicator = await screen.findByText('Selective Gateway', { selector: '.tray-indicator' })
 expect(indicator).toHaveProperty('title', '192.0.2.10')
 expect(screen.queryByText('Running', { selector: '.tray-indicator' })).toBeNull()
 expect(document.querySelector('.tray-subtitle')).toBeNull()
 expect(headerIndicator('running', 'same_lan', '10.0.0.1')).toEqual({ label: 'Selective Gateway', title: '10.0.0.1' })
 expect(headerIndicator('stopped', 'same_lan', '10.0.0.1').label).toBe('Stopped')
 expect(headerIndicator('running', 'same_wifi_dhcp', '10.0.0.1').label).toBe('Running')
})

it('keeps DHCP takeover off the title-bar bypass control', async () => {
 vi.mocked(desktopAction).mockResolvedValue({ ...fixture, indicator: 'stopped', status: { ...fixture.status!, topology: 'same_wifi_dhcp' } })
 render(<TrayApp />)
 expect((await screen.findByRole('button', { name: 'Start gateway' }) as HTMLButtonElement).disabled).toBe(true)
 expect(bypassControl('interrupted', 'same_lan')).toEqual(expect.objectContaining({ enabled: true, action: 'cleanup-start' }))
 expect(bypassControl('stopped', 'same_wifi_dhcp').enabled).toBe(false)
})

it('hides the fan speed and turns the curve off from the chart', async () => {
 const points = [{ c: 60, p: 0 }, { c: 72, p: 26 }, { c: 85, p: 100 }]
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 await userEvent.click(screen.getByRole('switch', { name: 'Fan speed' }))
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('fan-control', { fan_visible: false, fan_enabled: true, fan_points: points }))
 await userEvent.click(screen.getByRole('button', { name: 'Fan' }))
 await userEvent.click(screen.getByRole('switch', { name: 'Use fan curve' }))
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('fan-control', { fan_visible: false, fan_enabled: false, fan_points: points }))
 expect(api.setUIPreferences).not.toHaveBeenCalled()
})

it('hides display layout shortcuts outside the desktop host', async () => {
 render(<TrayApp />)
 await waitFor(() => expect(document.querySelector('.tray-indicator')?.getAttribute('title')).toBe('192.0.2.10'))
 expect(screen.queryByRole('button', { name: 'Save layout' })).toBeNull()
 expect(screen.queryByRole('button', { name: 'Restore layout' })).toBeNull()
 expect(screen.queryByRole('button', { name: 'Bring off-screen windows back' })).toBeNull()
})

it('saves and restores the dual-display layout from shortcut buttons', async () => {
 vi.mocked(isDesktop).mockReturnValue(true)
 let configured = true
 let matched = false
 vi.mocked(desktopAction).mockImplementation(async (action, body) => {
  if (action === 'display-restore') {
   const requested = (body as { action?: string } | undefined)?.action
   if (requested === 'snapshot') { configured = true; matched = true }
   if (requested === 'restore') matched = true
   return { enabled: configured, configured, matched, display_count: 2, needed: matched ? 'none' : configured ? 'restore' : 'snapshot', summary: 'Odyssey G5 180Hz · Odyssey G81SF 120Hz', saved_summary: configured ? 'Odyssey G5 180Hz · Odyssey G81SF 120Hz' : '' }
  }
  return fixture
 })
 render(<TrayApp />)
 const save = await screen.findByRole('button', { name: 'Save layout' })
 expect(save.compareDocumentPosition(screen.getByText('Proxy')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('display-restore', { action: 'status' }))
 expect((screen.getByRole('button', { name: 'Restore layout' }) as HTMLButtonElement).disabled).toBe(false)
 await userEvent.click(screen.getByRole('button', { name: 'Restore layout' }))
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('display-restore', { action: 'restore' }))
 expect(await screen.findByText('Restored the saved dual-display layout')).toBeTruthy()
 expect((screen.getByRole('button', { name: 'Restore layout' }) as HTMLButtonElement).disabled).toBe(true)
 await userEvent.click(screen.getByRole('button', { name: 'Save layout' }))
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('display-restore', { action: 'snapshot' }))
 expect(await screen.findByText('Saved the current dual-display layout')).toBeTruthy()
 expect((screen.getByRole('button', { name: 'Restore layout' }) as HTMLButtonElement).disabled).toBe(true)
 await userEvent.click(screen.getByRole('button', { name: 'Bring off-screen windows back' }))
 await waitFor(() => expect(desktopAction).toHaveBeenCalledWith('display-restore', { action: 'gather' }))
 expect(await screen.findByText('No off-screen windows')).toBeTruthy()
})
