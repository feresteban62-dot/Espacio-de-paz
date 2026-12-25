# Espacio de Paz

Aplicación web progresiva (PWA) gratuita, sin anuncios, sin registro y sin base de datos de usuarios para acompañamiento sereno y lectura bíblica en español (**Biblica® Open Nueva Biblia Viva 2008 · `spaonbv` · CC BY-SA 4.0**, 66 libros auditados, lectura 100 % offline tras la primera carga).

---

## Subir a GitHub e importar en Vercel

1. **Inicializa Git y sube el repositorio a GitHub** (verifica que no exista ningún archivo `.env` con claves; `.gitignore` ya lo excluye):
   ```bash
   git init
   git add .
   git commit -m "Espacio de Paz - PWA completa (Fases 1 a 3)"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/espacio-de-paz.git
   git push -u origin main
   ```
2. **Importa el repositorio en Vercel:**
   - Entra a [vercel.com/new](https://vercel.com/new) e importa tu repositorio de GitHub.
   - Vercel detectará **Vite** automáticamente (`Build Command: npm run build`, `Output Directory: dist`).
   - El archivo `vercel.json` ya enruta `/api/*` hacia las Vercel Functions sin interferir con `/data/bible/*`, `/sw.js` ni la SPA.
3. **Configura las 6 variables de entorno en Vercel** (*Project Settings → Environment Variables*) y haz clic en **Deploy** (o **Redeploy** tras añadirlas).

---

## Variables de entorno requeridas

Copia `.env.example` para pruebas locales (con `vercel dev`) o agrégalas directamente en Vercel. No se fijan claves ni modelos antiguos en el código; si solo configuras un proveedor, la app usa ese automáticamente, y si ninguno está configurado o disponible, cae con serenidad al respaldo curado local (`src/data/fallback-reflections.json`).

| Variable | Descripción / Valor recomendado |
| --- | --- |
| `VITE_SITE_URL` | *(Opcional)* URL pública para Open Graph (ej. `https://tu-proyecto.vercel.app` o tu dominio final; si se omite en Vercel, el build toma automáticamente `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`) |
| `PRIMARY_API_BASE_URL` | `https://api.groq.com/openai/v1` |
| `PRIMARY_API_KEY` | Clave API de tu cuenta de Groq |
| `PRIMARY_MODEL` | Modelo activo en Groq (ej. el modelo vigente recomendado en tu panel) |
| `BACKUP_API_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta/openai` |
| `BACKUP_API_KEY` | Clave API de Google AI Studio / Gemini |
| `BACKUP_MODEL` | Modelo activo en Gemini (ej. el modelo vigente compatible con OpenAI en tu panel) |
| `TTS_PROVIDER` | *(Opcional)* `"openai_compatible"` (endpoint `/audio/speech`) o `"gemini"` (Google AI Studio) |
| `TTS_API_BASE_URL` | *(Opcional)* URL base del proveedor TTS (en `"gemini"` puede omitirse y usa `https://generativelanguage.googleapis.com/v1beta`) |
| `TTS_API_KEY` | *(Opcional)* Clave API del proveedor de voz neuronal (`/api/tts` y `npm run audio:generate`) |
| `TTS_MODEL` | *(Opcional)* Modelo TTS activo en tu proveedor |
| `TTS_VOICE` | *(Opcional)* Nombre de la voz elegida |

> **Nota de Vercel:** `vercel.json` configura `maxDuration: 30` para `api/reflect.ts` (admitido en el plan Hobby actual de Vercel), cubriendo cómodamente el failover dual (`8 s` principal + `10 s` respaldo) sin cortes.

### Enlaces directos para códigos QR (iglesias o grupos)
- `/?p=PSA-23` (o cualquier código USFM + capítulo, ej. `/?p=JHN-3`): abre directo en ese capítulo dentro del lector bíblico.
- `/?v=biblia`: abre directo en **Leer la Biblia**.

---

## Cómo cambiar el nombre definitivo, metadatos e íconos

1. **Nombre y configuración centralizada:** edita `PROVISIONAL_APP_NAME` y `BASE_SITE_URL` en `src/config/app.config.ts` (marcados con `TODO`). Ahí también viven los colores Día/Noche, textos de atribución y Open Graph.
2. **Metadatos estáticos para WhatsApp, TikTok e instalación PWA:** actualiza el nombre y la URL definitiva en `index.html` (`<title>`, `og:site_name`, `og:title`, `og:url`, `og:image`) y en `public/manifest.webmanifest` (`name` y `short_name`).
3. **Íconos y tarjeta Open Graph:** reemplaza los archivos provisionales manteniendo sus dimensiones exactas:
   - `public/icons/icon-192.png` (`192×192`)
   - `public/icons/icon-512.png` (`512×512`)
   - `public/og-card.png` (`1200×630`)
   - `public/favicon.svg`

---

## Comandos locales útiles

```bash
# Instalar dependencias
npm install

# Desarrollo local (Windows PowerShell: usar npm.cmd si npm.ps1 está restringido)
npm run dev

# Ejecutar batería completa de pruebas automatizadas
npm test

# Compilar verificación TypeScript + bundle de producción
npm run build

# Re-auditar los 66 libros de spaonbv desde el ZIP oficial
npm run bible:build
```

---

## Atribución bíblica

Texto bíblico tomado de **Biblica® Open Nueva Biblia Viva 2008 (ONBV)**, © 2006, 2008 Biblica, Inc., bajo licencia **Creative Commons Atribución-CompartirIgual 4.0 Internacional (CC BY-SA 4.0)** ([biblica.com](https://www.biblica.com) · [open.bible](https://open.bible)).
