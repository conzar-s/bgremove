const get = (id) => document.getElementById(id);
const file = get('file');
const drop = get('drop');
const preview = get('preview');
const remove = get('remove');
const original = get('original');
const result = get('result');
const download = get('download-png');
const status = get('status');
const theme = get('theme');
const preferredTheme = matchMedia('(prefers-color-scheme: dark)');
const size = 320;
let image;
let output;
let filename;
let selection = 0;
let worker;

function setTheme(mode) {
  document.documentElement.dataset.bsTheme = mode;
  theme.querySelector('use').setAttribute('href', mode === 'dark' ? '#sun' : '#moon');
  theme.setAttribute('aria-label', `Switch to ${mode === 'dark' ? 'light' : 'dark'} mode`);
}

function syncTheme() {
  setTheme(localStorage.getItem('bgremove-theme') || (preferredTheme.matches ? 'dark' : 'light'));
}
syncTheme();
preferredTheme.addEventListener('change', syncTheme);
theme.addEventListener('click', () => {
  const mode = document.documentElement.dataset.bsTheme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('bgremove-theme', mode);
  setTheme(mode);
});

function showStatus(message, error = false) {
  status.textContent = message;
  status.hidden = !message;
  status.classList.toggle('text-danger', error);
}

function showPreview(showResult) {
  preview.alt = showResult ? 'Image with background removed' : 'Original image preview';
  preview.src = showResult ? output : image.src;
  original.classList.toggle('current', !showResult);
  result.classList.toggle('current', showResult);
  original.setAttribute('aria-pressed', String(!showResult));
  result.setAttribute('aria-pressed', String(showResult));
}

function clearResult() {
  if (output) URL.revokeObjectURL(output);
  output = undefined;
  result.disabled = true;
  download.removeAttribute('href');
  download.classList.add('disabled');
  download.setAttribute('aria-disabled', 'true');
  if (image) showPreview(false);
}

async function loadImage(selectedFile) {
  if (!selectedFile) return;
  const current = ++selection;
  remove.disabled = true;
  showStatus('Opening image…');
  const next = new Image();
  next.src = URL.createObjectURL(selectedFile);
  try {
    await next.decode();
    if (current !== selection) {
      URL.revokeObjectURL(next.src);
      return;
    }
    if (image) URL.revokeObjectURL(image.src);
    image = next;
    filename = selectedFile.name;
    get('file-name').textContent = filename;
    get('dimensions').textContent = `${image.naturalWidth} × ${image.naturalHeight} px`;
    get('empty').hidden = true;
    preview.hidden = false;
    original.disabled = false;
    clearResult();
    showStatus('');
  } catch {
    URL.revokeObjectURL(next.src);
    if (current === selection) showStatus('Could not open this file. Choose a supported image.', true);
  } finally {
    if (current === selection) remove.disabled = !image;
  }
}

drop.addEventListener('click', () => file.click());
file.addEventListener('change', () => {
  loadImage(file.files[0]);
  file.value = '';
});
drop.addEventListener('dragover', (event) => {
  event.preventDefault();
  drop.classList.add('dragging');
});
drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
drop.addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('dragging');
  if (!drop.disabled) loadImage(event.dataTransfer.files[0]);
});
original.addEventListener('click', () => showPreview(false));
result.addEventListener('click', () => showPreview(true));
for (const mode of document.querySelectorAll('[name="mode"]')) {
  mode.addEventListener('change', () => {
    clearResult();
    showStatus('');
    remove.disabled = !image;
  });
}

function canvas(width, height) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function removeWhite(context, width, height) {
  const pixels = context.getImageData(0, 0, width, height);
  const rgba = pixels.data;
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Uint32Array(total);
  let head = 0;
  let tail = 0;

  function visit(index) {
    if (visited[index]) return;
    visited[index] = 1;
    const i = index * 4;
    const low = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    const high = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (rgba[i + 3] && low < 205) return;
    if (rgba[i + 3] && high - low > 27) return;
    rgba[i + 3] *= Math.max(0, (248 - low) / 43);
    queue[tail++] = index;
  }

  for (let x = 0; x < width; x++) {
    visit(x);
    visit(total - width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < total - width) visit(index + width);
  }
  context.putImageData(pixels, 0, 0);
}

function getMask(source) {
  const sample = canvas(size, size);
  const context = sample.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.drawImage(source, 0, 0, size, size);
  const data = context.getImageData(0, 0, size, size).data;
  worker ??= new Worker('./segment.mjs', { type: 'module' });
  const activeWorker = worker;
  return new Promise((resolve, reject) => {
    function cleanup() {
      activeWorker.removeEventListener('message', receive);
      activeWorker.removeEventListener('error', fail);
    }
    function receive({ data: response }) {
      cleanup();
      if (response.error) reject(new Error(response.error));
      else resolve(response.mask);
    }
    function fail(event) {
      cleanup();
      reject(new Error(event.message));
    }
    activeWorker.addEventListener('message', receive);
    activeWorker.addEventListener('error', fail);
    activeWorker.postMessage(data, [data.buffer]);
  });
}

remove.addEventListener('click', async () => {
  if (!image) return;
  const current = selection;
  const source = image;
  const white = get('white').checked;
  remove.disabled = true;
  drop.disabled = true;
  for (const mode of document.querySelectorAll('[name="mode"]')) mode.disabled = true;
  showStatus('Removing background…');
  try {
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const target = canvas(source.naturalWidth, source.naturalHeight);
    const context = target.getContext('2d');
    context.drawImage(source, 0, 0);
    if (white) {
      removeWhite(context, target.width, target.height);
    } else {
      const mask = await getMask(source);
      const maskCanvas = canvas(size, size);
      maskCanvas.getContext('2d').putImageData(new ImageData(mask, size, size), 0, 0);
      context.globalCompositeOperation = 'destination-in';
      context.imageSmoothingQuality = 'high';
      context.drawImage(maskCanvas, 0, 0, target.width, target.height);
    }
    const blob = await new Promise((resolve) => target.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG export failed');
    if (current !== selection) return;
    clearResult();
    output = URL.createObjectURL(blob);
    result.disabled = false;
    download.href = output;
    download.download = `${filename.replace(/\.[^.]+$/, '') || 'image'}-transparent.png`;
    download.classList.remove('disabled');
    download.removeAttribute('aria-disabled');
    showPreview(true);
    showStatus('');
  } catch (error) {
    console.error(error);
    worker?.terminate();
    worker = undefined;
    if (current === selection) showStatus('Could not remove the background. Try again with a smaller image.', true);
  } finally {
    drop.disabled = false;
    for (const mode of document.querySelectorAll('[name="mode"]')) mode.disabled = false;
    if (current === selection) remove.disabled = false;
  }
});

