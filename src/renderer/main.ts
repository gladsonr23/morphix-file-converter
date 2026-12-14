import formatMap from './format-map.json';
import './style.css';

type CategoryName = keyof typeof formatMap.categories;
type Format = { extension: string; label: string };
type Category = { extensions: string[]; formats: Format[] };
type ConversionSource = {
  path: string;
  extension: string;
  category: CategoryName;
};
type OrbPointerGesture = {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  dragging: boolean;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const widget = document.querySelector<HTMLElement>('#widget')!;
const menu = document.querySelector<SVGSVGElement>('#format-menu')!;
const segmentsLayer = document.createElementNS(SVG_NS, 'g');
const brandRing = document.querySelector<SVGGElement>('#brand-ring')!;
const orb = document.querySelector<HTMLElement>('#orb')!;
const fileKindMark = document.querySelector<HTMLElement>('#file-kind-mark')!;
const fileExtension = document.querySelector<HTMLElement>('#file-extension')!;
const fileName = document.querySelector<HTMLElement>('#file-name')!;
const status = document.querySelector<HTMLElement>('#status')!;
const dropHalo = document.querySelector<HTMLElement>('#drop-halo')!;
const categories = formatMap.categories as Record<CategoryName, Category>;

menu.append(segmentsLayer);

let source: ConversionSource | null = null;
let expanded = false;
let closing = false;
let statusTimer: number | undefined;
let queuedFile: File | null = null;
let pointerGesture: OrbPointerGesture | null = null;
let lastOrbClickAt = 0;
let pendingOrbClickTimer: number | undefined;

const extensionAliases: Record<string, string> = { jpeg: 'jpg', tif: 'tiff' };
const categoryMarks: Record<CategoryName, string> = {
  document: 'DOC',
  image: 'IMG',
  audio: 'AUD',
  video: 'VID',
  spreadsheet: 'SHT',
};

function cssNumber(name: string, fallback: number) {
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  return Number.isFinite(value) ? value : fallback;
}

function cssMilliseconds(name: string, fallback: number) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return fallback;
  return value.endsWith('s') && !value.endsWith('ms') ? amount * 1000 : amount;
}

function canonicalExtension(extension: string) {
  const normalized = extension.toLowerCase().replace(/^\./, '');
  return extensionAliases[normalized] ?? normalized;
}

function getExtension(name: string) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function findCategory(extension: string): CategoryName | null {
  return (Object.entries(categories) as [CategoryName, Category][]).find(([, category]) =>
    category.extensions.includes(extension),
  )?.[0] ?? null;
}

function updateCenter(name: string, extension: string, category: CategoryName | null) {
  fileKindMark.textContent = category
    ? categoryMarks[category]
    : (extension.slice(0, 3).toUpperCase() || 'FILE');
  fileExtension.textContent = extension ? extension.toUpperCase() : 'FILE';
  fileName.textContent = name;
  orb.setAttribute('aria-label', name ? `Close menu for ${name}` : 'Close format menu');
}

function clearCenter() {
  fileKindMark.textContent = 'FILE';
  fileExtension.textContent = 'FILE';
  fileName.textContent = '';
  orb.setAttribute('aria-label', 'Morphix floating converter');
}

function handleOrbClick() {
  const now = Date.now();
  const doubleClickWindow = cssMilliseconds('--double-click-window', 300);

  if (pendingOrbClickTimer !== undefined && now - lastOrbClickAt <= doubleClickWindow) {
    window.clearTimeout(pendingOrbClickTimer);
    pendingOrbClickTimer = undefined;
    lastOrbClickAt = 0;
    console.log('[Morphix debug] dblclick detected');
    void window.morphix.openMainWindow();
    return;
  }

  lastOrbClickAt = now;
  pendingOrbClickTimer = window.setTimeout(() => {
    pendingOrbClickTimer = undefined;
    lastOrbClickAt = 0;
    if (expanded) void closeMenu();
  }, doubleClickWindow);
}

