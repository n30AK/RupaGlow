const $ = (selector) => document.querySelector(selector);
const SESSION_KEY = 'rupaglow-admin-session';
const SUPABASE = window.RUPAGLOW_SUPABASE || {};
const statusLabels = {
  pending: 'Menunggu',
  processing: 'Diproses',
  shipped: 'Dikirim',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
};
const paymentLabels = { paid: 'Lunas', pending: 'Menunggu', failed: 'Gagal', refunded: 'Dikembalikan' };
const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
let demoData;
let commerceData;
let integrationData;
let activeOrderFilter = 'all';
let searchQuery = '';
let liveMode = false;
let sessionRefreshTimer;
let authSession = readSession();

function readSession() {
  try {
    const value = sessionStorage.getItem(SESSION_KEY);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  authSession = session;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* Demo remains available if storage is blocked. */ }
  scheduleSessionRefresh(session);
}

function clearSession() {
  authSession = null;
  window.clearTimeout(sessionRefreshTimer);
  sessionRefreshTimer = undefined;
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Nothing to clear. */ }
}

function scheduleSessionRefresh(session) {
  window.clearTimeout(sessionRefreshTimer);
  const expiresAt = Number(session?.expires_at);
  if (!Number.isFinite(expiresAt) || !session?.refresh_token) return;
  const delay = Math.max(1000, expiresAt - Date.now() - 60_000);
  sessionRefreshTimer = window.setTimeout(async () => {
    if (!authSession || authSession.user?.id !== session.user?.id) return;
    try {
      await refreshSession(authSession);
    } catch (error) {
      clearSession();
      commerceData = demoData;
      setMode(false);
      setDemoAccount();
      renderDashboard(commerceData);
      toast(error instanceof Error ? `${error.message} Kembali ke mode demo.` : 'Sesi live berakhir. Kembali ke mode demo.');
    }
  }, delay);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function initials(value) {
  return String(value || 'RG').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
}

function formatDate(value, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', withTime
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }
    : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(date);
}

function formatRupiah(value) {
  if (typeof value === 'string') return value;
  return money.format(Number(value) || 0).replace(/\u00a0/g, ' ');
}

