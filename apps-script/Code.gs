/**
 * ============================================================================
 * BACKEND GOOGLE APPS SCRIPT — VENCIMIENTOS POR DOMINIO
 * ============================================================================
 * Qué hace este script:
 * 1. GET  ?action=consultarDominio&dominio=AB123CD -> Devuelve las fechas ya
 *    cargadas para ese dominio (si existe en la pestaña "Dominios").
 * 2. POST (JSON en text/plain) -> Crea o actualiza la fila del dominio en
 *    "Dominios", sube las fotos a Drive dentro de una subcarpeta con el nombre
 *    del dominio, las adjunta como enlaces clicables en Google Sheets y guarda
 *    el detalle en "Fotos" e "Historial".
 * ============================================================================
 */

const CONFIG = {
  // Opcional: si creaste el script desde un Google Sheet (Extensiones -> Apps Script),
  // dejalo vacío (''). Si lo creaste aparte, pegá el ID de tu planilla acá.
  SPREADSHEET_ID: '1gFAfXDBQ1V8ACkvcL2BqIpWb7lLR-V-8VFXv2mwE8-E',

  // Opcional: ID de la carpeta de Google Drive donde guardar las fotos por dominio.
  // Si queda vacío (''), el script crea/reutiliza DRIVE_FOLDER_NAME en la raíz de Drive.
  DRIVE_FOLDER_ID: '',
  DRIVE_FOLDER_NAME: 'Vencimientos por Dominio',

  // Si es true, las fotos subidas quedan visibles con el enlace ("Cualquier persona con el vínculo").
  // Si es false, solo las ven quienes tengan permiso en tu carpeta de Drive.
  MAKE_FILES_PUBLIC_VIEW: false,

  SHEET_DOMINIOS: 'Dominios',
  SHEET_FOTOS: 'Fotos',
  SHEET_HISTORIAL: 'Historial',
  TIMEZONE: 'America/Argentina/Buenos_Aires',
};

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

/**
 * EJECUTAR UNA SOLA VEZ DESDE EL EDITOR (botón ▶ Ejecutar):
 * - Solicita permisos de Google Sheets y Google Drive.
 * - Crea las pestañas "Dominios", "Fotos" e "Historial" con sus encabezados.
 * - Crea o verifica la carpeta raíz en Google Drive.
 */
function setupInicial() {
  const ss = getSpreadsheet_();
  const dominiosSheet = ensureDominiosSheet_(ss);
  const fotosSheet = ensureFotosSheet_(ss);
  const historialSheet = ensureHistorialSheet_(ss);
  const rootFolder = getOrCreateRootFolder_();

  Logger.log('=== CONFIGURACIÓN INICIAL COMPLETA ===');
  Logger.log('Planilla: ' + ss.getUrl());
  Logger.log('Pestañas listas: ' + [dominiosSheet.getName(), fotosSheet.getName(), historialSheet.getName()].join(', '));
  Logger.log('Carpeta Drive: ' + rootFolder.getName() + ' -> ' + rootFolder.getUrl());
}

