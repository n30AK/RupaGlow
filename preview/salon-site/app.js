const $ = (selector) => document.querySelector(selector);
const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
let siteConfig;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function formatPrice(value) {
  return money.format(Number(value) || 0).replace(/\u00a0/g, ' ');
}

function toast(message) {
  const node = $('#public-toast');
  node.textContent = message;
  node.classList.add('visible');
  window.setTimeout(() => node.classList.remove('visible'), 3000);
}

function setSimulationStatus(message, state = 'ready') {
  const status = $('#simulation-status');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function setBranding(config) {
  const name = config.brandName || 'Salon Anda';
  const brandMark = String(config.brandMark || name.slice(0, 2)).slice(0, 2);
  document.querySelectorAll('.brand-mark').forEach((node) => { node.textContent = brandMark; });
  const themeVariables = { forest: '--forest', forestDark: '--forest-dark', paper: '--paper', rose: '--rose' };
  for (const [key, variable] of Object.entries(themeVariables)) {
    const color = config.theme?.[key];
    if (typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)) document.documentElement.style.setProperty(variable, color);
  }
  const fallbackImage = new URL('./images/studio-hero.jpg', document.baseURI).href;
  let heroImage = fallbackImage;
  try {
    const candidate = new URL(config.heroImage || fallbackImage, document.baseURI);
    if (candidate.protocol === 'https:' || candidate.origin === window.location.origin) heroImage = candidate.href;
  } catch { /* Retain the local demo image. */ }
  $('.hero-image').src = heroImage;
  $('.hero-image').alt = config.heroImageAlt || `Ruang perawatan ${name}`;
  $('#brand-name').textContent = name;
  $('#footer-brand-name').textContent = name;
  $('#footer-brand-copy').textContent = name;
  $('#brand-descriptor').textContent = config.brandDescriptor || 'BEAUTY STUDIO';
  $('#hero-title').textContent = config.heroTitle || 'Waktunya merawat diri dengan caramu.';
  $('#hero-copy').textContent = config.heroCopy || 'Jelajahi layanan dan pilih waktu yang nyaman untukmu.';
  $('#location-label').textContent = config.locationLabel || 'Lokasi salon dapat diatur pemilik studio';
  $('#business-hours').textContent = config.businessHours || 'Jam operasional dapat disesuaikan';
  $('#footer-tagline').textContent = config.tagline || 'Ritual perawatan yang terasa personal.';
  document.title = `${name} · Perawatan & Reservasi`;
  const description = `Jelajahi layanan, coba simulasi pilihan, dan lihat contoh alur reservasi ${name}.`;
  document.querySelector('meta[name="description"]').content = description;
  document.querySelector('meta[property="og:title"]').content = `${name} · Perawatan & Reservasi`;
  document.querySelector('meta[property="og:description"]').content = description;
  document.querySelector('meta[property="og:image"]').content = heroImage;
  $('#current-year').textContent = new Date().getFullYear();
}

function renderServiceCatalog() {
  const serviceGrid = $('#service-grid');
  const bookingSelect = $('#booking-service');
  serviceGrid.replaceChildren();
  bookingSelect.innerHTML = '<option value="">Pilih layanan contoh</option>';

  for (const [index, service] of siteConfig.services.entries()) {
    const article = document.createElement('article');
    article.className = 'service-card';
    article.innerHTML = `<div class="service-card-top"><span class="service-sigil">${String(index + 1).padStart(2, '0')}</span><span class="service-category">${escapeHtml(service.category)}</span></div><h3>${escapeHtml(service.name)}</h3><p>${escapeHtml(service.description)}</p><div class="service-card-bottom"><span class="service-price"><strong>${escapeHtml(formatPrice(service.price))}</strong><small>${Number(service.durationMinutes) || 0} menit · harga simulasi</small></span><button class="service-select" type="button" data-book-service="${escapeHtml(service.id)}">Pilih layanan <span>↗</span></button></div>`;
    serviceGrid.append(article);

    const option = document.createElement('option');
    option.value = service.id;
    option.textContent = `${service.name} · ${formatPrice(service.price)}`;
    bookingSelect.append(option);
  }
}

function renderServiceFinder() {
  const choices = $('#finder-choices');
  choices.replaceChildren();
  if (!Array.isArray(siteConfig.serviceFinder) || siteConfig.serviceFinder.length === 0) {
    setSimulationStatus('Pilihan simulasi belum tersedia untuk salon ini.', 'error');
    return;
  }
  for (const [index, option] of siteConfig.serviceFinder.entries()) {
    const button = document.createElement('button');
    button.className = `finder-choice${index === 0 ? ' active' : ''}`;
    button.type = 'button';
    button.dataset.finderId = option.id;
    button.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
    button.textContent = option.label;
    choices.append(button);
  }
  updateFinder(siteConfig.serviceFinder[0]?.id);
  setSimulationStatus(`Simulasi siap — ${siteConfig.serviceFinder.length} pilihan tersedia. Pilih satu untuk melihat rekomendasi layanan.`);
}

