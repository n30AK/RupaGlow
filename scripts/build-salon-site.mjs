import { createHash, randomUUID } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '..');
const templateRoot = resolve(repositoryRoot, 'preview/salon-site');
const defaultOutputRoot = resolve(repositoryRoot, 'dist/salon-sites');
const publicConfigKeys = new Set([
  'tenantSlug', 'isDemo', 'brandName', 'brandDescriptor', 'tagline', 'brandMark', 'theme',
  'heroImage', 'heroImageAlt', 'heroTitle', 'heroCopy', 'locationLabel', 'businessHours',
  'currency', 'services', 'serviceFinder', 'sampleTimeSlots', 'sampleTherapists',
]);
const hexColor = /^#[\da-f]{6}$/i;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isInside(parent, child) {
  const relativePath = relative(parent, child);
  return relativePath === '' || (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

function requireString(value, field, maxLength) {
  if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > maxLength) {
    throw new Error(`${field} must be a string between 2 and ${maxLength} characters.`);
  }
}

function rejectUnknownFields(value, allowedFields, field) {
  const unknown = Object.keys(value).filter((key) => !allowedFields.has(key));
  if (unknown.length) throw new Error(`Unknown ${field} field(s): ${unknown.join(', ')}.`);
}

function localHeroImageParts(heroImage) {
  const encodedPath = heroImage.slice(2);
  if (!encodedPath || encodedPath.includes('\\') || /[?#]/.test(encodedPath) || /%(?:2e|2f|5c)/i.test(encodedPath)) {
    throw new Error('heroImage must use a safe local ./ path without query, fragment, or encoded traversal.');
  }
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(encodedPath);
  } catch {
    throw new Error('heroImage contains invalid URL encoding.');
  }
  const parts = decodedPath.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[<>:"|?*\x00-\x1f]/.test(part))) {
    throw new Error('heroImage must resolve to a safe local asset path without traversal.');
  }
  return parts;
}