/**
 * Maneja peticiones GET:
 * - Sin parámetros: devuelve estado "activo".
 * - ?action=consultarDominio&dominio=AB123CD: consulta la fila del dominio.
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};

    if (params.action === 'consultarDominio') {
      const dominio = cleanDominio_(params.dominio);
      if (dominio.length < 4) {
        return jsonResponse_({
          ok: false,
          error: 'Dominio inválido.',
        });
      }

      const ss = getSpreadsheet_();
      const dominiosSheet = ensureDominiosSheet_(ss);
      const rowIndex = findDominioRow_(dominiosSheet, dominio);

      if (rowIndex === -1) {
        return jsonResponse_({
          ok: true,
          found: false,
          dominio: dominio,
          fechas: {},
          cantFotos: 0,
          folderUrl: '',
          lastUpdated: '',
        });
      }

      const rowValues = dominiosSheet.getRange(rowIndex, 1, 1, 13).getValues()[0];
      const folderRich = dominiosSheet.getRange(rowIndex, 10).getRichTextValue();
      const folderUrl = (folderRich && folderRich.getLinkUrl()) || '';

      const fechas = {};
      DATE_FIELDS.forEach((field, idx) => {
        fechas[field.key] = cellValueToIsoDate_(rowValues[1 + idx]);
      });

      const lastUpdated =
        rowValues[12] instanceof Date
          ? Utilities.formatDate(rowValues[12], CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss')
          : String(rowValues[12] || '');

      return jsonResponse_({
        ok: true,
        found: true,
        dominio: dominio,
        fechas: fechas,
        cantFotos: Number(rowValues[10] || 0),
        folderUrl: folderUrl,
        lastUpdated: lastUpdated,
      });
    }

    return jsonResponse_({
      ok: true,
      service: 'Vencimientos por Dominio',
      status: 'activo',
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'Error en servidor (GET): ' + err.message,
    });
  }
}

/**
 * Maneja peticiones POST desde el formulario web:
 * Guarda o actualiza las fechas por dominio y adjunta las fotos en Drive + Sheets.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);

    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Solicitud vacía.' });
    }

    const payload = JSON.parse(e.postData.contents);
    const dominio = cleanDominio_(payload.dominio);

    if (dominio.length < 4) {
      return jsonResponse_({ ok: false, error: 'Ingresá un dominio válido.' });
    }

    const ss = getSpreadsheet_();
    const dominiosSheet = ensureDominiosSheet_(ss);
    const fotosSheet = ensureFotosSheet_(ss);
    const historialSheet = ensureHistorialSheet_(ss);

    const now = new Date();
    const dateStamp = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
    const readableNow = Utilities.formatDate(now, CONFIG.TIMEZONE, 'dd/MM/yyyy HH:mm:ss');

    const incomingPhotos = Array.isArray(payload.photos) ? payload.photos : [];
    let dominioFolder = null;
    let folderUrl = '';

    if (incomingPhotos.length > 0) {
      const rootFolder = getOrCreateRootFolder_();
      dominioFolder = getOrCreateDominioFolder_(rootFolder, dominio);
      folderUrl = dominioFolder.getUrl();

      incomingPhotos.forEach((photoObj, idx) => {
        if (!photoObj || !photoObj.base64) return;

        const tag = String(photoObj.tag || 'General').trim() || 'General';
        const safeTag = tag.replace(/[^a-zA-Z0-9_-]/g, '_');
        const fileName = `${dominio}_${safeTag}_${dateStamp}_${idx + 1}.jpg`;
        const file = saveBase64Photo_(dominioFolder, photoObj, fileName);

        if (CONFIG.MAKE_FILES_PUBLIC_VIEW) {
          try {
            file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
          } catch (_) {
            // Si el dominio Workspace restringe permisos públicos, se conserva el permiso de la carpeta
          }
        }

        const photoUrl = file.getUrl();
        const newFotoRow = fotosSheet.getLastRow() + 1;

        fotosSheet.getRange(newFotoRow, 1, 1, 6).setValues([
          [readableNow, dominio, tag, fileName, 'Ver foto', 'Abrir carpeta'],
        ]);
        fotosSheet.getRange(newFotoRow, 5).setRichTextValue(buildLinkRichText_('Ver foto', photoUrl));
        fotosSheet.getRange(newFotoRow, 6).setRichTextValue(buildLinkRichText_('Abrir carpeta', folderUrl));
      });
    }

    // Buscar fila existente en "Dominios" o crear nueva
    let rowIndex = findDominioRow_(dominiosSheet, dominio);
    const isNew = rowIndex === -1;

    let existingValues = new Array(13).fill('');
    if (!isNew) {
      existingValues = dominiosSheet.getRange(rowIndex, 1, 1, 13).getValues()[0];
      if (!folderUrl) {
        const existingFolderRich = dominiosSheet.getRange(rowIndex, 10).getRichTextValue();
        folderUrl = (existingFolderRich && existingFolderRich.getLinkUrl()) || findDominioFolderUrl_(dominio);
      }
    } else {
      rowIndex = dominiosSheet.getLastRow() + 1;
      if (!folderUrl) {
        folderUrl = findDominioFolderUrl_(dominio);
      }
    }

    const incomingFechas = payload.fechas || {};
    const finalDateCells = [];
    let fechasGuardadas = 0;

    DATE_FIELDS.forEach((field, idx) => {
      const incomingRaw = incomingFechas[field.key];
      let cellVal = '';

      if (incomingRaw === '__CLEAR__') {
        cellVal = '';
      } else if (incomingRaw) {
        const parsed = parseIsoDate_(incomingRaw);
        cellVal = parsed || existingValues[1 + idx] || '';
      } else {
        // Si no se ingresó fecha en el formulario, conserva la que ya existía (o queda vacío)
        cellVal = existingValues[1 + idx] || '';
      }

      if (cellVal instanceof Date || String(cellVal).trim() !== '') {
        fechasGuardadas += 1;
      }
      finalDateCells.push(cellVal);
    });

    // Obtener todas las fotos asociadas a este dominio desde la pestaña "Fotos"
    const allDominioPhotos = getPhotosForDominio_(fotosSheet, dominio);
    const cantFotos = allDominioPhotos.length;

    const rowData = [
      dominio,
      finalDateCells[0],
      finalDateCells[1],
      finalDateCells[2],
      finalDateCells[3],
      finalDateCells[4],
      finalDateCells[5],
      finalDateCells[6],
      finalDateCells[7],
      folderUrl ? 'Abrir carpeta' : '-',
      cantFotos,
      cantFotos > 0 ? allDominioPhotos.map((p) => p.label).join('\n') : 'Sin fotos',
      readableNow,
    ];

    const targetRange = dominiosSheet.getRange(rowIndex, 1, 1, 13);
    targetRange.setValues([rowData]);
    targetRange.setVerticalAlignment('middle');

    // Formato dd/MM/yyyy para las 8 columnas de fechas (cols 2 a 9)
    dominiosSheet.getRange(rowIndex, 2, 1, 8).setNumberFormat('dd/MM/yyyy');

    // Enlace clicable a la carpeta de Drive
    if (folderUrl) {
      dominiosSheet.getRange(rowIndex, 10).setRichTextValue(buildLinkRichText_('Abrir carpeta', folderUrl));
    }

    // Enlaces clicables para cada foto adjunta en la celda "Fotos Adjuntas" (col 12)
    const fotosAdjuntasCell = dominiosSheet.getRange(rowIndex, 12);
    fotosAdjuntasCell.setWrap(true);
    if (cantFotos > 0) {
      fotosAdjuntasCell.setRichTextValue(buildMultiPhotoRichText_(allDominioPhotos));
    }

    // Registrar en pestaña "Historial"
    const historialRow = [
      readableNow,
      dominio,
      finalDateCells[0],
      finalDateCells[1],
      finalDateCells[2],
      finalDateCells[3],
      finalDateCells[4],
      finalDateCells[5],
      finalDateCells[6],
      finalDateCells[7],
      incomingPhotos.length,
      folderUrl ? 'Abrir carpeta' : '-',
    ];
    const histRowIdx = historialSheet.getLastRow() + 1;
    historialSheet.getRange(histRowIdx, 1, 1, 12).setValues([historialRow]);
    historialSheet.getRange(histRowIdx, 3, 1, 8).setNumberFormat('dd/MM/yyyy');
    if (folderUrl) {
      historialSheet.getRange(histRowIdx, 12).setRichTextValue(buildLinkRichText_('Abrir carpeta', folderUrl));
    }

    return jsonResponse_({
      ok: true,
      dominio: dominio,
      isNew: isNew,
      fechasGuardadas: fechasGuardadas,
      fotosGuardadas: incomingPhotos.length,
      totalFotosDominio: cantFotos,
      folderUrl: folderUrl,
      timestamp: readableNow,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: 'Error al guardar: ' + err.message,
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {
      // Sin bloqueo activo
    }
  }
}

/* ============================================================================
   FUNCIONES AUXILIARES
   ============================================================================ */

