(function () {
  const CFG = window.VENCIMIENTOS_CONFIG || {};
  const { compressImage, formatBytes } = window.VENCIMIENTOS_IMAGE;

  const DATE_FIELDS = [
    { key: 'rto', label: 'RTO' },
    { key: 'senasa', label: 'SENASA' },
    { key: 'matafuego', label: 'Matafuego' },
    { key: 'sust_alimenticia', label: 'Sust. Alimenticia' },
    { key: 'reba', label: 'REBA' },
    { key: 'canuelas', label: 'Cañuelas' },
    { key: 'f_varela', label: 'F. Varela' },
    { key: 'berazategui', label: 'Berazategui' },
  ];

  const PHOTO_TAGS = [
    'General',
    'RTO',
    'SENASA',
    'Matafuego',
    'Sust. Alimenticia',
    'REBA',
    'Cañuelas',
    'F. Varela',
    'Berazategui',
    'Otro',
  ];

  const state = {
    dominio: '',
    initialDates: {},
    clearedFields: new Set(),
    photos: [],
    isLookingUp: false,
    isSubmitting: false,
    compressingCount: 0,
    lastSavedFolderUrl: '',
  };

  const el = {
    sessionPill: document.getElementById('session-pill'),
    sessionDominioText: document.getElementById('session-dominio-text'),
    btnChangeDominio: document.getElementById('btn-change-dominio'),

    viewDominio: document.getElementById('view-dominio'),
    configNotice: document.getElementById('config-notice'),
    dominioError: document.getElementById('dominio-error'),
    dominioForm: document.getElementById('dominio-form'),
    inputDominio: document.getElementById('input-dominio'),
    btnContinue: document.getElementById('btn-continue'),
    btnContinueLabel: document.getElementById('btn-continue-label'),

    viewForm: document.getElementById('view-form'),
    bannerDominio: document.getElementById('banner-dominio'),
    dominioStatusChip: document.getElementById('dominio-status-chip'),
    formWarning: document.getElementById('form-warning'),
    formError: document.getElementById('form-error'),
    vencimientosForm: document.getElementById('vencimientos-form'),
    datesList: document.getElementById('dates-list'),

    photosCount: document.getElementById('photos-count'),
    btnCamera: document.getElementById('btn-camera'),
    btnGallery: document.getElementById('btn-gallery'),
    inputCamera: document.getElementById('input-camera'),
    inputGallery: document.getElementById('input-gallery'),
    photosPreviewList: document.getElementById('photos-preview-list'),

    btnSubmit: document.getElementById('btn-submit'),
    btnSubmitLabel: document.getElementById('btn-submit-label'),

    viewSuccess: document.getElementById('view-success'),
    doneDominio: document.getElementById('done-dominio'),
    doneDates: document.getElementById('done-dates'),
    donePhotos: document.getElementById('done-photos'),
    doneTime: document.getElementById('done-time'),
    doneFolderLink: document.getElementById('done-folder-link'),
    btnNewDominio: document.getElementById('btn-new-dominio'),
    btnEditSame: document.getElementById('btn-edit-same'),
  };

  function init() {
    if (!CFG.APPS_SCRIPT_URL) {
      el.configNotice.classList.remove('hidden');
    }
    bindEvents();
    renderPhotos();
  }

  function cleanDominio(value) {
    return String(value || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);
  }

  function bindEvents() {
    el.inputDominio.addEventListener('input', (e) => {
      e.target.value = cleanDominio(e.target.value);
      hideAlert(el.dominioError);
    });

    el.dominioForm.addEventListener('submit', handleDominioSubmit);
    el.btnChangeDominio.addEventListener('click', goToStep1);

    el.datesList.addEventListener('input', handleDateInputChange);
    el.datesList.addEventListener('change', handleDateInputChange);
    el.datesList.addEventListener('click', handleClearDateClick);

    el.btnCamera.addEventListener('click', () => {
      if (!state.isSubmitting) el.inputCamera.click();
    });

    el.btnGallery.addEventListener('click', () => {
      if (!state.isSubmitting) el.inputGallery.click();
    });

    el.inputCamera.addEventListener('change', (e) => handleFilesSelected(e.target.files, e.target));
    el.inputGallery.addEventListener('change', (e) => handleFilesSelected(e.target.files, e.target));

    el.vencimientosForm.addEventListener('submit', handleSubmit);
    el.btnNewDominio.addEventListener('click', goToStep1);
    el.btnEditSame.addEventListener('click', handleEditSameDominio);
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  function getFriendlyErrorMessage(err, fallback) {
    if (!err) return fallback;
    if (err.name === 'AbortError') {
      return 'La conexión está demorando demasiado. Verificá tu señal e intentá nuevamente.';
    }
    const msg = String(err.message || '').trim();
    if (
      !msg ||
      /failed to fetch|networkerror|load failed|internet connection|network request failed/i.test(msg)
    ) {
      return 'Sin conexión o señal débil. Verificá tu acceso a internet e intentá de nuevo.';
    }
    if (/unexpected token|json/i.test(msg)) {
      return 'El servidor no respondió correctamente. Revisá la configuración de Apps Script.';
    }
    return msg;
  }

  /* ==========================================================================
     Paso 1: Ingreso de Dominio
     ========================================================================== */
  async function handleDominioSubmit(e) {
    e.preventDefault();
    if (state.isLookingUp) return;
    hideAlert(el.dominioError);

    const dominio = cleanDominio(el.inputDominio.value);
    el.inputDominio.value = dominio;

    if (dominio.length < 4) {
      showAlert(el.dominioError, 'Ingresá un dominio válido (mínimo 4 caracteres, sin espacios).');
      el.inputDominio.focus();
      return;
    }

    if (!CFG.APPS_SCRIPT_URL) {
      openFormView(dominio, {
        initialDates: {},
        chipText: 'Vista previa · Falta configurar URL',
        warningText: '',
      });
      return;
    }

    state.isLookingUp = true;
    setButtonLoading(el.btnContinue, el.btnContinueLabel, true, 'Buscando...');

    try {
      const url = `${CFG.APPS_SCRIPT_URL}?action=consultarDominio&dominio=${encodeURIComponent(dominio)}`;
      const response = await fetchWithTimeout(
        url,
        { method: 'GET', redirect: 'follow' },
        CFG.LOOKUP_TIMEOUT_MS || 12000
      );

      if (!response.ok) {
        throw new Error('No se pudo consultar el dominio en Google Sheets.');
      }

      const data = await response.json();
      if (!data.ok) {
        throw new Error(data.error || 'Error al consultar el dominio.');
      }

      if (data.found) {
        const cantFotos = Number(data.cantFotos || 0);
        const chipText =
          cantFotos > 0
            ? `Datos cargados · ${cantFotos} foto${cantFotos === 1 ? '' : 's'} en Drive`
            : 'Datos cargados del Sheet';
        openFormView(dominio, {
          initialDates: data.fechas || {},
          chipText,
          warningText: '',
          folderUrl: data.folderUrl || '',
        });
      } else {
        openFormView(dominio, {
          initialDates: {},
          chipText: 'Dominio nuevo',
          warningText: '',
        });
      }
    } catch (err) {
      openFormView(dominio, {
        initialDates: {},
        chipText: 'Carga sin consulta previa',
        warningText:
          'No se pudieron traer fechas anteriores por demora o falta de conexión, pero igual podés cargar y guardar normalmente.',
      });
    } finally {
      state.isLookingUp = false;
      setButtonLoading(el.btnContinue, el.btnContinueLabel, false, 'Continuar');
    }
  }

  function openFormView(dominio, options) {
    const opts = options || {};
    cleanupPhotos();

    state.dominio = dominio;
    state.initialDates = {};
    state.clearedFields = new Set();
    state.lastSavedFolderUrl = opts.folderUrl || '';

    DATE_FIELDS.forEach(({ key }) => {
      const rawVal = opts.initialDates && opts.initialDates[key] ? String(opts.initialDates[key]) : '';
      state.initialDates[key] = rawVal;
      const input = getDateInput(key);
      if (input) {
        input.value = rawVal;
      }
      refreshDateFieldUI(key);
    });

    el.sessionDominioText.textContent = dominio;
    el.bannerDominio.textContent = dominio;
    el.dominioStatusChip.textContent = opts.chipText || 'Dominio nuevo';

    hideAlert(el.formError);
    if (opts.warningText) {
      showAlert(el.formWarning, opts.warningText);
    } else {
      hideAlert(el.formWarning);
    }

    el.sessionPill.classList.remove('hidden');
    el.viewDominio.classList.add('hidden');
    el.viewSuccess.classList.add('hidden');
    el.viewForm.classList.remove('hidden');

    renderPhotos();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goToStep1() {
    if (state.isSubmitting) return;
    cleanupPhotos();
    state.dominio = '';
    state.initialDates = {};
    state.clearedFields = new Set();
    state.lastSavedFolderUrl = '';

    el.sessionPill.classList.add('hidden');
    el.viewForm.classList.add('hidden');
    el.viewSuccess.classList.add('hidden');
    el.viewDominio.classList.remove('hidden');

    el.inputDominio.value = '';
    hideAlert(el.dominioError);
    hideAlert(el.formError);
    hideAlert(el.formWarning);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    el.inputDominio.focus();
  }

  /* ==========================================================================
     Paso 2: Fechas de vencimiento (todas opcionales)
     ========================================================================== */
  function getDateInput(key) {
    return el.datesList.querySelector(`input[data-field="${key}"]`);
  }

  function handleDateInputChange(e) {
    const input = e.target;
    if (!input || !input.matches('input[data-field]')) return;
    const key = input.dataset.field;
    if (input.value) {
      state.clearedFields.delete(key);
    }
    refreshDateFieldUI(key);
  }

  function handleClearDateClick(e) {
    const btn = e.target.closest('button[data-clear]');
    if (!btn || state.isSubmitting) return;
    const key = btn.dataset.clear;
    const input = getDateInput(key);
    if (!input) return;

    input.value = '';
    if (state.initialDates[key]) {
      state.clearedFields.add(key);
    }
    refreshDateFieldUI(key);
  }

  function refreshDateFieldUI(key) {
    const input = getDateInput(key);
    const pill = el.datesList.querySelector(`[data-status-for="${key}"]`);
    const clearBtn = el.datesList.querySelector(`button[data-clear="${key}"]`);
    if (!input || !pill || !clearBtn) return;

    const val = input.value;
    if (!val) {
      clearBtn.classList.add('hidden');
      pill.className = 'status-pill empty';
      pill.textContent = state.clearedFields.has(key) ? 'Se borrará' : 'Sin cargar';
      return;
    }

    clearBtn.classList.remove('hidden');

    const status = evaluateDateStatus(val);
    pill.className = `status-pill ${status.cls}`;
    pill.textContent = status.text;
  }

  function evaluateDateStatus(isoDate) {
    const parts = String(isoDate).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) {
      return { cls: 'empty', text: 'Cargada' };
    }

    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const diffDays = Math.round((targetUtc - todayUtc) / 86400000);
    const warnDays = Number(CFG.WARN_DAYS_BEFORE_EXPIRY || 30);

    if (diffDays < 0) {
      return { cls: 'expired', text: 'Vencido' };
    }
    if (diffDays === 0) {
      return { cls: 'warn', text: 'Vence hoy' };
    }
    if (diffDays <= warnDays) {
      return { cls: 'warn', text: `Vence en ${diffDays}d` };
    }
    return { cls: 'ok', text: 'Vigente' };
  }

  /* ==========================================================================
     Fotos adjuntas (opcional, múltiples)
     ========================================================================== */
  async function handleFilesSelected(fileList, inputEl) {
    const files = Array.from(fileList || []);
    if (inputEl) inputEl.value = '';
    if (!files.length || state.isSubmitting) return;

    hideAlert(el.formError);

    const maxPhotos = Number(CFG.MAX_PHOTOS || 10);
    const availableSlots = maxPhotos - state.photos.length;
    if (availableSlots <= 0) {
      showAlert(el.formError, `Podés adjuntar hasta ${maxPhotos} fotos por envío.`);
      return;
    }

    const toProcess = files.slice(0, availableSlots);
    if (files.length > availableSlots) {
      showAlert(el.formError, `Se cargaron solo ${availableSlots} foto(s) porque el máximo por envío es ${maxPhotos}.`);
    }

    state.compressingCount += toProcess.length;
    updateBusyUI();

    try {
      for (const file of toProcess) {
        try {
          const baseName = `${state.dominio || 'dominio'}_foto`;
          const compressed = await compressImage(file, baseName);
          state.photos.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            tag: 'General',
            ...compressed,
          });
        } catch (err) {
          showAlert(el.formError, err.message || 'Una de las fotos no se pudo procesar.');
        } finally {
          state.compressingCount = Math.max(0, state.compressingCount - 1);
          renderPhotos();
          updateBusyUI();
        }
      }
    } finally {
      updateBusyUI();
    }
  }

  function renderPhotos() {
    const count = state.photos.length;
    el.photosCount.textContent = `${count} ${count === 1 ? 'foto' : 'fotos'}`;

    el.photosPreviewList.innerHTML = '';
    if (!count) {
      el.photosPreviewList.classList.add('hidden');
      return;
    }

    el.photosPreviewList.classList.remove('hidden');

    state.photos.forEach((photo, index) => {
      const card = document.createElement('div');
      card.className = 'photo-item-card';

      const img = document.createElement('img');
      img.src = photo.previewUrl;
      img.alt = `Foto adjunta ${index + 1}`;
      img.className = 'photo-item-thumb';

      const info = document.createElement('div');
      info.className = 'photo-item-info';

      const select = document.createElement('select');
      select.className = 'photo-tag-select';
      select.setAttribute('aria-label', `Tipo de foto ${index + 1}`);
      PHOTO_TAGS.forEach((tagName) => {
        const option = document.createElement('option');
        option.value = tagName;
        option.textContent = tagName;
        if (photo.tag === tagName) option.selected = true;
        select.appendChild(option);
      });
      select.addEventListener('change', (e) => {
        photo.tag = e.target.value;
      });

      const meta = document.createElement('span');
      meta.className = 'photo-item-meta';
      meta.textContent = `Foto ${index + 1} · ${formatBytes(photo.compressedBytes)}`;

      info.appendChild(select);
      info.appendChild(meta);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn-remove-photo';
      removeBtn.setAttribute('aria-label', `Quitar foto ${index + 1}`);
      removeBtn.textContent = '✕';
      removeBtn.addEventListener('click', () => removePhoto(photo.id));

      card.appendChild(img);
      card.appendChild(info);
      card.appendChild(removeBtn);

      el.photosPreviewList.appendChild(card);
    });
  }

  function removePhoto(photoId) {
    if (state.isSubmitting) return;
    const idx = state.photos.findIndex((p) => p.id === photoId);
    if (idx === -1) return;
    const [removed] = state.photos.splice(idx, 1);
    if (removed && removed.previewUrl) {
      URL.revokeObjectURL(removed.previewUrl);
    }
    renderPhotos();
  }

  function cleanupPhotos() {
    state.photos.forEach((photo) => {
      if (photo && photo.previewUrl) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    });
    state.photos = [];
  }

  function updateBusyUI() {
    const busy = state.isSubmitting || state.compressingCount > 0;
    el.btnCamera.disabled = busy;
    el.btnGallery.disabled = busy;
    el.btnSubmit.disabled = busy;
    if (!state.isSubmitting) {
      el.btnSubmitLabel.textContent =
        state.compressingCount > 0 ? 'Procesando fotos...' : 'Guardar en Google Sheets';
    }
  }

  /* ==========================================================================
     Envío a Google Apps Script (sin campos obligatorios de fecha ni foto)
     ========================================================================== */
  async function handleSubmit(e) {
    e.preventDefault();
    if (state.isSubmitting || state.compressingCount > 0) return;
    hideAlert(el.formError);

    if (!state.dominio) {
      showAlert(el.formError, 'Falta indicar el dominio.');
      return;
    }

    if (!CFG.APPS_SCRIPT_URL) {
      showAlert(
        el.formError,
        'Todavía no configuraste APPS_SCRIPT_URL en js/config.js. Pegá la URL "/exec" de Google Apps Script para guardar en Google Sheets.'
      );
      return;
    }

    const fechasPayload = {};
    const snapshotDates = {};
    let loadedDateCount = 0;

    DATE_FIELDS.forEach(({ key }) => {
      const input = getDateInput(key);
      const val = input ? input.value : '';
      if (val) {
        fechasPayload[key] = val;
        snapshotDates[key] = val;
        loadedDateCount += 1;
      } else if (state.clearedFields.has(key)) {
        fechasPayload[key] = '__CLEAR__';
        snapshotDates[key] = '';
      } else {
        fechasPayload[key] = '';
        snapshotDates[key] = state.initialDates[key] || '';
      }
    });

    const photosPayload = state.photos.map((photo) => ({
      tag: photo.tag || 'General',
      fileName: photo.fileName,
      mimeType: photo.mimeType,
      base64: photo.base64,
    }));

    const payload = {
      action: 'guardarDominio',
      dominio: state.dominio,
      fechas: fechasPayload,
      photos: photosPayload,
      timestamp: new Date().toISOString(),
    };

    state.isSubmitting = true;
    el.btnChangeDominio.disabled = true;
    el.btnCamera.disabled = true;
    el.btnGallery.disabled = true;
    setButtonLoading(el.btnSubmit, el.btnSubmitLabel, true, 'Guardando...');

    try {
      const response = await fetchWithTimeout(
        CFG.APPS_SCRIPT_URL,
        {
          method: 'POST',
          redirect: 'follow',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8',
          },
          body: JSON.stringify(payload),
        },
        CFG.SUBMIT_TIMEOUT_MS || 60000
      );

      if (!response.ok) {
        throw new Error('Error de conexión al guardar. Verificá tu señal e intentá nuevamente.');
      }

      const data = await response.json();
      if (!data.ok) {
        throw new Error(data.error || 'No se pudo guardar en Google Sheets.');
      }

      const savedDatesCount =
        typeof data.fechasGuardadas === 'number' ? data.fechasGuardadas : loadedDateCount;
      const savedPhotosCount =
        typeof data.fotosGuardadas === 'number' ? data.fotosGuardadas : photosPayload.length;
      const folderUrl = data.folderUrl || state.lastSavedFolderUrl || '';

      state.initialDates = snapshotDates;
      state.clearedFields.clear();
      state.lastSavedFolderUrl = folderUrl;
      cleanupPhotos();
      renderPhotos();

      el.doneDominio.textContent = state.dominio;
      el.doneDates.textContent = `${savedDatesCount} de ${DATE_FIELDS.length}`;
      el.donePhotos.textContent =
        savedPhotosCount > 0
          ? `${savedPhotosCount} subida${savedPhotosCount === 1 ? '' : 's'} ahora`
          : 'Sin fotos nuevas';
      el.doneTime.textContent =
        data.timestamp ||
        new Date().toLocaleString('es-AR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

      if (folderUrl) {
        el.doneFolderLink.href = folderUrl;
        el.doneFolderLink.classList.remove('hidden');
      } else {
        el.doneFolderLink.href = '#';
        el.doneFolderLink.classList.add('hidden');
      }

      el.viewForm.classList.add('hidden');
      el.viewSuccess.classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showAlert(
        el.formError,
        getFriendlyErrorMessage(err, 'No se pudieron guardar los datos. Intentá nuevamente.')
      );
    } finally {
      state.isSubmitting = false;
      el.btnChangeDominio.disabled = false;
      el.btnCamera.disabled = false;
      el.btnGallery.disabled = false;
      setButtonLoading(el.btnSubmit, el.btnSubmitLabel, false, 'Guardar en Google Sheets');
    }
  }

  function handleEditSameDominio() {
    if (!state.dominio) {
      goToStep1();
      return;
    }
    openFormView(state.dominio, {
      initialDates: state.initialDates,
      chipText: 'Editando dominio guardado',
      warningText: '',
      folderUrl: state.lastSavedFolderUrl,
    });
  }

  /* ==========================================================================
     Utilidades UI
     ========================================================================== */
  function setButtonLoading(btn, labelEl, isLoading, text) {
    btn.disabled = isLoading;
    if (isLoading) {
      labelEl.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${text}`;
    } else {
      labelEl.textContent = text;
    }
  }

  function showAlert(targetEl, message) {
    targetEl.textContent = message;
    targetEl.classList.remove('hidden');
  }

  function hideAlert(targetEl) {
    targetEl.textContent = '';
    targetEl.classList.add('hidden');
  }

  init();
})();