export function validateSalonConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Tenant config must be a JSON object.');
  const unknownKeys = Object.keys(config).filter((key) => !publicConfigKeys.has(key));
  if (unknownKeys.length) throw new Error(`Unknown tenant config field(s): ${unknownKeys.join(', ')}. Only public website fields are allowed.`);
  if (typeof config.tenantSlug !== 'string' || !slugPattern.test(config.tenantSlug)) {
    throw new Error('tenantSlug must use lowercase letters, numbers, and single hyphens.');
  }
  if (config.isDemo !== true) {
    throw new Error('Only demo sites can be built: live booking is not connected yet.');
  }
  requireString(config.brandName, 'brandName', 70);
  if (config.brandMark !== undefined && (typeof config.brandMark !== 'string' || !/^[\p{L}\p{N}]{1,2}$/u.test(config.brandMark))) {
    throw new Error('brandMark may contain one or two letters or numbers.');
  }
  if (config.theme !== undefined) {
    if (!config.theme || typeof config.theme !== 'object' || Array.isArray(config.theme)) throw new Error('theme must be an object of public hex colors.');
    for (const [name, color] of Object.entries(config.theme)) {
      if (!['forest', 'forestDark', 'paper', 'rose'].includes(name) || typeof color !== 'string' || !hexColor.test(color)) {
        throw new Error(`theme.${name} must be a supported six-digit hex color.`);
      }
    }
  }
  if (!Array.isArray(config.services) || config.services.length < 1 || config.services.length > 60) {
    throw new Error('services must contain between 1 and 60 public services.');
  }
  const serviceIds = new Set();
  for (const [index, service] of config.services.entries()) {
    const row = `services[${index}]`;
    if (!service || typeof service !== 'object' || Array.isArray(service)) throw new Error(`${row} must be an object.`);
    rejectUnknownFields(service, new Set(['id', 'name', 'category', 'durationMinutes', 'price', 'description', 'focus', 'steps']), row);
    if (typeof service.id !== 'string' || !slugPattern.test(service.id) || serviceIds.has(service.id)) throw new Error(`${row}.id must be a unique lowercase slug.`);
    serviceIds.add(service.id);
    requireString(service.name, `${row}.name`, 90);
    requireString(service.category, `${row}.category`, 60);
    if (!Number.isInteger(service.durationMinutes) || service.durationMinutes < 5 || service.durationMinutes > 600) throw new Error(`${row}.durationMinutes must be between 5 and 600.`);
    if (!Number.isFinite(service.price) || service.price < 0) throw new Error(`${row}.price must be a non-negative number.`);
    if (service.description !== undefined && (typeof service.description !== 'string' || service.description.length > 320)) throw new Error(`${row}.description must be public text of at most 320 characters.`);
    if (service.focus !== undefined && (typeof service.focus !== 'string' || service.focus.length > 80)) throw new Error(`${row}.focus must be public text of at most 80 characters.`);
    if (!Array.isArray(service.steps) || service.steps.length < 1 || service.steps.some((step) => typeof step !== 'string' || step.trim().length < 2 || step.length > 180)) {
      throw new Error(`${row}.steps must contain at least one public step.`);
    }
  }
  if (!Array.isArray(config.serviceFinder) || config.serviceFinder.length < 1) throw new Error('serviceFinder must contain at least one public option.');
  for (const [index, option] of config.serviceFinder.entries()) {
    if (!option || typeof option !== 'object' || Array.isArray(option)) throw new Error(`serviceFinder[${index}] must be an object.`);
    rejectUnknownFields(option, new Set(['id', 'label', 'description', 'serviceId']), `serviceFinder[${index}]`);
    if (typeof option.id !== 'string' || !slugPattern.test(option.id)) throw new Error(`serviceFinder[${index}].id must be a lowercase slug.`);
    requireString(option.label, `serviceFinder[${index}].label`, 100);
    requireString(option.description, `serviceFinder[${index}].description`, 180);
    if (!serviceIds.has(option.serviceId)) throw new Error(`serviceFinder[${index}] references an unknown serviceId.`);
  }
  const optionalText = {
    brandDescriptor: 80, tagline: 160, heroImageAlt: 180, heroTitle: 120,
    heroCopy: 320, locationLabel: 160, businessHours: 160,
  };
  for (const [field, maxLength] of Object.entries(optionalText)) {
    if (config[field] !== undefined && (typeof config[field] !== 'string' || config[field].trim().length > maxLength)) {
      throw new Error(`${field} must be a public string with at most ${maxLength} characters.`);
    }
  }
  if (config.currency !== undefined && config.currency !== 'IDR') throw new Error('Only IDR is supported by this demo site.');
  if (config.sampleTimeSlots !== undefined && (!Array.isArray(config.sampleTimeSlots) || config.sampleTimeSlots.some((time) => typeof time !== 'string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)))) {
    throw new Error('sampleTimeSlots must be an array of HH:MM example slots.');
  }
  if (config.sampleTherapists !== undefined && (!Array.isArray(config.sampleTherapists) || config.sampleTherapists.some((name) => typeof name !== 'string' || name.trim().length < 2 || name.length > 80))) {
    throw new Error('sampleTherapists must contain public example names.');
  }
  if (config.heroImage !== undefined) {
    if (typeof config.heroImage !== 'string') throw new Error('heroImage must be a public HTTPS URL or local relative path.');
    if (config.heroImage.startsWith('https://')) {
      let imageUrl;
      try {
        imageUrl = new URL(config.heroImage);
      } catch {
        throw new Error('heroImage must be a valid public HTTPS URL or local relative path.');
      }
      if (imageUrl.protocol !== 'https:' || imageUrl.username || imageUrl.password) throw new Error('heroImage must be public and cannot contain URL credentials.');
    } else if (config.heroImage.startsWith('./')) {
      localHeroImageParts(config.heroImage);
    } else {
      throw new Error('heroImage must use a local ./ path or a public HTTPS URL.');
    }
  }
  return config;
}

function resolveOutputPath(outputPath, config) {
  const destination = resolve(outputPath || resolve(defaultOutputRoot, config.tenantSlug));
  if (isInside(templateRoot, destination)) throw new Error('Output path cannot be inside the public site template.');
  if (destination === repositoryRoot || isInside(destination, templateRoot)) throw new Error('Output path cannot replace or contain the repository template.');
  return destination;
}

function manifestFor(config, manifest) {
  const brandColor = config.theme?.forest || manifest.theme_color || '#325b49';
  const paperColor = config.theme?.paper || manifest.background_color || '#f8f7f2';
  return {
    ...manifest,
    id: './',
    name: `${config.brandName} · Perawatan & Reservasi`,
    short_name: config.brandName.slice(0, 20),
    description: `Website demo ${config.brandName} untuk katalog layanan dan pratinjau reservasi.`,
    start_url: './',
    scope: './',
    theme_color: brandColor,
    background_color: paperColor,
  };
}

function iconFor(config) {
  const mark = (config.brandMark || config.brandName.slice(0, 2)).slice(0, 2)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const color = hexColor.test(config.theme?.forest || '') ? config.theme.forest : '#325b49';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${color}"/><text x="256" y="330" text-anchor="middle" fill="#f7f5ed" font-family="Georgia,serif" font-size="218" font-weight="700">${mark}</text><circle cx="414" cy="106" r="20" fill="#c58e81"/></svg>\n`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function setElementTextById(html, id, value) {
  const pattern = new RegExp(`(<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid="${id}")[^>]*>)[\\s\\S]*?(</\\2\\s*>)`, 'i');
  if (!pattern.test(html)) throw new Error(`Template element #${id} was not found.`);
  return html.replace(pattern, (_match, openingTag, _tagName, closingTag) => `${openingTag}${escapeHtml(value)}${closingTag}`);
}

function setElementTextByClass(html, className, value) {
  const pattern = new RegExp(`(<span\\b(?=[^>]*\\bclass="[^"]*\\b${className}\\b[^"]*")[^>]*>)[\\s\\S]*?(</span\\s*>)`, 'gi');
  let replacements = 0;
  const result = html.replace(pattern, (_match, openingTag, closingTag) => {
    replacements += 1;
    return `${openingTag}${escapeHtml(value)}${closingTag}`;
  });
  if (!replacements) throw new Error(`Template class .${className} was not found.`);
  return result;
}

function setTagAttribute(html, tagPattern, attribute, value) {
  const match = tagPattern.exec(html);
  if (!match) throw new Error(`Template tag for attribute ${attribute} was not found.`);
  const attributePattern = new RegExp(`(\\b${attribute}=")[^"]*(")`, 'i');
  if (!attributePattern.test(match[0])) throw new Error(`Template attribute ${attribute} was not found.`);
  const updatedTag = match[0].replace(attributePattern, (_attributeMatch, opening, closing) => `${opening}${escapeHtml(value)}${closing}`);
  return `${html.slice(0, match.index)}${updatedTag}${html.slice(match.index + match[0].length)}`;
}

function staticHtmlFor(config, html) {
  const brandName = config.brandName;
  const pageTitle = `${brandName} · Perawatan & Reservasi`;
  const pageDescription = `Jelajahi layanan, coba simulasi pilihan, dan lihat contoh alur reservasi ${brandName}.`;
  const heroImage = config.heroImage || './images/studio-hero.jpg';
  const heroImageAlt = config.heroImageAlt || `Ruang perawatan ${brandName}`;
  let output = html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, `<title>${escapeHtml(pageTitle)}</title>`);
  output = setElementTextById(output, 'brand-name', brandName);
  output = setElementTextById(output, 'footer-brand-name', brandName);
  output = setElementTextById(output, 'footer-brand-copy', brandName);
  output = setElementTextById(output, 'brand-descriptor', config.brandDescriptor || 'BEAUTY STUDIO');
  output = setElementTextById(output, 'hero-title', config.heroTitle || 'Waktunya merawat diri dengan caramu.');
  output = setElementTextById(output, 'hero-copy', config.heroCopy || 'Jelajahi layanan dan pilih waktu yang nyaman untukmu.');
  output = setElementTextById(output, 'location-label', config.locationLabel || 'Lokasi salon dapat diatur pemilik studio');
  output = setElementTextById(output, 'business-hours', config.businessHours || 'Jam operasional dapat disesuaikan');
  output = setElementTextById(output, 'footer-tagline', config.tagline || 'Ritual perawatan yang terasa personal.');
  output = setElementTextByClass(output, 'brand-mark', (config.brandMark || brandName.slice(0, 2)).slice(0, 2));
  output = setTagAttribute(output, /<a\b(?=[^>]*\bclass="brand")\b[^>]*>/i, 'aria-label', `${brandName}, beranda`);
  output = setTagAttribute(output, /<meta\b(?=[^>]*\bname="description")[^>]*>/i, 'content', pageDescription);
  output = setTagAttribute(output, /<meta\b(?=[^>]*\bproperty="og:title")[^>]*>/i, 'content', pageTitle);
  output = setTagAttribute(output, /<meta\b(?=[^>]*\bproperty="og:description")[^>]*>/i, 'content', pageDescription);
  output = setTagAttribute(output, /<meta\b(?=[^>]*\bproperty="og:image")[^>]*>/i, 'content', heroImage);
  output = setTagAttribute(output, /<meta\b(?=[^>]*\bname="theme-color")[^>]*>/i, 'content', config.theme?.paper || '#f7f5f0');
  output = setTagAttribute(output, /<link\b(?=[^>]*\brel="preload")(?=[^>]*\bas="image")[^>]*>/i, 'href', heroImage);
  output = setTagAttribute(output, /<img\b(?=[^>]*\bclass="hero-image")[^>]*>/i, 'src', heroImage);
  output = setTagAttribute(output, /<img\b(?=[^>]*\bclass="hero-image")[^>]*>/i, 'alt', heroImageAlt);
  return output;
}

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function copyLocalHeroImage(configPath, config, outputDirectory) {
  if (!config.heroImage || config.heroImage.startsWith('https://')) return;
  const assetParts = localHeroImageParts(config.heroImage);
  const configDirectory = await realpath(dirname(configPath));
  const sourcePath = resolve(configDirectory, ...assetParts);
  if (!isInside(configDirectory, sourcePath)) throw new Error('Local heroImage must stay inside the tenant config directory.');

  let assetPath;
  try {
    assetPath = await realpath(sourcePath);
  } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`Local heroImage asset was not found relative to the tenant config: ${config.heroImage}`);
    throw error;
  }
  if (!isInside(configDirectory, assetPath)) throw new Error('Local heroImage cannot resolve through a symlink outside the tenant config directory.');
  if (!(await stat(assetPath)).isFile()) throw new Error(`Local heroImage must point to a file: ${config.heroImage}`);

  const outputPath = resolve(outputDirectory, ...assetParts);
  if (!isInside(outputDirectory, outputPath)) throw new Error('Local heroImage output path must stay inside the site bundle.');
  await mkdir(dirname(outputPath), { recursive: true });
  await copyFile(assetPath, outputPath);
}

