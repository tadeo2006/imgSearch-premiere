# 🔍 imgSearch — Plugin CEP para Adobe Premiere Pro

> Busca imágenes en internet por cada palabra de tu transcripción y las coloca **automáticamente sincronizadas** en la timeline de Premiere Pro.

![Premiere Pro](https://img.shields.io/badge/Adobe%20Premiere%20Pro-2025%2F2026-9999FF?logo=adobe-premiere-pro&logoColor=white)
![CEP 12](https://img.shields.io/badge/CEP-12-blue)
![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)
![Plataforma](https://img.shields.io/badge/plataforma-Windows-0078D6?logo=windows)

---

## ✨ ¿Qué hace?

**imgSearch** automatiza el flujo de trabajo de insertar imágenes ilustrativas en un video a partir de su transcripción:

1. **Parsea** un archivo `.srt` (subtítulos) o `.txt` (texto plano).
2. **Busca** imágenes en internet para cada palabra o frase (Bing / DuckDuckGo).
3. **Descarga** las imágenes a una carpeta organizada.
4. **Coloca** cada imagen en la timeline de Premiere Pro, **sincronizada** con el momento exacto en que se dice cada palabra.
5. **Aplica efectos** de movimiento (zoom in/out, paneos) con keyframes automáticos.

### Ideal para:
- Videos de tipo "imagen por palabra" (memes, storytelling visual)
- Presentaciones con apoyo visual automático
- Cualquier proyecto donde necesites imágenes rápidas para cada concepto

---

## 📋 Características

| Característica | Descripción |
|---|---|
| **Dos modos** | `.srt` (sincronizado con audio) o `.txt` (solo descarga + importa al bin) |
| **Modo palabra / frase** | Una imagen por palabra (dinámico) o una por frase (tranquilo) |
| **Buscadores** | Bing (recomendado) y DuckDuckGo, con fallback automático |
| **Deduplicación** | Hash MD5 evita guardar la misma imagen dos veces |
| **Palabras repetidas** | Si una palabra aparece varias veces, cada aparición obtiene una imagen diferente |
| **Stopwords** | Filtro de artículos, preposiciones y palabras comunes en español |
| **Filtro de iconos** | Descarta imágenes muy pequeñas (< 12 KB) |
| **Efectos de movimiento** | Zoom in/out, paneos (←→↑↓) con intensidad configurable |
| **Escalar al cuadro** | Opción para ajustar cada imagen al tamaño de la secuencia |
| **No pisar clips** | Usa pistas vacías para no sobreescribir contenido existente |
| **Palabra extra** | Agrega un término a cada búsqueda (ej: "meme", "dibujo", "foto") |
| **Duración mínima** | Configurable por imagen para evitar flashes |

---

## 🖥️ Requisitos

- **Adobe Premiere Pro** 2025 o 2026 (v25.x / v26.x)
- **Windows** 10/11
- Conexión a internet (para buscar y descargar imágenes)

> [!NOTE]
> El plugin usa Node.js integrado en CEP. **No necesitas instalar Node.js, npm, ni Python**.

---

## 📦 Instalación

### 1. Descargar el plugin

Clona o descarga este repositorio:

```bash
git clone https://github.com/TU_USUARIO/imgSearch-premiere.git
```

O descarga el ZIP y descomprímelo.

### 2. Copiar a la carpeta de extensiones

Copia la carpeta `com.imgsearch.panel/` a la ubicación de extensiones CEP de tu usuario:

```
C:\Users\TU_USUARIO\AppData\Roaming\Adobe\CEP\extensions\
```

> [!TIP]
> **Alternativa recomendada para desarrollo:** En lugar de copiar, crea un junction link para que los cambios se reflejen al instante:
> ```powershell
> New-Item -ItemType Junction `
>   -Path "$env:APPDATA\Adobe\CEP\extensions\com.imgsearch.panel" `
>   -Target "RUTA_DONDE_CLONASTE\com.imgsearch.panel"
> ```

### 3. Habilitar extensiones sin firmar

Abre **PowerShell como administrador** y ejecuta:

```powershell
reg add "HKCU\Software\Adobe\CSXS.12" /v PlayerDebugMode /t REG_SZ /d 1 /f
```

> [!IMPORTANT]
> Si tienes Premiere Pro 2021–2023 (CEP 11), usa `CSXS.11` en vez de `CSXS.12`.

### 4. Reiniciar Premiere Pro

Cierra y abre Premiere Pro. El panel aparecerá en:

**Ventana → Extensiones → imgSearch**

---

## 🚀 Uso

### Flujo con `.srt` (sincronizado con audio)

1. Abre tu proyecto en Premiere con la secuencia y el audio ya en la timeline.
2. Exporta los subtítulos como `.srt` desde Premiere (o usa un `.srt` externo).
3. Abre el panel **imgSearch** (Ventana → Extensiones → imgSearch).
4. Haz clic en **"Elegir .txt…"** y selecciona tu archivo `.srt`.
5. Configura las opciones (buscador, imágenes por palabra, efectos, etc.).
6. Haz clic en **Generar**.
7. El plugin descargará las imágenes y las colocará automáticamente en la timeline.

### Flujo con `.txt` (solo descarga)

1. Mismo proceso, pero selecciona un archivo `.txt` con el texto.
2. Las imágenes se descargan y se importan al bin del proyecto (sin colocar en timeline).

---

## ⚙️ Opciones del panel

### Pestaña "Generar"

| Opción | Descripción |
|---|---|
| **Imágenes por palabra** | Cuántas imágenes descargar por cada palabra (1–10) |
| **Buscador** | Bing (más confiable) o DuckDuckGo |
| **Palabra extra** | Término adicional para refinar búsquedas (ej: "meme") |
| **Modo** | 1 por palabra (más dinámico) o 1 por frase (más tranquilo) |
| **Filtrar imágenes chicas** | Descarta iconos y thumbnails (< 12 KB) |
| **Cubrir todas las palabras** | No descarta palabras aunque la duración sea corta |
| **Omitir palabras comunes** | Salta artículos, preposiciones, etc. |
| **Duración mínima** | Segundos mínimos por imagen (default: 0.6s) |
| **Pista de video** | En qué pista colocar las imágenes (0 = V1) |
| **No pisar clips** | Busca una pista vacía automáticamente |

### Pestaña "Efectos"

| Opción | Descripción |
|---|---|
| **Stack de efectos** | Zoom in, Zoom out, Paneo ←→↑↓ (se alternan) |
| **Intensidad** | Cuánto zoom / movimiento (5–50%) |
| **Orden** | En ciclo (1,2,3,1,2,3…) o aleatorio |
| **Escalar al cuadro** | Ajusta cada imagen al tamaño del frame |

---

## 📂 Estructura del proyecto

```
com.imgsearch.panel/
├── CSXS/
│   └── manifest.xml          ← Declaración del panel (host, versión CEP)
├── index.html                ← Interfaz del usuario (HTML + CSS + JS inline)
├── js/
│   ├── CSInterface.js        ← Librería de Adobe (puente panel ↔ Premiere)
│   └── main.js               ← Lógica: búsqueda, descarga y organización de imágenes
├── jsx/
│   └── timeline.jsx          ← ExtendScript: importar y colocar clips en la timeline
└── .debug                    ← Config de debugging remoto (puerto 8088)
```

### Arquitectura — dos mundos que se comunican

```
┌─────────────────────────────────┐     evalScript()     ┌──────────────────────┐
│        Panel CEP (CEF)          │ ──────────────────→   │   Premiere Pro       │
│                                 │                       │   (ExtendScript)     │
│  index.html  ←→  main.js       │   ← callback ──────   │   timeline.jsx       │
│  (UI)            (Node.js)      │                       │   (DOM de Premiere)  │
└─────────────────────────────────┘                       └──────────────────────┘
```

- **`main.js`** corre en Node.js (integrado en CEP). Hace las búsquedas HTTP, descarga archivos, calcula hashes MD5.
- **`timeline.jsx`** corre dentro de Premiere (ExtendScript). Importa imágenes al proyecto y las coloca en la timeline con keyframes de efectos.
- Se comunican vía `csInterface.evalScript()`.

---

## 🐛 Debugging

### Logs en consola
El panel escribe un archivo `imgsearch_debug.log` en la carpeta de salida con información detallada de cada paso.

### Chrome DevTools
Con Premiere abierto y el panel cargado, ve a:
```
http://localhost:8088
```
Esto abre las Chrome DevTools del panel CEP para inspeccionar errores de JavaScript.

### Errores comunes

| Problema | Solución |
|---|---|
| El panel no aparece en Extensiones | Verificar que `PlayerDebugMode=1` esté en `HKCU\Software\Adobe\CSXS.12` |
| "main.js NO cargó" | Verificar que `--enable-nodejs` esté en el manifest |
| "Node.js no disponible" | Verificar `--mixed-context` en el manifest |
| No descarga imágenes | Verificar conexión a internet. Puede que el buscador esté bloqueando temporalmente |
| Imágenes no se colocan en la timeline | Verificar que haya una secuencia activa abierta |

---

## 🗺️ Roadmap

- [ ] Soporte para timestamps a nivel de **palabra individual** (word-level) desde servicios de transcripción
- [ ] Integración con APIs de transcripción automática (Whisper, etc.)
- [ ] Soporte para más idiomas en stopwords
- [ ] Caché persistente de búsquedas entre sesiones
- [ ] Preview de imágenes antes de colocar en la timeline
- [ ] Soporte para macOS

---

## 🤝 Contribuir

¡Las contribuciones son bienvenidas! Si quieres contribuir:

1. Haz un fork del repositorio
2. Crea una rama para tu feature (`git checkout -b feature/mi-feature`)
3. Haz commit de tus cambios (`git commit -m 'Agrega mi feature'`)
4. Push a la rama (`git push origin feature/mi-feature`)
5. Abre un Pull Request

---

## 📄 Licencia

Este proyecto está bajo la licencia [MIT](LICENSE).

---

## 🙏 Créditos

- [Adobe CEP Resources](https://github.com/Adobe-CEP/CEP-Resources) — SDK y documentación oficial de CEP
- [CSInterface.js](https://github.com/nicwallace/Adobe-CEP-CSInterface) — Librería de comunicación panel ↔ host
- Buscadores de imágenes: Bing y DuckDuckGo
