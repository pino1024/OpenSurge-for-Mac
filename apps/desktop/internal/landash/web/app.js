const skyMap = {
  0: '晴', 1: '晴', 2: '少云', 3: '阴',
  45: '雾', 48: '雾',
  51: '雨', 53: '雨', 55: '雨',
  61: '小雨', 63: '中雨', 65: '大雨',
  71: '小雪', 73: '中雪', 75: '大雪',
  80: '阵雨', 81: '阵雨', 82: '暴雨',
  95: '雷雨', 96: '雷雨', 99: '雷暴',
}

const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const dateFmt = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short' })
const lunarMonthFmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'long', day: 'numeric' })
const lunarNumFmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' })
const monthGlyph = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊']
const dayGlyph = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
]
const solarTerms = [
  '小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨',
  '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑',
  '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至',
]
const termMinutes = [
  0, 21208, 42467, 63836, 85337, 107014, 128867, 150921,
  173149, 195551, 218072, 240693, 263343, 285989, 308563, 331033,
  353350, 375494, 397447, 419210, 440795, 462224, 483532, 504758,
]

function lunarOf(date) {
  const long = lunarMonthFmt.formatToParts(date)
  const num = lunarNumFmt.formatToParts(date)
  const monthLong = long.find(p => p.type === 'month')?.value || ''
  const month = Number(num.find(p => p.type === 'month')?.value) || 0
  const day = Number(num.find(p => p.type === 'day')?.value) || Number(long.find(p => p.type === 'day')?.value) || 0
  return { month, day, leap: monthLong.includes('闰') }
}

function lunarLabel(date) {
  const { month, day, leap } = lunarOf(date)
  const m = monthGlyph[month - 1] || ''
  const d = dayGlyph[day] || `${day}`
  return `农历${leap ? '闰' : ''}${m}月${d}`
}

function lunarShort(date) {
  const { month, day, leap } = lunarOf(date)
  const m = `${leap ? '闰' : ''}${monthGlyph[month - 1] || ''}`
  if (day === 1) return `${m}月`
  return dayGlyph[day] || `${day}`
}

function lunarMonthSpan(year, month0) {
  const a = lunarOf(new Date(year, month0, 1))
  const b = lunarOf(new Date(year, month0 + 1, 0))
  const lab = item => `${item.leap ? '闰' : ''}${monthGlyph[item.month - 1] || ''}月`
  const left = lab(a)
  const right = lab(b)
  return left === right ? left : `${left}/${right}`
}

const chinaDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' })

function solarTerm(date) {
  const y = date.getFullYear()
  const today = chinaDayFmt.format(date)
  const origin = Date.UTC(1900, 0, 6, 2, 5)
  for (let i = 0; i < 24; i++) {
    const t = origin + 31556925974.7 * (y - 1900) + termMinutes[i] * 60000
    if (chinaDayFmt.format(t) === today) return solarTerms[i]
  }
  return ''
}

function nthWeekday(year, month0, weekday, n) {
  const first = new Date(year, month0, 1)
  const offset = (weekday - first.getDay() + 7) % 7
  return new Date(year, month0, 1 + offset + (n - 1) * 7)
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function namedFest(date) {
  const y = date.getFullYear()
  const m = date.getMonth() + 1
  const d = date.getDate()
  const lunar = lunarOf(date)
  const next = new Date(y, date.getMonth(), d + 1)
  const nLunar = lunarOf(next)
  if (!lunar.leap && nLunar.month === 1 && nLunar.day === 1) return '除夕'
  if (!lunar.leap && lunar.month === 1 && lunar.day === 1) return '春节'
  if (!lunar.leap && lunar.month === 1 && lunar.day === 15) return '元宵'
  if (!lunar.leap && lunar.month === 5 && lunar.day === 5) return '端午'
  if (!lunar.leap && lunar.month === 7 && lunar.day === 7) return '七夕'
  if (!lunar.leap && lunar.month === 8 && lunar.day === 15) return '中秋'
  if (!lunar.leap && lunar.month === 9 && lunar.day === 9) return '重阳'
  if (m === 1 && d === 1) return '元旦'
  if (m === 2 && d === 14) return '情人节'
  if (m === 3 && d === 8) return '妇女节'
  if (m === 4 && d === 1) return '愚人节'
  if (m === 5 && d === 1) return '劳动节'
  if (sameDay(date, nthWeekday(y, 4, 0, 2))) return '母亲节'
  if (m === 6 && d === 1) return '儿童节'
  if (sameDay(date, nthWeekday(y, 5, 0, 3))) return '父亲节'
  if (m === 9 && d === 10) return '教师节'
  if (m === 10 && d === 1) return '国庆'
  if (m === 10 && d === 31) return '万圣节'
  if (m === 12 && d === 24) return '平安夜'
  if (m === 12 && d === 25) return '圣诞节'
  if (solarTerm(date) === '清明') return '清明'
  return ''
}

let festCache = { key: '', items: [] }

function upcomingFests(from) {
  const key = chinaDayFmt.format(from)
  if (festCache.key === key) return festCache.items
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const items = []
  for (let i = 0; i < 366; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    const name = namedFest(day)
    if (!name) continue
    const when = i === 0 ? '今天' : `${day.getMonth() + 1}月${day.getDate()}日`
    items.push({
      when,
      name,
      lunar: lunarLabel(day),
      ymd: chinaDayFmt.format(day),
      weekday: week[day.getDay()],
    })
  }
  festCache = { key, items }
  return items
}

function nextFestText(from) {
  const first = upcomingFests(from)[0]
  if (!first) return ''
  const lunar = first.lunar.replace(/^农历/, '')
  return `${first.when} ${first.name} · ${lunar} ${daysLeftMark(parseYmd(first.ymd), from)}`
}

function openFestSheet() {
  const items = upcomingFests(viewDate())
  document.getElementById('fest-list').innerHTML = items.map(item => (
    `<div class="fest-item"><b>${item.name}</b><span><i>新历 ${item.when} ${item.weekday}</i><i>${item.lunar}</i></span></div>`
  )).join('') || '<p class="city-empty">暂无节日</p>'
  document.getElementById('fest-sheet').hidden = false
}

function closeFestSheet() {
  document.getElementById('fest-sheet').hidden = true
}

function pad(n) { return String(n).padStart(2, '0') }
function sky(code) { return skyMap[code] || '—' }

function weatherKind(code) {
  if (code === 0 || code === 1) return 'sun'
  if (code === 2) return 'suncloud'
  if (code === 3) return 'cloud'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 71 && code < 80) return 'snow'
  if (code >= 95) return 'storm'
  if (code === 65 || code === 82) return 'heavyrain'
  if (code >= 51) return 'rain'
  return 'cloud'
}

const weatherMarks = {
  sun: '<circle cx="32" cy="32" r="13" fill="#F8C63A"/><g stroke="#F0A61B" stroke-width="3.2" stroke-linecap="round"><path d="M32 8v5M32 51v5M8 32h5M51 32h5M14 14l3.5 3.5M46.5 46.5 50 50M14 50l3.5-3.5M46.5 17.5 50 14"/></g>',
  suncloud: '<circle cx="24" cy="24" r="11" fill="#F8C63A"/><g stroke="#F0A61B" stroke-width="2.6" stroke-linecap="round"><path d="M24 10v3.5M10 24h3.5M14.2 14.2l2.4 2.4"/></g><path d="M18 46h28a9 9 0 0 0 0-18 12 12 0 0 0-22.6 3.4A8.2 8.2 0 0 0 18 46Z" fill="#EEF3F8"/><path d="M18 46h28a9 9 0 0 0 .4-3H20.2A8.2 8.2 0 0 1 18 46Z" fill="#D5DEE8"/>',
  cloud: '<path d="M14 46h34a10 10 0 0 0 0-20 13.5 13.5 0 0 0-25.6 3.6A9.2 9.2 0 0 0 14 46Z" fill="#EEF3F8"/><path d="M14 46h34a10 10 0 0 0 .5-3.2H16.6A9.2 9.2 0 0 1 14 46Z" fill="#D5DEE8"/>',
  fog: '<path d="M16 30h30a8 8 0 0 0-.4-15.8A11 11 0 0 0 24 18.4 7.6 7.6 0 0 0 16 30Z" fill="#D7DDE4"/><g fill="none" stroke="#B7C0C9" stroke-width="3" stroke-linecap="round"><path d="M14 38h36M18 45h28M16 52h32"/></g>',
  rain: '<path d="M16 36h30a9 9 0 0 0 0-18 12 12 0 0 0-22.8 3.2A8 8 0 0 0 16 36Z" fill="#EEF3F8"/><path d="M16 36h30a9 9 0 0 0 .4-2.8H18.2A8 8 0 0 1 16 36Z" fill="#D5DEE8"/><g fill="#4DA3E8"><path d="M22 42c0 3-2.4 6-2.4 6s-2.4-3-2.4-6a2.4 2.4 0 1 1 4.8 0Z"/><path d="M32 44c0 3-2.4 6-2.4 6s-2.4-3-2.4-6a2.4 2.4 0 1 1 4.8 0Z"/><path d="M42 42c0 3-2.4 6-2.4 6s-2.4-3-2.4-6a2.4 2.4 0 1 1 4.8 0Z"/></g>',
  heavyrain: '<path d="M16 34h30a9 9 0 0 0 0-18 12 12 0 0 0-22.8 3.2A8 8 0 0 0 16 34Z" fill="#C5D0DC"/><g fill="#3B8FD4"><path d="M20 40c0 3.4-2.6 6.6-2.6 6.6S14.8 43.4 14.8 40a2.6 2.6 0 1 1 5.2 0Z"/><path d="M29 42c0 3.4-2.6 6.6-2.6 6.6S23.8 45.4 23.8 42a2.6 2.6 0 1 1 5.2 0Z"/><path d="M38 40c0 3.4-2.6 6.6-2.6 6.6S32.8 43.4 32.8 40a2.6 2.6 0 1 1 5.2 0Z"/><path d="M47 42c0 3.4-2.6 6.6-2.6 6.6S41.8 45.4 41.8 42a2.6 2.6 0 1 1 5.2 0Z"/></g>',
  snow: '<path d="M16 36h30a9 9 0 0 0 0-18 12 12 0 0 0-22.8 3.2A8 8 0 0 0 16 36Z" fill="#EEF3F8"/><g fill="#F4FBFF" stroke="#C9D7E4" stroke-width="1"><circle cx="22" cy="46" r="2.3"/><circle cx="32" cy="52" r="2.3"/><circle cx="41" cy="45" r="2.3"/><circle cx="28" cy="42" r="1.6"/><circle cx="38" cy="50" r="1.6"/></g>',
  storm: '<path d="M16 34h28a8.5 8.5 0 0 0 0-17 11.5 11.5 0 0 0-21.6 3A7.6 7.6 0 0 0 16 34Z" fill="#9AA7B5"/><path d="m32 34-8 12h8l-4 14 14-16h-8l6-10Z" fill="#F8C63A"/>',
}

function weatherSvg(code) {
  const mark = weatherMarks[weatherKind(code)] || weatherMarks.cloud
  return `<svg viewBox="0 0 64 64">${mark}</svg>`
}

function weatherIcon(code, cls) {
  return `<span class="${cls}">${weatherSvg(code)}</span>`
}

let weatherData = null
let selectedYmd = chinaDayFmt.format(new Date())
let weekOffset = 0
let currentPlace = null
let cityTimer = 0

const PLACE_KEY = 'lan-dashboard.place.v1'
const hotCities = [
  { name: '深圳', lat: 22.5431, lon: 114.0579, region: '广东' },
  { name: '北京', lat: 39.9042, lon: 116.4074, region: '北京' },
  { name: '上海', lat: 31.2304, lon: 121.4737, region: '上海' },
  { name: '广州', lat: 23.1291, lon: 113.2644, region: '广东' },
  { name: '梅州', lat: 24.2886, lon: 116.1222, region: '广东' },
  { name: '杭州', lat: 30.2741, lon: 120.1551, region: '浙江' },
  { name: '成都', lat: 30.5728, lon: 104.0668, region: '四川' },
  { name: '武汉', lat: 30.5928, lon: 114.3055, region: '湖北' },
  { name: '西安', lat: 34.3416, lon: 108.9398, region: '陕西' },
  { name: '南京', lat: 32.0603, lon: 118.7969, region: '江苏' },
  { name: '重庆', lat: 29.563, lon: 106.5516, region: '重庆' },
  { name: '香港', lat: 22.3193, lon: 114.1694, region: '香港' },
  { name: '台北', lat: 25.033, lon: 121.5654, region: '台湾' },
]

function placeKey(place) {
  if (!place) return ''
  return `${Number(place.lat).toFixed(2)},${Number(place.lon).toFixed(2)}`
}