function updateFinder(finderId) {
  const selectedIndex = Math.max(0, siteConfig.serviceFinder.findIndex((item) => item.id === finderId));
  const finder = siteConfig.serviceFinder[selectedIndex];
  const service = siteConfig.services.find((item) => item.id === finder?.serviceId) || siteConfig.services[0];
  if (!finder || !service) return;

  document.querySelectorAll('.finder-choice').forEach((button) => {
    const active = button.dataset.finderId === finder.id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  $('#match-focus').textContent = finder.label.toUpperCase();
  $('#match-name').textContent = service.name;
  $('#match-description').textContent = finder.description;
  $('#match-duration').textContent = `${Number(service.durationMinutes) || 0} menit`;
  $('#match-price').textContent = formatPrice(service.price);
  $('#match-number').textContent = `${String(selectedIndex + 1).padStart(2, '0')} / ${String(siteConfig.serviceFinder.length).padStart(2, '0')}`;

  const steps = $('#match-steps');
  steps.replaceChildren();
  for (const step of service.steps || []) {
    const item = document.createElement('li');
    item.textContent = step;
    steps.append(item);
  }
  $('#match-booking').dataset.serviceId = service.id;
}

function renderReservationChoices() {
  const timeSelect = $('#booking-time');
  const therapistSelect = $('#booking-therapist');
  timeSelect.innerHTML = '<option value="">Pilih waktu contoh</option>';
  for (const time of siteConfig.sampleTimeSlots || []) {
    const option = document.createElement('option');
    option.value = time;
    option.textContent = `${time} WIB · contoh slot`;
    timeSelect.append(option);
  }

  therapistSelect.innerHTML = '<option value="">Tanpa preferensi</option>';
  for (const therapist of siteConfig.sampleTherapists || []) {
    const option = document.createElement('option');
    option.value = therapist;
    option.textContent = therapist;
    therapistSelect.append(option);
  }

  const dateInput = $('#booking-date');
  const now = new Date();
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  dateInput.min = localToday;
}

function selectService(serviceId, shouldScroll = true) {
  if (!siteConfig) return;
  const service = siteConfig.services.find((item) => item.id === serviceId);
  if (!service) return;
  $('#booking-service').value = service.id;
  $('#booking-result').hidden = true;
  if (shouldScroll) {
    $('#reservasi').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(`${service.name} dipilih untuk pratinjau reservasi.`);
  }
}

function formatBookingDate(value) {
  const date = new Date(`${value}T12:00:00Z`);
  return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function submitReservation(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const service = siteConfig.services.find((item) => item.id === formData.get('service'));
  const date = String(formData.get('date') || '');
  const time = String(formData.get('time') || '');
  const therapist = String(formData.get('therapist') || 'Tanpa preferensi');
  if (!service || !date || !time) {
    toast('Lengkapi pilihan layanan, tanggal, dan waktu simulasi.');
    return;
  }

  const resultCopy = `${service.name} · ${formatBookingDate(date)} · ${time} WIB · ${therapist}`;
  event.currentTarget.reset();
  $('#booking-result-copy').textContent = resultCopy;
  $('#booking-result').hidden = false;
  $('#booking-result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  toast('Pratinjau dibuat di browser saja—belum dikirim atau disimpan.');
}

function bindControls() {
  let installPrompt;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    $('#install-button').hidden = false;
  });
  $('#install-button').addEventListener('click', async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    $('#install-button').hidden = true;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    if (choice.outcome === 'accepted') toast('Website salon ditambahkan ke layar utama.');
  });
  window.addEventListener('appinstalled', () => {
    $('#install-button').hidden = true;
    toast('Website salon siap dibuka seperti aplikasi.');
  });
  const updateOfflineBanner = () => { $('#offline-banner').hidden = navigator.onLine; };
  updateOfflineBanner();
  window.addEventListener('online', updateOfflineBanner);
  window.addEventListener('offline', updateOfflineBanner);
  if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* The site still works online if offline support is unavailable. */ });
  }
  $('#finder-choices').addEventListener('click', (event) => {
    const button = event.target.closest('[data-finder-id]');
    if (button) updateFinder(button.dataset.finderId);
  });
  $('#service-grid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-book-service]');
    if (button) selectService(button.dataset.bookService);
  });
  $('#match-booking').addEventListener('click', () => selectService($('#match-booking').dataset.serviceId, false));
  $('#booking-form').addEventListener('submit', submitReservation);
  $('#booking-service').addEventListener('change', () => { $('#booking-result').hidden = true; });
  $('#menu-toggle').addEventListener('click', () => {
    const open = $('#menu-toggle').getAttribute('aria-expanded') !== 'true';
    $('#menu-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
    $('#menu-toggle').setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    $('#menu-toggle').textContent = open ? '×' : '☰';
    $('#site-navigation').classList.toggle('open', open);
  });
  document.querySelectorAll('#site-navigation a').forEach((link) => link.addEventListener('click', () => {
    $('#menu-toggle').setAttribute('aria-expanded', 'false');
    $('#menu-toggle').setAttribute('aria-label', 'Buka menu');
    $('#menu-toggle').textContent = '☰';
    $('#site-navigation').classList.remove('open');
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      $('#menu-toggle').setAttribute('aria-expanded', 'false');
      $('#menu-toggle').setAttribute('aria-label', 'Buka menu');
      $('#menu-toggle').textContent = '☰';
      $('#site-navigation').classList.remove('open');
    }
  });
}

async function start() {
  try {
    bindControls();
    const response = await fetch('./site-config.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Konfigurasi website salon belum tersedia.');
    siteConfig = await response.json();
    setBranding(siteConfig);
    renderServiceCatalog();
    renderServiceFinder();
    renderReservationChoices();
  } catch (error) {
    setSimulationStatus('Simulasi tidak dapat dimuat. Pastikan file site-config.json tersedia, lalu muat ulang halaman.', 'error');
    toast(error instanceof Error ? error.message : 'Website demo tidak dapat dimuat.');
  }
}

start();
