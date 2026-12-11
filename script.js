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
  const saveModal = document.getElementById('saveModal');
  const saveForm = document.getElementById('saveForm');
  const projectNameInput = document.getElementById('projectName');
  const fileNameInput = document.getElementById('fileName');

  const DB_NAME = 'simple-whiteboard-local';
  const DB_VERSION = 1;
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
  let dbPromise = null;
  let currentProjectId = null;
  let currentFileId = null;
  let currentProjectName = '';
  let currentFileName = 'Untitled';
  let dirty = false;

  function makeId() {
    return window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : 'wb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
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
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open local storage.'));
      request.onblocked = () => reject(new Error('Close other Whiteboard tabs and try again.'));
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
    history.push(makeSnapshot());
    if (history.length > MAX_HISTORY) history.shift();
    historyIndex = history.length - 1;
    updateHistoryButtons();
    setDirty(true);
  }

  function undo() {
    if (historyIndex <= 0) return;
    historyIndex--;
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
    setDirty(true);
  }

  function redo() {
    if (historyIndex >= history.length - 1) return;
    historyIndex++;
    renderSnapshot(history[historyIndex]);
    updateHistoryButtons();
    setDirty(true);
  }

  function resizeCanvas(preserve = true) {
    snapshotRenderId++;
    const rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const oldWidth = canvas.width;
    const oldHeight = canvas.height;
    const oldImage = preserve && oldWidth && oldHeight ? canvas.toDataURL('image/png') : null;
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
      setDirty(false);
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
    if (event && canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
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
    link.download = (currentFileName || 'whiteboard').replace(/[^a-z0-9-_ ]/gi, '').trim() + '.png';
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('PNG exported to your computer');
  }

  function showPage(page) {
    const isCanvas = page === 'canvas';
    document.getElementById('editorView').hidden = !isCanvas;
    document.getElementById('drawingToolbar').hidden = !isCanvas;
    document.getElementById('editorActions').hidden = !isCanvas;
    document.getElementById('libraryView').hidden = isCanvas;
    document.getElementById('canvasTab').classList.toggle('active', isCanvas);
    document.getElementById('libraryTab').classList.toggle('active', !isCanvas);
    document.getElementById('canvasTab').setAttribute('aria-selected', String(isCanvas));
    document.getElementById('libraryTab').setAttribute('aria-selected', String(!isCanvas));
    if (isCanvas) {
      requestAnimationFrame(() => resizeCanvas(true));
    } else {
      renderLibrary();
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

  async function renderLibrary() {
    const list = document.getElementById('projectList');
    const empty = document.getElementById('libraryEmpty');
    const countLabel = document.getElementById('libraryCount');
    list.replaceChildren();

    try {
      const projects = await getAllProjects();
      projects.sort((a, b) => b.updatedAt - a.updatedAt);
      let fileCount = 0;

      for (const project of projects) {
        const files = await getProjectFiles(project.id);
        files.sort((a, b) => b.updatedAt - a.updatedAt);
        fileCount += files.length;

        const card = document.createElement('section');
        card.className = 'project-card';
        const header = document.createElement('div');
        header.className = 'project-header';
        const name = document.createElement('div');
        name.className = 'project-name';
        name.textContent = project.name;
        const actions = document.createElement('div');
        actions.className = 'project-actions';
        actions.append(
          makeButton('Rename', 'small-button', () => renameProject(project)),
          makeButton('Delete', 'small-button danger', () => deleteProject(project))
        );
        header.append(name, actions);

        const fileList = document.createElement('div');
        fileList.className = 'file-list';

        for (const file of files) {
          const row = document.createElement('div');
          row.className = 'file-row';
          const icon = document.createElement('div');
          icon.className = 'file-icon';
          icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>';
          const info = document.createElement('div');
          info.className = 'file-info';
          const fileName = document.createElement('div');
          fileName.className = 'file-name';
          fileName.textContent = file.name;
          const date = document.createElement('div');
          date.className = 'file-date';
          date.textContent = 'Saved ' + formatDate(file.updatedAt);
          info.append(fileName, date);
          const fileActions = document.createElement('div');
          fileActions.className = 'file-actions';
          fileActions.append(
            makeButton('Rename', 'small-button', () => renameFile(file)),
            makeButton('Delete', 'small-button danger', () => deleteFile(file)),
            makeButton('Open', 'open-file', () => openFile(file.id))
          );
          row.append(icon, info, fileActions);
          fileList.append(row);
        }

        if (!files.length) {
          const noFiles = document.createElement('div');
          noFiles.className = 'file-date';
          noFiles.style.padding = '14px';
          noFiles.textContent = 'No files in this project yet.';
          fileList.append(noFiles);
        }

        card.append(header, fileList);
        list.append(card);
      }

      countLabel.textContent = fileCount + (fileCount === 1 ? ' saved file' : ' saved files');
      empty.hidden = projects.length > 0;
    } catch (error) {
      countLabel.textContent = 'Storage unavailable';
      empty.hidden = false;
      empty.textContent = error.message;
    }
  }

  async function saveCurrentFile(projectName, fileName) {
    const cleanProject = projectName.trim();
    const cleanFile = fileName.trim();
    if (!cleanProject || !cleanFile) throw new Error('Enter both a project and file name.');

    const db = await openDatabase();
    const now = Date.now();
    const dataUrl = canvas.toDataURL('image/png');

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
          project = { id: makeId(), name: cleanProject, createdAt: now, updatedAt: now };
          projects.add(project);
        } else {
          project.updatedAt = now;
          projects.put(project);
        }
        savedProjectId = project.id;

        const fileRequest = files.index('projectAndName').get([savedProjectId, cleanFile]);
        fileRequest.onsuccess = () => {
          let file = fileRequest.result;
          if (!file) {
            file = { id: makeId(), projectId: savedProjectId, name: cleanFile, dataUrl, createdAt: now, updatedAt: now };
          } else {
            file.dataUrl = dataUrl;
            file.updatedAt = now;
          }
          savedFileId = file.id;
          files.put(file);
        };
        fileRequest.onerror = () => transaction.abort();
      };
      projectRequest.onerror = () => transaction.abort();

      transaction.oncomplete = () => resolve({ projectId: savedProjectId, fileId: savedFileId });
      transaction.onerror = () => reject(transaction.error || new Error('Could not save this file.'));
      transaction.onabort = () => reject(transaction.error || new Error('Could not save this file.'));
    });
  }

  function openSaveDialog() {
    projectNameInput.value = currentProjectName || 'My project';
    fileNameInput.value = currentFileName === 'Untitled' ? 'Untitled board' : currentFileName;
    saveModal.hidden = false;
    projectNameInput.focus();
    projectNameInput.select();
  }

  async function openFile(fileId) {
    if (dirty && !window.confirm('Discard unsaved changes and open this file?')) return;
    try {
      const file = await getSavedFile(fileId);
      if (!file) throw new Error('This file no longer exists.');
      await renderImage(file.dataUrl);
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
      if (currentProjectId === project.id) currentProjectName = nextName.trim();
      showToast('Project renamed');
      renderLibrary();
    } catch (error) {
      showToast('That project name is already in use.');
    }
  }

  async function renameFile(file) {
    const nextName = window.prompt('File name', file.name);
    if (nextName === null || !nextName.trim() || nextName.trim() === file.name) return;
    try {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('files', 'readwrite');
        const store = transaction.objectStore('files');
        const request = store.get(file.id);
        request.onsuccess = () => {
          const updated = request.result;
          updated.name = nextName.trim();
          updated.updatedAt = Date.now();
          store.put(updated);
        };
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
      if (currentFileId === file.id) setCurrentNames(currentProjectName, nextName.trim());
      showToast('File renamed');
      renderLibrary();
    } catch (error) {
      showToast('A file with that name already exists in this project.');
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
    if (!window.confirm('Delete project "' + project.name + '" and all its files?')) return;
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
    snapshotRenderId++;
    paintBackground();
    history = [];
    historyIndex = -1;
    currentProjectId = null;
    currentFileId = null;
    currentProjectName = '';
    currentFileName = 'Untitled';
    saveHistory();
    setDirty(false);
    showToast('New board');
  }

  document.getElementById('canvasTab').addEventListener('click', () => showPage('canvas'));
  document.getElementById('libraryTab').addEventListener('click', () => showPage('library'));
  document.getElementById('saveBtn').addEventListener('click', openSaveDialog);
  document.getElementById('newBtn').addEventListener('click', newBoard);
  document.getElementById('createProjectBtn').addEventListener('click', createProject);
  document.getElementById('exportBtn').addEventListener('click', exportPNG);

  saveForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = saveForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      const saved = await saveCurrentFile(projectNameInput.value, fileNameInput.value);
      currentProjectId = saved.projectId;
      currentFileId = saved.fileId;
      setCurrentNames(projectNameInput.value.trim(), fileNameInput.value.trim());
      setDirty(false);
      saveModal.hidden = true;
      showToast('Saved to Library');
    } catch (error) {
      showToast(error.message || 'Could not save this drawing.');
    } finally {
      submit.disabled = false;
    }
  });

  document.getElementById('cancelSave').addEventListener('click', () => { saveModal.hidden = true; });
  saveModal.addEventListener('click', event => { if (event.target === saveModal) saveModal.hidden = true; });

  penTool.addEventListener('click', () => setTool('pen'));
  eraserTool.addEventListener('click', () => setTool('eraser'));
  document.getElementById('colorGrid').addEventListener('click', (event) => {
    const swatch = event.target.closest('.color-swatch');
    if (swatch) setColor(swatch.dataset.color);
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

  canvas.addEventListener('pointerdown', startDrawing);
  canvas.addEventListener('pointermove', draw);
  canvas.addEventListener('pointerup', stopDrawing);
  canvas.addEventListener('pointercancel', stopDrawing);
  canvas.addEventListener('lostpointercapture', event => { if (drawing) stopDrawing(event); });

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (event.key === 'Escape') {
      if (!saveModal.hidden) saveModal.hidden = true;
      if (!clearModal.hidden) clearModal.hidden = true;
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