function readPlaceStore() {
  try {
    return JSON.parse(localStorage.getItem(PLACE_KEY) || '{}')
  } catch {
    return {}
  }
}

function writePlaceStore(store) {
  localStorage.setItem(PLACE_KEY, JSON.stringify(store))
}

function savedPlaces() {
  return readPlaceStore().saved || []
}

function isFav(place) {
  const key = placeKey(place)
  return savedPlaces().some(item => placeKey(item) === key)
}

function setCurrentPlace(place) {
  if (!place?.lat) return
  currentPlace = { name: place.name || '当前位置', lat: place.lat, lon: place.lon, region: place.region || '' }
  const store = readPlaceStore()
  store.current = currentPlace
  writePlaceStore(store)
  paintCity()
}

function toggleFav(place = currentPlace) {
  if (!place?.lat) return
  const store = readPlaceStore()
  const saved = store.saved || []
  const key = placeKey(place)
  const next = saved.some(item => placeKey(item) === key)
    ? saved.filter(item => placeKey(item) !== key)
    : [{ name: place.name, lat: place.lat, lon: place.lon, region: place.region || '' }, ...saved.filter(item => placeKey(item) !== key)].slice(0, 12)
  store.saved = next
  store.current = currentPlace
  writePlaceStore(store)
  paintCity()
  paintCitySheet()
}

function paintCity() {
  document.getElementById('city-name').textContent = currentPlace?.name || '—'
  const fav = document.getElementById('fav-btn')
  const on = isFav(currentPlace)
  fav.textContent = on ? '★' : '☆'
  fav.classList.toggle('on', on)
}

function esc(value) {
  return String(value || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

function cityItem(place) {
  const on = isFav(place) ? ' on' : ''
  const region = place.region ? `<i>${esc(place.region)}</i>` : ''
  return `<div class="city-item" data-lat="${place.lat}" data-lon="${place.lon}" data-name="${esc(place.name)}" data-region="${esc(place.region || '')}"><button type="button" class="star${on}">${on ? '★' : '☆'}</button><button type="button" class="pick"><b>${esc(place.name)}</b>${region}</button></div>`
}

function paintCitySheet(hits) {
  const searching = Array.isArray(hits)
  const favs = savedPlaces()
  document.getElementById('city-favs').innerHTML = favs.length ? favs.map(place => cityItem(place)).join('') : '<p class="city-empty">还没有收藏</p>'
  document.getElementById('city-hot').innerHTML = hotCities.map(place => cityItem(place)).join('')
  document.getElementById('city-fav-label').hidden = searching
  document.getElementById('city-favs').hidden = searching
  document.getElementById('city-hot-label').hidden = searching
  document.getElementById('city-hot').hidden = searching
  const label = document.getElementById('city-hit-label')
  const box = document.getElementById('city-hits')
  if (searching) {
    label.hidden = false
    box.innerHTML = hits.length ? hits.map(place => cityItem(place)).join('') : '<p class="city-empty">没有找到城市</p>'
  } else {
    label.hidden = true
    box.innerHTML = ''
  }
}

function openCitySheet() {
  document.getElementById('city-sheet').hidden = false
  paintCitySheet()
  document.getElementById('city-q').value = ''
  document.getElementById('city-q').focus()
}

function closeCitySheet() {
  document.getElementById('city-sheet').hidden = true
}

function placeFromNode(node) {
  const row = node.closest('[data-lat]')
  if (!row) return null
  return { name: row.dataset.name, lat: Number(row.dataset.lat), lon: Number(row.dataset.lon), region: row.dataset.region || '' }
}

function todayYmd() {
  return chinaDayFmt.format(new Date())
}

function parseYmd(value) {
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0)
}

function mondayOf(offset) {
  const now = new Date()
  const weekday = now.getDay()
  const toMonday = weekday === 0 ? -6 : 1 - weekday
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + toMonday + offset * 7, 12, 0, 0)
}

function weekDays(offset) {
  const start = mondayOf(offset)
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12, 0, 0)
    return chinaDayFmt.format(date)
  })
}

function viewDate() {
  return selectedYmd === todayYmd() ? new Date() : parseYmd(selectedYmd)
}

const CLOCK_FONTS = [
  { name: '默认', family: '"SF Pro Display", "PingFang SC", system-ui, sans-serif' },
  { name: '贝果脂肪一', family: '"Bagel Fat One", system-ui, sans-serif' },
  { name: '佩拉尔塔', family: '"Peralta", system-ui, sans-serif' },
  { name: '鲁比克宝石', family: '"Rubik Gemstones", system-ui, sans-serif' },
  { name: 'Moonrocks', family: '"Rubik Moonrocks", system-ui, sans-serif' },
  { name: 'Londrina', family: '"Londrina Outline", system-ui, sans-serif' },
  { name: 'Boogaloo', family: 'Boogaloo, system-ui, sans-serif' },
  { name: 'Doodle', family: '"Rubik Doodle Shadow", system-ui, sans-serif' },
  { name: 'Mogra', family: 'Mogra, system-ui, sans-serif' },
  { name: 'Microbe', family: '"Rubik Microbe", system-ui, sans-serif' },
  { name: 'Jua', family: 'Jua, system-ui, sans-serif' },
  { name: 'Poetsen', family: '"Poetsen One", system-ui, sans-serif' },
  { name: 'Galada', family: 'Galada, system-ui, sans-serif' },
  { name: '阿尔德里奇', family: '"Aldrich", system-ui, sans-serif' },
  { name: '黑色行动一号', family: '"Black Ops One", system-ui, sans-serif' },
  { name: '理由', family: '"Rationale", system-ui, sans-serif' },
  { name: 'Wallpoet', family: '"Wallpoet", system-ui, sans-serif' },
  { name: 'Tomorrow', family: '"Tomorrow", system-ui, sans-serif' },
  { name: 'Lubrifont', family: '"WDXL Lubrifont JP N", system-ui, sans-serif' },
  { name: 'Bruno Ace', family: '"Bruno Ace SC", system-ui, sans-serif' },
  { name: 'Stick No Bills', family: '"Stick No Bills", system-ui, sans-serif' },
  { name: '杜鲁桑斯', family: '"Duru Sans", system-ui, sans-serif' },
  { name: 'Spline Mono', family: '"Spline Sans Mono", ui-monospace, monospace' },
]
const CLOCK_FONT_KEY = 'landash-clock-font'
const CLOCK_SIZE_KEY = 'landash-clock-size'
const CLOCK_HEIGHT_KEY = 'landash-clock-height'
const CLOCK_WEIGHT_KEY = 'landash-clock-weight'
const CLOCK_SIZES = ['0.78', '0.88', '1', '1.12', '1.24', '1.38']
const CLOCK_HEIGHTS = ['1.56', '1.72', '1.92', '2.12', '2.32', '2.56']
const CLOCK_WEIGHTS = {
  300: { weight: '300', stroke: '0em' },
  400: { weight: '400', stroke: '0.008em' },
  500: { weight: '500', stroke: '0.02em' },
  600: { weight: '600', stroke: '0.034em' },
  700: { weight: '700', stroke: '0.05em' },
  800: { weight: '800', stroke: '0.07em' },
  900: { weight: '900', stroke: '0.094em' },
}

function clockFontIndex() {
  const saved = localStorage.getItem(CLOCK_FONT_KEY)
  const i = CLOCK_FONTS.findIndex(item => item.name === saved)
  return i >= 0 ? i : 0
}

function clockSizeValue() {
  const saved = localStorage.getItem(CLOCK_SIZE_KEY) || '1'
  return CLOCK_SIZES.includes(saved) ? saved : '1'
}

function clockHeightValue() {
  const saved = localStorage.getItem(CLOCK_HEIGHT_KEY) || '1.92'
  return CLOCK_HEIGHTS.includes(saved) ? saved : '1.92'
}

function clockWeightValue() {
  const raw = localStorage.getItem(CLOCK_WEIGHT_KEY) || '700'
  if (CLOCK_WEIGHTS[raw]) return raw
  if (raw === '560' || raw === '640') return '700'
  return '700'
}

function applyClockStyle() {
  const font = CLOCK_FONTS[clockFontIndex()]
  const root = document.getElementById('time')
  root?.style.setProperty('--clock-font', font.family)
  root?.style.setProperty('--clock-scale', clockSizeValue())
  root?.style.setProperty('--clock-stretch', String(Number(clockHeightValue()) / 1.92))
  const weight = CLOCK_WEIGHTS[clockWeightValue()]
  root?.style.setProperty('--clock-weight', weight.weight)
  root?.style.setProperty('--clock-stroke', weight.stroke)
  const fontSel = document.getElementById('clock-font')
  const sizeSel = document.getElementById('clock-size')
  const heightSel = document.getElementById('clock-height')
  const weightSel = document.getElementById('clock-weight')
  if (fontSel) fontSel.value = font.name
  if (sizeSel) sizeSel.value = clockSizeValue()
  if (heightSel) heightSel.value = clockHeightValue()
  if (weightSel) weightSel.value = clockWeightValue()
}

function stepSelect(id, delta) {
  const sel = document.getElementById(id)
  if (!sel || !sel.options.length) return
  const n = sel.options.length
  sel.selectedIndex = ((sel.selectedIndex + delta) % n + n) % n
  sel.dispatchEvent(new Event('change'))
}

function paintClockFontSelect() {
  const sel = document.getElementById('clock-font')
  if (!sel) return
  const current = CLOCK_FONTS[clockFontIndex()].name
  sel.innerHTML = CLOCK_FONTS.map(item => (
    `<option value="${item.name}"${item.name === current ? ' selected' : ''}>${item.name}</option>`
  )).join('')
}

const WAKE_KEY = 'landash-wake-hm'

function wakeHM() {
  const raw = localStorage.getItem(WAKE_KEY) || '08:15'
  const [h, m] = raw.split(':').map(Number)
  return { h: Number.isFinite(h) ? h : 8, m: Number.isFinite(m) ? m : 15 }
}

function wakeLabel() {
  const { h, m } = wakeHM()
  return `工作日 ${h}:${pad(m)}`
}

function ensureFlipClock() {
  const root = document.getElementById('time')
  if (!root || root.dataset.ready) return root
  root.dataset.ready = '1'
  root.dataset.intro = '1'
  const tile = id => `<div class="flip-shell" data-slot="${id}"><div class="flip"><div class="base top"><span>8</span></div><div class="base bot"><span>8</span></div><div class="flap upper"><span>8</span></div><div class="flap lower"><span>8</span></div></div></div>`
  root.innerHTML = `<div class="flip-pair">${tile('h0')}${tile('h1')}</div><div class="flip-colon" aria-hidden="true"><i></i><i></i></div><div class="flip-pair">${tile('m0')}${tile('m1')}</div>`
  root.querySelectorAll('.flip-shell').forEach(el => { el.dataset.val = '8' })
  return root
}

function setFlipDigit(el, next, force) {
  if (!el) return
  const n = String(next)
  const spans = el.querySelectorAll('span')
  if (!force && el.dataset.val === n) return
  const prev = el.dataset.val ?? n
  el.dataset.val = n
  el.querySelector('.flap.upper span').textContent = prev
  el.querySelector('.base.bot span').textContent = prev
  el.querySelector('.base.top span').textContent = n
  el.querySelector('.flap.lower span').textContent = n
  el.classList.remove('play')
  void el.offsetWidth
  el.classList.add('play')
  clearTimeout(el._mid)
  clearTimeout(el._flip)
  el._mid = setTimeout(() => {
    el.querySelector('.base.bot span').textContent = n
  }, 320)
  el._flip = setTimeout(() => {
    spans.forEach(node => { node.textContent = n })
    el.classList.remove('play')
  }, 700)
}

function paintClock() {
  const root = ensureFlipClock()
  const now = new Date()
  const hh = pad(now.getHours())
  const mm = pad(now.getMinutes())
  const view = viewDate()
  const digits = [hh[0], hh[1], mm[0], mm[1]]
  const slots = ['h0', 'h1', 'm0', 'm1']
  if (root.dataset.intro === '1') {
    root.dataset.intro = '0'
    slots.forEach((id, i) => {
      setTimeout(() => setFlipDigit(document.querySelector(`[data-slot="${id}"]`), digits[i], true), 90 + i * 110)
    })
  } else {
    slots.forEach((id, i) => setFlipDigit(document.querySelector(`[data-slot="${id}"]`), digits[i]))
  }
  document.querySelector('.flip-colon')?.classList.toggle('off', now.getSeconds() % 2 !== 0)
  root.setAttribute('aria-label', `${hh}:${mm}`)
  document.getElementById('date').textContent = dateFmt.format(view)
  document.getElementById('next-fest').innerHTML = nextFestText(view)
}

function tick() {
  paintClock()
  paintWakeBtn()
  paintNextEvent()
  maybeWeekdayAlarm()
  maybeEventAlarm()
}

