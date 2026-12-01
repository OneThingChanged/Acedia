const MAX_CANVAS_SIDE = 4096;

function paintSegment(context, stroke, from, to) {
  context.beginPath();
  if (from.x === to.x && from.y === to.y) {
    context.fillStyle = stroke.color;
    context.arc(to.x, to.y, stroke.width / 2, 0, Math.PI * 2);
    context.fill();
  } else {
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.lineCap = 'round';
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  }
}

function encodePng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Empty PNG export')), 'image/png');
  });
}

async function encodeAnnotatedImage(image, ink, maxBytes) {
  const output = ink.ownerDocument.createElement('canvas');
  output.width = ink.width;
  output.height = ink.height;
  try {
    const context = output.getContext('2d');
    context.drawImage(image, 0, 0, output.width, output.height);
    context.drawImage(ink, 0, 0);
    const png = await encodePng(output);
    if (png.size <= maxBytes) return png;

    // Budget for four RGBA bytes per pixel plus PNG row filters and overhead.
    const scale = Math.min(0.9, Math.sqrt(maxBytes / (5 * output.width * output.height)));
    const smaller = ink.ownerDocument.createElement('canvas');
    smaller.width = Math.max(1, Math.floor(output.width * scale));
    smaller.height = Math.max(1, Math.floor(output.height * scale));
    try {
      smaller.getContext('2d').drawImage(output, 0, 0, smaller.width, smaller.height);
      return await encodePng(smaller);
    } finally {
      smaller.width = smaller.height = 1;
    }
  } finally {
    output.width = output.height = 1;
  }
}

export function createImageAnnotation({ image, canvas, toggle, tools, color, width, undo, attach, maxBytes, onAttach, onError }) {
  const strokes = [];
  let context = null;
  let drawing = false;
  let pointerId = null;
  let pendingExport = null;

  function renderControls() {
    toggle.setAttribute('aria-pressed', String(drawing));
    toggle.disabled = Boolean(pendingExport);
    tools.hidden = !drawing && strokes.length === 0;
    canvas.hidden = tools.hidden;
    canvas.classList.toggle('drawing', drawing);
    undo.disabled = attach.disabled = Boolean(pendingExport) || pointerId !== null || strokes.length === 0;
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height,
    };
  }

  function finishStroke() {
    const pointer = pointerId;
    pointerId = null;
    if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    renderControls();
  }

  toggle.addEventListener('click', () => {
    if (!image.naturalWidth || !image.naturalHeight || pendingExport) return;
    if (!context) {
      const scale = Math.min(1, MAX_CANVAS_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context = canvas.getContext('2d');
      if (!context) { onError(); return; }
    }
    drawing = !drawing;
    finishStroke();
  });

  canvas.addEventListener('pointerdown', event => {
    if (!drawing) return;
    event.stopPropagation();
    if (event.button !== 0 || pendingExport || pointerId !== null) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    pointerId = event.pointerId;
    const start = point(event);
    const stroke = { color: color.value, width: Number(width.value), points: [start] };
    strokes.push(stroke);
    paintSegment(context, stroke, start, start);
    renderControls();
  });

  function extendStroke(event) {
    if (pointerId !== event.pointerId) return;
    const stroke = strokes.at(-1);
    const from = stroke.points.at(-1);
    const to = point(event);
    if (from.x === to.x && from.y === to.y) return;
    stroke.points.push(to);
    paintSegment(context, stroke, from, to);
  }

  canvas.addEventListener('pointermove', extendStroke);
  canvas.addEventListener('pointerup', event => {
    if (pointerId !== event.pointerId) return;
    extendStroke(event);
    finishStroke();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => { if (pointerId === event.pointerId) finishStroke(); });
  }
  canvas.addEventListener('dblclick', event => { if (drawing) event.stopPropagation(); });

  undo.addEventListener('click', () => {
    if (undo.disabled) return;
    strokes.pop();
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) {
      let previous = stroke.points[0];
      for (const point of stroke.points) {
        paintSegment(context, stroke, previous, point);
        previous = point;
      }
    }
    renderControls();
  });

  attach.addEventListener('click', async () => {
    if (attach.disabled) return;
    const exportRequest = encodeAnnotatedImage(image, canvas, maxBytes);
    pendingExport = exportRequest;
    renderControls();
    try {
      const blob = await exportRequest;
      if (pendingExport === exportRequest) onAttach(blob);
    } catch {
      if (pendingExport === exportRequest) onError();
    } finally {
      if (pendingExport === exportRequest) {
        pendingExport = null;
        renderControls();
      }
    }
  });

  return { clear() {
    pendingExport = null;
    drawing = false;
    strokes.length = 0;
    context = null;
    canvas.width = canvas.height = 1;
    finishStroke();
  } };
}