async function buildFingerprint(directory, workerTemplate, config) {
  const hash = createHash('sha256');
  const files = ['index.html', 'app.js', 'styles.css', 'site-config.json', 'manifest.webmanifest', 'site-icon.svg'];
  if (config.heroImage?.startsWith('./')) files.push(localHeroImageParts(config.heroImage).join('/'));
  for (const file of files) {
    const filePath = file.includes('/') ? resolve(directory, ...file.split('/')) : resolve(directory, file);
    hash.update(file).update('\\0').update(await readFile(filePath)).update('\\0');
  }
  hash.update(workerTemplate);
  return hash.digest('hex').slice(0, 12);
}

async function publishBuild(temporary, destination, force) {
  const destinationExists = await pathExists(destination);
  if (!destinationExists) {
    await rename(temporary, destination);
    return;
  }
  if (!force) throw new Error(`Output path already exists: ${destination} (pass --force to replace this generated bundle)`);

  const backup = resolve(dirname(destination), `.${basename(destination)}.backup-${randomUUID()}`);
  await rename(destination, backup);
  try {
    await rename(temporary, destination);
  } catch (error) {
    try {
      await rename(backup, destination);
    } catch (restoreError) {
      throw new Error(`${error.message} The prior bundle remains at ${backup}; automatic restore failed: ${restoreError.message}`, { cause: error });
    }
    throw error;
  }
  try {
    await rm(backup, { recursive: true, force: true });
  } catch (error) {
    console.warn(`New bundle is ready, but the previous bundle backup could not be removed: ${backup} (${error.message})`);
  }
}