const SONG_DB = 'lan-dashboard'
const SONG_STORE = 'files'
let audioCtx = null
let alarmPulse = 0
let alarmLimit = 0
let alarmOsc = null
let alarmGain = null
let weekdayPlayed = ''
const eventPlayed = new Set()
let wakeUntil = 0
let wakeWait = 0
let songObjectUrl = ''
let songAudio = null

function daysUntil(target, from = new Date()) {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const end = new Date(target.getFullYear(), target.getMonth(), target.getDate())
  return Math.round((end - start) / 86400000)
}

function daysLeftText(target, from = new Date()) {
  const n = daysUntil(target, from)
  if (n <= 0) return '今天'
  if (n === 1) return '明天'
  return `${n}天`
}

function daysLeftMark(target, from = new Date()) {
  return `<span class="days-left">${daysLeftText(target, from)}</span>`
}

function openSongDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SONG_DB, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(SONG_STORE)) db.createObjectStore(SONG_STORE)
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function trafficCacheKey(range = trafficRange, at = trafficAt()) {
  return `traffic:${range}:${at || 'now'}`
}

function readTrafficMemory(range = trafficRange) {
  try {
    return JSON.parse(localStorage.getItem(`landash-traffic:${range}`) || 'null')
  } catch {
    return null
  }
}

function writeTrafficMemory(range, data) {
  if (!data || data.ok === false) return
  try { localStorage.setItem(`landash-traffic:${range}`, JSON.stringify(data)) } catch {}
  openSongDB().then(db => {
    const tx = db.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(data, trafficCacheKey(range, trafficAt()))
  }).catch(() => {})
}

function applyTrafficPack(pack) {
  if (!pack) return false
  const slice = pack[trafficRange] || pack.hour
  if (!slice || typeof slice !== 'object') return false
  paintVolume({
    ...slice,
    ok: true,
    download: pack.download,
    download_ok: pack.download_ok,
  })
  return true
}

async function loadSong() {
  try {
    const db = await openSongDB()
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(SONG_STORE, 'readonly')
      const req = tx.objectStore(SONG_STORE).get('alarm-song')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const label = document.getElementById('song-label')
    if (!rec?.blob) {
      if (label) label.textContent = '铃声'
      document.querySelector('.song-btn')?.classList.remove('on')
      return
    }
    if (songObjectUrl) URL.revokeObjectURL(songObjectUrl)
    songObjectUrl = URL.createObjectURL(rec.blob)
    songAudio = new Audio(songObjectUrl)
    songAudio.loop = true
    if (label) label.textContent = rec.name ? rec.name.replace(/\.[^.]+$/, '') : '已选歌'
    document.querySelector('.song-btn')?.classList.add('on')
  } catch {}
}

async function saveSong(file) {
  const db = await openSongDB()
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SONG_STORE, 'readwrite')
    tx.objectStore(SONG_STORE).put({ name: file.name, blob: file }, 'alarm-song')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  await loadSong()
  try { await songAudio?.play() } catch {}
  setTimeout(() => { try { songAudio.pause(); songAudio.currentTime = 0 } catch {} }, 2500)
}

async function armAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (Ctx) {
    if (!audioCtx) audioCtx = new Ctx()
    if (audioCtx.state === 'suspended') await audioCtx.resume()
  }
  try { await songAudio?.play(); songAudio.pause(); songAudio.currentTime = 0 } catch {}
}

function stopRing() {
  cancelWakeTest()
  clearTimeout(alarmLimit)
  alarmLimit = 0
  clearInterval(alarmPulse)
  alarmPulse = 0
  try { alarmOsc?.stop() } catch {}
  try { alarmOsc?.disconnect() } catch {}
  try { alarmGain?.disconnect() } catch {}
  alarmOsc = null
  alarmGain = null
  try { songAudio.pause(); songAudio.currentTime = 0 } catch {}
  document.getElementById('alarm-ring').hidden = true
}

function startBeep() {
  if (!audioCtx) return
  alarmOsc = audioCtx.createOscillator()
  alarmGain = audioCtx.createGain()
  alarmOsc.type = 'square'
  alarmOsc.frequency.value = 880
  alarmGain.gain.value = 0.22
  alarmOsc.connect(alarmGain)
  alarmGain.connect(audioCtx.destination)
  alarmOsc.start()
  alarmPulse = setInterval(() => {
    if (alarmOsc) alarmOsc.frequency.value = alarmOsc.frequency.value === 880 ? 1240 : 880
  }, 260)
}

function startRing(text) {
  document.getElementById('alarm-ring-text').textContent = text || '闹铃'
  document.getElementById('alarm-ring').hidden = false
  navigator.wakeLock?.request('screen').catch(() => {})
  clearTimeout(alarmLimit)
  alarmLimit = setTimeout(() => stopRing(), 3 * 60 * 1000)
  if (songAudio) {
    songAudio.loop = true
    songAudio.play().catch(() => startBeep())
    return
  }
  startBeep()
}

function weekdayDue(date) {
  const day = date.getDay()
  const { h, m } = wakeHM()
  return day >= 1 && day <= 5 && date.getHours() === h && date.getMinutes() === m
}

function maybeWeekdayAlarm() {
  const now = new Date()
  if (!weekdayDue(now)) return
  const key = todayYmd()
  if (weekdayPlayed === key) return
  weekdayPlayed = key
  startRing(wakeLabel())
}

function eventPlayKey(item) {
  return `${item.start}|${item.title}`
}

function maybeEventAlarm() {
  if (!document.getElementById('alarm-ring')?.hidden) return
  const now = new Date()
  for (const raw of upcomingEvents) {
    if (raw.title === '工作日 8:15' || String(raw.title).startsWith('工作日 ')) continue
    const item = nextOccurrence(raw, now)
    if (!item || !item.alarm) continue
    const start = new Date(item.start)
    if (Number.isNaN(start.getTime())) continue
    if (start.getFullYear() !== now.getFullYear() || start.getMonth() !== now.getMonth() || start.getDate() !== now.getDate()) continue
    if (start.getHours() !== now.getHours() || start.getMinutes() !== now.getMinutes()) continue
    const key = eventPlayKey(item)
    if (eventPlayed.has(key)) continue
    eventPlayed.add(key)
    startRing(item.title)
    return
  }
}

function nextWeekdayWake(from = new Date()) {
  const { h, m } = wakeHM()
  for (let i = 0; i < 8; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, h, m, 0, 0)
    const weekday = day.getDay()
    if (weekday < 1 || weekday > 5) continue
    if (day > from) return day
  }
  return new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1, h, m, 0, 0)
}

function paintWakeBtn() {
  const btn = document.getElementById('wake-btn')
  if (!btn) return
  if (wakeUntil) {
    const left = Math.max(0, Math.ceil((wakeUntil - Date.now()) / 1000))
    btn.textContent = left > 0 ? `${left}秒后响` : '响铃中'
    btn.classList.add('on')
    return
  }
  const next = nextWeekdayWake()
  btn.innerHTML = `${next.getMonth() + 1}月${next.getDate()}日 ${next.getHours()}:${pad(next.getMinutes())} ${daysLeftMark(next)}`
  btn.classList.remove('on')
}

function cancelWakeTest() {
  clearTimeout(wakeWait)
  wakeWait = 0
  wakeUntil = 0
  paintWakeBtn()
}

async function testWakeAlarm() {
  if (wakeUntil) {
    cancelWakeTest()
    stopRing()
    return
  }
  await armAudio()
  wakeUntil = Date.now() + 5 * 1000
  paintWakeBtn()
  wakeWait = setTimeout(() => {
    wakeUntil = 0
    paintWakeBtn()
    startRing(wakeLabel())
  }, 5 * 1000)
}

function locate() {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 30 * 60 * 1000 },
    )
  })
}

function shiftYmd(ymd, days) {
  const date = parseYmd(ymd)
  date.setDate(date.getDate() + days)
  return chinaDayFmt.format(date)
}

function hourChips(weather, ymd) {
  const times = weather.hourly?.time || []
  const temps = weather.hourly?.temperature_2m || []
  const codes = weather.hourly?.weather_code || []
  const today = todayYmd()
  const morrow = shiftYmd(ymd, 1)
  const hour = new Date().getHours()
  const items = []
  for (let i = 0; i < times.length; i++) {
    const t = new Date(times[i])
    const day = chinaDayFmt.format(t)
    if (day !== ymd && day !== morrow) continue
    const h = t.getHours()
    const later = day === morrow
    const cls = [
      'chip',
      later ? 'morrow' : '',
      day === today && h < hour ? 'past' : '',
      day === today && h === hour ? 'now' : '',
    ].filter(Boolean).join(' ')
    const label = later ? `次${h}时` : `${h}时`
    items.push(`<div class="${cls}"><i>${label}</i>${weatherIcon(codes[i], 'wx wx-sm')}<b>${Math.round(temps[i])}°</b></div>`)
  }
  return items.join('')
}

let hoursIdle = 0

function scrollHoursHome(smooth = true) {
  const root = document.getElementById('hours')
  const home = root.querySelector('.chip.now') || root.querySelector('.chip')
  if (!home) return
  const left = home.offsetLeft - (root.clientWidth - home.offsetWidth) / 2
  root.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' })
}

function bindHoursSnap() {
  const root = document.getElementById('hours')
  const bump = () => {
    clearTimeout(hoursIdle)
    hoursIdle = setTimeout(() => scrollHoursHome(true), 1800)
  }
  root.addEventListener('scroll', bump, { passive: true })
  root.addEventListener('touchstart', () => clearTimeout(hoursIdle), { passive: true })
  root.addEventListener('touchend', bump, { passive: true })
}

function dayIndex(weather, ymd) {
  return (weather.daily?.time || []).indexOf(ymd)
}

function paintTempRange(weather, idx) {
  const el = document.getElementById('temp-range')
  if (!el) return
  const hi = weather.daily?.temperature_2m_max?.[idx]
  const lo = weather.daily?.temperature_2m_min?.[idx]
  el.textContent = idx >= 0 && hi != null && lo != null ? `${Math.round(hi)}° / ${Math.round(lo)}°` : ''
}

function paintWeather() {
  const weather = weatherData
  if (!weather) return
  const isToday = selectedYmd === todayYmd()
  const idx = dayIndex(weather, selectedYmd)
  if (isToday && weather.current) {
    document.getElementById('now-icon').innerHTML = weatherSvg(weather.current.weather_code)
    document.getElementById('temp').textContent = `${Math.round(weather.current.temperature_2m)}°`
  } else if (idx >= 0) {
    const code = weather.daily.weather_code[idx]
    document.getElementById('now-icon').innerHTML = weatherSvg(code)
    document.getElementById('temp').textContent = `${Math.round(weather.daily.temperature_2m_max[idx])}°`
  }
  paintTempRange(weather, idx)
  document.getElementById('hours').innerHTML = hourChips(weather, selectedYmd)
  paintDays()
  paintWeekFacts()
  paintClock()
  clearTimeout(hoursIdle)
  requestAnimationFrame(() => scrollHoursHome(false))
}

function clockOf(iso) {
  const time = String(iso || '').slice(11, 16)
  return time || '--:--'
}

function uvText(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Math.round(Number(value))
  let grade = '低'
  if (n >= 11) grade = '极高'
  else if (n >= 8) grade = '很高'
  else if (n >= 6) grade = '高'
  else if (n >= 3) grade = '中'
  return `${n} ${grade}`
}

function paintWeekFacts() {
  const el = document.getElementById('week-facts')
  const weather = weatherData
  const idx = weather ? dayIndex(weather, selectedYmd) : -1
  if (idx < 0) {
    el.innerHTML = ''
    return
  }
  const rain = weather.daily.precipitation_probability_max?.[idx]
  const uv = weather.daily.uv_index_max?.[idx]
  const rise = weather.daily.sunrise?.[idx]
  const set = weather.daily.sunset?.[idx]
  el.innerHTML = [
    `<div class="fact"><i>降水</i><b>${rain == null ? '—' : `${Math.round(rain)}%`}</b></div>`,
    `<div class="fact"><i>紫外</i><b>${uvText(uv)}</b></div>`,
    `<div class="fact"><i>日出</i><b>${clockOf(rise)}</b></div>`,
    `<div class="fact"><i>日落</i><b>${clockOf(set)}</b></div>`,
  ].join('')
}

