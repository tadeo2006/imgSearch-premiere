/*
 * timeline.jsx — ExtendScript que corre DENTRO de Premiere Pro.
 * Fase 3: importar las imagenes descargadas al bin del proyecto.
 *
 * main.js lo invoca con csInterface.evalScript("importarImagenes(...)").
 * Los argumentos llegan como strings. Para evitar problemas de escape con
 * las rutas de Windows, las rutas vienen en UN string separadas por "\n".
 */

/**
 * Importa una lista de imagenes a un bin nuevo del proyecto.
 * @param {string} rutasStr  rutas absolutas separadas por salto de linea.
 * @param {string} binName   nombre del bin a crear (ej: "transcripcion_...").
 * @return {string} mensaje de resultado ("OK: ..." o "ERROR: ..."/"EXCEPCION: ...").
 */
function importarImagenes(rutasStr, binName) {
    try {
        if (typeof app === "undefined" || !app.project) {
            return "ERROR: no hay proyecto abierto en Premiere";
        }

        // Separar y limpiar rutas vacias.
        var partes = rutasStr.split("\n");
        var rutas = [];
        for (var i = 0; i < partes.length; i++) {
            var r = partes[i];
            if (r && r.length > 0) {
                // Verificar que el archivo exista antes de importar.
                var f = new File(r);
                if (f.exists) {
                    rutas.push(r);
                }
            }
        }
        if (rutas.length === 0) {
            return "ERROR: no hay archivos validos para importar";
        }

        // Crear un bin dedicado para no mezclar con el resto del proyecto.
        var rootItem = app.project.rootItem;
        var nombre = (binName && binName.length > 0) ? binName : "imgSearch";
        var bin = rootItem.createBin(nombre);
        if (!bin) {
            // Si por algun motivo no se creo el bin, importar a la raiz.
            bin = rootItem;
        }

        // importFiles(arrayRutas, suppressUI, targetBin, importarComoSecuenciaDeStills)
        var ok = app.project.importFiles(rutas, true, bin, false);

        return "OK: " + rutas.length + " imagenes importadas al bin \"" +
               nombre + "\" (importFiles=" + ok + ")";
    } catch (e) {
        return "EXCEPCION: " + e.toString();
    }
}

/*
 * ---- Efectos de movimiento (keyframes en Motion) -----------------------
 * Cada imagen colocada recibe un efecto del stack: zoom in/out o paneos.
 * Se anima Escala/Posicion del componente Motion con 2 keyframes
 * (inicio y fin del clip).
 */

// Devuelve el componente Motion de un trackItem (nombre segun idioma).
function _buscarMotion(ti) {
    try {
        for (var i = 0; i < ti.components.numItems; i++) {
            var c = ti.components[i];
            if (c.matchName === "AE.ADBE Motion" ||
                c.displayName === "Motion" ||
                c.displayName === "Movimiento") {
                return c;
            }
        }
    } catch (e) {}
    return null;
}

/**
 * Aplica un efecto a un clip colocado.
 * @param {Object} ti      trackItem ya en la timeline.
 * @param {string} efecto  zoom_in|zoom_out|pan_left|pan_right|pan_up|pan_down
 * @param {number} intens  intensidad en % (ej: 20).
 * @return {string} "" si ok, o el error.
 */
