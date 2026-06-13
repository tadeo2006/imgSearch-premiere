/*
 * main.js — Logica del descargador de imagenes (Fase 2).
 * Port a Node.js de buscar_imagenes.py. Corre dentro del panel CEP (Node integrado).
 *
 * Conserva los comportamientos clave del Python:
 *  1. Orden preservado    -> carpetas numeradas 0001_, 0002_, ...
 *  2. N imagenes por palabra
 *  3. Palabras repetidas  -> imagenes distintas (cache + offset por palabra)
 *  4. Dedup por hash md5  -> nunca se guarda dos veces la misma imagen en una palabra
 *  5. Omitir palabras comunes (stopwords es) opcional
 *  6. Buscadores: DuckDuckGo (token vqd + i.js) y Bing (scrape murl)
 *
 * No toca la timeline. Solo escribe archivos en disco.
 */

(function () {
    "use strict";

    var https = require("https");
    var http = require("http");
    var fs = require("fs");
    var path = require("path");
    var crypto = require("crypto");
    var url = require("url");

    var USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    // Marca de version para confirmar que el panel cargo este archivo (no cache viejo).
    var BUILD = "build-13-efectos";

    // Log a archivo en disco (para depurar desde fuera del panel).
    var DEBUG_FILE = null;
    function dbg(msg) {
        try { console.log("[imgSearch] " + msg); } catch (e) {}
        if (DEBUG_FILE) {
            try { fs.appendFileSync(DEBUG_FILE, msg + "\r\n"); } catch (e) {}
        }
    }

    // ---- Stopwords en espanol (del handoff) --------------------------------
    var STOPWORDS = new Set([
        "el","la","los","las","un","una","unos","unas","de","del","al","a","ante",
        "con","contra","para","por","segun","sin","so","sobre","tras","y","e","o","u",
        "que","en","se","su","sus","le","les","lo","me","te","nos","es","son","fue",
        "ser","era","esta","este","esto","estos","estas","mi","tu","yo","si","no","ya",
        "muy","mas","como","pero","porque","cuando","donde","hay","ha","han","he","ese",
        "esa","esos","esas"
    ]);

    // ---- Utilidades de texto -----------------------------------------------

    // Quita acentos (marcas diacriticas combinantes U+0300..U+036F).
    function stripAccents(s) {
        return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
    }

    // Divide el texto en palabras en el orden de aparicion.
    function tokenize(text) {
        var matches = text
            .toLowerCase()
            .match(/[a-zñáéíóúü0-9]+/gi);
        return matches || [];
    }

    // Nombre de carpeta/archivo seguro para Windows.
    function cleanName(word) {
        var s = stripAccents(word).toLowerCase();
        s = s.replace(/[^a-z0-9_-]/g, "");
        return s || "palabra";
    }

    function pad4(n) {
        var s = "" + n;
        while (s.length < 4) s = "0" + s;
        return s;
    }

    function pad2(n) {
        return n < 10 ? "0" + n : "" + n;
    }

    // ---- HTTP --------------------------------------------------------------

    // GET que sigue redirecciones y devuelve { statusCode, headers, body:Buffer }.
    function httpGet(targetUrl, extraHeaders, maxRedirects) {
        if (maxRedirects === undefined) maxRedirects = 5;
        return new Promise(function (resolve, reject) {
            var parsed = url.parse(targetUrl);
            var lib = parsed.protocol === "http:" ? http : https;
            var headers = Object.assign(
                {
                    "User-Agent": USER_AGENT,
                    "Accept": "*/*",
                    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"
                },
                extraHeaders || {}
            );
            var req = lib.get(
                {
                    protocol: parsed.protocol,
                    hostname: parsed.hostname,
                    port: parsed.port,
                    path: parsed.path,
                    headers: headers
                },
                function (res) {
                    if (
                        res.statusCode >= 300 &&
                        res.statusCode < 400 &&
                        res.headers.location &&
                        maxRedirects > 0
                    ) {
                        res.resume();
                        var next = url.resolve(targetUrl, res.headers.location);
                        httpGet(next, extraHeaders, maxRedirects - 1).then(resolve, reject);
                        return;
                    }
                    var chunks = [];
                    res.on("data", function (c) { chunks.push(c); });
                    res.on("end", function () {
                        resolve({
                            statusCode: res.statusCode,
                            headers: res.headers,
                            body: Buffer.concat(chunks)
                        });
                    });
                }
            );
            req.setTimeout(20000, function () {
                req.destroy(new Error("timeout (20s)"));
            });
            req.on("error", reject);
        });
    }

    // ---- Buscador: DuckDuckGo ----------------------------------------------

    function getVqd(query) {
        var u = "https://duckduckgo.com/?q=" + encodeURIComponent(query) +
                "&iax=images&ia=images";
        return httpGet(u).then(function (res) {
            var html = res.body.toString("utf8");
            var m =
                html.match(/vqd=["']([^"']+)["']/) ||
                html.match(/vqd=([\d-]+)\&/) ||
                html.match(/"vqd":"([^"]+)"/);
            if (!m) throw new Error("no se pudo obtener vqd de DuckDuckGo");
            return m[1];
        });
    }

    function searchDuckDuckGo(query, needed) {
        return getVqd(query).then(function (vqd) {
            var results = [];
            var seenUrls = new Set();

            function fetchPage(sParam) {
                var u =
                    "https://duckduckgo.com/i.js?l=es-es&o=json&q=" +
                    encodeURIComponent(query) +
                    "&vqd=" + encodeURIComponent(vqd) +
                    "&f=,,,&p=1" +
                    (sParam ? "&s=" + sParam : "");
                return httpGet(u, {
                    "Referer": "https://duckduckgo.com/",
                    "Accept": "application/json, text/javascript, */*; q=0.01",
                    "X-Requested-With": "XMLHttpRequest"
                }).then(function (res) {
                    var data;
                    try {
                        data = JSON.parse(res.body.toString("utf8"));
                    } catch (e) {
                        return results;
                    }
                    (data.results || []).forEach(function (r) {
                        if (r.image && !seenUrls.has(r.image)) {
                            seenUrls.add(r.image);
                            results.push(r.image);
                        }
                    });
                    if (results.length >= needed || data.next == null) {
                        return results;
                    }
                    var sm = ("" + data.next).match(/s=(\d+)/);
                    if (!sm) return results;
                    return fetchPage(sm[1]);
                });
            }

            return fetchPage(null);
        });
    }

    // ---- Buscador: Bing ----------------------------------------------------

    function searchBing(query, needed) {
        var results = [];
        var seenUrls = new Set();

        function fetchPage(first) {
            var u =
                "https://www.bing.com/images/search?q=" +
                encodeURIComponent(query) +
                "&form=HDRSC2&first=" + first;
            return httpGet(u).then(function (res) {
                var html = res.body.toString("utf8");
                var re = /murl&quot;:&quot;(.*?)&quot;/g;
                var m;
                var added = 0;
                while ((m = re.exec(html)) !== null) {
                    var imgUrl = m[1]
                        .replace(/&amp;/g, "&")
                        .replace(/\\u002f/g, "/");
                    if (imgUrl && !seenUrls.has(imgUrl)) {
                        seenUrls.add(imgUrl);
                        results.push(imgUrl);
                        added++;
                    }
                }
                dbg("  Bing first=" + first + " status=" + res.statusCode +
                    " htmlLen=" + html.length + " murlEnPagina=" + added +
                    " acumulado=" + results.length);
                if (results.length >= needed || added === 0 || first > 300) {
                    return results;
                }
                return fetchPage(first + 35);
            });
        }

        return fetchPage(1);
    }

    // Descarta URLs que no son fotos (iconos vectoriales, favicons).
    function filtrarUrls(urls) {
        return (urls || []).filter(function (u) {
            return !/\.(svg|ico)(\?|#|$)/i.test(u);
        });
    }

    // Busca con el motor elegido; si no trae nada o falla, prueba el otro.
    // (DuckDuckGo a veces devuelve 403 en su endpoint i.js; Bing es el confiable.)
    function search(engine, query, needed) {
        var primary = engine === "bing" ? searchBing : searchDuckDuckGo;
        var fallback = engine === "bing" ? searchDuckDuckGo : searchBing;
        var otroNombre = engine === "bing" ? "duckduckgo" : "bing";
        return primary(query, needed)
            .then(function (urls) {
                urls = filtrarUrls(urls);
                if (urls.length > 0) return urls;
                try { console.log("[imgSearch] " + engine + " sin urls, pruebo " + otroNombre); } catch (e) {}
                return fallback(query, needed).then(filtrarUrls);
            })
            .catch(function (err) {
                try { console.log("[imgSearch] " + engine + " fallo (" + err.message + "), pruebo " + otroNombre); } catch (e) {}
                return fallback(query, needed).then(filtrarUrls);
            });
    }

    // ---- Descarga + hash ---------------------------------------------------

    function downloadToTemp(imageUrl, tempPath, minBytes) {
        minBytes = minBytes || 1024;
        return httpGet(imageUrl, { "Referer": "https://www.bing.com/" }).then(
            function (res) {
                if (res.statusCode !== 200 || res.body.length < minBytes) {
                    throw new Error("descarga invalida (" + res.statusCode +
                        ", " + res.body.length + "b)");
                }
                fs.writeFileSync(tempPath, res.body);
                return { path: tempPath, headers: res.headers };
            }
        );
    }

    function md5File(filePath) {
        var buf = fs.readFileSync(filePath);
        return crypto.createHash("md5").update(buf).digest("hex");
    }

    function extFor(imageUrl, headers) {
        var ct = (headers["content-type"] || "").toLowerCase();
        if (ct.indexOf("png") !== -1) return ".png";
        if (ct.indexOf("gif") !== -1) return ".gif";
        if (ct.indexOf("webp") !== -1) return ".webp";
        if (ct.indexOf("jpeg") !== -1 || ct.indexOf("jpg") !== -1) return ".jpg";
        var m = imageUrl.split("?")[0].match(/\.(jpg|jpeg|png|gif|webp)$/i);
        if (m) return "." + m[1].toLowerCase().replace("jpeg", "jpg");
        return ".jpg";
    }

    function ensureDir(dir) {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    }

    // ---- Orquestacion ------------------------------------------------------

    /*
     * opts = { txtPath, perWord, engine, skipStopwords, outputDir }
     * cb = { log: fn(msg), progress: fn(current, total) }   (ambos opcionales)
     * Devuelve Promise<{ outDir, items, total }>
     */
    function run(opts, cb) {
        cb = cb || {};
        function log(m) {
            try { console.log("[imgSearch] " + m); } catch (e) {}
            if (cb.log) cb.log(m);
        }
        function progress(cur, total) {
            if (cb.progress) cb.progress(cur, total);
        }

        return new Promise(function (resolve, reject) {
            try {
                DEBUG_FILE = path.join(opts.outputDir, "imgsearch_debug.log");
                try { fs.writeFileSync(DEBUG_FILE, ""); } catch (e) {}
                dbg("===== " + BUILD + " =====");
                dbg("engine=" + opts.engine + " perWord=" + opts.perWord +
                    " skipStopwords=" + opts.skipStopwords);
                log("Versión: " + BUILD);
                log("Leyendo: " + opts.txtPath);
                var text = fs.readFileSync(opts.txtPath, "utf8");
                var allWords = tokenize(text);
                log("Palabras totales en el texto: " + allWords.length);

                var words = allWords.filter(function (w) {
                    if (!opts.skipStopwords) return true;
                    return !STOPWORDS.has(stripAccents(w));
                });

                if (words.length === 0) {
                    throw new Error("no se encontraron palabras (tras filtrar stopwords)");
                }

                var counts = {};
                words.forEach(function (w) { counts[w] = (counts[w] || 0) + 1; });

                var d = new Date();
                var stamp =
                    d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "_" +
                    pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
                var outDir = path.join(opts.outputDir, "transcripcion_" + stamp);
                ensureDir(outDir);

                log("A procesar: " + words.length + " palabras (" +
                    Object.keys(counts).length + " unicas)");
                log("Salida: " + outDir);
                log("Buscador: " + opts.engine + " | " + opts.perWord + " img/palabra");
                progress(0, words.length);

                var cache = {};
                var seenHashes = {};
                var offset = {};
                var globalNum = 0;
                var items = [];
                var i = 0;

                function nextWord() {
                    if (i >= words.length) {
                        log("FIN. Imagenes guardadas: " + items.length);
                        progress(words.length, words.length);
                        resolve({ outDir: outDir, items: items, total: items.length });
                        return;
                    }
                    var word = words[i];
                    var indice = i + 1;
                    var folder = path.join(outDir, pad4(indice) + "_" + cleanName(word));
                    ensureDir(folder);
                    progress(i, words.length);

                    var ensureCache;
                    if (!cache[word]) {
                        var needed = counts[word] * opts.perWord + 10;
                        var query = opts.extraQuery ? (word + " " + opts.extraQuery) : word;
                        log("[" + indice + "/" + words.length + "] buscando \"" +
                            query + "\"...");
                        ensureCache = search(opts.engine, query, needed).then(function (urls) {
                            cache[word] = urls;
                            seenHashes[word] = new Set();
                            offset[word] = 0;
                            dbg("\"" + word + "\" -> " + urls.length + " urls");
                            log("   " + urls.length + " urls");
                        });
                    } else {
                        ensureCache = Promise.resolve();
                    }

                    ensureCache
                        .then(function () { return saveForWord(word, indice, folder); })
                        .then(function () {
                            i++;
                            setTimeout(nextWord, 0);
                        })
                        .catch(function (err) {
                            log("   ERROR en \"" + word + "\": " + err.message);
                            i++;
                            setTimeout(nextWord, 0);
                        });
                }

                function saveForWord(word, indice, folder) {
                    var urls = cache[word] || [];
                    var saved = 0;

                    function tryNext() {
                        if (saved >= opts.perWord) return Promise.resolve();
                        if (offset[word] >= urls.length) {
                            log("   solo " + saved + "/" + opts.perWord +
                                " para \"" + word + "\"");
                            return Promise.resolve();
                        }
                        var imageUrl = urls[offset[word]];
                        offset[word]++;
                        var tempPath = path.join(folder, "_tmp_" + offset[word]);

                        return downloadToTemp(imageUrl, tempPath)
                            .then(function (info) {
                                var hash = md5File(tempPath);
                                if (seenHashes[word].has(hash)) {
                                    fs.unlinkSync(tempPath);
                                    return tryNext();
                                }
                                seenHashes[word].add(hash);
                                globalNum++;
                                var ext = extFor(imageUrl, info.headers);
                                var finalPath = path.join(
                                    folder, cleanName(word) + "_" + globalNum + ext
                                );
                                fs.renameSync(tempPath, finalPath);
                                saved++;
                                items.push({ ruta: finalPath, palabra: word, indice: indice });
                                return tryNext();
                            })
                            .catch(function (err) {
                                dbg("  descarga fallo: " + (err && err.message) +
                                    " url=" + imageUrl);
                                try { fs.unlinkSync(tempPath); } catch (e) {}
                                return tryNext();
                            });
                    }

                    return tryNext();
                }

                nextWord();
            } catch (err) {
                log("EXCEPCION: " + err.message);
                reject(err);
            }
        });
    }

    // ---- Parser de .srt ----------------------------------------------------

    // "00:00:02,500" -> 2.5 (segundos)
    function srtTimeToSeconds(t) {
        var m = ("" + t).trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
        if (!m) return 0;
        return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
    }

    // Devuelve [{ start, end, text }] por subtitulo.
    function parseSRT(text) {
        var bloques = text.replace(/\r/g, "").split(/\n\s*\n/);
        var subs = [];
        bloques.forEach(function (b) {
            var lineas = b.split("\n").filter(function (l) {
                return l.trim().length > 0;
            });
            if (lineas.length < 2) return;
            var idxTiempo = -1;
            for (var i = 0; i < lineas.length; i++) {
                if (lineas[i].indexOf("-->") !== -1) { idxTiempo = i; break; }
            }
            if (idxTiempo === -1) return;
            var tm = lineas[idxTiempo].split("-->");
            var start = srtTimeToSeconds(tm[0]);
            var end = srtTimeToSeconds(tm[1]);
            var txt = lineas.slice(idxTiempo + 1).join(" ").trim();
            if (txt.length === 0 || end <= start) return;
            subs.push({ start: start, end: end, text: txt });
        });
        return subs;
    }

    // ---- Orquestacion con tiempos (Fase 4) ---------------------------------

    /*
     * Igual que run(), pero a partir de un .srt: reparte el tiempo de cada
     * frase entre sus palabras y devuelve items con { start, end } en segundos.
     */
    function runTimeline(opts, cb) {
        cb = cb || {};
        function log(m) {
            try { console.log("[imgSearch] " + m); } catch (e) {}
            if (cb.log) cb.log(m);
        }
        function progress(cur, total) { if (cb.progress) cb.progress(cur, total); }

        return new Promise(function (resolve, reject) {
            try {
                DEBUG_FILE = path.join(opts.outputDir, "imgsearch_debug.log");
                try { fs.writeFileSync(DEBUG_FILE, ""); } catch (e) {}
                dbg("===== " + BUILD + " (timeline) =====");

                var text = fs.readFileSync(opts.txtPath, "utf8");
                var subs = parseSRT(text);
                dbg("subtitulos parseados: " + subs.length);
                log("Versión: " + BUILD);
                log("Subtítulos leídos: " + subs.length);
                if (subs.length === 0) {
                    throw new Error("el .srt no tiene subtítulos válidos");
                }

                // Construir slots (uno por imagen) repartiendo el tiempo de la frase.
                var minDur = opts.minDur > 0 ? opts.minDur : 0.6;
                dbg("modo=" + opts.mode + " minDur=" + minDur + " coverAll=" + opts.coverAll);
                var slots = [];
                subs.forEach(function (sub) {
                    var ws = tokenize(sub.text).filter(function (w) {
                        if (!opts.skipStopwords) return true;
                        return !STOPWORDS.has(stripAccents(w));
                    });
                    if (ws.length === 0) return;

                    // Modo "frase": una sola imagen por frase, buscada por la
                    // palabra más larga (suele ser la más significativa).
                    if (opts.mode === "phrase") {
                        var best = ws[0];
                        for (var z = 1; z < ws.length; z++) {
                            if (ws[z].length > best.length) best = ws[z];
                        }
                        ws = [best];
                    }

                    var span = sub.end - sub.start;
                    if (span <= 0) span = 1;

                    var slotsWanted = ws.length * opts.perWord;
                    var nSlots;
                    if (opts.coverAll) {
                        // Cubrir TODAS las palabras: una imagen por palabra,
                        // aunque queden más cortas que la duración mínima.
                        nSlots = slotsWanted;
                    } else {
                        // Respetar la duración mínima descartando las que no entran.
                        var slotsMax = Math.max(1, Math.floor(span / minDur));
                        nSlots = Math.min(slotsWanted, slotsMax);
                    }
                    var dur = span / nSlots;

                    for (var s = 0; s < nSlots; s++) {
                        // Mapea cada slot a una palabra proporcionalmente
                        // (si hay menos slots que palabras, saltea algunas).
                        var w = ws[Math.floor(s * ws.length / nSlots)];
                        slots.push({
                            word: w,
                            start: sub.start + dur * s,
                            end: sub.start + dur * (s + 1)
                        });
                    }
                });
                if (slots.length === 0) {
                    throw new Error("no quedaron palabras tras filtrar stopwords");
                }
                log("Imágenes a colocar: " + slots.length);

                var counts = {};
                slots.forEach(function (s) { counts[s.word] = (counts[s.word] || 0) + 1; });

                var d = new Date();
                var stamp =
                    d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + "_" +
                    pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
                var outDir = path.join(opts.outputDir, "timeline_" + stamp);
                ensureDir(outDir);
                log("Salida: " + outDir);
                progress(0, slots.length);

                var cache = {}, seenHashes = {}, offset = {}, globalNum = 0;
                var items = [], i = 0;

                function nextSlot() {
                    if (i >= slots.length) {
                        dbg("FIN timeline. imagenes: " + items.length);
                        log("FIN. Imágenes descargadas: " + items.length);
                        progress(slots.length, slots.length);
                        resolve({ outDir: outDir, items: items, total: items.length, isTimeline: true });
                        return;
                    }
                    var slot = slots[i];
                    var word = slot.word;
                    var indice = i + 1;
                    var folder = path.join(outDir, pad4(indice) + "_" + cleanName(word));
                    ensureDir(folder);
                    progress(i, slots.length);

                    var ensureCache;
                    if (!cache[word]) {
                        var needed = counts[word] + 10;
                        var query = opts.extraQuery ? (word + " " + opts.extraQuery) : word;
                        log("[" + indice + "/" + slots.length + "] buscando \"" + query + "\"...");
                        ensureCache = search(opts.engine, query, needed).then(function (urls) {
                            cache[word] = urls;
                            seenHashes[word] = new Set();
                            offset[word] = 0;
                            dbg("\"" + word + "\" -> " + urls.length + " urls");
                        });
                    } else {
                        ensureCache = Promise.resolve();
                    }

                    ensureCache
                        .then(function () { return saveOne(slot, indice, folder); })
                        .then(function () { i++; setTimeout(nextSlot, 0); })
                        .catch(function (err) {
                            dbg("ERROR slot " + indice + ": " + err.message);
                            i++; setTimeout(nextSlot, 0);
                        });
                }

                function saveOne(slot, indice, folder) {
                    var word = slot.word;
                    var urls = cache[word] || [];
                    function tryNext() {
                        if (offset[word] >= urls.length) {
                            dbg("  sin imagen distinta para \"" + word + "\" (slot " + indice + ")");
                            return Promise.resolve();
                        }
                        var imageUrl = urls[offset[word]];
                        offset[word]++;
                        var tempPath = path.join(folder, "_tmp_" + offset[word]);
                        // Si "filtrar chicas" esta on, exige al menos ~12KB (descarta iconos).
                        var minBytes = opts.filterSmall ? 12000 : 1024;
                        return downloadToTemp(imageUrl, tempPath, minBytes)
                            .then(function (info) {
                                var hash = md5File(tempPath);
                                if (seenHashes[word].has(hash)) {
                                    fs.unlinkSync(tempPath);
                                    return tryNext();
                                }
                                seenHashes[word].add(hash);
                                globalNum++;
                                var ext = extFor(imageUrl, info.headers);
                                var finalPath = path.join(folder, cleanName(word) + "_" + globalNum + ext);
                                fs.renameSync(tempPath, finalPath);
                                items.push({
                                    ruta: finalPath, palabra: word, indice: indice,
                                    start: slot.start, end: slot.end
                                });
                                return;
                            })
                            .catch(function (err) {
                                dbg("  descarga fallo: " + (err && err.message));
                                try { fs.unlinkSync(tempPath); } catch (e) {}
                                return tryNext();
                            });
                    }
                    return tryNext();
                }

                nextSlot();
            } catch (err) {
                dbg("EXCEPCION timeline: " + err.message);
                reject(err);
            }
        });
    }

    // ---- Export al panel ---------------------------------------------------
    window.ImgSearch = {
        run: run,
        runTimeline: runTimeline,
        parseSRT: parseSRT,
        tokenize: tokenize,
        search: search,
        STOPWORDS: STOPWORDS
    };
    try { console.log("[imgSearch] main.js cargado OK"); } catch (e) {}
})();