function paintDays() {
  const weather = weatherData
  const daysEl = document.getElementById('days')
  if (!weather) {
    daysEl.innerHTML = ''
    return
  }
  const times = weather.daily?.time || []
  const max = weather.daily?.temperature_2m_max || []
  const min = weather.daily?.temperature_2m_min || []
  const codes = weather.daily?.weather_code || []
  const today = todayYmd()
  daysEl.innerHTML = weekDays(weekOffset).map(day => {
    const i = times.indexOf(day)
    if (i < 0) {
      const date = parseYmd(day)
      return `<button type="button" class="day empty" data-ymd="${day}" disabled><i>${week[date.getDay()]}</i><b>${date.getDate()}</b></button>`
    }
    const date = parseYmd(day)
    const on = day === selectedYmd ? ' on' : ''
    const isToday = day === today ? ' today' : ''
    return `<button type="button" class="day${on}${isToday}" data-ymd="${day}"><i>${week[date.getDay()]}</i>${weatherIcon(codes[i], 'wx wx-md')}<b>${Math.round(max[i])}°<em>${Math.round(min[i])}°</em></b></button>`
  }).join('')
  const first = times[0]
  const last = times[times.length - 1]
  const prevDays = weekDays(weekOffset - 1)
  const nextDays = weekDays(weekOffset + 1)
  document.getElementById('prev-week').disabled = !first || prevDays.every(d => d < first)
  document.getElementById('next-week').disabled = !last || nextDays.every(d => d > last)
}

function selectDay(ymd) {
  if (!ymd) return
  selectedYmd = ymd
  const days = weekDays(weekOffset)
  if (!days.includes(ymd)) {
    const today = parseYmd(todayYmd())
    const target = parseYmd(ymd)
    const todayMonday = mondayOf(0)
    weekOffset = Math.round((mondayOfWeek(target) - todayMonday) / (7 * 24 * 3600 * 1000))
  }
  paintWeather()
}

function mondayOfWeek(date) {
  const weekday = date.getDay()
  const toMonday = weekday === 0 ? -6 : 1 - weekday
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + toMonday, 12, 0, 0)
}

function shiftWeek(delta) {
  weekOffset += delta
  const days = weekDays(weekOffset)
  if (!days.includes(selectedYmd)) {
    selectedYmd = days.includes(todayYmd()) ? todayYmd() : days[0]
  }
  paintWeather()
}

async function loadState(here) {
  const place = here || currentPlace
  const query = place
    ? `?lat=${place.lat}&lon=${place.lon}&place=${encodeURIComponent(place.name || '')}`
    : ''
  const res = await fetch(`/api/state${query}`)
  const data = await res.json()
  if (!data.ok) return
  if (data.location?.lat) setCurrentPlace({ ...data.location, name: place?.name || data.location.name })
  paintAlerts(data.alerts)
  if (data.weather?.current || data.weather?.daily) {
    weatherData = data.weather
    paintWeather()
  } else if (data.weatherError) {
    document.getElementById('temp').textContent = '--°'
    const range = document.getElementById('temp-range')
    if (range) range.textContent = ''
  }
}

let alertBoard = { text: '无预警', level: '', areas: [] }

function paintAlerts(alerts) {
  if (Array.isArray(alerts)) {
    const top = alerts[0]
    alertBoard = top
      ? { text: top.text, level: top.level, areas: [{ name: '全市', level: top.level, items: [{ text: top.text, level: top.level }] }] }
      : { text: '无预警', level: '', areas: [] }
  } else {
    alertBoard = alerts && typeof alerts === 'object'
      ? { text: alerts.text || '无预警', level: alerts.level || '', areas: alerts.areas || [] }
      : { text: '无预警', level: '', areas: [] }
  }
  const el = document.getElementById('wx-alert')
  el.textContent = alertBoard.text || '无预警'
  el.className = `wx-alert ${alertBoard.level || 'none'}`
}

function paintAlertSheet() {
  const city = currentPlace?.name || '当前城市'
  document.getElementById('alert-title').textContent = `${city.replace(/[·,，].*$/, '')}各区预警`
  const areas = alertBoard.areas || []
  document.getElementById('alert-list').innerHTML = areas.length
    ? areas.map(area => {
        const items = area.items || []
        const marks = items.length
          ? items.map(item => `<i class="lv ${item.level}">${esc(item.text.replace(/预警$/, ''))}</i>`).join('')
          : '<i class="lv none">无预警</i>'
        return `<div class="alert-row"><b>${esc(area.name)}</b><span>${marks}</span></div>`
      }).join('')
    : '<p class="city-empty">暂无分区预警</p>'
}

function openAlertSheet() {
  paintAlertSheet()
  document.getElementById('alert-sheet').hidden = false
}

function closeAlertSheet() {
  document.getElementById('alert-sheet').hidden = true
}

async function choosePlace(place) {
  setCurrentPlace(place)
  closeCitySheet()
  await loadState(place)
}

async function refresh() {
  await loadState(currentPlace)
  await loadUpcoming()
}

function isStandalone() {
  return Boolean(window.navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches
}

function requestPageFullscreen() {
  const node = document.documentElement
  const enter = node.requestFullscreen || node.webkitRequestFullscreen
  if (!enter) throw new Error('unsupported')
  return enter.call(node, { navigationUI: 'hide' })
}

const calWeekNames = ['日', '一', '二', '三', '四', '五', '六']
let calYear = new Date().getFullYear()
let calMonth = new Date().getMonth()
let calPick = todayYmd()
let calEvents = []
let calAuthorized = false
let upcomingEvents = []
let dashEvents = []
let editingSeries = ''
let pendingDeleteId = ''

const REPEAT_LABEL = {
  once: '一次',
  daily: '每天',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年',
  'lunar-monthly': '农历每月',
  'lunar-yearly': '农历每年',
}

function addMonthsKeepTime(date, months) {
  const next = new Date(date)
  const day = next.getDate()
  next.setDate(1)
  next.setMonth(next.getMonth() + months)
  const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  next.setDate(Math.min(day, last))
  return next
}

function nextLunarStart(start, yearly) {
  const want = lunarOf(start)
  const cursor = new Date(start)
  cursor.setDate(cursor.getDate() + 1)
  cursor.setSeconds(0, 0)
  for (let i = 0; i < 800; i++) {
    const got = lunarOf(cursor)
    const dayHit = got.day === want.day
    const monthHit = !yearly || (got.month === want.month && got.leap === want.leap)
    if (dayHit && monthHit) return cursor
    cursor.setDate(cursor.getDate() + 1)
  }
  return null
}

function nextOccurrence(item, now = new Date()) {
  const origin = new Date(item.start)
  if (Number.isNaN(origin.getTime())) return null
  const end0 = new Date(item.end)
  const span = Number.isNaN(end0.getTime()) ? 30 * 60 * 1000 : Math.max(60 * 1000, end0 - origin)
  let start = new Date(origin)
  const live = () => start.getTime() + span > now.getTime()
  const stamp = date => {
    const end = new Date(date.getTime() + span)
    return { ...item, start: date.toISOString(), end: end.toISOString() }
  }
  if (live()) return stamp(start)
  const repeat = item.repeat || 'once'
  if (repeat === 'once') return null
  for (let i = 0; i < 420 && !live(); i++) {
    if (repeat === 'daily') {
      start = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, start.getHours(), start.getMinutes(), 0, 0)
    } else if (repeat === 'weekly') {
      start = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, start.getHours(), start.getMinutes(), 0, 0)
    } else if (repeat === 'monthly') {
      start = addMonthsKeepTime(start, 1)
    } else if (repeat === 'yearly') {
      const next = new Date(start)
      next.setFullYear(next.getFullYear() + 1)
      start = next
    } else if (repeat === 'lunar-monthly' || repeat === 'lunar-yearly') {
      const next = nextLunarStart(start, repeat === 'lunar-yearly')
      if (!next) return null
      start = next
    } else {
      return null
    }
  }
  if (!live()) return null
  return stamp(start)
}

function liveEvents(from = new Date()) {
  return upcomingEvents
    .filter(item => item.title !== '工作日 8:15' && !String(item.title).startsWith('工作日 '))
    .map(item => nextOccurrence(item, from))
    .filter(Boolean)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
}

function eventWhenLabel(item, now = new Date()) {
  const start = new Date(item.start)
  const same = start.getFullYear() === now.getFullYear() && start.getMonth() === now.getMonth() && start.getDate() === now.getDate()
  const morrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const isMorrow = start.getFullYear() === morrow.getFullYear() && start.getMonth() === morrow.getMonth() && start.getDate() === morrow.getDate()
  const day = `${start.getMonth() + 1}月${start.getDate()}日`
  if (item.allDay) {
    if (same) return '今天'
    if (isMorrow) return '明天'
    return day
  }
  const hm = `${pad(start.getHours())}:${pad(start.getMinutes())}`
  if (same) return hm
  if (isMorrow) return `明天${hm}`
  return `${day}${hm}`
}

function festReminders(now = new Date()) {
  return upcomingFests(now).map(item => {
    const start = parseYmd(item.ymd)
    start.setHours(0, 0, 0, 0)
    return {
      title: item.name,
      start: start.toISOString(),
      end: new Date(start.getTime() + 24 * 3600 * 1000).toISOString(),
      allDay: true,
      series: `fest:${item.ymd}`,
    }
  })
}

function monthReminders(now = new Date()) {
  const until = now.getTime() + 60 * 24 * 3600 * 1000
  const seen = new Set()
  const out = []
  const take = item => {
    const start = new Date(item.start)
    if (start.getTime() > until) return
    const stamp = `${item.title}|${chinaDayFmt.format(start)}`
    const key = item.series || item.id || stamp
    if (seen.has(key) || seen.has(stamp)) return
    seen.add(key)
    seen.add(stamp)
    out.push(item)
  }
  for (const item of liveEvents(now)) {
    if (!item.dash) continue
    take(item)
  }
  for (const item of festReminders(now)) take(item)
  out.sort((a, b) => new Date(a.start) - new Date(b.start))
  return out
}

let nextEventKey = ''

function paintNextEvent() {
  const el = document.getElementById('next-event')
  if (!el) return
  const items = monthReminders()
  if (!items.length) {
    el.hidden = true
    el.replaceChildren()
    nextEventKey = ''
    return
  }
  const rotate = items.length > 2
  const slot = rotate ? Math.floor(Date.now() / 8000) : 0
  const shown = rotate
    ? [items[slot % items.length], items[(slot + 1) % items.length]]
    : items
  const parts = shown.map(item => {
    const when = eventWhenLabel(item)
    const left = daysLeftText(new Date(item.start))
    return { title: item.title, when, left }
  })
  const key = `${rotate ? slot : 'static'}|${parts.map(part => `${part.title}|${part.when}|${part.left}`).join('||')}`
  if (key === nextEventKey && !el.hidden) return
  nextEventKey = key
  el.hidden = false
  el.innerHTML = parts.map(part => `<span class="next-event-line">${esc(part.title)} <i>${esc(part.when)} · <span class="days-left">${esc(part.left)}</span></i></span>`).join('')
}

async function loadUpcoming() {
  const from = todayYmd()
  const to = shiftYmd(from, 61)
  try {
    const res = await fetch(`/api/calendar?from=${from}&to=${to}`)
    const data = await res.json()
    upcomingEvents = data.events || []
  } catch {
    upcomingEvents = []
  }
  paintNextEvent()
  await loadDashEvents()
}

async function loadDashEvents() {
  const from = todayYmd()
  const to = shiftYmd(from, 400)
  try {
    const res = await fetch(`/api/calendar?from=${from}&to=${to}&dash=1`)
    const data = await res.json()
    dashEvents = data.events || []
  } catch {
    dashEvents = []
  }
  paintDashEvents()
}

function paintDashEvents() {
  const box = document.getElementById('dash-events')
  if (!box) return
  const now = new Date()
  const items = dashEvents
    .filter(item => item.dash)
    .map(item => nextOccurrence(item, now))
    .filter(Boolean)
    .sort((a, b) => new Date(a.start) - new Date(b.start))
    .slice(0, 40)
  box.innerHTML = items.length
    ? items.map(item => {
      const key = esc(item.series || item.id || '')
      const repeat = REPEAT_LABEL[item.repeat] || REPEAT_LABEL.once
      const left = daysLeftText(new Date(item.start))
      return `<div class="fest-item dash-item"><div><b>${esc(item.title)}</b><i>${eventWhenLabel(item)} · ${left} · ${repeat} · ${item.alarm ? '有闹铃' : '无闹铃'}</i></div>${key ? `<span class="dash-actions"><button type="button" class="dash-edit" data-edit="${key}">修改</button><button type="button" class="dash-del" data-del="${key}">删除</button></span>` : ''}</div>`
    }).join('')
    : '<p class="city-empty">还没有从看板添加的日程</p>'
}

function dashItemByKey(key) {
  return dashEvents.find(item => (item.series || item.id) === key)
}

function resetEventForm() {
  editingSeries = ''
  document.getElementById('event-title').value = ''
  document.getElementById('event-repeat').value = 'once'
  document.getElementById('event-alarm').checked = true
  document.getElementById('event-save').textContent = '添加到日历'
  document.getElementById('event-cancel').hidden = true
}