function _aplicarEfecto(ti, efecto, intens) {
    try {
        var motion = _buscarMotion(ti);
        if (!motion) return "clip sin componente Motion";

        var pos = null, esc = null;
        for (var j = 0; j < motion.properties.numItems; j++) {
            var p = motion.properties[j];
            var dn = p.displayName;
            if (dn === "Position" || dn === "Posición" || dn === "Posicion") pos = p;
            else if (dn === "Scale" || dn === "Escala") esc = p;
        }
        // Fallback por indice (orden estandar de Motion: 0=Position, 1=Scale).
        if (!pos) pos = motion.properties[0];
        if (!esc) esc = motion.properties[1];
        if (!pos || !esc) return "no encontre Escala/Posicion";

        // Tiempos de keyframe en tiempo de media del clip (inPoint..out).
        var t0 = ti.inPoint.seconds;
        var t1 = t0 + (ti.end.seconds - ti.start.seconds) - 0.01;
        if (t1 <= t0) t1 = t0 + 0.1;

        var I = intens;          // % de zoom
        var s = I / 400;         // desplazamiento de paneo (20% -> 0.05)
        var zBase = 100 + I / 2; // zoom fijo en paneos para no mostrar bordes

        // La escala base puede ser distinta de 100 si se uso "escalar al cuadro".
        var escalaBase = 100;
        try { escalaBase = esc.getValue(); } catch (eGV) {}

        function dosKeys(prop, v0, v1) {
            prop.setTimeVarying(true);
            prop.addKey(t0); prop.setValueAtKey(t0, v0, 1);
            prop.addKey(t1); prop.setValueAtKey(t1, v1, 1);
        }

        var fz = escalaBase / 100; // factor si la imagen ya viene escalada
        if (efecto === "zoom_in") {
            dosKeys(esc, escalaBase, escalaBase + I * fz);
        } else if (efecto === "zoom_out") {
            dosKeys(esc, escalaBase + I * fz, escalaBase);
        } else if (efecto === "pan_left") {
            esc.setValue(zBase * fz, 1);
            dosKeys(pos, [0.5 + s, 0.5], [0.5 - s, 0.5]);
        } else if (efecto === "pan_right") {
            esc.setValue(zBase * fz, 1);
            dosKeys(pos, [0.5 - s, 0.5], [0.5 + s, 0.5]);
        } else if (efecto === "pan_up") {
            esc.setValue(zBase * fz, 1);
            dosKeys(pos, [0.5, 0.5 + s], [0.5, 0.5 - s]);
        } else if (efecto === "pan_down") {
            esc.setValue(zBase * fz, 1);
            dosKeys(pos, [0.5, 0.5 - s], [0.5, 0.5 + s]);
        }
        return "";
    } catch (e) {
        return e.toString();
    }
}

/**
 * Coloca imagenes en la timeline sincronizadas con sus tiempos.
 * @param {string} datosStr  lineas "ruta\tinicio\tfin" (segundos) separadas por "\n".
 * @param {string} binName   nombre del bin a crear para las importaciones.
 * @param {string} numPista  indice de pista de video (string), "0" = primera.
 * @param {string} noPisar   "1" = usar pista vacia para no pisar clips.
 * @param {string} fxCSV     efectos del stack separados por coma ("" = sin efectos).
 * @param {string} fxIntensidad  intensidad en % (ej "20").
 * @param {string} fxOrden   "ciclo" | "aleatorio".
 * @param {string} fxEscalar "1" = escalar cada imagen al cuadro.
 * @return {string} mensaje de resultado.
 */