function finishOrbPointer(event: PointerEvent, cancelled = false) {
  const gesture = pointerGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  pointerGesture = null;

  if (orb.hasPointerCapture(event.pointerId)) orb.releasePointerCapture(event.pointerId);
  if (gesture.dragging) {
    orb.classList.remove('dragging');
    console.log('[Morphix debug] drag end', { cancelled });
    return;
  }
  if (!cancelled) handleOrbClick();
}

function showStatus(message: string) {
  window.clearTimeout(statusTimer);
  status.textContent = message;
  status.classList.add('visible');
  if (!expanded && !closing) void openMenu();
  statusTimer = window.setTimeout(() => {
    status.classList.remove('visible');
    if (!source && expanded) void closeMenu();
  }, 2400);
}

function polarPoint(radius: number, angleDegrees: number, center: number) {
  const radians = (angleDegrees * Math.PI) / 180;
  return {
    x: center + radius * Math.cos(radians),
    y: center + radius * Math.sin(radians),
  };
}

function pointString(point: { x: number; y: number }) {
  return `${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
}

function createSegmentPath(
  startAngle: number,
  endAngle: number,
  center: number,
  outer: number,
  inner: number,
  cornerRadius: number,
) {
  const corner = Math.min(cornerRadius, (outer - inner) / 4);
  const outerTrim = (corner / outer) * (180 / Math.PI);
  const innerTrim = (corner / inner) * (180 / Math.PI);
  const outerStart = polarPoint(outer, startAngle + outerTrim, center);
  const outerEnd = polarPoint(outer, endAngle - outerTrim, center);
  const outerEndRadial = polarPoint(outer - corner, endAngle, center);
  const innerEndRadial = polarPoint(inner + corner, endAngle, center);
  const innerEnd = polarPoint(inner, endAngle - innerTrim, center);
  const innerStart = polarPoint(inner, startAngle + innerTrim, center);
  const innerStartRadial = polarPoint(inner + corner, startAngle, center);
  const outerStartRadial = polarPoint(outer - corner, startAngle, center);
  const largeArc = endAngle - startAngle - 2 * outerTrim > 180 ? 1 : 0;

  return [
    `M ${pointString(outerStart)}`,
    `A ${outer} ${outer} 0 ${largeArc} 1 ${pointString(outerEnd)}`,
    `Q ${pointString(polarPoint(outer, endAngle, center))} ${pointString(outerEndRadial)}`,
    `L ${pointString(innerEndRadial)}`,
    `Q ${pointString(polarPoint(inner, endAngle, center))} ${pointString(innerEnd)}`,
    `A ${inner} ${inner} 0 ${largeArc} 0 ${pointString(innerStart)}`,
    `Q ${pointString(polarPoint(inner, startAngle, center))} ${pointString(innerStartRadial)}`,
    `L ${pointString(outerStartRadial)}`,
    `Q ${pointString(polarPoint(outer, startAngle, center))} ${pointString(outerStart)}`,
    'Z',
  ].join(' ');
}

function renderBrandRing() {
  const size = cssNumber('--brand-viewbox-size', 64);
  const center = size / 2;
  const outer = cssNumber('--brand-outer-radius', 29);
  const inner = cssNumber('--brand-inner-radius', 13);
  const middleRadius = (outer + inner) / 2;
  const gapHalfAngle = (cssNumber('--brand-segment-gap', 2.5) / (2 * middleRadius)) * (180 / Math.PI);
  const corner = cssNumber('--brand-corner-radius', 1);

  for (let index = 0; index < 4; index += 1) {
    const segmentStart = -90 + index * 90 + gapHalfAngle;
    const segmentEnd = -90 + (index + 1) * 90 - gapHalfAngle;
    const path = document.createElementNS(SVG_NS, 'path');
    path.classList.add('brand-segment');
    path.setAttribute('d', createSegmentPath(segmentStart, segmentEnd, center, outer, inner, corner));
    brandRing.append(path);
  }
}

function selectFormat(format: Format, segment: SVGGElement) {
  if (!source || closing) return;
  const selectedSource = source;
  segment.classList.add('pressed');
  void window.morphix
    .convert({ inputPath: selectedSource.path, targetFormat: format.extension })
    .then((entry) => {
      console.info(`[Morphix] ${entry.fileName}: ${entry.fromFormat} → ${entry.toFormat} (${entry.status})`);
    })
    .catch((error: unknown) => {
      console.error('[Morphix] Conversion could not start:', error);
    });
  window.setTimeout(() => void closeMenu(), cssMilliseconds('--active-duration', 90));
}

function renderMenu() {
  segmentsLayer.replaceChildren();
  if (!source) return;

  const formats = categories[source.category].formats.filter(
    (format) => canonicalExtension(format.extension) !== canonicalExtension(source!.extension),
  );

  if (formats.length === 0) {
    showStatus('No alternate formats');
    return;
  }

  const viewBoxSize = cssNumber('--ring-viewbox-size', 360);
  const center = viewBoxSize / 2;
  const outer = cssNumber('--ring-outer-radius', 164);
  const inner = cssNumber('--ring-inner-radius', 70);
  const middleRadius = (outer + inner) / 2;
  const step = 360 / formats.length;
  const gapHalfAngle = (cssNumber('--segment-gap', 2.5) / (2 * middleRadius)) * (180 / Math.PI);
  const stagger = cssMilliseconds('--segment-stagger', 15);
  menu.setAttribute('viewBox', `0 0 ${viewBoxSize} ${viewBoxSize}`);

  formats.forEach((format, index) => {
    const segmentStart = -90 + index * step + gapHalfAngle;
    const segmentEnd = -90 + (index + 1) * step - gapHalfAngle;
    const middleAngle = -90 + (index + 0.5) * step;
    const labelPoint = polarPoint(middleRadius, middleAngle, center);
    const group = document.createElementNS(SVG_NS, 'g');
    const shape = document.createElementNS(SVG_NS, 'path');
    const label = document.createElementNS(SVG_NS, 'text');

    group.classList.add('segment');
    group.setAttribute('role', 'button');
    group.setAttribute('tabindex', '0');
    group.setAttribute('aria-label', `Convert to ${format.label}`);
    group.style.transitionDelay = `${index * stagger}ms`;

    shape.classList.add('segment-shape');
    shape.setAttribute(
      'd',
      createSegmentPath(
        segmentStart,
        segmentEnd,
        center,
        cssNumber('--ring-outer-radius', 164),
        cssNumber('--ring-inner-radius', 70),
        cssNumber('--segment-corner-radius', 2.5),
      ),
    );

    label.classList.add('segment-label');
    label.setAttribute('x', labelPoint.x.toFixed(2));
    label.setAttribute('y', labelPoint.y.toFixed(2));
    label.textContent = format.label;

    group.append(shape, label);
    group.addEventListener('click', () => selectFormat(format, group));
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectFormat(format, group);
      }
    });
    segmentsLayer.append(group);
  });
}

async function openMenu() {
  if (expanded || closing) return;
  const openSize = cssNumber('--window-open-size', 360);
  await window.morphix.setWidgetExpanded(true, openSize);
  expanded = true;
  document.documentElement.classList.add('menu-open');
  widget.classList.remove('closing');
  widget.classList.add('expanded');
}

async function closeMenu() {
  if (!expanded || closing) return;
  closing = true;
  const segments = Array.from(segmentsLayer.children) as SVGGElement[];
  const stagger = cssMilliseconds('--segment-stagger', 15);
  const duration = cssMilliseconds('--open-duration', 180);
  segments.forEach((segment, index) => {
    segment.style.transitionDelay = `${(segments.length - index - 1) * stagger}ms`;
  });
  widget.classList.remove('expanded');
  widget.classList.add('closing');
  const closeDelay = duration + Math.max(0, segments.length - 1) * stagger;
  await new Promise((resolve) => window.setTimeout(resolve, closeDelay));
  await window.morphix.setWidgetExpanded(false, cssNumber('--window-closed-size', 72));
  expanded = false;
  closing = false;
  document.documentElement.classList.remove('menu-open');
  widget.classList.remove('closing');
  segmentsLayer.replaceChildren();
  clearCenter();
  const nextFile = queuedFile;
  queuedFile = null;
  if (nextFile) void acceptFile(nextFile);
}

async function acceptFile(file: File) {
  if (closing) {
    queuedFile = file;
    return;
  }
  const extension = getExtension(file.name);
  const category = findCategory(extension);
  window.clearTimeout(statusTimer);
  status.classList.remove('visible');
  updateCenter(file.name, extension, category);
  source = null;

  let path = '';
  try {
    path = window.morphix.getPathForFile(file);
  } catch (error) {
    console.error('[Morphix debug] file path resolution failed', error);
  }
  console.log('[Morphix debug] resolved file path', path);

  if (!path || !extension || !category) {
    segmentsLayer.replaceChildren();
    showStatus(!path ? 'Could not access dropped file' : extension ? `No format group for .${extension}` : 'That file has no extension');
    return;
  }

  source = { path, extension, category };
  renderMenu();
  await openMenu();
}

document.addEventListener('dragenter', (event) => {
  event.preventDefault();
  const hasFiles = event.dataTransfer?.types.includes('Files') === true;
  if (hasFiles) {
    console.log('[Morphix debug] dragenter', { hasFiles });
    dropHalo.classList.add('active');
    orb.classList.add('drag-over');
  }
}, true);

document.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (event.dataTransfer?.types.includes('Files')) {
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    dropHalo.classList.add('active');
    orb.classList.add('drag-over');
  }
}, true);

document.addEventListener('dragleave', (event) => {
  if (event.relatedTarget === null) {
    dropHalo.classList.remove('active');
    orb.classList.remove('drag-over');
  }
}, true);

document.addEventListener('drop', (event) => {
  event.preventDefault();
  dropHalo.classList.remove('active');
  orb.classList.remove('drag-over');
  const file = event.dataTransfer?.files.item(0);
  console.log('[Morphix debug] drop', {
    fileCount: event.dataTransfer?.files.length ?? 0,
    fileName: file?.name,
  });
  if (file) void acceptFile(file);
}, true);

orb.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || pointerGesture) return;
  console.log('[Morphix debug] mousedown', {
    pointerId: event.pointerId,
    screenX: event.screenX,
    screenY: event.screenY,
  });
  event.preventDefault();
  orb.focus({ preventScroll: true });
  pointerGesture = {
    pointerId: event.pointerId,
    startX: event.screenX,
    startY: event.screenY,
    lastX: event.screenX,
    lastY: event.screenY,
    dragging: false,
  };
  orb.setPointerCapture(event.pointerId);
});

orb.addEventListener('pointermove', (event) => {
  const gesture = pointerGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;

  const distance = Math.hypot(event.screenX - gesture.startX, event.screenY - gesture.startY);
  if (!gesture.dragging && distance < cssNumber('--drag-threshold', 5)) return;

  if (!gesture.dragging) {
    gesture.dragging = true;
    if (pendingOrbClickTimer !== undefined) window.clearTimeout(pendingOrbClickTimer);
    pendingOrbClickTimer = undefined;
    lastOrbClickAt = 0;
    orb.classList.add('dragging');
    console.log('[Morphix debug] drag start', { screenX: event.screenX, screenY: event.screenY });
  }

  const deltaX = event.screenX - gesture.lastX;
  const deltaY = event.screenY - gesture.lastY;
  gesture.lastX = event.screenX;
  gesture.lastY = event.screenY;
  if (deltaX !== 0 || deltaY !== 0) window.morphix.moveWidgetBy(deltaX, deltaY);
});

orb.addEventListener('pointerup', (event) => finishOrbPointer(event));
orb.addEventListener('pointercancel', (event) => finishOrbPointer(event, true));
orb.addEventListener('keydown', (event) => {
  if ((event.key === 'Enter' || event.key === ' ') && expanded) {
    event.preventDefault();
    void closeMenu();
  }
});

renderBrandRing();
void window.morphix.setWidgetExpanded(false, cssNumber('--window-closed-size', 72));