function beginEditDash(item) {
  if (!item) return
  const next = nextOccurrence(item) || item
  editingSeries = item.series || item.id || ''
  document.getElementById('event-title').value = item.title || ''
  setEventStart(new Date(next.start))
  document.getElementById('event-repeat').value = REPEAT_LABEL[item.repeat] ? item.repeat : 'once'
  document.getElementById('event-alarm').checked = Boolean(item.alarm)
  document.getElementById('event-save').textContent = '保存修改'
  document.getElementById('event-cancel').hidden = false
  document.getElementById('event-hint').textContent = '正在修改这条日程，保存后按新规则重写'
}

function closeDelSheet() {
  pendingDeleteId = ''
  document.getElementById('del-sheet').hidden = true
}

function askDeleteDash(id) {
  const item = dashItemByKey(id)
  if (!id || !item) return
  pendingDeleteId = id
  const repeat = item.repeat && item.repeat !== 'once'
  document.getElementById('del-text').textContent = repeat
    ? `确定删除「${item.title}」？重复日程会一并删掉。`
    : `确定删除「${item.title}」？`
  document.getElementById('del-sheet').hidden = false
}

async function deleteDashEvent(id) {
  if (!id) return
  const res = await fetch(`/api/calendar?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
  const data = await res.json()
  if (!data.ok) {
    const hint = document.getElementById('event-hint')
    if (hint) hint.textContent = data.error === 'unauthorized' ? '请在 Mac 上允许日历权限' : (data.error || '删除失败')
    return
  }
  if (editingSeries === id) resetEventForm()
  await loadUpcoming()
}

function openEventSheet() {
  const items = liveEvents().slice(0, 30)
  document.getElementById('event-list').innerHTML = items.length
    ? items.map(item => `<div class="fest-item"><b>${esc(item.title)}</b><span><i>${eventWhenLabel(item)} · ${daysLeftText(new Date(item.start))}</i><i>${esc(item.calendar || '')}</i></span></div>`).join('')
    : '<p class="city-empty">近期没有日程</p>'
  document.getElementById('event-sheet').hidden = false
}

function closeEventSheet() {
  document.getElementById('event-sheet').hidden = true
}

function monthCells(year, month0) {
  const first = new Date(year, month0, 1)
  const start = new Date(year, month0, 1 - first.getDay())
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    return { date, ymd: chinaDayFmt.format(date), inMonth: date.getMonth() === month0 }
  })
}

function coversDay(item, ymd) {
  const day = parseYmd(ymd)
  const from = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  const to = new Date(from.getTime() + 24 * 3600 * 1000)
  const start = new Date(item.start)
  const end = new Date(item.end)
  return start < to && end > from
}

function eventsOn(ymd) {
  return calEvents.filter(item => coversDay(item, ymd))
}

function eventWhen(item) {
  if (item.allDay) return '全天'
  const start = new Date(item.start)
  return `${pad(start.getHours())}:${pad(start.getMinutes())}`
}

async function loadCalEvents() {
  const cells = monthCells(calYear, calMonth)
  const from = cells[0].ymd
  const to = shiftYmd(cells[cells.length - 1].ymd, 1)
  try {
    const res = await fetch(`/api/calendar?from=${from}&to=${to}`)
    const data = await res.json()
    calEvents = data.events || []
    calAuthorized = Boolean(data.authorized)
  } catch {
    calEvents = []
    calAuthorized = false
  }
}

function paintCalEvents() {
  const date = parseYmd(calPick)
  document.getElementById('cal-day-label').textContent = `${date.getMonth() + 1}月${date.getDate()}日 · ${lunarLabel(date).replace(/^农历/, '')}`
  const box = document.getElementById('cal-events')
  const items = eventsOn(calPick)
  if (!calAuthorized && !items.length) {
    box.innerHTML = '<p class="city-empty">请在 Mac 上允许 OpenSurge 访问日历</p>'
    return
  }
  box.innerHTML = items.length
    ? items.map(item => `<div class="cal-event"><b>${esc(item.title)}</b><span><i>${eventWhen(item)}</i><i>${esc(item.calendar)}</i></span></div>`).join('')
    : '<p class="city-empty">这一天没有日程</p>'
}

function paintCal() {
  document.getElementById('cal-title').textContent = `${calYear}年${calMonth + 1}月 · ${lunarMonthSpan(calYear, calMonth)}`
  document.getElementById('cal-week').innerHTML = calWeekNames.map(name => `<span>${name}</span>`).join('')
  const today = todayYmd()
  document.getElementById('cal-grid').innerHTML = monthCells(calYear, calMonth).map(cell => {
    const cls = ['cal-cell', cell.inMonth ? '' : 'out', cell.ymd === today ? 'today' : '', cell.ymd === calPick ? 'on' : ''].filter(Boolean).join(' ')
    const fest = namedFest(cell.date)
    const lunar = lunarShort(cell.date)
    const dot = eventsOn(cell.ymd).length ? '<span class="dot"></span>' : '<span class="dot" style="background:transparent"></span>'
    return `<button type="button" class="${cls}" data-ymd="${cell.ymd}"><b>${cell.date.getDate()}</b><i class="lunar">${lunar}</i>${fest ? `<i>${fest}</i>` : ''}${dot}</button>`
  }).join('')
  paintCalEvents()
}

let calPickEvent = false

async function openCalSheet(opts = {}) {
  calPickEvent = Boolean(opts.pickEvent)
  if (calPickEvent) {
    const date = eventStartDate()
    calYear = date.getFullYear()
    calMonth = date.getMonth()
    calPick = chinaDayFmt.format(date)
  } else {
    const view = viewDate()
    calYear = view.getFullYear()
    calMonth = view.getMonth()
    calPick = chinaDayFmt.format(view)
  }
  document.getElementById('cal-sheet').hidden = false
  await loadCalEvents()
  paintCal()
}

function closeCalSheet() {
  calPickEvent = false
  document.getElementById('cal-sheet').hidden = true
}

async function shiftCal(delta) {
  const date = new Date(calYear, calMonth + delta, 1)
  calYear = date.getFullYear()
  calMonth = date.getMonth()
  await loadCalEvents()
  paintCal()
}

function localDateTimeValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function eventStartDate() {
  const raw = document.getElementById('event-start')?.value
  const date = raw ? new Date(raw) : new Date()
  return Number.isNaN(date.getTime()) ? new Date() : date
}

function paintEventDateBtn(date = eventStartDate()) {
  const btn = document.getElementById('event-date')
  if (!btn) return
  btn.textContent = `${date.getMonth() + 1}月${date.getDate()}日 ${lunarLabel(date).replace(/^农历/, '')}`
}

function setEventStart(date) {
  document.getElementById('event-start').value = localDateTimeValue(date)
  const time = document.getElementById('event-time')
  if (time) time.value = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  paintEventDateBtn(date)
}

function applyEventYmd(ymd) {
  const cur = eventStartDate()
  const day = parseYmd(ymd)
  day.setHours(cur.getHours(), cur.getMinutes(), 0, 0)
  setEventStart(day)
}

function fillEventStartDefault() {
  const input = document.getElementById('event-start')
  if (!input) return
  if (!input.value) {
    const next = new Date()
    next.setMinutes(0, 0, 0)
    next.setHours(next.getHours() + 1)
    setEventStart(next)
    return
  }
  setEventStart(eventStartDate())
}

async function saveDashEvent() {
  const hint = document.getElementById('event-hint')
  const title = document.getElementById('event-title').value.trim()
  const start = document.getElementById('event-start').value
  const alarm = document.getElementById('event-alarm').checked
  if (!title || !start) {
    hint.textContent = '请填写标题和时间'
    return
  }
  const repeat = document.getElementById('event-repeat').value || 'once'
  const editing = Boolean(editingSeries)
  hint.textContent = editing ? '正在保存修改…' : '正在添加…'
  try {
    const res = await fetch('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, start, minutes: 30, alarm, repeat, series: editingSeries }),
    })
    const data = await res.json()
    if (!data.ok) {
      hint.textContent = data.error === 'unauthorized' ? '请在 Mac 上允许日历权限' : (data.error || (editing ? '修改失败' : '添加失败'))
      return
    }
    hint.textContent = editing
      ? (alarm ? '已修改，到点会提醒' : '已修改')
      : (alarm ? '已添加，到点会提醒' : '已添加到日历')
    fillEventStartDefault()
    resetEventForm()
    if (!document.getElementById('event-start').value) fillEventStartDefault()
    await loadUpcoming()
  } catch {
    hint.textContent = editing ? '修改失败' : '添加失败'
  }
}

function lockPageZoom() {
  const block = event => event.preventDefault()
  ;['gesturestart', 'gesturechange', 'gestureend', 'dblclick'].forEach(type => {
    document.addEventListener(type, block, { passive: false })
  })
}

const HOST_SEGS = 14
const PAGE_KEY = 'landash-page'
const FAN_W = 320
const FAN_H = 132
const FAN_PAD = { l: 36, r: 10, t: 14, b: 22 }
const FAN_TMIN = 30
const FAN_TMAX = 105
let boardPage = 0
let hostChart = 'cpu'
let lastHost = null
let trafficRange = 'hour'
let selectedHour = ''
let selectedDay = ''
let selectedMonth = ''
let selectedYear = ''
let trafficBounds = { min: '', max: '' }
let proxyBusy = false
let fanConfig = { visible: true, enabled: true, points: [{ c: 60, p: 0 }, { c: 72, p: 26 }, { c: 85, p: 100 }] }
let fanDraft = null
let fanSelected = null
let fanDrag = null
let fanBusy = false

function formatMeterRate(value) {
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1000) return `${Math.round(value)}B`
  if (value < 1_000_000) return `${Math.round(value / 1000)}K`
  if (value < 1_000_000_000) return `${Math.round(value / 1_000_000)}M`
  return `${Math.round(value / 1_000_000_000)}G`
}

function formatTemp(value) {
  return value > 0 ? `${Math.round(value)}°` : '—'
}

function formatPercent(ok, value) {
  return ok ? `${Math.round(value)}%` : '—'
}

function compactMemory(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  const gb = bytes / 1_073_741_824
  return gb >= 10 ? `${Math.round(gb)}GB` : `${gb.toFixed(1)}GB`
}

function compactDisk(bytes) {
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

function ringPoint(progress) {
  const angle = RING_START + RING_SWEEP * progress
  return { x: RING_CX + RING_R * Math.cos(angle), y: RING_CY + RING_R * Math.sin(angle) }
}

function ringSegment(from, to) {
  const start = Math.max(0, Math.min(1, from))
  const end = Math.max(0, Math.min(1, to))
  if (end <= start) return ''
  const p0 = ringPoint(start)
  const p1 = ringPoint(end)
  const large = RING_SWEEP * (end - start) > Math.PI ? 1 : 0
  return `M ${p0.x} ${p0.y} A ${RING_R} ${RING_R} 0 ${large} 1 ${p1.x} ${p1.y}`
}

function ringPath(from, to) {
  const gap = Math.min(1, Math.max(0, RING_TOP_GAP / (RING_R * RING_SWEEP)))
  const gapStart = (1 - gap) / 2
  const gapEnd = gapStart + gap
  return [ringSegment(from, Math.min(to, gapStart)), ringSegment(Math.max(from, gapEnd), to)].filter(Boolean).join(' ')
}

function meterRingHTML(name, color, progress, top, center) {
  const degree = center.endsWith('°') && center.length > 1
  const compact = !degree && center.includes('GB')
  const fill = ringPath(0, Math.max(0, Math.min(1, progress)))
  const track = ringPath(0, 1)
  const value = fill ? `<path class="host-ring-value" d="${fill}" style="color:${color}"></path>` : ''
  const centerHTML = degree
    ? `${center.slice(0, -1)}<small>°</small>`
    : center
  return `<div class="host-ring-card">
    <span class="host-ring-wrap">
      <svg class="host-ring" viewBox="0 0 120 120" aria-hidden="true">
        <path class="host-ring-track" d="${track}"></path>
        ${value}
      </svg>
      <span class="host-ring-top">${top}</span>
      <span class="host-ring-center${compact ? ' compact' : ''}${degree ? ' degree' : ''}">${centerHTML}</span>
      <span class="host-ring-name">${name}</span>
    </span>
  </div>`
}

function meterBarHTML(items, named) {
  return items.map((item, index) => {
    const lit = Math.round(Math.min(100, Math.max(0, item.value)) / 100 * HOST_SEGS)
    const segs = Array.from({ length: HOST_SEGS }, (_, segment) => `<span class="cpu-seg${segment < lit ? ' on' : ''}"></span>`).join('')
    const foot = named && item.name
      ? `<span class="cpu-name">${item.name}</span>`
      : typeof item.temp === 'number' && item.temp > 0
        ? `<span class="cpu-temp">${Math.round(item.temp)}°</span>`
        : ''
    return `<div class="cpu-bar"><div class="cpu-segs">${segs}</div>${foot}</div>`
  }).join('')
}

function formatTrafficValue(value, base, units) {
  if (!Number.isFinite(value) || value <= 0) return `0 ${units[0]}`
  const exponent = Math.min(Math.floor(Math.log(value) / Math.log(base)), units.length - 1)
  const amount = value / base ** exponent
  const precision = amount >= 100 || exponent === 0 ? 0 : amount >= 10 ? 1 : 2
  return `${amount.toFixed(precision).replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1')} ${units[exponent]}`
}

function formatBytes(value) {
  return formatTrafficValue(value, 1024, ['B', 'KB', 'MB', 'GB', 'TB'])
}

function formatRate(value) {
  return `${formatTrafficValue(value, 1000, ['B', 'kB', 'MB', 'GB', 'TB'])}/s`
}

function formatAxisBytes(value) {
  if (!Number.isFinite(value) || value <= 0) return '0'
  return formatBytes(value).replace(' ', '')
}

function localISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function localISOMonth(date) {
  return localISODate(date).slice(0, 7)
}

function localISOHour(date) {
  return `${localISODate(date)}T${String(date.getHours()).padStart(2, '0')}:00`
}

function currentPeriods(now = new Date()) {
  return { hour: localISOHour(now), day: localISODate(now), month: localISOMonth(now), year: String(now.getFullYear()) }
}

function jumpTrafficNow() {
  const next = currentPeriods()
  selectedHour = next.hour
  selectedDay = next.day
  selectedMonth = next.month
  selectedYear = next.year
}

function trafficAt() {
  if (trafficRange === 'minute') return selectedHour
  if (trafficRange === 'day') return selectedMonth
  if (trafficRange === 'month') return selectedYear
  return selectedDay
}

function shiftTraffic(direction) {
  const { min, max } = trafficBounds.min ? trafficBounds : defaultPeriodBounds(trafficRange)
  if (trafficRange === 'minute') {
    const next = shiftHour(selectedHour, direction)
    if (next < min || next > max) return
    selectedHour = next
  } else if (trafficRange === 'day') {
    const next = shiftMonth(selectedMonth, direction)
    if (next < min || next > max) return
    selectedMonth = next
  } else if (trafficRange === 'month') {
    const next = String(Number(selectedYear) + direction)
    if (next < min || next > max) return
    selectedYear = next
  } else {
    const next = shiftDay(selectedDay, direction)
    if (next < min || next > max) return
    selectedDay = next
  }
  refreshTraffic().catch(() => {})
}

function parseLocalDate(value) {
  const [year, month, day] = String(value).split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function parseLocalHour(value) {
  const [datePart, timePart = '00:00'] = String(value).split('T')
  const [year, month, day] = datePart.split('-').map(Number)
  const [hour] = timePart.split(':').map(Number)
  return new Date(year, (month || 1) - 1, day || 1, hour || 0)
}

function shiftHour(value, direction) {
  const date = parseLocalHour(value)
  date.setHours(date.getHours() + direction)
  return localISOHour(date)
}

function shiftDay(value, direction) {
  const date = parseLocalDate(value)
  date.setDate(date.getDate() + direction)
  return localISODate(date)
}

function shiftMonth(value, direction) {
  const date = parseLocalDate(`${value}-01`)
  date.setMonth(date.getMonth() + direction)
  return localISOMonth(date)
}

function defaultPeriodBounds(range = 'hour') {
  const max = new Date()
  if (range === 'minute') {
    const min = new Date(max.getTime() - 24 * 60 * 60 * 1000)
    return { min: localISOHour(min), max: localISOHour(max) }
  }
  if (range === 'hour') {
    const min = new Date(max.getFullYear(), max.getMonth() - 3, max.getDate())
    return { min: localISODate(min), max: localISODate(max) }
  }
  if (range === 'month') return { min: String(max.getFullYear() - 9), max: String(max.getFullYear()) }
  const min = new Date(max.getFullYear(), max.getMonth() - 11, 1)
  return { min: localISODate(min), max: localISODate(max) }
}

function parseBound(value, range) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    if (range === 'minute') return String(value).slice(0, 16)
    if (range === 'month') return String(value).slice(0, 4)
    return String(value).slice(0, range === 'day' ? 7 : 10)
  }
  if (range === 'minute') return localISOHour(date)
  if (range === 'month') return String(date.getFullYear())
  return range === 'day' ? localISOMonth(date) : localISODate(date)
}

function formatPeriodTrigger(value, range) {
  if (range === 'minute') {
    const date = parseLocalHour(value)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }
  if (range === 'month') return String(value).slice(0, 4)
  if (range === 'day') {
    const date = parseLocalDate(`${String(value).slice(0, 7)}-01`)
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'short' })
  }
  const date = parseLocalDate(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' })
}