function colocarEnTimeline(datosStr, binName, numPista, noPisar, fxCSV, fxIntensidad, fxOrden, fxEscalar) {
    try {
        if (typeof app === "undefined" || !app.project) {
            return "ERROR: no hay proyecto abierto en Premiere";
        }
        var seq = app.project.activeSequence;
        if (!seq) {
            return "ERROR: no hay una secuencia activa. Abrí tu secuencia en la timeline.";
        }
        var evitarPisar = (noPisar === "1" || noPisar === true);

        // Config de efectos.
        var fxArr = (fxCSV && fxCSV.length > 0) ? fxCSV.split(",") : [];
        var fxInt = parseFloat(fxIntensidad);
        if (isNaN(fxInt) || fxInt <= 0) fxInt = 20;
        var fxAleatorio = (fxOrden === "aleatorio");
        var escalarCuadro = (fxEscalar === "1");
        var fxIdx = 0, fxPrev = "", fxOk = 0, fxFail = 0;

        // Parsear los jobs (ruta + inicio + fin).
        var lineas = datosStr.split("\n");
        var jobs = [];
        for (var i = 0; i < lineas.length; i++) {
            if (!lineas[i]) continue;
            var p = lineas[i].split("\t");
            if (p.length < 3) continue;
            var f = new File(p[0]);
            if (!f.exists) continue;
            jobs.push({ ruta: p[0], start: parseFloat(p[1]), end: parseFloat(p[2]) });
        }
        if (jobs.length === 0) {
            return "ERROR: no hay imagenes validas para colocar";
        }

        // Importar todas las imagenes a un bin.
        var rootItem = app.project.rootItem;
        var nombre = (binName && binName.length > 0) ? binName : "imgSearch_timeline";
        var bin = rootItem.createBin(nombre);
        if (!bin) bin = rootItem;

        var rutas = [];
        for (var j = 0; j < jobs.length; j++) rutas.push(jobs[j].ruta);
        app.project.importFiles(rutas, true, bin, false);

        // Buscar el projectItem de cada ruta dentro del bin (por media path).
        function buscarItem(b, ruta) {
            for (var k = 0; k < b.children.numItems; k++) {
                var it = b.children[k];
                try {
                    if (it.getMediaPath && it.getMediaPath() === ruta) return it;
                } catch (e) {}
            }
            return null;
        }

        // Elegir la pista de video.
        var idx = parseInt(numPista, 10);
        if (isNaN(idx) || idx < 0) idx = 0;
        if (idx >= seq.videoTracks.numTracks) idx = 0;

        // "No pisar": buscar una pista vacía desde idx hacia arriba; si no hay,
        // intentar agregar una pista nueva (QE DOM) y usarla.
        if (evitarPisar) {
            var encontrada = -1;
            for (var t = idx; t < seq.videoTracks.numTracks; t++) {
                if (seq.videoTracks[t].clips.numItems === 0) { encontrada = t; break; }
            }
            if (encontrada === -1) {
                try {
                    app.enableQE();
                    var qeSeq = qe.project.getActiveSequence();
                    qeSeq.addTracks(1, seq.videoTracks.numTracks, 0, 0);
                } catch (eAdd) {}
                encontrada = seq.videoTracks.numTracks - 1; // la última disponible
            }
            idx = encontrada;
        }

        var vTrack = seq.videoTracks[idx];
        if (!vTrack) return "ERROR: la secuencia no tiene pista de video " + idx;

        var colocadas = 0;
        var errores = [];

        for (var m = 0; m < jobs.length; m++) {
            try {
                var job = jobs[m];
                var item = buscarItem(bin, job.ruta);
                if (!item) { errores.push("no importado: " + job.ruta); continue; }

                var dur = job.end - job.start;
                if (dur <= 0.04) dur = 0.5; // minimo ~1 frame

                // Intentar fijar la duracion del still antes de colocar.
                // setInPoint/setOutPoint usan segundos; mediaType 4 = video.
                try {
                    item.setInPoint(0, 4);
                    item.setOutPoint(dur, 4);
                } catch (eDur) {
                    // Si falla, el clip toma su duracion por defecto; el
                    // overwriteClip siguiente igual recorta al anterior.
                }

                // Colocar en el tiempo de inicio (segundos).
                vTrack.overwriteClip(item, job.start);
                colocadas++;

                // Buscar el trackItem recien colocado (por tiempo de inicio).
                var nuevoClip = null;
                for (var c2 = vTrack.clips.numItems - 1; c2 >= 0; c2--) {
                    if (Math.abs(vTrack.clips[c2].start.seconds - job.start) < 0.05) {
                        nuevoClip = vTrack.clips[c2];
                        break;
                    }
                }

                if (nuevoClip) {
                    // Escalar la imagen al tamano del cuadro.
                    if (escalarCuadro) {
                        try { nuevoClip.setScaleToFrameSize(); } catch (eSc) {}
                    }
                    // Aplicar el siguiente efecto del stack.
                    if (fxArr.length > 0) {
                        var fxName;
                        if (fxAleatorio) {
                            do {
                                fxName = fxArr[Math.floor(Math.random() * fxArr.length)];
                            } while (fxArr.length > 1 && fxName === fxPrev);
                        } else {
                            fxName = fxArr[fxIdx % fxArr.length];
                        }
                        fxIdx++;
                        fxPrev = fxName;
                        var eFx = _aplicarEfecto(nuevoClip, fxName, fxInt);
                        if (eFx === "") { fxOk++; }
                        else { fxFail++; if (errores.length < 3) errores.push("fx: " + eFx); }
                    }
                }
            } catch (eJob) {
                errores.push(eJob.toString());
            }
        }

        var msg = "OK: " + colocadas + "/" + jobs.length + " clips colocados en pista " + idx;
        if (fxArr.length > 0) {
            msg += " | efectos: " + fxOk + " ok" + (fxFail > 0 ? ", " + fxFail + " fallaron" : "");
        }
        if (errores.length > 0) {
            msg += " | " + errores.length + " errores. Ej: " + errores[0];
        }
        return msg;
    } catch (e) {
        return "EXCEPCION: " + e.toString();
    }
}

/**
 * Prueba simple para verificar el puente panel <-> Premiere.
 */
function ping() {
    if (typeof app !== "undefined" && app.project) {
        return "pong — proyecto: " + app.project.name;
    }
    return "pong — sin proyecto";
}