function getSpreadsheet_() {
  if (CONFIG.SPREADSHEET_ID) {
    return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error(
      'No se encontró la planilla. Creá el script desde Google Sheets (Extensiones -> Apps Script) o completá CONFIG.SPREADSHEET_ID.'
    );
  }
  return active;
}

function ensureDominiosSheet_(ss) {
  let sheet = ss.getSheetByName(CONFIG.SHEET_DOMINIOS);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_DOMINIOS);
  }

  if (sheet.getLastRow() === 0) {
    const headers = [
      'Dominio',
      'RTO',
      'SENASA',
      'Matafuego',
      'Sust. Alimenticia',
      'REBA',
      'Cañuelas',
      'F. Varela',
      'Berazategui',
      'Carpeta Drive',
      'Cant. Fotos',
      'Fotos Adjuntas',
      'Última Actualización',
    ];
    sheet.appendRow(headers);
    styleHeaderRow_(sheet, headers.length, '#006DCA');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 120);
    sheet.setColumnWidths(2, 8, 125);
    sheet.setColumnWidth(10, 120);
    sheet.setColumnWidth(11, 95);
    sheet.setColumnWidth(12, 260);
    sheet.setColumnWidth(13, 160);
  }

  return sheet;
}

function ensureFotosSheet_(ss) {
  let sheet = ss.getSheetByName(CONFIG.SHEET_FOTOS);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_FOTOS);
  }

  if (sheet.getLastRow() === 0) {
    const headers = ['Fecha y Hora', 'Dominio', 'Tipo', 'Archivo', 'Link Foto', 'Carpeta Drive'];
    sheet.appendRow(headers);
    styleHeaderRow_(sheet, headers.length, '#0055A2');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, headers.length);
  }

  return sheet;
}

