# Vencimientos por Dominio

Formulario web simple y mobile-first pensado para usarse desde el teléfono (alojado en **GitHub Pages**) y guardar toda la información por **dominio (patente)** en **Google Sheets** + **Google Drive** mediante **Google Apps Script**.

## Qué registra

1. **Dominio / Patente** (si ya existe en el Google Sheet, trae las fechas cargadas previamente).
2. **Fechas de vencimiento** (todas opcionales — si dejás alguna o todas vacías, permite continuar igual):
   - RTO
   - SENASA
   - Matafuego
   - Sust. Alimenticia
   - REBA
   - Cañuelas
   - F. Varela
   - Berazategui
3. **Fotos adjuntas** (opcional, múltiples desde cámara o galería):
   - Se comprimen automáticamente en el teléfono.
   - Se guardan en Google Drive dentro de una subcarpeta con el nombre del dominio.
   - Se adjuntan como enlaces clicables en la pestaña **Dominios** (columna `Fotos Adjuntas`) y en la pestaña **Fotos**.

---

## Estructura del proyecto

```text
Vencimientos por Dominio/
├── apps-script/
│   └── Code.gs              # Backend para pegar en Google Apps Script
├── assets/
│   └── icon.svg             # Ícono de la app / PWA
├── css/
│   └── styles.css           # Estilos mobile-first
├── js/
│   ├── app.js               # Lógica del formulario
│   ├── config.js            # URL del Web App de Apps Script
│   └── image-compressor.js  # Compresión de fotos en el navegador
├── .gitignore
├── index.html               # Entrada principal para GitHub Pages
├── manifest.json            # Soporte para instalar en pantalla de inicio
└── README.md
```

---

## Paso 1: Configurar Google Sheets y Google Apps Script

1. Creá una planilla nueva en **Google Sheets** (o abrí una existente).
2. En la planilla, entrá a **Extensiones → Apps Script**.
3. Borrá el contenido que viene por defecto y pegá el código de `apps-script/Code.gs`.
4. (Opcional) En el bloque `CONFIG` al inicio de `Code.gs`:
   - Si creaste el script desde la planilla, dejá `SPREADSHEET_ID: ''`. Si lo creaste aparte, pegá el ID de la planilla.
   - Si querés usar una carpeta específica de Drive, pegá su ID en `DRIVE_FOLDER_ID`. Si queda vacío, se crea automáticamente la carpeta `Vencimientos por Dominio`.
5. Guardá (`Ctrl + S`), elegí la función **`setupInicial`** arriba y presioná **Ejecutar** (▶) para autorizar permisos y crear las pestañas `Dominios`, `Fotos` e `Historial`.
6. Hacé clic en **Implementar → Nueva implementación**:
   - Tipo: **Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
7. Copiá la **URL de la aplicación web** (termina en `/exec`).

---

## Paso 2: Conectar el formulario

Abrí `js/config.js` y pegá tu URL en `APPS_SCRIPT_URL`:

```js
APPS_SCRIPT_URL: 'https://script.google.com/macros/s/TU_ID/exec',
```

---

## Paso 3: Publicar en GitHub Pages y usar en el teléfono

1. Subí el contenido de esta carpeta a un repositorio de GitHub (por ejemplo en la rama `main`).
2. En GitHub, entrá a **Settings → Pages**.
3. En **Build and deployment**, elegí:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` y carpeta `/ (root)`
4. Guardá y esperá ~1 minuto hasta que aparezca la URL `https://tu-usuario.github.io/tu-repo/`.
5. Abrí ese enlace en el celular (Chrome o Safari) y tocá **Agregar a pantalla de inicio** para tenerlo como app.