function formatBucketLabel(start, range) {
  const date = new Date(start)
  if (Number.isNaN(date.getTime())) return '—'
  if (range === 'day') return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
  if (range === 'month') return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'short' })
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function isCurrentBucket(start, range) {
  const date = new Date(start)
  if (Number.isNaN(date.getTime())) return false
  const now = new Date()
  if (range === 'month') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()
  if (range === 'day') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  if (range === 'hour') return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate() && date.getHours() === now.getHours()
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate() && date.getHours() === now.getHours() && date.getMinutes() === now.getMinutes()
}

function visibleChartPoints(points, minSlots = 5) {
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

function volumeCaption(ok, range, empty) {
  if (!ok) return '流量暂不可用'
  if (empty) return '暂无流量数据'
  if (range === 'month') return '按年 · 近 10 年'
  if (range === 'day') return '按天 · 本地存档'
  if (range === 'minute') return '按分钟 · 近 24 小时'
  return '按小时 · 本地存档'
}

function setText(id, value) {
  const node = document.getElementById(id)
  if (node) node.textContent = value
}

function paintVolume(data) {
  const ok = Boolean(data?.ok)
  const rawPoints = Array.isArray(data?.points) ? data.points : []
  const points = rawPoints
  const values = points.map(point => Number(point.download) || 0)
  const peak = values.length ? Math.max(0, ...values) : 0
  const scale = Math.max(1, peak)
  const count = Math.max(1, values.length)
  const peakIndex = values.findIndex(value => value === peak)
  const peakPct = peak / scale * 100
  const mid = peak / 2
  const midLabel = formatAxisBytes(mid)
  const peakLabel = formatAxisBytes(peak)
  const showMid = mid > 0 && midLabel !== peakLabel && midLabel !== '0'
  const periodLabels = { minute: '本小时', hour: '当日', day: '当月', month: '当年' }
  setText('host-traffic-status', volumeCaption(ok, trafficRange, points.length === 0))
  setText('host-traffic-period-label', periodLabels[trafficRange] || '当日')
  setText('host-traffic-rate', data?.download_ok ? formatRate(data.download) : '—')
  setText('host-traffic-total', ok ? formatBytes(data.total || 0) : '—')
  setText('host-period-value', formatPeriodTrigger(trafficAt(), trafficRange))
  const axis = document.getElementById('host-traffic-y')
  if (axis) axis.innerHTML = `<div class="host-chart-scale">${peak > 0 ? `<span class="peak" style="bottom:${peakPct}%">${peakLabel}</span>` : ''}${showMid ? `<span style="bottom:${peakPct / 2}%">${midLabel}</span>` : ''}<span class="zero">0</span></div>`
  const guide = document.getElementById('host-traffic-peak')
  if (guide) {
    if (peak > 0) {
      guide.hidden = false
      guide.style.bottom = `${peakPct}%`
      guide.style.width = `${(peakIndex + 0.5) / count * 100}%`
    } else guide.hidden = true
  }
  const bars = document.getElementById('host-traffic-bars')
  if (bars) {
    const gap = count <= 12 ? 0.35 : 0.12
    const slotW = 100 / count
    const barW = Math.max(0.25, slotW - gap)
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('class', 'host-traffic-svg')
    svg.setAttribute('viewBox', '0 0 100 50')
    svg.setAttribute('preserveAspectRatio', 'none')
    points.forEach((point, index) => {
      const bh = point.download > 0 ? Math.max(point.download / scale * 48, 1.4) : 0
      const rect = document.createElementNS(ns, 'rect')
      rect.setAttribute('class', isCurrentBucket(point.start, trafficRange) ? 'host-download-bar current' : 'host-download-bar')
      rect.setAttribute('data-bytes', String(point.download || 0))
      rect.setAttribute('data-start', point.start || '')
      rect.setAttribute('x', (index * slotW + (slotW - barW) / 2).toFixed(2))
      rect.setAttribute('y', (50 - bh).toFixed(2))
      rect.setAttribute('width', barW.toFixed(2))
      rect.setAttribute('height', bh.toFixed(2))
      rect.setAttribute('rx', '0.4')
      svg.appendChild(rect)
    })
    bars.replaceChildren(svg)
  }
  if (ok) writeTrafficMemory(trafficRange, { ...data, ok: true })
  trafficBounds = {
    min: parseBound(data?.min_at, trafficRange) || defaultPeriodBounds(trafficRange).min,
    max: parseBound(data?.max_at, trafficRange) || defaultPeriodBounds(trafficRange).max,
  }
  const at = trafficAt()
  const prev = document.getElementById('host-period-prev')
  const next = document.getElementById('host-period-next')
  if (prev) prev.disabled = at <= trafficBounds.min
  if (next) next.disabled = at >= trafficBounds.max
  document.querySelectorAll('#host-range button').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.range === trafficRange ? 'true' : 'false')
  })
}

function bindTrafficTip() {
  const plot = document.getElementById('host-traffic-plot')
  const tip = document.getElementById('host-traffic-tip')
  const hide = () => { tip.hidden = true }
  const show = event => {
    const slots = [...plot.querySelectorAll('[data-start]')]
    if (!slots.length) return hide()
    const rect = plot.getBoundingClientRect()
    if (rect.width <= 0) return
    const x = ('clientX' in event ? event.clientX : event.touches?.[0]?.clientX) ?? 0
    const ratio = Math.min(0.999, Math.max(0, (x - rect.left) / rect.width))
    const index = Math.floor(ratio * slots.length)
    const slot = slots[index]
    if (!slot) return hide()
    tip.hidden = false
    tip.textContent = `${formatBucketLabel(slot.dataset.start, trafficRange)} · ${formatBytes(Number(slot.dataset.bytes) || 0)}`
    tip.style.left = `${(index + 0.5) / slots.length * 100}%`
    tip.style.transform = index === 0 ? 'translateX(0)' : index === slots.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)'
  }
  plot.addEventListener('pointermove', show)
  plot.addEventListener('pointerenter', show)
  plot.addEventListener('pointerleave', hide)
}

let trafficAbort = null

function showCachedTraffic() {
  const cached = readTrafficMemory()
  if (cached) paintVolume(cached)
}

async function refreshTraffic() {
  showCachedTraffic()
  trafficAbort?.abort()
  const ctrl = new AbortController()
  trafficAbort = ctrl
  const timer = setTimeout(() => ctrl.abort(), 4000)
  try {
    const query = new URLSearchParams({ range: trafficRange })
    const at = trafficAt()
    if (at) query.set('at', at)
    const res = await fetch(`/api/traffic?${query}`, { cache: 'no-store', signal: ctrl.signal })
    const data = await res.json()
    if (ctrl.signal.aborted) return
    paintVolume(data)
  } catch (err) {
    if (err?.name === 'AbortError') return
    if (!readTrafficMemory()) paintVolume({ ok: false })
  } finally {
    clearTimeout(timer)
  }
}

function paintProxy(data) {
  const card = document.getElementById('host-proxy')
  const on = Boolean(data?.ok && data.enabled)
  card.classList.toggle('on', on)
  document.getElementById('host-proxy-state').textContent = !data?.ok ? '暂不可用' : on ? '已开启' : '已关闭'
  document.getElementById('host-proxy-on').disabled = proxyBusy || !data?.ok || on
  document.getElementById('host-proxy-off').disabled = proxyBusy || !data?.ok || !on
  document.getElementById('host-proxy-on').setAttribute('aria-pressed', on ? 'true' : 'false')
  document.getElementById('host-proxy-off').setAttribute('aria-pressed', on ? 'false' : 'true')
  const err = document.getElementById('host-proxy-error')
  if (data?.warning) {
    err.hidden = false
    err.textContent = data.warning
  } else err.hidden = true
}

async function refreshProxy() {
  try {
    const res = await fetch('/api/proxy')
    paintProxy(await res.json())
  } catch {
    paintProxy({ ok: false })
  }
}