function ensureHistorialSheet_(ss) {
  let sheet = ss.getSheetByName(CONFIG.SHEET_HISTORIAL);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.SHEET_HISTORIAL);
  }

  if (sheet.getLastRow() === 0) {
    const headers = [
      'Fecha y Hora',
      'Dominio',
      'RTO',
      'SENASA',
      'Matafuego',
      'Sust. Alimenticia',
      'REBA',
      'Cañuelas',
      'F. Varela',
      'Berazategui',
      'Fotos Subidas',
      'Carpeta Drive',
    ];
    sheet.appendRow(headers);
    styleHeaderRow_(sheet, headers.length, '#334155');
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function styleHeaderRow_(sheet, numCols, hexBg) {
  sheet
    .getRange(1, 1, 1, numCols)
    .setBackground(hexBg)
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center');
}

function findDominioRow_(sheet, dominio) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (cleanDominio_(values[i][0]) === dominio) {
      return i + 2;
    }
  }
  return -1;
}

function getPhotosForDominio_(fotosSheet, dominio) {
  const lastRow = fotosSheet.getLastRow();
  if (lastRow < 2) return [];

  const values = fotosSheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const richLinks = fotosSheet.getRange(2, 5, lastRow - 1, 1).getRichTextValues();
  const result = [];

  for (let i = 0; i < values.length; i++) {
    if (cleanDominio_(values[i][1]) === dominio) {
      const tipo = String(values[i][2] || 'Foto').trim();
      const archivo = String(values[i][3] || '').trim();
      const rich = richLinks[i][0];
      const url = (rich && rich.getLinkUrl()) || '';
      result.push({
        label: tipo + (archivo ? ' (' + archivo + ')' : ''),
        url: url,
      });
    }
  }

  return result;
}

function buildLinkRichText_(text, url) {
  const builder = SpreadsheetApp.newRichTextValue().setText(text);
  if (url) {
    builder.setLinkUrl(url);
  }
  return builder.build();
}

function buildMultiPhotoRichText_(photos) {
  const lines = photos.map((p, idx) => `${idx + 1}. ${p.label}`);
  const fullText = lines.join('\n');
  const builder = SpreadsheetApp.newRichTextValue().setText(fullText);

  let offset = 0;
  lines.forEach((line, idx) => {
    const start = offset;
    const end = start + line.length;
    if (photos[idx].url) {
      builder.setLinkUrl(start, end, photos[idx].url);
    }
    offset = end + 1; // +1 por '\n'
  });

  return builder.build();
}

function getOrCreateRootFolder_() {
  if (CONFIG.DRIVE_FOLDER_ID) {
    return DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  }

  const folders = DriveApp.getFoldersByName(CONFIG.DRIVE_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }

  return DriveApp.createFolder(CONFIG.DRIVE_FOLDER_NAME);
}

function getOrCreateDominioFolder_(rootFolder, dominio) {
  const existing = rootFolder.getFoldersByName(dominio);
  if (existing.hasNext()) {
    return existing.next();
  }
  return rootFolder.createFolder(dominio);
}

function findDominioFolderUrl_(dominio) {
  try {
    const rootFolder = getOrCreateRootFolder_();
    const existing = rootFolder.getFoldersByName(dominio);
    if (existing.hasNext()) {
      return existing.next().getUrl();
    }
  } catch (_) {
    // Ignorar si no existe aún
  }
  return '';
}

function saveBase64Photo_(folder, photoObj, fileName) {
  const mimeType = photoObj.mimeType || 'image/jpeg';
  const bytes = Utilities.base64Decode(photoObj.base64);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);
  return folder.createFile(blob);
}

function parseIsoDate_(isoStr) {
  const match = String(isoStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(year, month - 1, day);
}

function cellValueToIsoDate_(value) {
  if (!value) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return '';
}

function cleanDominio_(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
