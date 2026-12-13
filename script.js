(() => {
  'use strict';

  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d', { alpha: false });
  const selectionOverlay = document.getElementById('selectionOverlay');
  const selectionCtx = selectionOverlay.getContext('2d');
  const selectTool = document.getElementById('selectTool');
  const frame = document.getElementById('canvasFrame');
  const sizeInput = document.getElementById('brushSize');
  const sizeValue = document.getElementById('sizeValue');
  const brushPreview = document.getElementById('brushPreview');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const penTool = document.getElementById('penTool');
  const eraserTool = document.getElementById('eraserTool');
  const magicPenToggle = document.getElementById('magicPenToggle');
  const numberToolToggle = document.getElementById('numberToolToggle');
  const bucketTool = document.getElementById('bucketTool');
  const letterToolToggle = document.getElementById('letterToolToggle');
  const shapeTool = document.getElementById('shapeTool');
  const shapePicker = document.getElementById('shapePicker');
  const customColor = document.getElementById('customColor');
  const toast = document.getElementById('toast');
  const clearModal = document.getElementById('clearModal');
  const saveModal = document.getElementById('saveModal');
  const saveForm = document.getElementById('saveForm');
  const projectNameInput = document.getElementById('projectName');
  const saveFolderSelect = document.getElementById('saveFolder');
  const libraryBack = document.getElementById('libraryBack');
  const libraryTitle = document.getElementById('libraryTitle');
  const libraryCount = document.getElementById('libraryCount');
  const libraryEmpty = document.getElementById('libraryEmpty');
  const projectList = document.getElementById('projectList');
  const viewControls = document.getElementById('projectViewControls');
  const projectSort = document.getElementById('projectSort');
  const bulkSelectionBar = document.getElementById('bulkSelectionBar');
  const bulkSelectionCount = document.getElementById('bulkSelectionCount');
  const bulkMoveModal = document.getElementById('bulkMoveModal');
  const bulkMoveForm = document.getElementById('bulkMoveForm');
  const bulkMoveFolder = document.getElementById('bulkMoveFolder');
  const selectedProjectIds = new Set();

  const DB_NAME = 'simple-whiteboard-local';
  const DB_VERSION = 2;
  const MAX_HISTORY = 40;
  const BACKGROUND = '#ffffff';

  let tool = 'pen';
  let color = '#20242c';
  let brushSize = Number(sizeInput.value);
  let drawing = false;
  let lastPoint = null;
  let lastCanvasPointer = null;
  let magicPenEnabled = false;
  let numberInputEnabled = false;
  let letterInputEnabled = false;
  let selectedShape = 'rectangle';
  let shapeStart = null;
  let shapeBase = null;
  let activeStroke = null;
  let documentElements = [];
  let publicDocumentData = null;
  let selectedElementId = null;
  let selectionDrag = null;
  let history = [];
  let historyIndex = -1;
  let toastTimer = null;
  let resizeTimer = null;
  let snapshotRenderId = 0;
  let dbPromise = null;
  let libraryRenderSequence = 0;
  let currentProjectId = null;
  let currentFileId = null;
  let currentProjectName = '';
  let currentFileName = 'Untitled';
  let dirty = false;
  let selectedFolderId = null;
  let projectView = 'grid';
  const ACTIVE_PAGE_STORAGE_KEY = 'simplewhiteboard-active-page-v2';
  const LIBRARY_FOLDER_STORAGE_KEY = 'simplewhiteboard-library-folder';
  const LIBRARY_SORT_STORAGE_KEY = 'simplewhiteboard-library-sort';
  const LIBRARY_VIEW_STORAGE_KEY = 'simplewhiteboard-library-view';

  function readSessionValue(key, fallback = '') {
    try { return sessionStorage.getItem(key) ?? fallback; }
    catch (error) { console.warn('[SimpleWhiteboard] Could not restore navigation state:', error); return fallback; }
  }

  function writeSessionValue(key, value) {
    try {
      if (value === null || value === undefined || value === '') sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, String(value));
    } catch (error) { console.warn('[SimpleWhiteboard] Could not save navigation state:', error); }
  }

  function restoreLibraryNavigationState() {
    selectedFolderId = readSessionValue(LIBRARY_FOLDER_STORAGE_KEY, '') || null;
    const savedSort = readSessionValue(LIBRARY_SORT_STORAGE_KEY, 'updated');
    projectSort.value = ['updated', 'name', 'created'].includes(savedSort) ? savedSort : 'updated';
    const savedView = readSessionValue(LIBRARY_VIEW_STORAGE_KEY, 'grid');
    projectView = savedView === 'list' ? 'list' : 'grid';
  }

  function persistLibraryNavigationState() {
    writeSessionValue(LIBRARY_FOLDER_STORAGE_KEY, selectedFolderId);
    writeSessionValue(LIBRARY_SORT_STORAGE_KEY, projectSort.value);
    writeSessionValue(LIBRARY_VIEW_STORAGE_KEY, projectView);
  }

  function saveActivePage(page) {
    try { sessionStorage.setItem(ACTIVE_PAGE_STORAGE_KEY, page); }
    catch (error) { console.warn('[SimpleWhiteboard] Could not remember the active page:', error); }
  }

  function getSavedActivePage() {
    try {
      const page = sessionStorage.getItem(ACTIVE_PAGE_STORAGE_KEY);
      return ['home', 'canvas', 'library', 'explore'].includes(page) ? page : 'home';
    } catch (error) {
      console.warn('[SimpleWhiteboard] Could not restore the active page:', error);
      return 'home';
    }
  }

  function confirmAction({ title = 'Are you sure?', message = 'Please confirm this action.', confirmLabel = 'Confirm', danger = true } = {}) {
    const modal = document.getElementById('confirmActionModal');
    const titleNode = document.getElementById('confirmActionTitle');
    const messageNode = document.getElementById('confirmActionMessage');
    const accept = document.getElementById('acceptConfirmAction');
    const cancel = document.getElementById('cancelConfirmAction');
    titleNode.textContent = title; messageNode.textContent = message; accept.textContent = confirmLabel;
    accept.classList.toggle('danger', danger); accept.classList.toggle('primary', !danger);
    modal.hidden = false;
    return new Promise(resolve => {
      let settled = false;
      const finish = value => { if (settled) return; settled = true; modal.hidden = true; accept.removeEventListener('click', onAccept); cancel.removeEventListener('click', onCancel); modal.removeEventListener('click', onBackdrop); document.removeEventListener('keydown', onKeydown); resolve(value); };
      const onAccept = () => finish(true), onCancel = () => finish(false);
      const onBackdrop = event => { if (event.target === modal) finish(false); };
      const onKeydown = event => { if (event.key === 'Escape' && !modal.hidden) finish(false); };
      accept.addEventListener('click', onAccept); cancel.addEventListener('click', onCancel); modal.addEventListener('click', onBackdrop); document.addEventListener('keydown', onKeydown); cancel.focus();
    });
  }
  window.simpleWhiteboardConfirm = confirmAction;
  function updateBulkSelectionUI() {
    const count = selectedProjectIds.size; bulkSelectionBar.hidden = count === 0;
    bulkSelectionCount.textContent = count + (count === 1 ? ' project selected' : ' projects selected');
  }

  function makeId() {
    return window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : 'wb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  function toggleTheme() {
    const dark = document.body.classList.toggle('dark-mode');
    try { localStorage.setItem('whiteboard-theme', dark ? 'dark' : 'light'); } catch (error) { console.warn('[SimpleWhiteboard] Theme preference could not be saved:', error); }
    const button = document.getElementById('themeToggle');
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.querySelector('.theme-icon').textContent = dark ? '☀' : '☾';
  }

  function applySavedTheme() {
    let dark = false;
    try { dark = localStorage.getItem('whiteboard-theme') === 'dark'; } catch (error) { console.warn('[SimpleWhiteboard] Theme preference could not be read:', error); }
    document.body.classList.toggle('dark-mode', dark);
    const button = document.getElementById('themeToggle');
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
    button.querySelector('.theme-icon').textContent = dark ? '☀' : '☾';
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 1900);
  }

  function setDirty(value = true) {
    dirty = value;
    const label = document.getElementById('currentFile');
    label.textContent = currentFileName + (dirty ? ' •' : '');
  }

  function setCurrentNames(projectName, fileName) {
    currentProjectName = projectName || '';
    currentFileName = fileName || 'Untitled';
    document.getElementById('currentFile').textContent = currentFileName + (dirty ? ' •' : '');
  }

  function openDatabase() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        dbPromise = null;
        reject(new Error('Local storage is not available in this browser.'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('projects')) {
          const projects = db.createObjectStore('projects', { keyPath: 'id' });
          projects.createIndex('name', 'name', { unique: true });
        }
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'id' });
          files.createIndex('projectId', 'projectId', { unique: false });
          files.createIndex('projectAndName', ['projectId', 'name'], { unique: true });
        }
        if (!db.objectStoreNames.contains('folders')) {
          const folders = db.createObjectStore('folders', { keyPath: 'id' });
          folders.createIndex('name', 'name', { unique: true });
          if (request.transaction && request.transaction.objectStoreNames.contains('projects')) {
            const folder = { id: 'folder-default', name: 'Unsorted', createdAt: Date.now(), updatedAt: Date.now() };
            folders.put(folder);
            const cursorRequest = request.transaction.objectStore('projects').openCursor();
            cursorRequest.onsuccess = () => {
              const cursor = cursorRequest.result;
              if (!cursor) return;
              const project = cursor.value;
              project.folderId = folder.id;
              cursor.update(project);
              cursor.continue();
            };
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { dbPromise = null; reject(request.error || new Error('Could not open local storage.')); };
      request.onblocked = () => { dbPromise = null; reject(new Error('Close other Whiteboard tabs and try again.')); };

    });
    return dbPromise;
  }

  async function dbRequest(storeName, mode, action) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      let request;
      try {
        request = action(store);
      } catch (error) {
        reject(error);
        return;
      }
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Local storage request failed.'));
      transaction.onabort = () => reject(transaction.error || new Error('Local storage transaction failed.'));
    });
  }

  async function getAllProjects() {
    return dbRequest('projects', 'readonly', store => store.getAll());
  }

  async function getProjectFiles(projectId) {
    return dbRequest('files', 'readonly', store => store.index('projectId').getAll(projectId));
  }

  async function getSavedFile(fileId) {
    return dbRequest('files', 'readonly', store => store.get(fileId));
  }

  function cloneDocumentElements(elements = documentElements) {
    return JSON.parse(JSON.stringify(elements));
  }

  function rasterCheckpointElement(dataUrl = canvas.toDataURL('image/png')) {
    return { id: makeId(), type: 'image', role: 'raster-checkpoint', x: 0, y: 0,
      width: canvas.width, height: canvas.height, mimeType: 'image/png', dataUrl, locked: true };
  }

  function updateHistoryButtons() {
    undoBtn.disabled = historyIndex <= 0;
    redoBtn.disabled = historyIndex >= history.length - 1;
  }

  function setMagicPen(enabled) {
    magicPenEnabled = enabled;
    if (enabled) {
      magicPenToggle.classList.remove('activate-motion');
      void magicPenToggle.offsetWidth;
      magicPenToggle.classList.add('activate-motion');
      magicPenToggle.addEventListener('animationend', () => magicPenToggle.classList.remove('activate-motion'), { once: true });
    }
    magicPenToggle.classList.toggle('active', enabled);
    magicPenToggle.setAttribute('aria-pressed', String(enabled));
    magicPenToggle.setAttribute('aria-label', enabled ? 'Magic Pen on' : 'Magic Pen off');
    magicPenToggle.title = enabled
      ? 'Magic Pen on: smooths handwriting when you release the pointer'
      : 'Magic Pen off: draw normally';
    showToast(enabled ? 'Magic Pen enabled' : 'Magic Pen disabled');
  }

  function setTool(nextTool) {
    tool = nextTool;
    const isSelect = tool === 'select';
    selectTool.classList.toggle('active', isSelect);
    selectTool.setAttribute('aria-pressed', String(isSelect));
    frame.classList.toggle('select-mode', isSelect);
    const isPen = tool === 'pen';
    const isEraser = tool === 'eraser';
    const isBucket = tool === 'bucket';
    const isShape = tool === 'shape';
    penTool.classList.toggle('active', isPen);
    eraserTool.classList.toggle('active', isEraser);
    bucketTool.classList.toggle('active', isBucket);
    shapeTool.classList.toggle('active', isShape);
    penTool.setAttribute('aria-pressed', String(isPen));
    eraserTool.setAttribute('aria-pressed', String(isEraser));
    bucketTool.setAttribute('aria-pressed', String(isBucket));
    shapeTool.setAttribute('aria-pressed', String(isShape));
    canvas.classList.toggle('eraser-cursor', isEraser);
    canvas.classList.toggle('bucket-cursor', isBucket);
    canvas.classList.toggle('shape-cursor', isShape);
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

  function renderImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        snapshotRenderId++;
        paintBackground();
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        configureContext();
        resolve();
      };
      image.onerror = () => reject(new Error('Could not load this drawing.'));
      image.src = dataUrl;
    });
  }

  async function renderDocument(documentData) {
    const renderId = ++snapshotRenderId;
    const scaleX = canvas.width / documentData.canvas.width;
    const scaleY = canvas.height / documentData.canvas.height;
    paintBackground();
    for (const element of documentData.elements) {
      if (renderId !== snapshotRenderId) return;
      if (element.type === 'image' || element.type === 'fill') {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new Error('A drawing image element could not be loaded.'));
          image.src = element.dataUrl;
        });
        if (renderId !== snapshotRenderId) return;
        ctx.drawImage(image, element.x * scaleX, element.y * scaleY, element.width * scaleX, element.height * scaleY);
      } else if (element.type === 'stroke') {
        const points = element.points;
        if (!points.length) continue;
        if (element.tool === 'magic-pen' && window.MagicPenEnhancer) {
          window.MagicPenEnhancer.draw({
            points: points.map(point => ({ x: point.x * scaleX, y: point.y * scaleY })),
            color: element.color,
            size: element.size * (scaleX + scaleY) / 2
          }, ctx, canvas, BACKGROUND);
          continue;
        }
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = element.tool === 'eraser' ? BACKGROUND : element.color;
        ctx.fillStyle = element.tool === 'eraser' ? BACKGROUND : element.color;
        ctx.lineWidth = element.size * (scaleX + scaleY) / 2;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
        ctx.moveTo(points[0].x * scaleX, points[0].y * scaleY);
        if (points.length === 1) { ctx.arc(points[0].x * scaleX, points[0].y * scaleY, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); }
        else { for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x * scaleX, points[i].y * scaleY); ctx.stroke(); }
        ctx.restore();
      } else if (element.type === 'shape') {
        const oldColor = color, oldSize = brushSize;
        color = element.color; brushSize = element.size * (scaleX + scaleY) / 2;
        drawShape(ctx, element.shape,
          { x: element.from.x * scaleX, y: element.from.y * scaleY },
          { x: element.to.x * scaleX, y: element.to.y * scaleY }, 1);
        color = oldColor; brushSize = oldSize;
      } else if (element.type === 'text') {
        ctx.save(); ctx.fillStyle = element.color;
        ctx.font = (element.weight || '500') + ' ' + (element.fontSize * (scaleX + scaleY) / 2) + 'px ' + element.fontFamily;
        ctx.textAlign = element.align || 'center'; ctx.textBaseline = element.baseline || 'middle';
        ctx.fillText(element.text, element.x * scaleX, element.y * scaleY); ctx.restore();
      }
    }
    configureContext();
    drawSelectionOutline();
  }

  function drawSelectionOutline() {
    selectionCtx.clearRect(0, 0, selectionOverlay.width, selectionOverlay.height);
    const el = documentElements.find(item => item.id === selectedElementId);
    if (!el || el.type === 'image' || el.type === 'fill') return;
    let xs = [], ys = [];
    if (el.type === 'stroke') { xs = el.points.map(p => p.x); ys = el.points.map(p => p.y); }
    else if (el.type === 'shape') { xs = [el.from.x, el.to.x]; ys = [el.from.y, el.to.y]; }
    else if (el.type === 'text') { xs = [el.x - el.fontSize * 2, el.x + el.fontSize * 2]; ys = [el.y - el.fontSize, el.y + el.fontSize]; }
    if (!xs.length) return;
    const pad = Math.max(8, (el.size || el.fontSize || 4) * 2);
    selectionCtx.save(); selectionCtx.setLineDash([6,4]); selectionCtx.strokeStyle = '#3979d6';
    selectionCtx.lineWidth = Math.max(1, canvas.width / Math.max(1, canvas.getBoundingClientRect().width));
    selectionCtx.strokeRect(Math.min(...xs)-pad, Math.min(...ys)-pad, Math.max(12,Math.max(...xs)-Math.min(...xs)+pad*2), Math.max(12,Math.max(...ys)-Math.min(...ys)+pad*2));
    selectionCtx.restore();
  }

  function hitTestElement(point) {
    for (let i=documentElements.length-1;i>=0;i--) {
      const el=documentElements[i]; if(el.type==='image'||el.type==='fill') continue;
      const tol=Math.max(10,(el.size||el.fontSize||4)*1.5);
      if(el.type==='text') { if(Math.abs(point.x-el.x)<=el.fontSize*2+tol&&Math.abs(point.y-el.y)<=el.fontSize+tol)return el; }
      else { const pts=el.type==='stroke'?el.points:[el.from,el.to];
        if(point.x>=Math.min(...pts.map(p=>p.x))-tol&&point.x<=Math.max(...pts.map(p=>p.x))+tol&&point.y>=Math.min(...pts.map(p=>p.y))-tol&&point.y<=Math.max(...pts.map(p=>p.y))+tol)return el; }
    } return null;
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
    if (historyIndex < history.length - 1) history = history.slice(0, historyIndex + 1);
    history.push({ ...makeSnapshot(), elements: cloneDocumentElements() });
    if (history.length > MAX_HISTORY) history.shift();
    historyIndex = history.length - 1;
    updateHistoryButtons();
    setDirty(true);
  }

  function undo() {
    if (historyIndex <= 0) return;
    historyIndex--;
    documentElements = cloneDocumentElements(history[historyIndex].elements || []);
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
    setDirty(true);
  }

  function redo() {
    if (historyIndex >= history.length - 1) return;
    historyIndex++;
    documentElements = cloneDocumentElements(history[historyIndex].elements || []);
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
    setDirty(true);
  }

  function scaleElements(elements, scaleX, scaleY) {
    const scaleSize = (scaleX + scaleY) / 2;
    return (elements || []).map(element => {
      const scaled = JSON.parse(JSON.stringify(element));
      if (scaled.type === 'stroke') {
        scaled.points = scaled.points.map(point => ({ x: point.x * scaleX, y: point.y * scaleY }));
        scaled.size *= scaleSize;
      } else if (scaled.type === 'shape') {
        scaled.from = { x: scaled.from.x * scaleX, y: scaled.from.y * scaleY };
        scaled.to = { x: scaled.to.x * scaleX, y: scaled.to.y * scaleY };
        scaled.size *= scaleSize;
      } else if (scaled.type === 'text') {
        scaled.x *= scaleX; scaled.y *= scaleY; scaled.fontSize *= scaleSize;
      } else if (scaled.type === 'image' || scaled.type === 'fill') {
        scaled.x *= scaleX; scaled.y *= scaleY;
        scaled.width *= scaleX; scaled.height *= scaleY;
      }
      return scaled;
    });
  }

  function resizeCanvas(preserve = true) {
    const resizeRenderId = ++snapshotRenderId;
    const rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const oldWidth = canvas.width;
    const oldHeight = canvas.height;
    const oldImage = preserve && oldWidth && oldHeight ? canvas.toDataURL('image/png') : null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    selectionOverlay.width = canvas.width;
    selectionOverlay.height = canvas.height;
    configureContext();
    paintBackground();

    if (publicDocumentData) {
      // Public artwork remains document-backed: redraw vector elements after every resize.
      renderDocument(publicDocumentData);
      return;
    }

    if (oldImage) {
      const image = new Image();
      image.onload = () => {
        if (resizeRenderId !== snapshotRenderId) return;
        ctx.drawImage(image, 0, 0, oldWidth, oldHeight, 0, 0, canvas.width, canvas.height);
        configureContext();
        if (oldWidth !== canvas.width || oldHeight !== canvas.height) {
          const scaleX = canvas.width / oldWidth, scaleY = canvas.height / oldHeight;
          documentElements = scaleElements(documentElements, scaleX, scaleY);
          history = history.map(entry => ({ ...entry, elements: scaleElements(entry.elements || [], scaleX, scaleY) }));
          drawSelectionOutline();
        }
      };
      image.src = oldImage;
    } else {
      history = [];
      historyIndex = -1;
      saveHistory();
      setDirty(false);
    }
  }

  function drawShape(context, shape, from, to, scaleOverride) {
    const scale = Number.isFinite(scaleOverride) ? scaleOverride : (canvas.width / Math.max(1, canvas.getBoundingClientRect().width));
    const left = Math.min(from.x, to.x), top = Math.min(from.y, to.y);
    const width = Math.abs(to.x - from.x), height = Math.abs(to.y - from.y);
    const right = left + width, bottom = top + height;
    const cx = (left + right) / 2, cy = (top + bottom) / 2;
    const radius = Math.min(width, height) / 2;
    const points = [];
    const polygon = (sides, rotation = -Math.PI / 2, innerRatio = 1) => {
      for (let i = 0; i < sides; i++) {
        const angle = rotation + i * Math.PI * 2 / sides;
        points.push({ x: cx + Math.cos(angle) * (width / 2) * innerRatio, y: cy + Math.sin(angle) * (height / 2) * innerRatio });
      }
    };
    context.save();
    context.globalCompositeOperation = 'source-over';
    context.strokeStyle = color;
    context.lineWidth = brushSize * scale;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();

    if (shape === 'line' || shape === 'arrow' || shape === 'doubleArrow') {
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const head = Math.max(10 * scale, brushSize * 3.2 * scale);
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      const arrowHead = (x, y, direction) => {
        context.moveTo(x, y);
        context.lineTo(x - Math.cos(direction - .48) * head, y - Math.sin(direction - .48) * head);
        context.moveTo(x, y);
        context.lineTo(x - Math.cos(direction + .48) * head, y - Math.sin(direction + .48) * head);
      };
      if (shape === 'arrow' || shape === 'doubleArrow') arrowHead(to.x, to.y, angle);
      if (shape === 'doubleArrow') arrowHead(from.x, from.y, angle + Math.PI);
    } else if (shape === 'rectangle' || shape === 'square') {
      const side = shape === 'square' ? Math.min(width, height) : null;
      const w = side || width, h = side || height;
      const x = side ? (to.x >= from.x ? from.x : from.x - side) : left;
      const y = side ? (to.y >= from.y ? from.y : from.y - side) : top;
      context.rect(x, y, w, h);
    } else if (shape === 'roundedRectangle') {
      context.roundRect(left, top, width, height, Math.min(16 * scale, width / 4, height / 4));
    } else if (shape === 'ellipse' || shape === 'circle') {
      context.ellipse(cx, cy, shape === 'circle' ? radius : width / 2, shape === 'circle' ? radius : height / 2, 0, 0, Math.PI * 2);
    } else if (shape === 'triangle') {
      points.push({x:cx,y:top},{x:right,y:bottom},{x:left,y:bottom});
    } else if (shape === 'rightTriangle') {
      points.push({x:left,y:top},{x:left,y:bottom},{x:right,y:bottom});
    } else if (shape === 'diamond') {
      points.push({x:cx,y:top},{x:right,y:cy},{x:cx,y:bottom},{x:left,y:cy});
    } else if (shape === 'pentagon') {
      polygon(5);
    } else if (shape === 'hexagon') {
      polygon(6, 0);
    } else if (shape === 'star') {
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const r = i % 2 === 0 ? 1 : .43;
        points.push({x:cx + Math.cos(angle) * width / 2 * r,y:cy + Math.sin(angle) * height / 2 * r});
      }
    } else if (shape === 'heart') {
      context.moveTo(cx, bottom);
      context.bezierCurveTo(left - width * .08, cy + height * .18, left + width * .02, top - height * .12, cx, top + height * .22);
      context.bezierCurveTo(right - width * .02, top - height * .12, right + width * .08, cy + height * .18, cx, bottom);
    } else if (shape === 'speechBubble') {
      const tail = Math.min(width, height) * .2;
      context.moveTo(left + width * .12, top);
      context.lineTo(right - width * .12, top);
      context.quadraticCurveTo(right, top, right, top + height * .12);
      context.lineTo(right, bottom - tail - height * .12);
      context.quadraticCurveTo(right, bottom - tail, right - width * .12, bottom - tail);
      context.lineTo(left + width * .38, bottom - tail);
      context.lineTo(left + width * .22, bottom);
      context.lineTo(left + width * .2, bottom - tail);
      context.lineTo(left + width * .12, bottom - tail);
      context.quadraticCurveTo(left, bottom - tail, left, bottom - tail - height * .12);
      context.lineTo(left, top + height * .12);
      context.quadraticCurveTo(left, top, left + width * .12, top);
    } else if (shape === 'cloud') {
      context.moveTo(left + width * .2, bottom - height * .12);
      context.bezierCurveTo(left - width * .03, bottom - height * .1, left, cy, left + width * .22, cy - height * .08);
      context.bezierCurveTo(left + width * .22, top - height * .04, cx - width * .08, top - height * .08, cx + width * .02, top + height * .12);
      context.bezierCurveTo(right - width * .08, top - height * .12, right + width * .08, cy + height * .02, right - width * .08, cy + height * .12);
      context.bezierCurveTo(right + width * .08, bottom + height * .04, cx + width * .18, bottom + height * .04, cx, bottom - height * .08);
      context.closePath();
    }
    if (points.length) {
      context.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) context.lineTo(points[i].x, points[i].y);
      context.closePath();
    }
    context.stroke();
    context.restore();
  }

  function showShapePicker() {
    const rect = shapeTool.getBoundingClientRect();
    shapePicker.hidden = false;
    shapePicker.style.left = Math.max(8, Math.min(window.innerWidth - 300, rect.left)) + 'px';
    shapePicker.style.top = Math.max(8, Math.min(window.innerHeight - 360, rect.bottom + 7)) + 'px';
    shapeTool.setAttribute('aria-expanded', 'true');
  }

  function hideShapePicker() {
    shapePicker.hidden = true;
    shapeTool.setAttribute('aria-expanded', 'false');
  }

  function fillBucket(point) {
    const width = canvas.width;
    const height = canvas.height;
    const totalPixels = width * height;
    if (!width || !height || totalPixels > 16000000) {
      showToast('Canvas is too large to fill safely');
      return;
    }

    const startX = Math.max(0, Math.min(width - 1, Math.floor(point.x)));
    const startY = Math.max(0, Math.min(height - 1, Math.floor(point.y)));
    let imageData;
    try {
      imageData = ctx.getImageData(0, 0, width, height);
    } catch {
      showToast('Bucket fill is unavailable for this canvas');
      return;
    }

    const pixels = imageData.data;
    const original = new Uint8ClampedArray(pixels);
    const seedPixel = startY * width + startX;
    const seedIndex = seedPixel * 4;
    const target = [original[seedIndex], original[seedIndex + 1], original[seedIndex + 2]];
    const hex = color.replace('#', '');
    const replacement = [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16)
    ];

    if (target.every((channel, i) => Math.abs(channel - replacement[i]) <= 1)) return;

    const tolerance = 26;
    const matches = index =>
      Math.abs(original[index] - target[0]) <= tolerance &&
      Math.abs(original[index + 1] - target[1]) <= tolerance &&
      Math.abs(original[index + 2] - target[2]) <= tolerance;

    // Mark pixels when queued, not when popped, so adjacent spans cannot
    // enqueue the same pixel repeatedly and overflow the work stack.
    const visited = new Uint8Array(totalPixels);
    const stack = new Int32Array(totalPixels);
    let stackSize = 0;
    let changed = false;
    stack[stackSize++] = seedPixel;
    visited[seedPixel] = 1;

    while (stackSize > 0) {
      const pixel = stack[--stackSize];
      const x = pixel % width;
      const index = pixel * 4;
      if (!matches(index)) continue;

      pixels[index] = replacement[0];
      pixels[index + 1] = replacement[1];
      pixels[index + 2] = replacement[2];
      pixels[index + 3] = 255;
      changed = true;

      const enqueue = nextPixel => {
        if (nextPixel < 0 || nextPixel >= totalPixels || visited[nextPixel]) return;
        visited[nextPixel] = 1;
        if (matches(nextPixel * 4)) stack[stackSize++] = nextPixel;
      };

      if (x > 0) enqueue(pixel - 1);
      if (x < width - 1) enqueue(pixel + 1);
      if (pixel >= width) enqueue(pixel - width);
      if (pixel < totalPixels - width) enqueue(pixel + width);
    }

    if (changed) {
      ctx.putImageData(imageData, 0, 0);
      documentElements = [rasterCheckpointElement(canvas.toDataURL('image/png'))];
      saveHistory();
      showToast('Area filled');
    }
  }

  function startDrawing(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    publicDocumentData = null;
    if (tool === 'select') {
      const point=getCanvasPoint(event), el=hitTestElement(point);
      selectedElementId=el?el.id:null;
      selectionDrag=el?{id:el.id,start:point}:null;
      canvas.setPointerCapture(event.pointerId); drawSelectionOutline(); return;
    }
    selectedElementId=null; drawSelectionOutline();
    if (tool === 'bucket') { fillBucket(getCanvasPoint(event)); return; }
    snapshotRenderId++;
    canvas.setPointerCapture(event.pointerId);
    drawing = true;
    lastPoint = getCanvasPoint(event);
    if (tool === 'shape') {
      shapeStart = lastPoint;
      shapeBase = document.createElement('canvas');
      shapeBase.width = canvas.width;
      shapeBase.height = canvas.height;
      shapeBase.getContext('2d').drawImage(canvas, 0, 0);
      drawShape(ctx, selectedShape, shapeStart, shapeStart);
      return;
    }
    activeStroke = {
      points: [lastPoint],
      before: magicPenEnabled && tool === 'pen' ? canvas.toDataURL('image/png') : null,
      color,
      size: brushSize,
      tool: tool === 'eraser' ? 'eraser' : (magicPenEnabled ? 'magic-pen' : 'pen')
    };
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
    if (!drawing && !(tool === 'select' && selectionDrag)) return;
    event.preventDefault();
    const point = getCanvasPoint(event);
    if (tool === 'select' && selectionDrag) {
      const el=documentElements.find(item=>item.id===selectionDrag.id); if(!el)return;
      const dx=point.x-selectionDrag.start.x,dy=point.y-selectionDrag.start.y;
      if(el.type==='stroke')el.points=el.points.map(p=>({x:p.x+dx,y:p.y+dy}));
      else if(el.type==='shape'){el.from.x+=dx;el.from.y+=dy;el.to.x+=dx;el.to.y+=dy;}
      else if(el.type==='text'){el.x+=dx;el.y+=dy;}
      selectionDrag.start=point;
      renderDocument({canvas:{width:canvas.width,height:canvas.height},elements:documentElements}); return;
    }
    if (tool === 'shape' && shapeBase && shapeStart) {
      ctx.drawImage(shapeBase, 0, 0);
      drawShape(ctx, selectedShape, shapeStart, point);
      lastPoint = point;
      return;
    }
    if (activeStroke) {
      const previous = activeStroke.points[activeStroke.points.length - 1];
      if (Math.hypot(point.x - previous.x, point.y - previous.y) >= 1.2) activeStroke.points.push(point);
    }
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

  function drawSmoothedStroke(stroke) {
    if (window.MagicPenEnhancer) {
      window.MagicPenEnhancer.draw(stroke, ctx, canvas, BACKGROUND);
      return;
    }
    // Safe fallback if the enhancement module is unavailable.
    const points = stroke.points;
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
    ctx.restore();
  }

  async function stopDrawing(event) {
    if (tool === 'select' && selectionDrag) {
      selectionDrag=null;
      if(event&&canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);
      saveHistory(); return;
    }
    if (!drawing) return;
    drawing = false;
    lastPoint = null;
    if (event && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (tool === 'shape' && shapeBase && shapeStart) {
      if (event) {
        const endPoint = getCanvasPoint(event);
        ctx.drawImage(shapeBase, 0, 0);
        drawShape(ctx, selectedShape, shapeStart, endPoint);
      }
      const endPoint = event ? getCanvasPoint(event) : shapeStart;
      documentElements.push({ id: makeId(), type: 'shape', shape: selectedShape,
        from: { x: shapeStart.x, y: shapeStart.y }, to: { x: endPoint.x, y: endPoint.y }, color, size: brushSize });
      shapeBase = null;
      shapeStart = null;
      saveHistory();
      return;
    }
    const stroke = activeStroke;
    activeStroke = null;
    if (stroke && stroke.before && stroke.points.length) {
      try {
        await renderImage(stroke.before);
        drawSmoothedStroke(stroke);
      } catch {
        // Keep the live stroke if the snapshot cannot be restored.
      }
    }
    if (stroke && stroke.points.length) {
      documentElements.push({ id: makeId(), type: 'stroke', points: stroke.points.map(point => ({ x: point.x, y: point.y })),
        color: stroke.color, size: stroke.size, tool: stroke.tool });
    }
    saveHistory();
  }

  function clearCanvas() {
    publicDocumentData = null;
    snapshotRenderId++;
    paintBackground();
    documentElements = [];
    saveHistory();
    showToast('Canvas cleared');
  }

  function insertRelationSymbol() {
    publicDocumentData = null;
    const symbol = '<=>';
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const fontSize = brushSize * 8 * scale;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color;
    ctx.font = '500 ' + fontSize + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const point = lastCanvasPointer || { x: canvas.width / 2, y: canvas.height / 2 };
    ctx.fillText(symbol, point.x, point.y);
    ctx.restore();
    documentElements.push({ id: makeId(), type: 'text', text: symbol, x: point.x, y: point.y,
      color, fontSize, fontFamily: 'Arial, sans-serif', weight: '500', align: 'center', baseline: 'middle' });
    saveHistory();
    showToast('Inserted <=>');
  }
  function insertCanvasText(value) {
    publicDocumentData = null;
    const scale = canvas.width / canvas.getBoundingClientRect().width;
    const fontSize = brushSize * 8 * scale;
    const point = lastCanvasPointer || { x: canvas.width / 2, y: canvas.height / 2 };
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = color;
    ctx.font = '500 ' + fontSize + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(value), point.x, point.y);
    ctx.restore();
    documentElements.push({ id: makeId(), type: 'text', text: String(value), x: point.x, y: point.y,
      color, fontSize, fontFamily: 'Arial, sans-serif', weight: '500', align: 'center', baseline: 'middle' });
    saveHistory();
    showToast('Inserted ' + value);
  }
  function insertNumber(value) { insertCanvasText(value); }
  function insertLetter(value) { insertCanvasText(value); }

  function exportPNG() {
    const link = document.createElement('a');
    link.download = (currentFileName || 'whiteboard').replace(/[^a-z0-9-_ ]/gi, '').trim() + '.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('PNG exported to your computer');
  }

  function showPage(page, options = {}) {
    if (['home', 'canvas', 'library', 'explore'].includes(page)) saveActivePage(page);
    const isHome = page === 'home';
    const isCanvas = page === 'canvas';
    const isLibrary = page === 'library';
    const isExplore = page === 'explore';
    document.getElementById('homeView').hidden = !isHome;
    document.getElementById('editorView').hidden = !isCanvas;
    document.getElementById('drawingToolbar').hidden = !isCanvas;
    document.getElementById('editorActions').hidden = !isCanvas;
    document.getElementById('libraryView').hidden = !isLibrary;
    document.getElementById('exploreView').hidden = !isExplore;
    document.getElementById('profileView').hidden = true;
    document.getElementById('homeTab').classList.toggle('active', isHome);
    document.getElementById('canvasTab').classList.toggle('active', isCanvas);
    document.getElementById('libraryTab').classList.toggle('active', isLibrary);
    document.getElementById('exploreTab').classList.toggle('active', isExplore);
    document.getElementById('homeTab').setAttribute('aria-selected', String(isHome));
    document.getElementById('canvasTab').setAttribute('aria-selected', String(isCanvas));
    document.getElementById('libraryTab').setAttribute('aria-selected', String(isLibrary));
    document.getElementById('exploreTab').setAttribute('aria-selected', String(isExplore));
    if (isCanvas) {
      if (options.resize !== false) requestAnimationFrame(() => resizeCanvas(true));
    } else {
      publicDocumentData = null;
    }
    if (isLibrary) {
      renderLibrary();
    } else if (isExplore) {
      window.dispatchEvent(new CustomEvent('simplewhiteboard:explore-request'));
    }
  }

  function formatDate(timestamp) {
    return new Date(timestamp).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function makeButton(label, className, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', handler);
    return button;
  }

  async function getAllFolders() {
    return dbRequest('folders', 'readonly', store => store.getAll());
  }

  async function getFolderProjects(folderId) {
    const all = await getAllProjects();
    return all.filter(project => project.folderId === folderId);
  }

  function setLibraryEmpty(message) {
    libraryEmpty.textContent = message;
    libraryEmpty.hidden = false;
  }

  function makePreview(dataUrl, className) {
    const img = document.createElement('img');
    img.className = className;
    img.alt = 'Drawing preview';
    img.src = dataUrl || '';
    return img;
  }

  function folderCard(folder, projects) {
    const card = document.createElement('div');
    card.className = 'folder-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    const icon = document.createElement('span');
    icon.className = 'folder-symbol';
    icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 9h18"/></svg>';
    const meta = document.createElement('span');
    meta.className = 'folder-meta';
    const name = document.createElement('span');
    name.className = 'folder-name';
    name.textContent = folder.name;
    const detail = document.createElement('span');
    detail.className = 'folder-detail';
    const count = projects.length;
    detail.textContent = count + (count === 1 ? ' project' : ' projects') + ' · Updated ' + formatDate(folder.updatedAt);
    meta.append(name, detail);
    const actions = document.createElement('span');
    actions.className = 'folder-actions';
    const rename = makeButton('Rename', 'small-button', event => {});
    rename.addEventListener('click', event => {
      event.stopPropagation();
      renameFolder(folder);
    });
    const remove = makeButton('Delete', 'small-button danger', event => {});
    remove.addEventListener('click', event => {
      event.stopPropagation();
      deleteFolder(folder, count);
    });
    actions.append(rename, remove);
    card.append(icon, meta, actions);
    const openFolder = () => {
      selectedProjectIds.clear(); updateBulkSelectionUI();
      selectedFolderId = folder.id;
      persistLibraryNavigationState();
      renderLibrary();
    };
    card.addEventListener('click', event => { if (!event.target.closest('button')) openFolder(); });
    card.addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest('button')) {
        event.preventDefault();
        openFolder();
      }
    });
    return card;
  }

  async function renderLibrary() {
    const renderSequence = ++libraryRenderSequence;
    const isCurrentRender = () => renderSequence === libraryRenderSequence && !document.getElementById('libraryView').hidden;
    projectList.replaceChildren();
    libraryEmpty.hidden = true;
    libraryBack.hidden = !selectedFolderId;
    libraryBack.textContent = '← Folders';
    viewControls.hidden = !selectedFolderId;
    try {
      const folders = await getAllFolders();
      if (!isCurrentRender()) return;
      folders.sort((a,b) => a.name.localeCompare(b.name));
      if (!selectedFolderId) {
        libraryTitle.textContent = 'Folders';
        let total = 0;
        for (const folder of folders) {
          const projects = await getFolderProjects(folder.id);
          if (!isCurrentRender()) return;
          total += projects.length;
          projectList.append(folderCard(folder, projects));
        }
        projectList.className = 'project-list folder-grid';
        libraryCount.textContent = folders.length + (folders.length === 1 ? ' folder' : ' folders') + ' · ' + total + (total === 1 ? ' project' : ' projects');
        if (!folders.length) setLibraryEmpty('No folders yet. Create a project and add its folder when saving.');
        return;
      }

      const folder = folders.find(item => item.id === selectedFolderId);
      if (!folder) {
        selectedProjectIds.clear(); updateBulkSelectionUI();
        selectedFolderId = null;
        persistLibraryNavigationState();
        renderLibrary();
        return;
      }
      const projects = await getFolderProjects(folder.id);
      if (!isCurrentRender()) return;
      libraryTitle.textContent = folder.name;
      libraryCount.textContent = projects.length + (projects.length === 1 ? ' project' : ' projects');
      const sortMode = projectSort.value;
      projects.sort((a,b) => sortMode === 'name' ? a.name.localeCompare(b.name) : sortMode === 'created' ? a.createdAt - b.createdAt : b.updatedAt - a.updatedAt);
      projectList.className = 'project-list project-grid' + (projectView === 'list' ? ' list-mode' : '');
      document.getElementById('gridViewBtn').classList.toggle('active', projectView === 'grid');
      document.getElementById('listViewBtn').classList.toggle('active', projectView === 'list');
      for (const project of projects) {
        const files = await getProjectFiles(project.id);
        if (!isCurrentRender()) return;
        files.sort((a,b) => b.updatedAt - a.updatedAt);
        const latest = files[0];
        const tile = document.createElement('article');
        tile.className = 'project-card-tile';
        const selectLabel = document.createElement('label'); selectLabel.className = 'project-select-control'; selectLabel.title = 'Select project';
        const selectCheckbox = document.createElement('input'); selectCheckbox.type = 'checkbox'; selectCheckbox.checked = selectedProjectIds.has(project.id); selectCheckbox.setAttribute('aria-label', 'Select ' + project.name);
        selectCheckbox.addEventListener('click', event => event.stopPropagation());
        selectCheckbox.addEventListener('change', () => { if (selectCheckbox.checked) selectedProjectIds.add(project.id); else selectedProjectIds.delete(project.id); updateBulkSelectionUI(); });
        selectLabel.append(selectCheckbox);
        tile.append(selectLabel, makePreview(latest ? latest.dataUrl : '', 'project-preview'));
        const info = document.createElement('span');
        info.className = 'project-tile-info';
        const name = document.createElement('span');
        name.className = 'project-tile-name';
        name.textContent = project.name;
        const meta = document.createElement('span');
        meta.className = 'project-tile-meta';
        meta.textContent = files.length + (files.length === 1 ? ' drawing' : ' drawings') + ' · ' + (latest ? 'Saved ' + formatDate(latest.updatedAt) : 'Empty project') +
          (project.sourceType === 'published-artwork' ? ' · Saved from ' + (project.sourceUsername ? '@' + project.sourceUsername : 'Explore') : '');
        info.append(name,meta);
        tile.append(info);
        const tileActions = document.createElement('div');
        tileActions.className = 'project-tile-actions';
        tileActions.append(
          makeButton('Open', 'open-file', () => {
            if (latest) openFile(latest.id);
            else showToast('This project has no saved drawing yet.');
          }),
          makeButton('Move', 'small-button', () => moveProject(project)),
          makeButton('Rename', 'small-button', () => renameProject(project)),
          makeButton('Delete', 'small-button danger', () => deleteProject(project))
        );
        tile.append(tileActions);
        projectList.append(tile);
      }
      if (!projects.length) setLibraryEmpty('This folder is empty. Create a project to get started.');
    } catch (error) {
      if (!isCurrentRender()) return;
      libraryCount.textContent = 'Storage unavailable';
      setLibraryEmpty(error.message || 'Could not load the Library.');
    }
  }

  async function createFolder(name) {
    const clean = name.trim();
    if (!clean) return null;
    const now = Date.now();
    const folder = { id: makeId(), name: clean, createdAt: now, updatedAt: now };
    await dbRequest('folders','readwrite',store => store.add(folder));
    return folder;
  }

  async function renameFolder(folder) {
    const next = window.prompt('Folder name', folder.name);
    if (next === null || !next.trim() || next.trim() === folder.name) return;
    try {
      const db = await openDatabase();
      await new Promise((resolve,reject) => {
        const tx = db.transaction('folders','readwrite');
        const store = tx.objectStore('folders');
        const req = store.get(folder.id);
        req.onsuccess = () => { const item = req.result; item.name = next.trim(); item.updatedAt = Date.now(); store.put(item); };
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
      renderLibrary();
    } catch { showToast('A folder with that name already exists.'); }
  }

  async function deleteFolder(folder, projectCount) {
    if (projectCount) { showToast('Move or delete its projects before deleting this folder.'); return; }
    if (!window.confirm('Delete folder "' + folder.name + '"?')) return;
    await dbRequest('folders','readwrite',store => store.delete(folder.id));
    if (selectedFolderId === folder.id) selectedFolderId = null;
    persistLibraryNavigationState();
    renderLibrary();
  }

  function createWhiteboardDocument(width, height) {
    if (!window.SimpleWhiteboardDocument) throw new Error('The document format module did not load. Refresh the page and try again.');
    return window.SimpleWhiteboardDocument.createDocument(width, height, documentElements);
  }

  async function saveCurrentFile(projectName, folderId) {
    const cleanProject = projectName.trim();
    const cleanFile = cleanProject;
    if (!cleanProject || !folderId || folderId === '__create_folder__') throw new Error('Enter a project name and choose a folder.');

    const db = await openDatabase();
    const now = Date.now();
    const dataUrl = canvas.toDataURL('image/png');
    const documentData = createWhiteboardDocument(canvas.width, canvas.height);

    return new Promise((resolve, reject) => {
      const transaction = db.transaction(['projects', 'files'], 'readwrite');
      const projects = transaction.objectStore('projects');
      const files = transaction.objectStore('files');
      let savedProjectId = null;
      let savedFileId = null;

      const projectRequest = projects.index('name').get(cleanProject);
      projectRequest.onsuccess = () => {
        let project = projectRequest.result;
        if (!project) {
          project = { id: makeId(), name: cleanProject, folderId, createdAt: now, updatedAt: now };
          projects.add(project);
        } else {
          project.updatedAt = now;
          project.folderId = folderId;
          projects.put(project);
        }
        savedProjectId = project.id;

        const fileRequest = files.index('projectId').getAll(savedProjectId);
        fileRequest.onsuccess = () => {
          const existing = fileRequest.result.sort((a,b) => b.updatedAt - a.updatedAt);
          let file = existing.shift();
          if (!file) file = { id: makeId(), projectId: savedProjectId, name: cleanFile, createdAt: now };
          file.name = cleanFile;
          file.dataUrl = dataUrl; // Backward-compatible preview for older app builds.
          file.document = documentData;
          file.documentFormatVersion = documentData.formatVersion;
          file.updatedAt = now;
          savedFileId = file.id;
          files.put(file);
          existing.forEach(oldFile => files.delete(oldFile.id));
        };
        fileRequest.onerror = () => transaction.abort();
      };
      projectRequest.onerror = () => transaction.abort();

      transaction.oncomplete = () => resolve({ projectId: savedProjectId, fileId: savedFileId });
      transaction.onerror = () => reject(transaction.error || new Error('Could not save this file.'));
      transaction.onabort = () => reject(transaction.error || new Error('Could not save this file.'));
    });
  }

  function currentFolderForProject() {
    return selectedFolderId || null;
  }

  async function populateFolderOptions() {
    const folders = await getAllFolders();
    folders.sort((a,b) => a.name.localeCompare(b.name));
    saveFolderSelect.replaceChildren();
    for (const folder of folders) {
      const option = document.createElement('option');
      option.value = folder.id;
      option.textContent = folder.name;
      saveFolderSelect.append(option);
    }
    const createOption = document.createElement('option');
    createOption.value = '__create_folder__';
    createOption.textContent = '+ Create new folder…';
    saveFolderSelect.append(createOption);
    if (!folders.length) {
      saveFolderSelect.value = '__create_folder__';
      await promptCreateFolderFromSave();
    }
  }

  async function promptCreateFolderFromSave() {
    const name = window.prompt('New folder name');
    if (!name || !name.trim()) {
      if (!saveFolderSelect.options.length || saveFolderSelect.options[0].value === '__create_folder__') {
        saveFolderSelect.value = '';
      }
      return;
    }
    try {
      const folder = await createFolder(name);
      await populateFolderOptions();
      saveFolderSelect.value = folder.id;
      selectedFolderId = folder.id;
    } catch {
      showToast('A folder with that name already exists.');
    }
  }

  function openSaveDialog() {
    projectNameInput.value = currentProjectName || 'My project';
    populateFolderOptions().then(() => {
      const preferredFolder = selectedFolderId || currentFolderForProject();
      if (preferredFolder && [...saveFolderSelect.options].some(option => option.value === preferredFolder)) {
        saveFolderSelect.value = preferredFolder;
      } else if (saveFolderSelect.options.length && saveFolderSelect.options[0].value !== '__create_folder__') {
        saveFolderSelect.selectedIndex = 0;
      }
    });
    saveModal.hidden = false;
    projectNameInput.focus();
    projectNameInput.select();
  }

  async function openFile(fileId) {
    if (dirty && !window.confirm('Discard unsaved changes and open this file?')) return;
    try {
      const file = await getSavedFile(fileId);
      if (!file) throw new Error('This file no longer exists.');
      const normalized = window.SimpleWhiteboardDocument.normalize(file.document, file.dataUrl, canvas.width, canvas.height);
      publicDocumentData = null;
      showPage('canvas', { resize: false });
      await new Promise(resolve => requestAnimationFrame(resolve));
      resizeCanvas(false);
      documentElements = cloneDocumentElements(normalized.document.elements);
      await renderDocument(normalized.document);
      if (normalized.migrated) {
        file.document = normalized.document;
        file.documentFormatVersion = normalized.document.formatVersion;
        await dbRequest('files', 'readwrite', store => store.put(file));
      }
      currentFileId = file.id;
      currentProjectId = file.projectId;
      const projects = await getAllProjects();
      const project = projects.find(item => item.id === file.projectId);
      setCurrentNames(project ? project.name : '', file.name);
      history = [];
      historyIndex = -1;
      saveHistory();
      setDirty(false);
      showPage('canvas');
      showToast('Opened ' + file.name);
    } catch (error) {
      showToast(error.message || 'Could not open this file.');
    }
  }

  async function moveProject(project) {
    try {
      const folders = (await getAllFolders()).filter(folder => folder.id !== project.folderId)
        .sort((a,b) => a.name.localeCompare(b.name));
      if (!folders.length) {
        showToast('Create another folder before moving this project.');
        return;
      }
      const choices = folders.map((folder,index) => (index + 1) + '. ' + folder.name).join('\n');
      const answer = window.prompt('Move "' + project.name + '" to which folder?\n\n' + choices + '\n\nEnter a number:');
      if (answer === null || !answer.trim()) return;
      const selected = folders[Number(answer) - 1];
      if (!selected || !/^\\d+$/.test(answer.trim())) {
        showToast('Choose a valid folder number.');
        return;
      }
      const db = await openDatabase();
      await new Promise((resolve,reject) => {
        const tx = db.transaction('projects','readwrite');
        const store = tx.objectStore('projects');
        const request = store.get(project.id);
        request.onsuccess = () => {
          const item = request.result;
          if (!item) { tx.abort(); return; }
          item.folderId = selected.id;
          item.updatedAt = Date.now();
          store.put(item);
        };
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not move project.'));
      });
      if (currentProjectId === project.id) selectedFolderId = selected.id;
      showToast('Project moved to ' + selected.name);
      renderLibrary();
    } catch (error) {
      showToast(error.message || 'Could not move project.');
    }
  }

  async function renameProject(project) {
    const nextName = window.prompt('Project name', project.name);
    if (nextName === null || !nextName.trim() || nextName.trim() === project.name) return;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('projects', 'readwrite');
        const store = transaction.objectStore('projects');
        const request = store.get(project.id);
        request.onsuccess = () => {
          const updated = request.result;
          if (!updated) {
            transaction.abort();
            return;
          }
          updated.name = nextName.trim();
          updated.updatedAt = Date.now();
          store.put(updated);
        };
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Could not rename project.'));
        transaction.onabort = () => reject(transaction.error || new Error('Could not rename project.'));
      });
      const files = await getProjectFiles(project.id);
      for (const file of files) {
        const db2 = await openDatabase();
        await new Promise((resolve,reject) => {
          const tx = db2.transaction('files','readwrite');
          const store = tx.objectStore('files');
          const req = store.get(file.id);
          req.onsuccess = () => { const item = req.result; item.name = nextName.trim(); item.updatedAt = Date.now(); store.put(item); };
          tx.oncomplete = resolve;
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      }
      if (currentProjectId === project.id) {
        currentProjectName = nextName.trim();
        currentFileName = nextName.trim();
        setCurrentNames(currentProjectName,currentFileName);
      }
      showToast('Project renamed');
      renderLibrary();
    } catch (error) {
      showToast('That project name is already in use.');
    }
  }

  async function deleteFile(file) {
    if (!window.confirm('Delete "' + file.name + '"?')) return;
    try {
      await dbRequest('files', 'readwrite', store => store.delete(file.id));
      if (currentFileId === file.id) {
        currentFileId = null;
        currentProjectId = null;
        currentProjectName = '';
        currentFileName = 'Untitled';
        setDirty(false);
      }
      showToast('File deleted');
      renderLibrary();
    } catch (error) {
      showToast('Could not delete this file.');
    }
  }

  async function deleteProject(project) {
    if (!await confirmAction({ title: 'Delete project?', message: 'Delete “' + project.name + '” and all its drawings? This cannot be undone.', confirmLabel: 'Delete' })) return;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(['projects', 'files'], 'readwrite');
        const projects = transaction.objectStore('projects');
        const files = transaction.objectStore('files');
        const request = files.index('projectId').getAllKeys(project.id);
        request.onsuccess = () => request.result.forEach(key => files.delete(key));
        projects.delete(project.id);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      if (currentProjectId === project.id) {
        currentProjectId = null;
        currentFileId = null;
        currentProjectName = '';
        currentFileName = 'Untitled';
        setDirty(false);
      }
      showToast('Project deleted');
      renderLibrary();
    } catch (error) {
      showToast('Could not delete this project.');
    }
  }

  function createProject() {
    currentProjectId = null;
    currentFileId = null;
    currentProjectName = '';
    currentFileName = 'Untitled board';
    setDirty(false);
    openSaveDialog();
  }

  function newBoard() {
    if (dirty && !window.confirm('Discard unsaved changes and start a new board?')) return;
    publicDocumentData = null;
    snapshotRenderId++;
    paintBackground();
    history = [];
    historyIndex = -1;
    documentElements = [];
    currentProjectId = null;
    currentFileId = null;
    currentProjectName = '';
    currentFileName = 'Untitled';
    saveHistory();
    setDirty(false);
    showToast('New board');
  }

  selectTool.addEventListener('click', () => setTool('select'));
  document.getElementById('homeTab').addEventListener('click', () => showPage('home'));
  document.getElementById('brandHomeLink').addEventListener('click', event => { event.preventDefault(); showPage('home'); });
  document.getElementById('homeStartDrawing').addEventListener('click', () => showPage('canvas'));
  document.getElementById('homeExploreWork').addEventListener('click', () => showPage('explore'));
  document.getElementById('canvasTab').addEventListener('click', () => showPage('canvas'));
  document.getElementById('libraryTab').addEventListener('click', () => showPage('library'));
  document.getElementById('exploreTab').addEventListener('click', () => showPage('explore'));
  async function saveCurrentProject() {
    if (!currentProjectId || !currentFileId) {
      openSaveDialog();
      return;
    }
    const saveButton = document.getElementById('saveBtn');
    saveButton.disabled = true;
    try {
      const projects = await getAllProjects();
      const project = projects.find(item => item.id === currentProjectId);
      if (!project) {
        currentProjectId = null;
        currentFileId = null;
        openSaveDialog();
        return;
      }
      const saved = await saveCurrentFile(project.name, project.folderId);
      currentProjectId = saved.projectId;
      currentFileId = saved.fileId;
      setCurrentNames(project.name, project.name);
      setDirty(false);
      showToast('Project updated');
    } catch (error) {
      showToast(error.message || 'Could not update this project.');
    } finally {
      saveButton.disabled = false;
    }
  }

  document.getElementById('saveBtn').addEventListener('click', saveCurrentProject);
  document.getElementById('newBtn').addEventListener('click', newBoard);
  libraryBack.addEventListener('click', () => {
    selectedProjectIds.clear(); updateBulkSelectionUI();
    selectedFolderId = null;
    persistLibraryNavigationState();
    renderLibrary();
  });
  projectSort.addEventListener('change', () => { persistLibraryNavigationState(); renderLibrary(); });
  document.getElementById('gridViewBtn').addEventListener('click', () => { projectView = 'grid'; persistLibraryNavigationState(); renderLibrary(); });
  document.getElementById('listViewBtn').addEventListener('click', () => { projectView = 'list'; persistLibraryNavigationState(); renderLibrary(); });
  document.getElementById('clearProjectSelection').addEventListener('click', () => {
    selectedProjectIds.clear();
    projectList.querySelectorAll('.project-select-control input').forEach(input => { input.checked = false; });
    updateBulkSelectionUI();
  });
  document.getElementById('bulkDeleteProjects').addEventListener('click', async () => {
    const ids = [...selectedProjectIds];
    if (!ids.length) return;
    if (!await confirmAction({ title: 'Delete selected projects?', message: 'Delete ' + ids.length + ' selected ' + (ids.length === 1 ? 'project' : 'projects') + ' and all their drawings? This cannot be undone.', confirmLabel: 'Delete all' })) return;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'files'], 'readwrite');
        const projects = tx.objectStore('projects'), files = tx.objectStore('files');
        ids.forEach(id => {
          const request = files.index('projectId').getAllKeys(id);
          request.onsuccess = () => request.result.forEach(key => files.delete(key));
          projects.delete(id);
        });
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not delete selected projects.'));
      });
      if (ids.includes(currentProjectId)) { currentProjectId = null; currentFileId = null; currentProjectName = ''; currentFileName = 'Untitled'; setDirty(false); }
      selectedProjectIds.clear(); updateBulkSelectionUI();
      showToast(ids.length + ' project' + (ids.length === 1 ? '' : 's') + ' deleted');
      renderLibrary();
    } catch (error) { showToast(error.message || 'Could not delete selected projects.'); }
  });
  document.getElementById('bulkMoveProjects').addEventListener('click', async () => {
    if (!selectedProjectIds.size) return;
    const folders = (await getAllFolders()).filter(folder => folder.id !== selectedFolderId).sort((a,b) => a.name.localeCompare(b.name));
    if (!folders.length) { showToast('Create another folder before moving these projects.'); return; }
    bulkMoveFolder.replaceChildren();
    folders.forEach(folder => { const option = document.createElement('option'); option.value = folder.id; option.textContent = folder.name; bulkMoveFolder.append(option); });
    bulkMoveModal.hidden = false;
  });
  document.getElementById('cancelBulkMove').addEventListener('click', () => { bulkMoveModal.hidden = true; });
  bulkMoveModal.addEventListener('click', event => { if (event.target === bulkMoveModal) bulkMoveModal.hidden = true; });
  bulkMoveForm.addEventListener('submit', async event => {
    event.preventDefault();
    const ids = [...selectedProjectIds], destinationId = bulkMoveFolder.value;
    if (!ids.length || !destinationId) return;
    const submit = bulkMoveForm.querySelector('[type="submit"]'); submit.disabled = true;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('projects', 'readwrite'), store = tx.objectStore('projects');
        ids.forEach(id => {
          const request = store.get(id);
          request.onsuccess = () => { if (request.result) { request.result.folderId = destinationId; request.result.updatedAt = Date.now(); store.put(request.result); } };
        });
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not move selected projects.'));
      });
      selectedProjectIds.clear(); updateBulkSelectionUI(); bulkMoveModal.hidden = true;
      showToast(ids.length + ' project' + (ids.length === 1 ? '' : 's') + ' moved');
      renderLibrary();
    } catch (error) { showToast(error.message || 'Could not move selected projects.'); }
    finally { submit.disabled = false; }
  });
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);
  document.getElementById('exportBtn').addEventListener('click', exportPNG);

  saveForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = saveForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const saved = await saveCurrentFile(projectNameInput.value, saveFolderSelect.value);
      currentProjectId = saved.projectId;
      currentFileId = saved.fileId;
      setCurrentNames(projectNameInput.value.trim(), projectNameInput.value.trim());
      setDirty(false);
      saveModal.hidden = true;
      selectedFolderId = saveFolderSelect.value;
      persistLibraryNavigationState();
      showToast('Saved to Library');
    } catch (error) {
      showToast(error.message || 'Could not save this drawing.');
    } finally {
      submit.disabled = false;
    }
  });

  saveFolderSelect.addEventListener('change', async () => {
    if (saveFolderSelect.value === '__create_folder__') await promptCreateFolderFromSave();
    else {
      selectedFolderId = saveFolderSelect.value || null;
      persistLibraryNavigationState();
    }
  });
  document.getElementById('cancelSave').addEventListener('click', () => { saveModal.hidden = true; });
  saveModal.addEventListener('click', event => { if (event.target === saveModal) saveModal.hidden = true; });

  penTool.addEventListener('click', () => setTool('pen'));
  eraserTool.addEventListener('click', () => setTool('eraser'));
  magicPenToggle.addEventListener('click', () => setMagicPen(!magicPenEnabled));
  numberToolToggle.addEventListener('click', () => {
    numberInputEnabled = !numberInputEnabled;
    numberToolToggle.classList.toggle('active', numberInputEnabled);
    numberToolToggle.setAttribute('aria-pressed', String(numberInputEnabled));
    numberToolToggle.setAttribute('aria-label', numberInputEnabled ? 'Number input on' : 'Number input off');
    numberToolToggle.title = numberInputEnabled
      ? 'Number input on: press keys 1–9 to insert at the cursor'
      : 'Number input off';
    showToast(numberInputEnabled ? 'Number input enabled' : 'Number input disabled');
  });
  letterToolToggle.addEventListener('click', () => {
    letterInputEnabled = !letterInputEnabled;
    letterToolToggle.classList.toggle('active', letterInputEnabled);
    letterToolToggle.setAttribute('aria-pressed', String(letterInputEnabled));
    letterToolToggle.setAttribute('aria-label', letterInputEnabled ? 'Letter input on' : 'Letter input off');
    letterToolToggle.title = letterInputEnabled ? 'Letter input on: press A–Z to insert at the cursor' : 'Letter input off';
    showToast(letterInputEnabled ? 'Letter input enabled' : 'Letter input disabled');
  });
  bucketTool.addEventListener('click', () => setTool(tool === 'bucket' ? 'pen' : 'bucket'));
  shapeTool.addEventListener('click', () => {
    if (shapePicker.hidden) showShapePicker();
    else hideShapePicker();
  });
  shapePicker.querySelectorAll('[data-shape]').forEach(button => {
    button.addEventListener('click', () => {
      selectedShape = button.dataset.shape;
      setTool('shape');
      hideShapePicker();
      showToast(button.title + ' selected — drag to draw');
      canvas.focus({ preventScroll: true });
    });
  });
  document.addEventListener('pointerdown', event => {
    if (!shapePicker.hidden && !shapePicker.contains(event.target) && event.target !== shapeTool && !shapeTool.contains(event.target)) hideShapePicker();
  });
  window.addEventListener('resize', () => { if (!shapePicker.hidden) showShapePicker(); });
  window.addEventListener('scroll', () => { if (!shapePicker.hidden) showShapePicker(); }, true);
  document.getElementById('colorGrid').addEventListener('click', (event) => {
    const swatch = event.target.closest('.color-swatch');
    if (swatch) setColor(swatch.dataset.color);
  });
  const paletteToggle = document.getElementById('paletteToggle');
  const paletteControls = document.getElementById('paletteControls');
  paletteControls.hidden = true;
  paletteToggle.setAttribute('aria-expanded', 'false');
  paletteToggle.addEventListener('click', () => {
    const expanded = paletteToggle.getAttribute('aria-expanded') !== 'true';
    paletteToggle.setAttribute('aria-expanded', String(expanded));
    paletteToggle.setAttribute('aria-label', expanded ? 'Show fewer colours' : 'Expand more colours');
    paletteToggle.title = expanded ? 'Show fewer colours' : 'Show more colours';
    paletteToggle.classList.toggle('expanded', expanded);
    paletteControls.hidden = !expanded;
  });
  customColor.addEventListener('input', event => setColor(event.target.value));
  sizeInput.addEventListener('input', () => {
    brushSize = Number(sizeInput.value);
    updateBrushPreview();
  });
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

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
  clearModal.addEventListener('click', event => { if (event.target === clearModal) clearModal.hidden = true; });

  canvas.addEventListener('pointerdown', event => {
    lastCanvasPointer = getCanvasPoint(event);
    startDrawing(event);
  });
  canvas.addEventListener('pointermove', event => {
    lastCanvasPointer = getCanvasPoint(event);
    draw(event);
  });
  canvas.addEventListener('pointerup', stopDrawing);
  canvas.addEventListener('pointercancel', stopDrawing);
  canvas.addEventListener('lostpointercapture', event => { if (drawing) stopDrawing(event); });

  // Capture shortcuts before browser/page handlers so Ctrl+Shift+E and Ctrl+Z
  // work consistently even when a toolbar button or range control has focus.
  document.addEventListener('keydown', (event) => {
    const target = event.target;
    if (tool === 'select' && selectedElementId && (event.key === 'Delete' || event.key === 'Backspace') && saveModal.hidden && clearModal.hidden) {
      const index=documentElements.findIndex(item=>item.id===selectedElementId);
      if(index>=0){documentElements.splice(index,1);selectedElementId=null;renderDocument({canvas:{width:canvas.width,height:canvas.height},elements:documentElements});saveHistory();event.preventDefault();showToast('Object deleted');return;}
    }
    const isTextInput = target instanceof HTMLInputElement &&
      ['text', 'search', 'email', 'password', 'number', 'url', 'tel'].includes(target.type);
    const isEditable = isTextInput ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable);
    const editorVisible = !document.getElementById('editorView').hidden;
    const modalOpen = !saveModal.hidden || !clearModal.hidden;
    const key = (event.key || '').toLowerCase();
    const code = event.code || '';

    if (key === 'escape' || code === 'Escape') {
      if (!saveModal.hidden) saveModal.hidden = true;
      if (!clearModal.hidden) clearModal.hidden = true;
      if (!shapePicker.hidden) hideShapePicker();
      if (tool === 'shape') setTool('pen');
      return;
    }

    // Do not steal normal text-editing shortcuts from inputs or dialogs.
    if (isEditable || !editorVisible || modalOpen) return;

    if (event.ctrlKey && event.altKey && ['d', 'c'].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      document.getElementById('clearBtn').click();
      return;
    }

    // Use physical key codes as a fallback: some keyboard layouts report
    // different event.key values for the same physical shortcut.
    if (event.ctrlKey && event.shiftKey && (key === 'e' || code === 'KeyE')) {
      event.preventDefault();
      event.stopPropagation();
      insertRelationSymbol();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (key === 'z' || code === 'KeyZ')) {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) redo();
      else undo();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (key === 'y' || code === 'KeyY')) {
      event.preventDefault();
      event.stopPropagation();
      redo();
      return;
    }

    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const canvasFocused = editorVisible && !modalOpen;
    if (canvasFocused) {
      const pressedCharacter = key.length === 1 ? key : '';
      const numericCharacter = pressedCharacter !== '' && !/[a-z]/i.test(pressedCharacter) && pressedCharacter.trim() !== '';
      if (numberInputEnabled && numericCharacter) {
        event.preventDefault();
        insertNumber(event.key);
        return;
      }
      if (letterInputEnabled && /^[a-z]$/i.test(event.key)) {
        event.preventDefault();
        insertLetter(event.key);
        return;
      }
    }

    if (key === 'p' || code === 'KeyP') setTool('pen');
    else if (key === 'b' || code === 'KeyB') setTool(tool === 'bucket' ? 'pen' : 'bucket');
    else if (key === 'e' || code === 'KeyE') setTool('eraser');
  }, true);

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

  window.simpleWhiteboardEditor = Object.freeze({
    getDocument() {
      return createWhiteboardDocument(canvas.width, canvas.height);
    },
    clearPublicWork() {
      publicDocumentData = null;
    },
    getPreviewDataUrl() {
      return canvas.toDataURL('image/png');
    },
    getProjectId() {
      return currentProjectId;
    },
    getProjectName() {
      return currentProjectName || currentFileName || 'Untitled';
    },
    async getLibraryFolders() {
      const folders = await getAllFolders();
      return folders.sort((a, b) => a.name.localeCompare(b.name));
    },
    async createLibraryFolder(name) {
      const clean = String(name || '').trim();
      if (!clean) throw new Error('Enter a folder name.');
      const existing = (await getAllFolders()).find(folder => folder.name.toLowerCase() === clean.toLowerCase());
      if (existing) return existing;
      return createFolder(clean);
    },
    async savePublishedCopy(documentData, projectName, folderId, source = {}) {
      const normalized = window.SimpleWhiteboardDocument.normalize(documentData, null, canvas.width, canvas.height);
      const cleanName = String(projectName || 'Saved artwork').trim().slice(0, 60) || 'Saved artwork';
      const folders = await getAllFolders();
      let folder = folders.find(item => item.id === folderId);
      if (!folder) throw new Error('Choose a valid Library folder.');
      const projects = await getAllProjects();
      let uniqueName = cleanName;
      let suffix = 2;
      while (projects.some(item => item.name.toLowerCase() === uniqueName.toLowerCase())) {
        uniqueName = cleanName.slice(0, Math.max(1, 55 - String(suffix).length)) + ' (' + suffix++ + ')';
      }
      const now = Date.now();
      const projectId = makeId();
      const fileId = makeId();
      const preview = canvas.toDataURL('image/png');
      const project = {
        id: projectId, name: uniqueName, folderId: folder.id,
        createdAt: now, updatedAt: now,
        sourceType: 'published-artwork',
        sourceWorkId: source.workId || null,
        sourcePublicId: source.publicId || null,
        sourceUsername: source.username || null,
        sourceTitle: source.title || cleanName
      };
      const file = {
        id: fileId, projectId, name: uniqueName, createdAt: now, updatedAt: now,
        dataUrl: preview, document: normalized.document,
        documentFormatVersion: normalized.document.formatVersion,
        source: { type: 'published-artwork', workId: source.workId || null, publicId: source.publicId || null, username: source.username || null, title: source.title || cleanName }
      };
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['projects', 'files'], 'readwrite');
        tx.objectStore('projects').add(project);
        tx.objectStore('files').add(file);
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not save artwork to your Library.'));
      });
      return { projectId, fileId, projectName: uniqueName, folderName: folder.name };
    },
    async showPublicWork(documentData, title, author) {
      publicDocumentData = documentData;
      document.body.classList.add('public-view');
      document.getElementById('drawingToolbar').hidden = true;
      document.getElementById('editorActions').hidden = true;
      document.getElementById('canvasTab').hidden = true;
      document.getElementById('libraryTab').hidden = true;
      document.getElementById('publicWorkBar').hidden = false;
      document.getElementById('publicWorkTitle').textContent = title || 'Untitled work';
      document.getElementById('publicWorkAuthor').textContent = author ? 'by @' + author : 'Public work';
      showPage('canvas', { resize: false });
      document.getElementById('drawingToolbar').hidden = true;
      document.getElementById('editorActions').hidden = true;
      document.getElementById('canvasTab').hidden = true;
      document.getElementById('libraryTab').hidden = true;
      await new Promise(resolve => requestAnimationFrame(resolve));
      resizeCanvas(false);
      documentElements = cloneDocumentElements(documentData.elements);
      await renderDocument(documentData);
      setTool('pen');
      document.getElementById('currentFile').textContent = title || 'Public work';
      document.title = (title || 'Public work') + ' — SimpleWhiteboard';
    }
  });

  applySavedTheme();
  restoreLibraryNavigationState();
  const requestedUrl = new URL(window.location.href);
  if (!requestedUrl.searchParams.has('work') && !requestedUrl.searchParams.has('profile')) {
    const savedPage = getSavedActivePage();
    requestAnimationFrame(() => showPage(savedPage));
  }
  updateBrushPreview();
  resizeCanvas(false);
  setTool('pen');
})();