function compactRupiah(value) {
  const amount = Number(value) || 0;
  if (amount >= 1_000_000) return `Rp ${(amount / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  if (amount >= 1_000) return `Rp ${(amount / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  return formatRupiah(amount);
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.add('visible');
  window.setTimeout(() => node.classList.remove('visible'), 2700);
}

function openDemoModal(message, title) {
  $('#modal-title').textContent = title || 'Fitur ini siap disambungkan';
  $('#modal-copy').textContent = message || 'Data dan tindakan pada layar ini adalah simulasi; perubahan belum tersimpan ke Supabase.';
  $('#demo-modal').hidden = false;
}

function closeDemoModal() {
  $('#demo-modal').hidden = true;
}

function openLogin() {
  $('#login-error').hidden = true;
  $('#login-modal').hidden = false;
  window.setTimeout(() => $('#login-email').focus(), 0);
}

function closeLogin() {
  $('#login-modal').hidden = true;
}

function setAccount(profile, user) {
  const displayName = profile?.display_name?.trim() || user?.email?.split('@')[0] || 'Admin';
  const roleName = ({ admin: 'Administrator', manager: 'Manager', viewer: 'Viewer' })[profile?.role] || 'Staff';
  $('#account-name').textContent = displayName;
  $('#account-role').textContent = roleName;
  $('#sidebar-user-name').textContent = displayName;
  $('#sidebar-user-role').textContent = roleName;
  $('#greeting-name').textContent = displayName.split(/\s+/)[0];
  document.querySelectorAll('.profile-avatar').forEach((avatar) => { avatar.textContent = initials(displayName); });
}

function setDemoAccount() {
  $('#account-name').textContent = 'Demo admin';
  $('#account-role').textContent = 'Data simulasi';
  $('#sidebar-user-name').textContent = 'Preview admin';
  $('#sidebar-user-role').textContent = 'Mode demo';
  $('#greeting-name').textContent = 'Admin';
  document.querySelectorAll('.profile-avatar').forEach((avatar) => { avatar.textContent = 'RG'; });
}

function setMode(isLive) {
  liveMode = isLive;
  const badge = $('#mode-badge');
  const notice = $('#demo-notice');
  const authButton = $('#auth-button');
  badge.classList.toggle('is-live', isLive);
  badge.innerHTML = `<span></span> ${isLive ? 'LIVE · SUPABASE' : 'PREVIEW · DATA DEMO'}`;
  notice.hidden = isLive;
  authButton.textContent = isLive ? 'Keluar' : 'Masuk live';
  $('#export-button').title = isLive ? 'Ekspor pesanan terbaru dari Supabase' : 'Ekspor data simulasi';
  $('#settings-mode-label').innerHTML = `<i class="settings-dot"></i> ${isLive ? 'Live · Supabase' : 'Preview demo'}`;
  if (integrationData?.snapshotAt) {
    $('#today-label').textContent = formatDate(isLive ? new Date() : integrationData.snapshotAt).toUpperCase();
    $('#last-updated').textContent = `${formatDate(isLive ? new Date() : integrationData.snapshotAt, true)} WIB`;
  }
}

function renderMetrics(data) {
  $('#sales-metric').textContent = data.metrics.sales;
  $('#sales-trend').textContent = data.metrics.salesTrend;
  $('#orders-metric').textContent = data.metrics.orders;
  $('#orders-trend').textContent = data.metrics.ordersTrend;
  $('#aov-metric').textContent = data.metrics.averageOrderValue;
  $('#customers-metric').textContent = data.metrics.customers;
  $('#customers-trend').textContent = data.metrics.newCustomersTrend;
  $('#sales-trend-label').textContent = liveMode ? 'pendapatan dibayar' : 'vs periode sebelumnya';
  $('#orders-trend-label').textContent = liveMode ? 'pesanan menunggu' : 'vs periode sebelumnya';
  $('#customers-trend-label').textContent = liveMode ? 'data dari Supabase' : 'pelanggan baru';
  const pending = data.pendingOrderCount ?? data.orders.filter((order) => order.status === 'processing' || order.status === 'pending').length;
  $('#pending-count').textContent = String(pending);
  $('#all-orders-count').textContent = String(data.totalOrderCount ?? data.orders.length);
  $('#stock-alert-count').textContent = String(data.lowStockCount ?? data.lowStock.length);
  $('#stock-alert-label').textContent = `${data.lowStockCount ?? data.lowStock.length} produk`;
}

function groupSales(days, bucketCount) {
  const series = commerceData.dailySales || [];
  const currentRows = series.slice(-days);
  const previousRows = series.slice(-days * 2, -days);
  const count = Math.min(bucketCount, Math.max(1, currentRows.length));
  const aggregate = (rows) => {
    const bins = [];
    for (let index = 0; index < count; index += 1) {
      const start = Math.floor(index * rows.length / count);
      const end = Math.floor((index + 1) * rows.length / count);
      const slice = rows.slice(start, end);
      bins.push({
        rows: slice,
        value: slice.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0) / 1_000_000,
      });
    }
    return bins;
  };

  const currentBins = aggregate(currentRows);
  const previousBins = aggregate(previousRows.length ? previousRows : Array.from({ length: count }, () => ({ revenue: 0 })));
  const labels = currentBins.map((bin, index) => {
    const first = bin.rows[0]?.date;
    const last = bin.rows.at(-1)?.date || first;
    if (!first) return `Bagian ${index + 1}`;
    if (days === 7) {
      return new Intl.DateTimeFormat('id-ID', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${first}T00:00:00Z`));
    }
    const firstDate = new Date(`${first}T00:00:00Z`);
    const lastDate = new Date(`${last}T00:00:00Z`);
    return `${firstDate.getUTCDate()}–${lastDate.getUTCDate()}`;
  });
  const currentTotal = currentRows.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
  const previousTotal = previousRows.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
  const growth = previousTotal > 0
    ? `${((currentTotal - previousTotal) / previousTotal * 100).toLocaleString('id-ID', { maximumFractionDigits: 1, signDisplay: 'always' })}%`
    : 'Periode awal';
  return {
    label: `${days} hari terakhir`,
    total: compactRupiah(currentTotal),
    growth,
    labels,
    current: currentBins.map((bin) => bin.value),
    previous: previousBins.map((bin) => bin.value),
  };
}

function renderChart(rangeKey) {
  const range = liveMode
    ? groupSales(Number.parseInt(rangeKey, 10), rangeKey === '7d' ? 7 : 6)
    : (commerceData.salesRanges[rangeKey] || commerceData.salesRanges['7d']);
  const width = 680;
  const height = 248;
  const padding = { top: 16, right: 14, bottom: 34, left: 48 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxRaw = Math.max(0, ...range.current, ...range.previous);
  const maxValue = Math.max(1, Math.ceil(maxRaw * 1.2 * 2) / 2);
  const x = (index) => padding.left + (plotWidth * index) / Math.max(1, range.labels.length - 1);
  const y = (value) => padding.top + plotHeight - (value / maxValue) * plotHeight;
  const makePath = (values) => values.map((value, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(2)} ${y(value).toFixed(2)}`).join(' ');
  const currentPath = makePath(range.current);
  const previousPath = makePath(range.previous);
  const areaPath = `${currentPath} L ${x(range.current.length - 1).toFixed(2)} ${(padding.top + plotHeight).toFixed(2)} L ${padding.left} ${(padding.top + plotHeight).toFixed(2)} Z`;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const value = maxValue * ratio;
    const position = padding.top + plotHeight - plotHeight * ratio;
    const label = maxValue < 10 ? value.toLocaleString('id-ID', { maximumFractionDigits: 1 }) : value.toFixed(0);
    return `<g><line x1="${padding.left}" y1="${position}" x2="${width - padding.right}" y2="${position}" class="chart-gridline"/><text x="${padding.left - 10}" y="${position + 3}" text-anchor="end" class="chart-axis-label">${label} jt</text></g>`;
  }).join('');
  const labels = range.labels.map((label, index) => `<text x="${x(index)}" y="${height - 7}" text-anchor="middle" class="chart-axis-label">${escapeHtml(label)}</text>`).join('');
  const dots = range.current.map((value, index) => `<circle cx="${x(index)}" cy="${y(value)}" r="3.6" class="chart-dot"/>`).join('');

  $('#sales-chart').innerHTML = `<svg class="sales-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafik penjualan ${escapeHtml(range.label)}"><defs><linearGradient id="sales-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#719178" stop-opacity=".22"/><stop offset="100%" stop-color="#719178" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${areaPath}" class="chart-area"/><path d="${previousPath}" class="chart-line chart-line-previous"/><path d="${currentPath}" class="chart-line chart-line-current"/>${dots}${labels}</svg>`;
  $('#chart-total').textContent = range.total;
  $('#chart-growth').textContent = liveMode ? `${range.growth} dibanding periode sebelumnya` : `${range.growth} dibanding periode lalu`;
  $('#chart-range-label').textContent = liveMode ? `Penjualan ${range.label} · data terbayar` : `Ringkasan pendapatan · ${range.label}`;
}

function renderProducts(query = '') {
  const list = $('#product-list');
  const products = commerceData.products.filter((product) => `${product.name} ${product.category}`.toLowerCase().includes(query));
  list.replaceChildren();
  if (!products.length) {
    const empty = document.createElement('p');
    empty.className = 'inline-empty';
    empty.textContent = liveMode ? 'Belum ada produk aktif di katalog.' : 'Produk tidak ditemukan.';
    list.append(empty);
    return;
  }

  for (const [index, product] of products.entries()) {
    const tone = product.tone || ['rose', 'sage', 'lilac', 'gold'][index % 4];
    const monogram = product.monogram || initials(product.name).slice(0, 1);
    const sold = Number(product.sold) || 0;
    const revenue = formatRupiah(product.revenue);
    const row = document.createElement('article');
    row.className = 'product-row';
    row.innerHTML = `<div class="product-thumb tone-${escapeHtml(tone)}"><span>${escapeHtml(monogram)}</span><i></i></div><div class="product-info"><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category || 'Produk')} · ${sold} terjual</small></div><div class="product-revenue"><strong>${escapeHtml(revenue)}</strong><small>${liveMode ? `${Number(product.stock) || 0} stok` : `#${String(index + 1).padStart(2, '0')} produk`}</small></div>`;
    list.append(row);
  }
}

function renderOrders() {
  const body = $('#orders-body');
  const query = searchQuery.toLowerCase();
  const filtered = commerceData.orders.filter((order) => {
    const matchesFilter = activeOrderFilter === 'all'
      || (activeOrderFilter === 'processing' && ['pending', 'processing'].includes(order.status))
      || order.status === activeOrderFilter;
    const matchesSearch = `${order.id} ${order.customer} ${order.status}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });
  body.replaceChildren();
  $('#orders-empty').hidden = filtered.length > 0;
  if (filtered.length === 0 && liveMode) $('#orders-empty').textContent = 'Belum ada pesanan yang cocok. Pesanan baru akan tampil setelah masuk ke Supabase.';
  else $('#orders-empty').textContent = 'Tidak ada pesanan yang cocok dengan pencarian.';

  for (const order of filtered) {
    const row = document.createElement('tr');
    const tone = order.tone || 'sage';
    row.innerHTML = `<td><a class="order-id" href="#orders">#${escapeHtml(order.id)}</a></td><td><span class="customer-cell"><i class="mini-avatar tone-${escapeHtml(tone)}">${escapeHtml(order.initials || initials(order.customer))}</i>${escapeHtml(order.customer || 'Pelanggan')}</span></td><td>${formatDate(order.date, true)}</td><td class="order-total">${formatRupiah(order.total)}</td><td><span class="order-status status-${escapeHtml(order.status)}"><i></i>${statusLabels[order.status] || 'Diproses'}</span></td><td><button class="row-menu" type="button" aria-label="Aksi pesanan ${escapeHtml(order.id)}" data-order-id="${escapeHtml(order.id)}">···</button></td>`;
    body.append(row);
  }

  body.querySelectorAll('[data-order-id]').forEach((button) => button.addEventListener('click', () => {
    const order = commerceData.orders.find((item) => item.id === button.dataset.orderId);
    openDemoModal(`${order.id} · ${order.customer} · ${formatRupiah(order.total)} · ${paymentLabels[order.payment] || order.payment || 'Status pembayaran'}${liveMode ? '. Detail tersedia dalam mode baca; perubahan status pesanan perlu alur audit.' : '. Ini pesanan simulasi.'}`);
  }));
}

function renderStock() {
  const list = $('#stock-list');
  list.replaceChildren();
  if (commerceData.lowStock.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'inline-empty';
    empty.textContent = liveMode ? 'Tidak ada produk aktif dengan stok ≤ 10.' : 'Tidak ada stok kritis.';
    list.append(empty);
    return;
  }
  for (const item of commerceData.lowStock) {
    const tone = item.tone || 'gold';
    const variant = item.variant || item.category || item.sku || 'Produk aktif';
    const row = document.createElement('div');
    row.className = 'stock-row';
    const low = Number(item.stock) < 6;
    row.innerHTML = `<div class="stock-thumb tone-${escapeHtml(tone)}"><span>${escapeHtml(initials(item.name).slice(0, 1))}</span></div><div class="stock-info"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(variant)}</small></div><div class="stock-qty ${low ? 'stock-critical' : ''}"><strong>${Number(item.stock) || 0}</strong><small>tersisa</small></div>`;
    list.append(row);
  }
}

function renderCustomers() {
  const list = $('#customer-list');
  list.replaceChildren();
  if (commerceData.customers.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'inline-empty';
    empty.textContent = liveMode ? 'Belum ada data pelanggan.' : 'Belum ada pelanggan demo.';
    list.append(empty);
    return;
  }
  for (const [index, customer] of commerceData.customers.entries()) {
    const tone = customer.tone || ['lilac', 'rose', 'sage', 'gold'][index % 4];
    const card = document.createElement('article');
    card.className = 'customer-card';
    card.innerHTML = `<span class="customer-avatar tone-${escapeHtml(tone)}">${escapeHtml(customer.initials || initials(customer.name))}</span><span class="customer-data"><strong>${escapeHtml(customer.name)}</strong><small>${Number(customer.orders) || 0} pesanan</small></span><span class="customer-spend"><strong>${escapeHtml(formatRupiah(customer.spent))}</strong><small>Total belanja</small></span>`;
    list.append(card);
  }
}

function renderSalonDemo(data) {
  const summary = data?.summary || {};
  $('#salon-appointments-count').textContent = Number(summary.appointments) || 0;
  $('#salon-confirmed-count').textContent = Number(summary.confirmed) || 0;
  $('#salon-services-count').textContent = Number(summary.services) || 0;

  const serviceList = $('#salon-service-list');
  serviceList.replaceChildren();
  const services = data?.services || [];
  if (services.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'inline-empty';
    empty.textContent = 'Belum ada contoh layanan di katalog simulasi.';
    serviceList.append(empty);
  }
  for (const service of services) {
    const row = document.createElement('article');
    row.className = 'salon-service-row';
    row.innerHTML = `<span class="salon-service-icon tone-${escapeHtml(service.tone || 'rose')}">${escapeHtml(initials(service.name).slice(0, 1))}</span><span class="salon-service-info"><strong>${escapeHtml(service.name)}</strong><small>${escapeHtml(service.category)} · ${Number(service.durationMinutes) || 0} menit</small><small>${Number(service.bookingsThisWeek) || 0} reservasi contoh minggu ini</small></span><span class="salon-service-price"><strong>${escapeHtml(formatRupiah(service.price))}</strong><small>per sesi</small></span>`;
    serviceList.append(row);
  }

  const appointmentList = $('#salon-appointment-list');
  appointmentList.replaceChildren();
  const status = {
    confirmed: ['confirmed', 'Terkonfirmasi'],
    in_progress: ['in-progress', 'Sedang dilayani'],
    completed: ['completed', 'Selesai'],
    waiting: ['waiting', 'Menunggu'],
    cancelled: ['cancelled', 'Dibatalkan'],
  };
  const appointments = data?.appointments || [];
  if (appointments.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'inline-empty';
    empty.textContent = 'Belum ada jadwal di agenda simulasi.';
    appointmentList.append(empty);
  }
  for (const appointment of appointments) {
    const [statusClass, label] = status[appointment.status] || status.waiting;
    const row = document.createElement('article');
    row.className = 'salon-appointment-row';
    row.innerHTML = `<time class="salon-appointment-time">${escapeHtml(appointment.time)}<small>WIB</small></time><span class="salon-appointment-info"><strong>${escapeHtml(appointment.customer)}</strong><small>${escapeHtml(appointment.service)} · Terapis ${escapeHtml(appointment.staff)}</small></span><span class="salon-appointment-status status-${statusClass}"><i></i>${label}</span>`;
    appointmentList.append(row);
  }
}

function renderIntegration(data) {
  const lastSync = data.recentRuns?.find((run) => run.workflow === 'Sync GitHub issues to Supabase');
  $('#github-sync-time').textContent = lastSync?.result === 'success'
    ? `Sinkron terakhir ${formatDate(lastSync.createdAt, true)} WIB · ${data.syncedIssueCount} issue`
    : 'Workflow sinkron issue';
  const schema = data.storeSchema;
  const schemaNote = schema
    ? `${schema.tablesReady} tabel admin · ${schema.staff ? `${schema.staff} staf` : 'akun admin belum dibuat'}`
    : data.supabaseProject;
  $('#supabase-status').textContent = data.databaseStatus === 'ACTIVE_HEALTHY'
    ? `Database sehat · ${schemaNote}`
    : `Status perlu dicek · ${data.supabaseProject}`;
  $('#last-updated').textContent = formatDate(data.snapshotAt, true) + ' WIB';
  $('#today-label').textContent = formatDate(data.snapshotAt).toUpperCase();
}

function renderDashboard(data) {
  renderMetrics(data);
  renderChart($('#range-select').value);
  renderProducts(searchQuery.toLowerCase());
  renderOrders();
  renderStock();
  renderCustomers();
  renderSalonDemo(demoData?.salonDemo);
}

function mapLiveSummary(summary) {
  const number = (value) => Number(value) || 0;
  const dailySales = Array.isArray(summary.daily_sales) ? summary.daily_sales : [];
  const topProducts = (summary.top_products || []).map((product, index) => ({
    ...product,
    revenue: number(product.revenue),
    sold: number(product.sold),
    tone: ['rose', 'sage', 'lilac', 'gold'][index % 4],
    monogram: initials(product.name).slice(0, 1),
  }));
  const orders = (summary.recent_orders || []).map((order, index) => ({
    id: order.order_number,
    customer: order.customer,
    initials: initials(order.customer),
    date: order.created_at,
    items: number(order.items),
    total: number(order.total),
    status: order.status,
    payment: order.payment_status,
    tone: ['rose', 'lilac', 'sage', 'gold'][index % 4],
  }));
  const lowStock = (summary.low_stock_products || []).map((item) => ({
    ...item,
    stock: number(item.stock),
    variant: item.category || item.sku || 'Produk aktif',
  }));
  const customers = (summary.top_customers || []).map((customer, index) => ({
    ...customer,
    orders: number(customer.orders),
    spent: number(customer.spent),
    initials: initials(customer.name),
    tone: ['lilac', 'rose', 'sage', 'gold'][index % 4],
  }));

  return {
    live: true,
    metrics: {
      sales: formatRupiah(number(summary.revenue)),
      salesTrend: 'LIVE',
      orders: number(summary.orders).toLocaleString('id-ID'),
      ordersTrend: number(summary.pending_orders).toLocaleString('id-ID'),
      averageOrderValue: formatRupiah(number(summary.average_order_value)),
      customers: number(summary.customers).toLocaleString('id-ID'),
      newCustomersTrend: 'LIVE',
    },
    dailySales,
    salesRanges: {},
    products: topProducts,
    orders,
    pendingOrderCount: number(summary.pending_orders),
    totalOrderCount: number(summary.orders),
    lowStock,
    lowStockCount: lowStock.length,
    customers,
  };
}

function supabaseHeaders(accessToken, extra = {}) {
  return {
    apikey: SUPABASE.publishableKey,
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/json',
    ...extra,
  };
}

async function responseError(response, fallback) {
  let message = fallback;
  try {
    const body = await response.json();
    message = body.msg || body.message || body.error_description || body.error || fallback;
  } catch { /* Use fallback for non-JSON errors. */ }
  return new Error(`${message} (HTTP ${response.status})`);
}

async function supabaseRequest(path, session, options = {}) {
  const response = await fetch(`${SUPABASE.url}${path}`, {
    ...options,
    headers: supabaseHeaders(session.access_token, options.headers || {}),
  });
  if (!response.ok) throw await responseError(response, 'Permintaan Supabase gagal');
  return response.status === 204 ? null : response.json();
}

async function refreshSession(session) {
  if (!session?.refresh_token) throw new Error('Sesi admin sudah berakhir. Masuk kembali.');
  const response = await fetch(`${SUPABASE.url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: SUPABASE.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!response.ok) throw await responseError(response, 'Sesi admin sudah berakhir');
  const tokens = await response.json();
  const updated = {
    ...session,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
    user: tokens.user || session.user,
  };
  saveSession(updated);
  return updated;
}

async function ensureFreshSession(session) {
  if (!session?.access_token) throw new Error('Sesi admin tidak ditemukan.');
  if (Number(session.expires_at) && Number(session.expires_at) < Date.now() + 60_000) return refreshSession(session);
  return session;
}

async function getStaffProfile(session) {
  const query = new URLSearchParams({
    select: 'user_id,display_name,role',
    user_id: `eq.${session.user.id}`,
    limit: '1',
  });
  const rows = await supabaseRequest(`/rest/v1/store_staff?${query}`, session);
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Akun valid, tetapi belum terdaftar di store_staff. Minta pemilik project memberi role admin terlebih dahulu.');
  }
  return rows[0];
}

async function loadLiveDashboard(session, profile) {
  const fresh = await ensureFreshSession(session);
  const summary = await supabaseRequest('/rest/v1/rpc/rupaglow_admin_dashboard_summary', fresh, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!summary || typeof summary !== 'object') throw new Error('Supabase mengembalikan ringkasan dashboard yang tidak valid.');

  const currentProfile = profile || await getStaffProfile(fresh);
  const stored = { ...fresh, profile: currentProfile };
  saveSession(stored);
  commerceData = mapLiveSummary(summary);
  setMode(true);
  setAccount(currentProfile, stored.user);
  renderDashboard(commerceData);
  return stored;
}

async function signIn(email, password) {
  if (!SUPABASE.url || !SUPABASE.publishableKey) throw new Error('Konfigurasi Supabase publishable key belum tersedia.');
  const response = await fetch(`${SUPABASE.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: SUPABASE.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw await responseError(response, 'Email atau password tidak cocok');
  const tokens = await response.json();
  const session = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (Number(tokens.expires_in) || 3600) * 1000,
    user: tokens.user,
  };
  if (!session.user?.id || !session.access_token) throw new Error('Supabase Auth tidak memberi sesi yang valid.');
  const profile = await getStaffProfile(session);
  return loadLiveDashboard(session, profile);
}

async function signOut() {
  const current = authSession;
  clearSession();
  commerceData = demoData;
  setMode(false);
  setDemoAccount();
  renderDashboard(commerceData);
  toast('Anda keluar. Menampilkan mode demo.');
  if (current?.access_token && SUPABASE.url && SUPABASE.publishableKey) {
    try {
      await fetch(`${SUPABASE.url}/auth/v1/logout`, {
        method: 'POST',
        headers: supabaseHeaders(current.access_token),
      });
    } catch { /* Local session is already cleared. */ }
  }
}

function exportOrders() {
  const rows = [['Order ID', 'Pelanggan', 'Tanggal', 'Jumlah item', 'Total IDR', 'Status pembayaran', 'Status pesanan']];
  for (const order of commerceData.orders) {
    rows.push([order.id, order.customer, formatDate(order.date, true), order.items, typeof order.total === 'number' ? order.total : order.total, paymentLabels[order.payment] || order.payment || '', statusLabels[order.status] || order.status]);
  }
  const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `rupaglow-orders-${liveMode ? 'live' : 'demo'}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  toast(`Laporan ${liveMode ? 'Supabase' : 'demo'} berhasil diunduh.`);
}

function bindControls() {
  $('#range-select').addEventListener('change', (event) => renderChart(event.target.value));
  $('#global-search').addEventListener('input', (event) => {
    searchQuery = event.target.value.trim();
    renderOrders();
    renderProducts(searchQuery.toLowerCase());
  });
  document.querySelectorAll('[data-order-filter]').forEach((button) => button.addEventListener('click', () => {
    activeOrderFilter = button.dataset.orderFilter;
    document.querySelectorAll('[data-order-filter]').forEach((tab) => tab.classList.toggle('active', tab === button));
    renderOrders();
  }));
  document.querySelectorAll('.nav-item').forEach((link) => link.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item === link));
  }));
  $('#export-button').addEventListener('click', exportOrders);
  $('#orders-export').addEventListener('click', exportOrders);
  $('#notification-button').addEventListener('click', () => toast('Tidak ada notifikasi baru.'));
  $('#stock-button').addEventListener('click', () => openDemoModal(liveMode ? 'Penyesuaian stok tersedia melalui produk di Supabase; perubahan inventori akan ditambahkan dalam alur berikutnya.' : undefined));
  $('#dismiss-notice').addEventListener('click', () => { $('#demo-notice').hidden = true; });
  $('#login-open').addEventListener('click', openLogin);
  $('#auth-button').addEventListener('click', () => liveMode ? signOut() : openLogin());
  $('#login-close').addEventListener('click', closeLogin);
  $('#login-modal').addEventListener('click', (event) => { if (event.target === $('#login-modal')) closeLogin(); });
  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorNode = $('#login-error');
    const submit = $('#login-submit');
    errorNode.hidden = true;
    submit.disabled = true;
    submit.textContent = 'Memeriksa akun…';
    try {
      const form = new FormData(event.currentTarget);
      await signIn(String(form.get('email')).trim(), String(form.get('password')));
      closeLogin();
      event.currentTarget.reset();
      toast('Data toko berhasil dimuat dari Supabase.');
    } catch (error) {
      clearSession();
      errorNode.textContent = error instanceof Error ? error.message : 'Login gagal. Periksa konfigurasi Supabase.';
      errorNode.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Masuk dengan Supabase';
    }
  });
  document.querySelectorAll('[data-demo-action]').forEach((button) => button.addEventListener('click', () => openDemoModal(button.dataset.demoMessage, button.dataset.demoTitle)));
  $('#modal-close').addEventListener('click', closeDemoModal);
  $('#modal-ok').addEventListener('click', closeDemoModal);
  $('#demo-modal').addEventListener('click', (event) => { if (event.target === $('#demo-modal')) closeDemoModal(); });
  document.querySelector('.search-box kbd').addEventListener('click', () => $('#global-search').focus());
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#global-search').focus();
    }
    if (event.key === 'Escape') {
      closeDemoModal();
      closeLogin();
    }
  });
}

async function start() {
  bindControls();
  try {
    const [commerceResponse, integrationResponse] = await Promise.all([
      fetch('/admin-data.json', { cache: 'no-store' }),
      fetch('/status.json', { cache: 'no-store' }),
    ]);
    if (!commerceResponse.ok || !integrationResponse.ok) throw new Error('Dashboard tidak dapat memuat data preview.');
    demoData = await commerceResponse.json();
    integrationData = await integrationResponse.json();
    commerceData = demoData;
    renderIntegration(integrationData);
    renderDashboard(commerceData);
    setMode(false);
    setDemoAccount();
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Gagal memuat dashboard.');
    return;
  }

  if (authSession?.access_token && SUPABASE.url && SUPABASE.publishableKey) {
    try {
      const fresh = await ensureFreshSession(authSession);
      const profile = await getStaffProfile(fresh);
      await loadLiveDashboard(fresh, profile);
    } catch (error) {
      clearSession();
      commerceData = demoData;
      setMode(false);
      setDemoAccount();
      renderDashboard(commerceData);
      toast(error instanceof Error ? `${error.message} Kembali ke mode demo.` : 'Sesi live berakhir. Kembali ke mode demo.');
    }
  }
}

start();