async function setProxy(enabled) {
  if (proxyBusy) return
  proxyBusy = true
  paintProxy({ ok: true, enabled: !enabled })
  try {
    const res = await fetch('/api/proxy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) })
    paintProxy(await res.json())
  } catch {
    paintProxy({ ok: false })
  } finally {
    proxyBusy = false
    refreshProxy().catch(() => {})
  }
}

function fanX(c) {
  return FAN_PAD.l + (c - FAN_TMIN) / (FAN_TMAX - FAN_TMIN) * (FAN_W - FAN_PAD.l - FAN_PAD.r)
}

function fanY(p) {
  return FAN_PAD.t + (1 - p / 100) * (FAN_H - FAN_PAD.t - FAN_PAD.b)
}

function fanSpeedRPM(percent, min, max) {
  return min + (max - min) * percent / 100
}

function moveFanPoint(points, index, c, p) {
  const next = points.map(point => ({ ...point }))
  const point = next[index]
  if (!point) return next
  const minC = index > 0 ? next[index - 1].c + 2 : FAN_TMIN
  const maxC = index < next.length - 1 ? next[index + 1].c - 2 : FAN_TMAX
  const minP = index > 0 ? next[index - 1].p : 0
  const maxP = index < next.length - 1 ? next[index + 1].p : 100
  point.c = Math.round(Math.min(maxC, Math.max(minC, c)))
  point.p = Math.round(Math.min(maxP, Math.max(minP, p)))
  return next
}

function paintFanCurve() {
  const svg = document.getElementById('host-fan-svg')
  const points = fanDraft ?? fanConfig.points
  const meters = lastHost || {}
  const range = meters.fan_max > meters.fan_min && meters.fan_min >= 0 ? { min: meters.fan_min, max: meters.fan_max } : null
  const speedLabel = percent => (range ? String(Math.round(fanSpeedRPM(percent, range.min, range.max))) : '')
  const line = [`M ${fanX(FAN_TMIN).toFixed(1)} ${fanY(points[0]?.p ?? 0).toFixed(1)}`, ...points.map(point => `L ${fanX(point.c).toFixed(1)} ${fanY(point.p).toFixed(1)}`), `L ${fanX(FAN_TMAX).toFixed(1)} ${fanY(points.at(-1)?.p ?? 0).toFixed(1)}`].join(' ')
  const grids = [0, 50, 100].map(percent => `<g><line class="fan-curve-grid" x1="${FAN_PAD.l}" x2="${FAN_W - FAN_PAD.r}" y1="${fanY(percent)}" y2="${fanY(percent)}" />${range ? `<text class="fan-curve-label" x="${FAN_PAD.l - 4}" y="${fanY(percent) + 3}" text-anchor="end">${speedLabel(percent)}</text>` : ''}</g>`).join('')
  const temps = [40, 60, 80, 100].map(temp => `<text class="fan-curve-label" x="${fanX(temp)}" y="${FAN_H - 6}" text-anchor="middle">${temp}</text>`).join('')
  const live = meters.control_ok && meters.control_temp > 0
    ? `<circle class="fan-live" cx="${fanX(Math.min(FAN_TMAX, Math.max(FAN_TMIN, meters.control_temp)))}" cy="${fanY(Math.min(100, Math.max(0, meters.control_percent)))}" r="4"></circle>`
    : ''
  const handles = points.map((point, index) => `<circle class="fan-handle${fanSelected === index ? ' selected' : ''}" data-index="${index}" cx="${fanX(point.c)}" cy="${fanY(point.p)}" r="7"></circle>`).join('')
  const chosen = fanSelected != null ? points[fanSelected] : null
  const readout = chosen ? (range ? `${chosen.c}°C · ${speedLabel(chosen.p)} rpm` : `${chosen.c}°C · ${chosen.p}%`) : ''
  const readoutX = chosen ? Math.min(FAN_W - 58, Math.max(FAN_PAD.l + 34, fanX(chosen.c))) : 0
  const readoutAbove = chosen ? fanY(chosen.p) > 40 : false
  const readoutY = chosen ? (readoutAbove ? fanY(chosen.p) - 16 : fanY(chosen.p) + 22) : 0
  const readoutWidth = readout.length * 6.4 + 14
  const chip = chosen ? `<rect class="fan-point-chip" x="${readoutX - readoutWidth / 2}" y="${readoutY - 11}" width="${readoutWidth}" height="15" rx="4"></rect><text class="fan-point-value" x="${readoutX}" y="${readoutY}" text-anchor="middle">${readout}</text>` : ''
  svg.innerHTML = `${grids}${temps}<path class="fan-curve-line" d="${line}"></path>${live}${handles}${chip}`
  const enabled = document.getElementById('host-fan-enabled')
  enabled.checked = fanConfig.enabled
  enabled.disabled = fanBusy
  const caption = meters.control_ok && meters.control_temp > 0
    ? `控制温度 ${Math.round(meters.control_temp)}°C${meters.fan_ok ? ` · ${Math.round(meters.fan_rpm)} rpm` : ''}`
    : '正在采样风扇…'
  document.getElementById('host-fan-caption').textContent = `${caption} · 拖动圆点调整风扇曲线。`
}

function pointFromPointer(svg, event) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  const pt = svg.createSVGPoint()
  pt.x = event.clientX
  pt.y = event.clientY
  const mapped = pt.matrixTransform(matrix.inverse())
  const c = FAN_TMIN + (mapped.x - FAN_PAD.l) / (FAN_W - FAN_PAD.l - FAN_PAD.r) * (FAN_TMAX - FAN_TMIN)
  const p = (1 - (mapped.y - FAN_PAD.t) / (FAN_H - FAN_PAD.t - FAN_PAD.b)) * 100
  return { c, p }
}

async function saveFan(next) {
  fanBusy = true
  document.getElementById('host-fan-error').hidden = true
  try {
    const res = await fetch('/api/fan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })
    const data = await res.json()
    if (!data.ok) throw new Error(data.error || 'unavailable')
    fanConfig = { visible: data.visible, enabled: data.enabled, points: data.points }
    fanDraft = null
  } catch (cause) {
    const err = document.getElementById('host-fan-error')
    err.hidden = false
    err.textContent = cause instanceof Error ? cause.message : String(cause)
  } finally {
    fanBusy = false
    paintFanCurve()
  }
}

async function refreshFan() {
  try {
    const res = await fetch('/api/fan')
    const data = await res.json()
    if (data.ok && Array.isArray(data.points) && data.points.length >= 2 && fanDrag == null) {
      fanConfig = { visible: data.visible, enabled: data.enabled, points: data.points }
      fanDraft = null
    }
  } catch { /* keep last curve */ }
  paintFanCurve()
}

function bindFanCurve() {
  const svg = document.getElementById('host-fan-svg')
  svg.addEventListener('pointerdown', event => {
    const handle = event.target.closest?.('.fan-handle')
    if (!handle) {
      fanSelected = null
      paintFanCurve()
      return
    }
    const index = Number(handle.dataset.index)
    fanDrag = index
    fanSelected = index
    fanDraft = (fanDraft ?? fanConfig.points).map(point => ({ ...point }))
    svg.setPointerCapture?.(event.pointerId)
    paintFanCurve()
    event.preventDefault()
  })
  svg.addEventListener('pointermove', event => {
    if (fanDrag == null) return
    const next = pointFromPointer(svg, event)
    if (!next) return
    fanDraft = moveFanPoint(fanDraft ?? fanConfig.points, fanDrag, next.c, next.p)
    paintFanCurve()
  })
  const endDrag = () => {
    if (fanDrag == null) return
    const points = fanDraft ?? fanConfig.points
    fanDrag = null
    void saveFan({ ...fanConfig, points })
  }
  svg.addEventListener('pointerup', endDrag)
  svg.addEventListener('pointercancel', endDrag)
  document.getElementById('host-fan-enabled').addEventListener('change', event => {
    void saveFan({ ...fanConfig, enabled: event.target.checked, points: fanDraft ?? fanConfig.points })
  })
}

function setHostChart(next) {
  hostChart = next
  const titles = { cpu: '本机状态', gpu: 'GPU 状态', traffic: '网络流量', fan: '风扇调控' }
  document.getElementById('host-chart-title').textContent = titles[next] || '本机状态'
  document.querySelectorAll('#host-tabs button').forEach(btn => {
    btn.setAttribute('aria-pressed', btn.dataset.chart === next ? 'true' : 'false')
  })
  ;['cpu', 'gpu', 'traffic', 'fan'].forEach(name => {
    const panel = document.getElementById(`host-chart-${name}`)
    const on = name === next
    panel.classList.toggle('on', on)
    panel.hidden = !on
  })
  requestAnimationFrame(() => {
    if (lastHost) paintHost(lastHost)
    if (next === 'traffic') refreshTraffic().catch(() => {})
    if (next === 'fan') refreshFan().catch(() => {})
  })
}

function paintHost(data) {
  lastHost = data
  const cpuTemp = data.temperature_ok ? formatTemp(data.temperature) : '—'
  const gpuTemp = formatTemp(data.gpu_temp)
  const memoryUsed = data.memory_used > 0 ? data.memory_used : data.memory_ok && data.memory_total > 0 ? data.memory_total * data.memory / 100 : 0
  const diskUsed = data.disk_used > 0 ? data.disk_used : data.disk_ok && data.disk_total > 0 ? data.disk_total * data.disk / 100 : 0
  document.getElementById('host-rings').innerHTML = [
    meterRingHTML('CPU', 'var(--ring-cpu, #30d158)', data.cpu_ok ? data.cpu / 100 : 0, formatPercent(data.cpu_ok, data.cpu), cpuTemp),
    meterRingHTML('GPU', 'var(--ring-gpu, #409cff)', data.gpu_ok ? data.gpu / 100 : 0, formatPercent(data.gpu_ok, data.gpu), gpuTemp),
    meterRingHTML('RAM', 'var(--ring-ram, #bf5af2)', data.memory_ok ? data.memory / 100 : 0, formatPercent(data.memory_ok, data.memory), compactMemory(memoryUsed)),
    meterRingHTML('SSD', 'var(--ring-ssd, #ff6482)', data.disk_ok ? data.disk / 100 : 0, formatPercent(data.disk_ok, data.disk), compactDisk(diskUsed)),
  ].join('')
  document.getElementById('host-down').textContent = data.download_ok ? formatMeterRate(data.download) : '—'
  document.getElementById('host-fan').textContent = data.fan_ok ? `${Math.round(data.fan_rpm)}` : '—'
  const cores = Array.isArray(data.cores) ? data.cores : []
  const temps = Array.isArray(data.core_temps) ? data.core_temps : []
  document.getElementById('host-cores').innerHTML = meterBarHTML(cores.map((value, i) => ({ value, temp: temps[i] })), false)
  const groups = [['供电', data.power_temp], ['GPU', data.gpu_temp], ['CPU', data.perf_temp]]
  document.getElementById('host-groups').innerHTML = groups.some(([, v]) => v > 0)
    ? groups.map(([name, value]) => `<span>${name}<b>${value > 0 ? `${Math.round(value)}°` : '—'}</b></span>`).join('')
    : ''
  const gpuItems = []
  if (data.gpu_ok) {
    gpuItems.push({ name: 'GPU', value: data.gpu, temp: data.gpu_temp })
    gpuItems.push({ name: '渲染', value: data.gpu_renderer })
    gpuItems.push({ name: '几何', value: data.gpu_tiler })
  }
  if (data.gpu_memory_ok) gpuItems.push({ name: '显存', value: data.gpu_memory })
  if (data.npu_ok) gpuItems.push({ name: 'NPU', value: data.npu })
  document.getElementById('host-gpu-bars').innerHTML = meterBarHTML(gpuItems, true)
  document.getElementById('host-gpu-empty').hidden = gpuItems.length > 0
  if (fanDrag == null) paintFanCurve()
}

async function refreshHost() {
  try {
    const res = await fetch('/api/host')
    const data = await res.json()
    paintHost(data)
    applyTrafficPack(data.traffic)
  } catch { /* keep last sample */ }
}

let macPresent = null
let macMisses = 0
let macWatchTimer = 0
let boardSeq = -1

async function pingMac() {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 1500)
  try {
    const res = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal })
    if (!res.ok) throw new Error('down')
    const data = await res.json().catch(() => ({}))
    macMisses = 0
    if (data.locked) {
      if (macPresent !== false) {
        macPresent = false
        applyBoardPage(0)
      }
    } else {
      const resumed = macPresent === false
      macPresent = true
      const seq = Number(data.page_seq)
      if (Number.isFinite(seq) && seq > 0 && seq !== boardSeq) {
        boardSeq = seq
        applyBoardPage(Number(data.page) ? 1 : 0)
      } else if (resumed) applyBoardPage(1)
    }
  } catch {
    macMisses += 1
    if (macMisses >= 2 && macPresent !== false) {
      macPresent = false
      applyBoardPage(0)
    }
  } finally {
    clearTimeout(timer)
    macWatchTimer = window.setTimeout(() => { pingMac().catch(() => {}) }, 400)
  }
}

