(() => {
  'use strict';

  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d', { alpha: false });
  const frame = document.getElementById('canvasFrame');
  const sizeInput = document.getElementById('brushSize');
  const sizeValue = document.getElementById('sizeValue');
  const brushPreview = document.getElementById('brushPreview');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const penTool = document.getElementById('penTool');
  const eraserTool = document.getElementById('eraserTool');
  const customColor = document.getElementById('customColor');
  const toast = document.getElementById('toast');
  const clearModal = document.getElementById('clearModal');

  const MAX_HISTORY = 40;
  const BACKGROUND = '#ffffff';
  let tool = 'pen';
  let color = '#20242c';
  let brushSize = Number(sizeInput.value);
  let drawing = false;
  let lastPoint = null;
  let history = [];
  let historyIndex = -1;
  let toastTimer = null;
  let resizeTimer = null;
  let snapshotRenderId = 0;

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 1800);
  }

  function updateHistoryButtons() {
    undoBtn.disabled = historyIndex <= 0;
    redoBtn.disabled = historyIndex >= history.length - 1;
  }

  function setTool(nextTool) {
    tool = nextTool;
    const isPen = tool === 'pen';
    penTool.classList.toggle('active', isPen);
    eraserTool.classList.toggle('active', !isPen);
    penTool.setAttribute('aria-pressed', String(isPen));
    eraserTool.setAttribute('aria-pressed', String(!isPen));
    canvas.classList.toggle('eraser-cursor', !isPen);
    updateBrushPreview();
  }

  function setColor(nextColor) {
    color = nextColor;
    customColor.value = nextColor;
    document.querySelectorAll('.color-swatch').forEach((swatch) => {
      const selected = swatch.dataset.color.toLowerCase() === nextColor.toLowerCase();
      swatch.classList.toggle('selected', selected);
      swatch.setAttribute('aria-pressed', String(selected));
    });
    updateBrushPreview();
  }

  function updateBrushPreview() {
    const previewSize = Math.max(3, Math.min(18, brushSize));
    brushPreview.style.width = previewSize + 'px';
    brushPreview.style.height = previewSize + 'px';
    brushPreview.style.background = tool === 'eraser' ? '#b9bec5' : color;
    sizeValue.value = String(brushSize);
    sizeValue.textContent = String(brushSize);
  }

  function getCanvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function configureContext() {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  function paintBackground() {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function renderSnapshot(snapshot) {
    const renderId = ++snapshotRenderId;
    const image = new Image();
    image.onload = () => {
      if (renderId !== snapshotRenderId) return;
      paintBackground();
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      configureContext();
    };
    image.src = snapshot.data;
  }

  function makeSnapshot() {
    return { data: canvas.toDataURL('image/png') };
  }

  function saveHistory() {
    if (historyIndex < history.length - 1) {
      history = history.slice(0, historyIndex + 1);
    }
    history.push(makeSnapshot());
    if (history.length > MAX_HISTORY) history.shift();
    historyIndex = history.length - 1;
    updateHistoryButtons();
  }

  function undo() {
    if (historyIndex <= 0) return;
    historyIndex--;
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
  }

  function redo() {
    if (historyIndex >= history.length - 1) return;
    historyIndex++;
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
  }

  function resizeCanvas(preserve = true) {
    snapshotRenderId++;
    const rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const oldWidth = canvas.width;
    const oldHeight = canvas.height;
    const oldImage = preserve && oldWidth && oldHeight
      ? canvas.toDataURL('image/png')
      : null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    configureContext();
    paintBackground();

    if (oldImage) {
      const image = new Image();
      image.onload = () => {
        ctx.drawImage(image, 0, 0, oldWidth, oldHeight, 0, 0, canvas.width, canvas.height);
        configureContext();
      };
      image.src = oldImage;
    } else {
      history = [];
      historyIndex = -1;
      saveHistory();
    }
  }

  function startDrawing(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    snapshotRenderId++;
    canvas.setPointerCapture(event.pointerId);
    drawing = true;
    lastPoint = getCanvasPoint(event);

    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const strokeColor = tool === 'eraser' ? BACKGROUND : color;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(lastPoint.x, lastPoint.y, brushSize * scale / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw(event) {
    if (!drawing) return;
    event.preventDefault();
    const point = getCanvasPoint(event);
    const scale = canvas.width / canvas.getBoundingClientRect().width;

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = tool === 'eraser' ? BACKGROUND : color;
    ctx.lineWidth = brushSize * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPoint.x, lastPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.restore();
    lastPoint = point;
  }

  function stopDrawing(event) {
    if (!drawing) return;
    drawing = false;
    lastPoint = null;
    if (event && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    saveHistory();
  }

  function clearCanvas() {
    snapshotRenderId++;
    paintBackground();
    saveHistory();
    showToast('Canvas cleared');
  }

  function exportPNG() {
    const link = document.createElement('a');
    link.download = 'my-whiteboard.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('PNG exported');
  }

  penTool.addEventListener('click', () => setTool('pen'));
  eraserTool.addEventListener('click', () => setTool('eraser'));

  document.getElementById('colorGrid').addEventListener('click', (event) => {
    const swatch = event.target.closest('.color-swatch');
    if (swatch) setColor(swatch.dataset.color);
  });

  customColor.addEventListener('input', (event) => setColor(event.target.value));

  sizeInput.addEventListener('input', () => {
    brushSize = Number(sizeInput.value);
    updateBrushPreview();
  });

  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  document.getElementById('exportBtn').addEventListener('click', exportPNG);

  document.getElementById('clearBtn').addEventListener('click', () => {
    clearModal.hidden = false;
    document.getElementById('cancelClear').focus();
  });

  document.getElementById('cancelClear').addEventListener('click', () => {
    clearModal.hidden = true;
    document.getElementById('clearBtn').focus();
  });

  document.getElementById('confirmClear').addEventListener('click', () => {
    clearModal.hidden = true;
    clearCanvas();
    document.getElementById('clearBtn').focus();
  });

  clearModal.addEventListener('click', (event) => {
    if (event.target === clearModal) clearModal.hidden = true;
  });

  canvas.addEventListener('pointerdown', startDrawing);
  canvas.addEventListener('pointermove', draw);
  canvas.addEventListener('pointerup', stopDrawing);
  canvas.addEventListener('pointercancel', stopDrawing);
  canvas.addEventListener('lostpointercapture', (event) => {
    if (drawing) stopDrawing(event);
  });

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

    if (event.key === 'Escape' && !clearModal.hidden) {
      clearModal.hidden = true;
      document.getElementById('clearBtn').focus();
      return;
    }
    if (typing || event.altKey) return;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      event.shiftKey ? redo() : undo();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
    } else if (event.key.toLowerCase() === 'p') {
      setTool('pen');
    } else if (event.key.toLowerCase() === 'e') {
      setTool('eraser');
    }
  });

  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => resizeCanvas(true), 100);
    });
    observer.observe(frame);
  } else {
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => resizeCanvas(true), 150);
    });
  }

  updateBrushPreview();
  resizeCanvas(false);
  setTool('pen');
})();