export async function buildSalonSite({ configPath, outputPath, force = false } = {}) {
  if (!configPath) throw new Error('Pass --config with a public tenant JSON file.');
  if (typeof force !== 'boolean') throw new Error('force must be a boolean.');
  const configFile = resolve(configPath);
  const config = validateSalonConfig(JSON.parse(await readFile(configFile, 'utf8')));
  const destination = resolveOutputPath(outputPath, config);
  if (!force && await pathExists(destination)) throw new Error(`Output path already exists: ${destination} (pass --force to replace this generated bundle)`);

  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  const temporary = resolve(parent, `.${basename(destination)}.tmp-${randomUUID()}`);
  if (await pathExists(temporary)) throw new Error(`Temporary build path already exists: ${temporary}`);

  try {
    await cp(templateRoot, temporary, { recursive: true, errorOnExist: true, force: false });
    await copyLocalHeroImage(configFile, config, temporary);
    const htmlPath = resolve(temporary, 'index.html');
    const html = staticHtmlFor(config, await readFile(htmlPath, 'utf8'));
    await writeFile(htmlPath, html);
    await writeFile(resolve(temporary, 'site-config.json'), `${JSON.stringify(config, null, 2)}\n`);
    const manifestPath = resolve(temporary, 'manifest.webmanifest');
    const manifest = manifestFor(config, JSON.parse(await readFile(manifestPath, 'utf8')));
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(resolve(temporary, 'site-icon.svg'), iconFor(config));
    const workerPath = resolve(temporary, 'sw.js');
    const worker = await readFile(workerPath, 'utf8');
    const heroMarker = "const HERO_IMAGE = './images/studio-hero.jpg';";
    const cacheMarker = "const CACHE_NAME = 'rupaglow-salon-site-v1';";
    if (!worker.includes(heroMarker) || !worker.includes(cacheMarker)) throw new Error('Service worker template is missing tenant asset/cache markers.');
    const offlineHeroImage = config.heroImage === undefined
      ? './images/studio-hero.jpg'
      : config.heroImage.startsWith('./') ? config.heroImage : null;
    const workerWithHero = worker.replace(heroMarker, `const HERO_IMAGE = ${JSON.stringify(offlineHeroImage)};`);
    const fingerprint = await buildFingerprint(temporary, workerWithHero, config);
    const cacheName = `rupaglow-salon-${config.tenantSlug}-${fingerprint}`;
    const tenantWorker = workerWithHero
      .replace(cacheMarker, `const CACHE_NAME = ${JSON.stringify(cacheName)};`)
      .replaceAll('rupaglow-salon-site', `rupaglow-salon-${config.tenantSlug}`);
    await writeFile(workerPath, tenantWorker);
    await publishBuild(temporary, destination, force);
    return destination;
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--help' || value === '-h') return { help: true };
    if (value === '--force') {
      options.force = true;
      continue;
    }
    if (!['--config', '--out'].includes(value)) throw new Error(`Unknown option: ${value}`);
    const next = args[index + 1];
    if (!next || next.startsWith('--')) throw new Error(`${value} requires a path.`);
    options[value === '--config' ? 'configPath' : 'outputPath'] = next;
    index += 1;
  }
  if (options.configPath && !isAbsolute(options.configPath)) options.configPath = resolve(process.cwd(), options.configPath);
  if (options.outputPath && !isAbsolute(options.outputPath)) options.outputPath = resolve(process.cwd(), options.outputPath);
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/build-salon-site.mjs --config <public-tenant.json> [--out <directory>] [--force]');
    console.log('Run from the repository root; relative paths are resolved from the current directory.');
    console.log('Use --force to replace an existing generated bundle. Local hero images are copied beside the tenant config.');
    console.log('Builds an isolated demo-only public website bundle. Live booking is intentionally blocked.');
    return;
  }
  const destination = await buildSalonSite(options);
  console.log(`Built standalone salon demo site: ${destination}`);
  console.log('This bundle is a preview only; its reservation form does not create a live booking.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Salon website build failed.');
    process.exitCode = 1;
  });
}