function swipeIgnored(target) {
  return Boolean(target.closest?.('button, a, input, textarea, select, label, .hours, .days, .host-tabs, .host-chart-head, .host-chart-plot, .host-traffic-caption, .host-range-switch, .host-period-picker, .fan-curve-chart, .host-proxy, .city-sheet, .alarm-ring'))
}

function wrapBoardPage(next) {
  const n = 2
  return ((Number(next) % n) + n) % n
}

function applyBoardPage(next, offset = 0, animate = true) {
  boardPage = wrapBoardPage(next)
  sessionStorage.setItem(PAGE_KEY, String(boardPage))
  const track = document.getElementById('pager-track')
  track.style.transition = animate ? '' : 'none'
  track.style.transform = `translate3d(calc(${-boardPage * 100}% + ${offset}px), 0, 0)`
  document.querySelectorAll('.page').forEach(page => {
    const on = Number(page.dataset.page === 'host' ? 1 : 0) === boardPage
    page.classList.toggle('on', on)
    page.toggleAttribute('inert', !on)
  })
  document.querySelectorAll('#page-dots button').forEach(btn => {
    btn.setAttribute('aria-current', Number(btn.dataset.page) === boardPage ? 'true' : 'false')
  })
}

function bindPager() {
  const pager = document.getElementById('pager')
  const start = { x: 0, y: 0, t: 0, skip: false, dragging: false }
  applyBoardPage(Number(sessionStorage.getItem(PAGE_KEY) || 0) ? 1 : 0, 0, false)
  document.getElementById('page-dots').addEventListener('click', event => {
    const btn = event.target.closest('[data-page]')
    if (btn) applyBoardPage(Number(btn.dataset.page))
  })
  const pickChart = event => {
    const btn = event.target.closest('[data-chart]')
    if (!btn) return
    event.stopPropagation()
    setHostChart(btn.dataset.chart)
  }
  document.getElementById('host-tabs').addEventListener('click', pickChart)
  document.getElementById('host-tabs').addEventListener('pointerup', pickChart)
  document.getElementById('host-range').addEventListener('click', event => {
    const btn = event.target.closest('[data-range]')
    if (!btn || btn.dataset.range === trafficRange) return
    trafficRange = btn.dataset.range
    jumpTrafficNow()
    refreshTraffic().catch(() => {})
  })
  document.getElementById('host-period-prev').addEventListener('click', () => shiftTraffic(-1))
  document.getElementById('host-period-next').addEventListener('click', () => shiftTraffic(1))
  document.getElementById('host-period-now').addEventListener('click', () => {
    jumpTrafficNow()
    refreshTraffic().catch(() => {})
  })
  document.getElementById('host-proxy-on').addEventListener('click', () => { setProxy(true).catch(() => {}) })
  document.getElementById('host-proxy-off').addEventListener('click', () => { setProxy(false).catch(() => {}) })
  bindTrafficTip()
  bindFanCurve()
  pager.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) return
    const point = event.touches[0]
    start.x = point.clientX
    start.y = point.clientY
    start.t = Date.now()
    start.skip = swipeIgnored(event.target)
    start.dragging = !start.skip
  }, { passive: true })
  pager.addEventListener('touchmove', event => {
    if (!start.dragging || event.touches.length !== 1) return
    const point = event.touches[0]
    const dx = point.clientX - start.x
    const dy = point.clientY - start.y
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) {
      start.dragging = false
      applyBoardPage(boardPage, 0, true)
      return
    }
    if (Math.abs(dx) < 8) return
    applyBoardPage(boardPage, dx, false)
  }, { passive: true })
  const finish = event => {
    if (!start.dragging) return
    start.dragging = false
    const point = event.changedTouches?.[0]
    const dx = point ? point.clientX - start.x : 0
    const dt = Math.max(1, Date.now() - start.t)
    const velocity = dx / dt
    const threshold = Math.min(120, window.innerWidth * 0.12)
    let next = boardPage
    if (dx < -threshold || velocity < -0.45) next = boardPage + 1
    if (dx > threshold || velocity > 0.45) next = boardPage - 1
    applyBoardPage(next)
  }
  pager.addEventListener('touchend', finish, { passive: true })
  pager.addEventListener('touchcancel', finish, { passive: true })
}

async function boot() {
  lockPageZoom()
  if (isStandalone()) document.documentElement.classList.add('standalone')
  currentPlace = readPlaceStore().current || null
  paintCity()
  paintClockFontSelect()
  applyClockStyle()
  document.fonts?.ready?.then(() => applyClockStyle())
  const wake = wakeHM()
  document.getElementById('wake-time').value = `${pad(wake.h)}:${pad(wake.m)}`
  document.getElementById('settings-btn').addEventListener('click', () => {
    fillEventStartDefault()
    paintDashEvents()
    document.getElementById('settings-sheet').hidden = false
  })
  document.getElementById('settings-close').addEventListener('click', () => {
    document.getElementById('settings-sheet').hidden = true
  })
  document.getElementById('settings-sheet').addEventListener('click', event => {
    if (event.target.id === 'settings-sheet') document.getElementById('settings-sheet').hidden = true
  })
  document.getElementById('clock-set').addEventListener('click', event => {
    const btn = event.target.closest('.step-btn')
    if (!btn) return
    stepSelect(btn.dataset.for, Number(btn.dataset.step))
  })
  document.getElementById('clock-font').addEventListener('change', event => {
    localStorage.setItem(CLOCK_FONT_KEY, event.target.value)
    applyClockStyle()
  })
  document.getElementById('clock-size').addEventListener('change', event => {
    localStorage.setItem(CLOCK_SIZE_KEY, event.target.value)
    applyClockStyle()
  })
  document.getElementById('clock-height').addEventListener('change', event => {
    localStorage.setItem(CLOCK_HEIGHT_KEY, event.target.value)
    applyClockStyle()
  })
  document.getElementById('clock-weight').addEventListener('change', event => {
    localStorage.setItem(CLOCK_WEIGHT_KEY, event.target.value)
    applyClockStyle()
  })
  document.getElementById('wake-save').addEventListener('click', () => {
    const value = document.getElementById('wake-time').value || '08:15'
    localStorage.setItem(WAKE_KEY, value)
    paintWakeBtn()
  })
  document.getElementById('event-save').addEventListener('click', () => { saveDashEvent().catch(() => {}) })
  document.getElementById('event-cancel').addEventListener('click', () => {
    resetEventForm()
    document.getElementById('event-hint').textContent = ''
  })
  document.getElementById('dash-events').addEventListener('click', event => {
    const edit = event.target.closest('[data-edit]')
    if (edit) {
      beginEditDash(dashItemByKey(edit.dataset.edit))
      return
    }
    const del = event.target.closest('[data-del]')
    if (del) askDeleteDash(del.dataset.del)
  })
  document.getElementById('del-cancel').addEventListener('click', () => closeDelSheet())
  document.getElementById('del-ok').addEventListener('click', () => {
    const id = pendingDeleteId
    closeDelSheet()
    if (id) deleteDashEvent(id).catch(() => {})
  })
  document.getElementById('del-sheet').addEventListener('click', event => {
    if (event.target.id === 'del-sheet') closeDelSheet()
  })
  document.getElementById('fullscreen').addEventListener('click', () => { requestPageFullscreen().catch(() => {}) })
  document.getElementById('wake-btn').addEventListener('click', () => { testWakeAlarm().catch(() => {}) })
  document.getElementById('alarm-stop').addEventListener('click', () => stopRing())
  document.getElementById('alarm-ring').addEventListener('click', event => {
    if (event.target.id === 'alarm-ring') stopRing()
  })
  document.getElementById('song-btn').addEventListener('click', () => {
    document.getElementById('alarm-song').click()
  })
  document.getElementById('alarm-song').addEventListener('change', event => {
    const file = event.target.files?.[0]
    if (!file) return
    saveSong(file).then(() => armAudio()).catch(() => {})
  })
  loadSong().catch(() => {})
  document.getElementById('days').addEventListener('click', event => {
    const day = event.target.closest('[data-ymd]')
    if (!day || day.disabled) return
    selectDay(day.dataset.ymd)
  })
  document.getElementById('prev-week').addEventListener('click', () => shiftWeek(-1))
  document.getElementById('next-week').addEventListener('click', () => shiftWeek(1))
  bindHoursSnap()
  document.getElementById('wx-alert').addEventListener('click', () => openAlertSheet())
  document.getElementById('alert-close').addEventListener('click', () => closeAlertSheet())
  document.getElementById('alert-sheet').addEventListener('click', event => {
    if (event.target.id === 'alert-sheet') closeAlertSheet()
  })
  document.getElementById('next-fest').addEventListener('click', () => openFestSheet())
  document.getElementById('event-close').addEventListener('click', () => closeEventSheet())
  document.getElementById('event-sheet').addEventListener('click', event => {
    if (event.target.id === 'event-sheet') closeEventSheet()
  })
  document.getElementById('event-date').addEventListener('click', () => { openCalSheet({ pickEvent: true }).catch(() => {}) })
  document.getElementById('event-time').addEventListener('change', event => {
    const [h, m] = String(event.target.value || '09:00').split(':').map(Number)
    const date = eventStartDate()
    date.setHours(h || 0, m || 0, 0, 0)
    setEventStart(date)
  })
  document.getElementById('date').addEventListener('click', () => { openCalSheet().catch(() => {}) })
  document.getElementById('cal-close').addEventListener('click', () => closeCalSheet())
  document.getElementById('cal-sheet').addEventListener('click', event => {
    if (event.target.id === 'cal-sheet') closeCalSheet()
  })
  document.getElementById('cal-prev').addEventListener('click', () => { shiftCal(-1).catch(() => {}) })
  document.getElementById('cal-next').addEventListener('click', () => { shiftCal(1).catch(() => {}) })
  document.getElementById('cal-today').addEventListener('click', () => {
    const now = new Date()
    calYear = now.getFullYear()
    calMonth = now.getMonth()
    calPick = todayYmd()
    loadCalEvents().then(paintCal)
  })
  document.getElementById('cal-grid').addEventListener('click', event => {
    const cell = event.target.closest('[data-ymd]')
    if (!cell) return
    calPick = cell.dataset.ymd
    paintCal()
    if (calPickEvent) {
      applyEventYmd(cell.dataset.ymd)
      closeCalSheet()
    }
  })
  document.getElementById('next-event').addEventListener('click', () => openEventSheet())
  document.getElementById('fest-close').addEventListener('click', () => closeFestSheet())
  document.getElementById('fest-sheet').addEventListener('click', event => {
    if (event.target.id === 'fest-sheet') closeFestSheet()
  })
  document.getElementById('city-btn').addEventListener('click', () => openCitySheet())
  document.getElementById('fav-btn').addEventListener('click', () => toggleFav())
  document.getElementById('city-close').addEventListener('click', () => closeCitySheet())
  document.getElementById('city-sheet').addEventListener('click', event => {
    if (event.target.id === 'city-sheet') closeCitySheet()
  })
  document.getElementById('city-here').addEventListener('click', async () => {
    const here = await locate()
    if (!here) return
    await choosePlace({ name: '', lat: here.lat, lon: here.lon, region: '' })
  })
  document.getElementById('city-q').addEventListener('input', event => {
    const q = event.target.value.trim()
    clearTimeout(cityTimer)
    if (!q) {
      paintCitySheet()
      return
    }
    cityTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/geo?q=${encodeURIComponent(q)}`)
        const data = await res.json()
        paintCitySheet(data.results || [])
      } catch {
        paintCitySheet([])
      }
    }, 280)
  })
  document.getElementById('city-sheet').addEventListener('click', event => {
    const place = placeFromNode(event.target)
    if (!place) return
    if (event.target.closest('.star')) {
      toggleFav(place)
      return
    }
    if (event.target.closest('.pick')) choosePlace(place).catch(() => {})
  })
  jumpTrafficNow()
  bindPager()
  showCachedTraffic()
  tick()
  setInterval(tick, 250)
  refreshHost().catch(() => {})
  refreshTraffic().catch(() => {})
  refreshProxy().catch(() => {})
  refreshFan().catch(() => {})
  pingMac().catch(() => {})
  setInterval(() => { refreshHost().catch(() => {}) }, 2000)
  setInterval(() => { refreshTraffic().catch(() => {}) }, 5000)
  setInterval(() => { refreshProxy().catch(() => {}) }, 2000)
  setInterval(() => { if (fanDrag == null) refreshFan().catch(() => {}) }, 2000)
  try { await refresh() } catch {}
  setInterval(() => { refresh().catch(() => {}) }, 60 * 1000)
  try { await navigator.wakeLock?.request('screen') } catch {}
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {})
  })
}

boot()
