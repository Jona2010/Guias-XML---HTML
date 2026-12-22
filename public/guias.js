function iconoGuia(tipo) {
    return `<svg class="guia-ui-icon ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#${tipo}"></use></svg>`;
}
// ============================================================
// CONFIGURACIÓN
// ============================================================
const API_URL = "";

// ============================================================
// SESIÓN INTELLIALL DESKTOP
// ============================================================

const usuarioRaw =
    sessionStorage.getItem(
        "auth_usuario"
    );

const authToken =
    sessionStorage.getItem(
        "auth_token"
    );


let usuarioActual =
    null;


if (usuarioRaw) {

    try {

        usuarioActual =
            JSON.parse(
                usuarioRaw
            );

    } catch (error) {

        console.error(
            "No se pudo leer el usuario:",
            error
        );

    }

}

const UBL = {
    cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
    cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
};

// ============================================================
// VARIABLES GLOBALES
// ============================================================
let pagina = 0;
const limite = 10;
let totalGuiasHistorial = 0;
let solicitudHistorial = 0;
let paginaHistorialRenderizada = -1;
let totalPaginasHistorial = 1;
let buscando = false;
let ultimaGuiaCargada = null;
let hayMasPaginas = true;
let guiaSeleccionadaId = null;
let cargaGuiaActual = null;
let debounceTimer = null;
let ordenPeticionesBD = 0;
let tokenFiltroFecha = 0;
let rangoFechaAplicado = null;
let tokenBusquedaAvanzada = 0;
let busquedaController = null;
let tokenBusqueda = 0;

// NUEVAS VARIABLES PARA ORDENAMIENTO
let resultadosBusqueda = [];
let textoBusquedaActual = '';
let ordenDireccion = 'desc'; // 'asc' o 'desc'

// ============================================================
// BÚSQUEDA AVANZADA
// ============================================================
let resultadosBusquedaAvanzada = [];
let paginaAvanzada = 0;
let guiasSeleccionadasAvanzadas = new Set();
let filtrosBusquedaAvanzadaActuales = {};
let busquedaAvanzadaActiva = false;

// ============================================================
// HELPERS XML
// ============================================================
function first(parent, ns, tag) {
    if (!parent) return null;
    return parent.getElementsByTagNameNS(ns, tag)[0] || null;
}
function val(parent, ns, tag) {
    const e = first(parent, ns, tag);
    return e ? e.textContent.trim() : "";
}
function attr(parent, ns, tag, att) {
    const e = first(parent, ns, tag);
    return e ? e.getAttribute(att) || "" : "";
}

// ============================================================
// FETCH SEGURO
// ============================================================
async function fetchJSON(url, options = {}) {
    const orden = ++ordenPeticionesBD;
    if (typeof iniciarPeticionBD === "function") iniciarPeticionBD(orden);
    const respuesta = await leerRespuestaJSON(url, options);
    if (typeof actualizarConexionBD === "function") actualizarConexionBD(orden, respuesta);
    return respuesta;
}

async function leerRespuestaJSON(url, options) {
    try {
        const res = await fetch(url, options);
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
            return { ok: false, status: res.status, data: null, error: `Respuesta inválida (HTTP ${res.status})` };
        }
        const data = await res.json();
        if (!res.ok || data?.ok === false) {
            const error = res.status >= 500 ? "El servidor no pudo completar la operación. Inténtalo de nuevo." :
                data?.mensaje || `Error HTTP ${res.status}`;
            return { ok: false, status: res.status, data, error };
        }
        return { ok: res.ok, status: res.status, data, error: null };
    } catch (err) {
        if (err.name === "AbortError") {
            return { ok: false, status: 0, data: null, error: "__ABORTED__" };
        }
        return { ok: false, status: 0, data: null, error: "❌ No se pudo conectar con el servidor." };
    }
}

// ============================================================
// LEER XML
// ============================================================
function leerRucParte(parte) {
    // Solo identificaciones de la empresa, nunca ID de domicilio o de contacto.
    const hijos = (nodo, ns, nombre) => Array.from(nodo?.children || [])
        .filter(hijo => hijo.namespaceURI === ns && hijo.localName === nombre);
    const documentos = hijos(parte, UBL.cac, "Party")
        .flatMap(party => hijos(party, UBL.cac, "PartyIdentification"))
        .flatMap(id => hijos(id, UBL.cbc, "ID"));
    const declarados = documentos.filter(id => id.getAttribute("schemeID")?.trim() === "6");
    // Algunos XML históricos solo incluyen un ID, sin atributo de tipo.
    const candidatos = declarados.length ? declarados :
        documentos.filter(id => documentos.length === 1 && !id.getAttribute("schemeID")?.trim());
    const valores = new Set(candidatos.map(id => id.textContent.trim()));
    const [ruc] = valores;
    return valores.size === 1 && /^\d{11}$/.test(ruc) ? ruc : null;
}

async function leerArchivoGuiaXML(archivo) {
    const xml = new DOMParser().parseFromString(await archivo.text(), "text/xml");
    if (xml.querySelector("parsererror")) throw new Error("El archivo XML está malformado.");

    const raiz = xml.documentElement;
    if (raiz?.localName !== "DespatchAdvice" ||
        raiz.namespaceURI !== "urn:oasis:names:specification:ubl:schema:xsd:DespatchAdvice-2") {
        throw new Error("Selecciona una guía de remisión UBL.");
    }

    function datoPrincipal(nombre) {
        const nodo = Array.from(raiz.children).find(
            hijo => hijo.namespaceURI === UBL.cbc && hijo.localName === nombre
        );
        return nodo?.textContent.trim() || "";
    }

    const remitente = first(raiz, UBL.cac, "DespatchSupplierParty");
    const destinatario = first(raiz, UBL.cac, "DeliveryCustomerParty");
    const envio = first(raiz, UBL.cac, "Shipment");
    const etapa = first(envio, UBL.cac, "ShipmentStage");
    const periodo = first(etapa, UBL.cac, "TransitPeriod");
    const entrega = first(raiz, UBL.cac, "DeliveryAddress");
    const salida = first(raiz, UBL.cac, "DespatchAddress");
    const items = Array.from(raiz.getElementsByTagNameNS(UBL.cac, "DespatchLine"), linea => {
        const item = first(linea, UBL.cac, "Item");
        const codigo = ["SellersItemIdentification", "BuyersItemIdentification", "StandardItemIdentification"]
            .map(tipo => val(first(item, UBL.cac, tipo), UBL.cbc, "ID"))
            .find(Boolean);
        const nombre = val(item, UBL.cbc, "Name");
        const detalle = val(item, UBL.cbc, "Description");
        const descripcion = [nombre, detalle].find(texto => texto && !texto.toLowerCase().includes("indicador")) ||
            val(linea, UBL.cbc, "Name") || val(linea, UBL.cbc, "Description") || "Item sin descripción";

        return {
            linea: val(linea, UBL.cbc, "ID"),
            codigo_bien: codigo || null,
            descripcion,
            cantidad: val(linea, UBL.cbc, "DeliveredQuantity"),
            unidad: attr(linea, UBL.cbc, "DeliveredQuantity", "unitCode")
        };
    });

    return {
        numero: datoPrincipal("ID"),
        fecha_emision: datoPrincipal("IssueDate"),
        hora_emision: datoPrincipal("IssueTime"),
        placa: val(etapa, UBL.cbc, "LicensePlateID"),
        fecha_inicio_traslado: val(periodo, UBL.cbc, "StartDate") || null,
        remitente: {
            ruc: leerRucParte(remitente),
            razon_social: val(remitente, UBL.cbc, "RegistrationName")
        },
        destinatario: {
            ruc: leerRucParte(destinatario),
            nombre: val(destinatario, UBL.cbc, "RegistrationName")
        },
        traslado: {
            motivo: val(envio, UBL.cbc, "HandlingInstructions"),
            peso_total: val(envio, UBL.cbc, "GrossWeightMeasure"),
            unidad_peso: attr(envio, UBL.cbc, "GrossWeightMeasure", "unitCode")
        },
        llegada: { direccion: val(entrega, UBL.cbc, "Line") },
        partida: { direccion: val(salida, UBL.cbc, "Line") },
        items
    };
}

function configurarImportacionXML() {
    const dialogo = document.getElementById("importar-xml");
    const archivo = document.getElementById("xmlfile");
    const elegir = document.getElementById("elegir-xml");
    const quitar = document.getElementById("quitar-xml");
    const procesar = document.getElementById("procesar-xml");
    const zona = document.getElementById("zona-xml");
    const datos = document.getElementById("datos-xml");
    const error = document.getElementById("error-xml");
    const estado = document.getElementById("estado-xml");
    const cierres = dialogo.querySelectorAll("[data-cerrar-xml]");
    const textoBoton = procesar.innerHTML;
    let revision;
    let guia;
    let guardando = false;

    function reiniciar() {
        revision?.abort();
        guia = null;
        archivo.value = "";
        procesar.disabled = true;
        error.textContent = "";
        estado.textContent = "";
        datos.replaceChildren();
        zona.classList.remove("arrastrando");
        zona.hidden = document.getElementById("nota-xml").hidden = false;
        document.getElementById("revision-xml").hidden = true;
    }

    function mostrarDatos(g) {
        const peso = g.traslado.peso_total;
        const unidad = g.traslado.unidad_peso;
        const carga = g.items.length === 1 ? "1 bien" : g.items.length + " bienes";
        for (const [nombre, valor] of [
            ["Guía", g.numero], ["Emisión", formatearFecha(g.fecha_emision)],
            ["Remitente", g.remitente.razon_social], ["Destinatario", g.destinatario.nombre],
            ["Carga", peso ? carga + " · " + peso + " " + (unidad === "KGM" ? "kg" : unidad) : carga]
        ]) {
            const etiqueta = document.createElement("dt");
            const detalle = document.createElement("dd");
            etiqueta.textContent = nombre;
            detalle.textContent = valor;
            datos.append(etiqueta, detalle);
        }
    }

    async function revisar(archivos) {
        if (guardando || !archivos.length) return;
        const [file] = archivos;
        const varios = archivos.length > 1;
        reiniciar();
        if (varios || !/\.xml$/i.test(file.name)) {
            error.textContent = "Selecciona un solo archivo en formato XML.";
            return;
        }
        revision = new AbortController();
        const { signal } = revision;
        zona.hidden = document.getElementById("nota-xml").hidden = true;
        document.getElementById("revision-xml").hidden = false;
        document.getElementById("nombre-xml").textContent = file.name;
        estado.textContent = "Leyendo XML…";
        quitar.focus();
        try {
            const g = await leerArchivoGuiaXML(file);
            if (signal.aborted) return;
            const problema = validarGuia(g);
            if (problema) throw new Error(problema);
            mostrarDatos(g);
            estado.textContent = "Comprobando el historial…";
            const respuesta = await fetchJSON(`${API_URL}/guias/existe?numero=${encodeURIComponent(g.numero)}`,
                { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: "no-store" });
            if (signal.aborted) return;
            if (!respuesta.ok || typeof respuesta.data?.existe !== "boolean") {
                throw new Error("No se pudo consultar el historial. Quita el archivo y vuelve a seleccionarlo.");
            }
            if (respuesta.data.existe) throw new Error(`La guía ${g.numero} ya está registrada.`);
            guia = g;
            estado.innerHTML = iconoGuia("confirmar") + " XML listo para procesar";
            procesar.disabled = false;
        } catch (e) {
            if (signal.aborted) return;
            estado.textContent = "";
            error.textContent = e.message || "No se pudo leer el XML.";
        }
    }

    function abrir() {
        reiniciar();
        dialogo.showModal();
        dialogo.scrollTop = 0;
    }
    document.getElementById("abrir-importacion-movil").addEventListener("click", abrir);
    document.getElementById("resumen-importar")?.addEventListener("click", abrir);
    cierres.forEach(b => b.addEventListener("click", () => dialogo.close()));
    dialogo.addEventListener("cancel", e => { if (guardando) e.preventDefault(); });
    dialogo.addEventListener("close", reiniciar);
    elegir.addEventListener("click", () => archivo.click());
    archivo.addEventListener("change", () => revisar(archivo.files));
    quitar.addEventListener("click", () => { reiniciar(); elegir.focus(); });
    dialogo.addEventListener("dragover", e => {
        e.preventDefault();
        if (!zona.hidden) zona.classList.add("arrastrando");
    });
    dialogo.addEventListener("dragleave", e => {
        if (!dialogo.contains(e.relatedTarget)) zona.classList.remove("arrastrando");
    });
    dialogo.addEventListener("drop", e => {
        e.preventDefault();
        zona.classList.remove("arrastrando");
        if (!zona.hidden) revisar(e.dataTransfer.files);
    });

    procesar.addEventListener("click", async () => {
        if (guardando || !guia) return;
        const g = guia;
        guardando = true;
        error.textContent = "";
        estado.textContent = "Guardando en el historial…";
        for (const b of [procesar, quitar, ...cierres]) b.disabled = true;
        procesar.setAttribute("aria-busy", "true");
        procesar.innerHTML = iconoGuia("cargando") + " Procesando…";
        const respuesta = await enviarGuiaXML(g, AbortSignal.timeout(30000));
        guardando = false;
        for (const b of [quitar, ...cierres]) b.disabled = false;
        procesar.removeAttribute("aria-busy");
        procesar.innerHTML = textoBoton;
        if (!respuesta.ok || !respuesta.data?.ok) {
            estado.textContent = "";
            error.textContent = respuesta.status === 0
                ? "No se pudo confirmar el guardado. Comprueba el historial antes de reintentar."
                : respuesta.error || "No se pudo guardar la guía.";
            procesar.disabled = respuesta.status === 409;
            return;
        }
        cacheBusqueda.clear();
        paginaHistorialRenderizada = -1;
        dialogo.close();
        cancelarCargaGuia();
        mostrarGuiaBonita(g);
        guiaSeleccionadaId = null;
        actualizarGuiaSeleccionada();
        mostrarAlerta(`Guía ${g.numero} guardada correctamente`, "success");
        if (!buscando) await mostrarHistorial();
    });
}


async function leerGuia() {
    const file = document.getElementById("xmlfile").files[0];
    if (!file) { mostrarAlerta("Selecciona la guía XML", "error"); return; }

    const boton = document.querySelector('[data-guia-accion="leerGuia"]');
    if (boton.disabled) return;
    const contenido = boton.innerHTML;
    const inicioProcesamiento = performance.now();
    boton.disabled = true;
    boton.setAttribute("aria-busy", "true");
    boton.innerHTML = `${iconoGuia("cargando")} Procesando XML…`;
    try {
        const guia = await leerArchivoGuiaXML(file);

        console.log(
            "📅 Fechas XML:",
            {
                numero:
                    guia.numero,

                fecha_emision:
                    guia.fecha_emision,

                hora_emision:
                    guia.hora_emision,

                fecha_inicio_traslado:
                    guia.fecha_inicio_traslado
            }
        );

        const errorValidacion = validarGuia(guia);
        if (errorValidacion) { mostrarAlerta(errorValidacion, "error"); return; }
        console.log(`📄 ${guia.numero} → ${guia.items.length} items`);
        cancelarCargaGuia();
        mostrarGuiaBonita(guia);
        guiaSeleccionadaId = null;
        actualizarGuiaSeleccionada();
        await guardarGuia(guia);
        if (!buscando) await mostrarHistorial();
    } catch (error) {
        console.error("Error al procesar XML:", error);
        mostrarAlerta(error.message || "No se pudo procesar el archivo XML.", "error");
    } finally {
        // Keep short operations visible for one cycle of feedback.
        const tiempoRestante = 650 - (performance.now() - inicioProcesamiento);
        if (tiempoRestante > 0) await new Promise(resolve => setTimeout(resolve, tiempoRestante));
        boton.disabled = false;
        boton.removeAttribute("aria-busy");
        boton.innerHTML = contenido;
    }
}

// ============================================================
// MOSTRAR GUÍA (VERSIÓN MEJORADA)
// ============================================================
function configurarFiltroBienes(visor, items, busqueda) {
    const campo = visor.querySelector("#buscar-bien");
    const estado = visor.querySelector("#guia-bienes-estado");
    const boton = visor.querySelector("#guia-bienes-toggle");
    const filas = visor.querySelectorAll("#guia-tabla-items tbody tr");
    let soloCoincidencias = true;

    function actualizar() {
        const texto = campo.value.trim();
        const termino = normalizarBusquedaRapida(texto);
        let cantidad = 0;
        items.forEach((item, i) => {
            const fila = filas[i];
            const coincide = coincideBien(item, termino);
            if (coincide) cantidad++;
            fila.hidden = Boolean(termino && soloCoincidencias && !coincide);
            fila.querySelector(".codigo-bien").innerHTML = resaltarTexto(item.codigo_bien || "-", termino);
            fila.querySelector(".item-descripcion").innerHTML = resaltarTexto(item.descripcion || "-", termino);
        });
        estado.parentElement.hidden = !termino;
        estado.textContent = soloCoincidencias
            ? `${cantidad} de ${items.length} bienes coinciden con «${texto}»`
            : `Mostrando los ${items.length} bienes · ${cantidad} coinciden con «${texto}»`;
        boton.hidden = cantidad === items.length;
        boton.textContent = soloCoincidencias ? "Ver todos los bienes" : "Ver solo las coincidencias";
    }
    campo.disabled = !items.length;
    campo.addEventListener("input", () => { soloCoincidencias = true; actualizar(); });
    boton.addEventListener("click", () => { soloCoincidencias = !soloCoincidencias; actualizar(); });
    // Una coincidencia de cliente o ruta no debe ocultar la lista de bienes.
    if (busqueda && items.some(item => coincideBien(item, normalizarBusquedaRapida(busqueda)))) {
        campo.value = busqueda;
        actualizar();
    }
}

function mostrarGuiaBonita(g, textoBusqueda = "") {
    const mostrarRuc = ruc => ruc && ruc !== "-" ? `<small class="guia-ruc">RUC ${escapeHtml(ruc)}</small>` : "";
    const totalBienes = g.items.length;
    let html = `
    <div class="guia-card">

        <div class="guia-header">

            <h3>
                ${iconoGuia('documento')} ${escapeHtml(g.numero || "Sin número")}

                <small>
                    ${iconoGuia("fecha")} Emisión:
                    ${escapeHtml(formatearFecha(g.fecha_emision))}
                    ${escapeHtml(g.hora_emision || "")}
                </small>
            </h3>

        </div>

        <div class="guia-meta">
            <div class="guia-meta-item">
                <label>${iconoGuia("persona")} Remitente</label>
                <span>${escapeHtml(g.remitente.razon_social)}</span>
                ${mostrarRuc(g.remitente.ruc)}
            </div>
            <div class="guia-meta-item">
                <label>${iconoGuia("persona")} Destinatario</label>
                <span>${escapeHtml(g.destinatario.nombre)}</span>
                ${mostrarRuc(g.destinatario.ruc)}
            </div>
            <div class="guia-meta-item">
                <label>${iconoGuia("motivo")} Motivo de traslado</label>
                <span>${escapeHtml(g.traslado.motivo || "No especificado")}</span>
            </div>
            <div class="guia-meta-item">
                <label>${iconoGuia("peso")} Peso total</label>
                <span>${escapeHtml(g.traslado.peso_total || "0")} kg</span>
            </div>
            <div class="guia-meta-item">
                <label>
                    ${iconoGuia("fecha")} Inicio de traslado
                </label>

                <span>
                    ${escapeHtml(g.fecha_inicio_traslado
                        ? formatearFecha(g.fecha_inicio_traslado)
                        : "No registrado")}
                </span>
            </div>

        </div>

        <div class="guia-direcciones">
            <div class="direccion-block">
                <span class="icon">${iconoGuia('partida')}</span>
                <div class="content">
                    <div class="label">Punto de partida</div>
                    <div class="direccion-texto">${escapeHtml(g.partida?.direccion || "No disponible")}</div>
                </div>
            </div>
            <div class="direccion-block">
                <span class="icon">${iconoGuia('llegada')}</span>
                <div class="content">
                    <div class="label">Punto de llegada</div>
                    <div class="direccion-texto">${escapeHtml(g.llegada?.direccion || "No disponible")}</div>
                </div>
            </div>
        </div>

        <div class="pro-bienes">
            <div class="guia-items-title">Bienes transportados <span>${totalBienes}</span></div>
            <label>${iconoGuia("buscar")}
                <input id="buscar-bien" type="search" placeholder="Buscar en la guía"
                    aria-label="Buscar por código o descripción en esta guía" aria-controls="guia-tabla-items">
            </label>
        </div>
        <div class="guia-bienes-busqueda" hidden>
            <span id="guia-bienes-estado" role="status"></span>
            <button type="button" class="btn-orden" id="guia-bienes-toggle"
                aria-controls="guia-tabla-items">Ver todos los bienes</button>
        </div>
        <table class="tabla-items" id="guia-tabla-items" role="table">
            <thead role="rowgroup">
                <tr role="row">
                    <th>#</th>
                    <th>Código de Bien</th>
                    <th>Descripción</th>
                    <th><abbr title="Cantidad">Cant.</abbr></th>
                    <th>Unidad</th>
                </tr>
            </thead>
            <tbody role="rowgroup">`;

    if (g.items.length === 0) {
        html += `<tr role="row"><td role="cell" colspan="5" class="guia-items-vacio">No hay items registrados</td></tr>`;
    } else {
        g.items.forEach((item, idx) => {
            html += `
            <tr role="row">
                <td role="cell" data-campo="Línea" class="guia-item-centrado">${escapeHtml(item.linea ?? idx + 1)}</td>
                <td role="cell" data-campo="Código de bien">
                    <span class="codigo-bien">${escapeHtml(item.codigo_bien || "-")}</span>
                </td>
                <td role="cell" class="item-descripcion" data-campo="Descripción">${escapeHtml(item.descripcion || "-")}</td>
                <td role="cell" data-campo="Cantidad" class="guia-item-centrado">${escapeHtml(item.cantidad ?? "-")}</td>
                <td role="cell" data-campo="Unidad" class="guia-item-centrado">${escapeHtml(item.unidad || "-")}</td>
            </tr>`;
        });
    }

    html += `</tbody></table></div>`;
    const salida = document.getElementById("salida");
    salida.innerHTML = html;

    configurarFiltroBienes(salida, g.items, textoBusqueda);
    document.getElementById("pdf-area").scrollTop = 0;
    ultimaGuiaCargada = g;


    // ========================================================
    // ACTUALIZAR TARJETA SUPERIOR "GUÍA ACTUAL"
    // ========================================================

    actualizarBarraGuiaActual(g);
    mostrarDetalleMovil();
}

// ============================================================
// GUARDAR EN BD
// ============================================================
async function guardarGuia(g) {
    const { data, error } = await enviarGuiaXML(g);
    if (error || !data?.ok) {
        mostrarAlerta(error || "No se pudo guardar la guía.", "error");
        return;
    }
    mostrarAlerta(`✅ Guía ${g.numero} guardada correctamente`, "success");
}

function enviarGuiaXML(g, signal) {
    cacheBusqueda.clear();
    return fetchJSON(`${API_URL}/guardar-guia`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: JSON.stringify(g)
    });

}

// ============================================================
// VER GUIA POR ID
// ============================================================
function cancelarCargaGuia() {
    cargaGuiaActual?.abort();
    cargaGuiaActual = null;
    document.getElementById("panel-guia").removeAttribute("aria-busy");
}

async function verGuiaPorId(id, textoBusqueda = "") {
    if (!Number.isSafeInteger(id) || id <= 0) return;
    cancelarCargaGuia();
    const carga = new AbortController();
    cargaGuiaActual = carga;
    const visor = document.getElementById("panel-guia");
    visor.setAttribute("aria-busy", "true");
    try {
        const response = await fetchJSON(`${API_URL}/guias/${id}`, { signal: carga.signal });
        if (cargaGuiaActual !== carga) return;
        if (response.error) {
            mostrarAlerta(response.error, "error");
            return;
        }
        const payload = response.data;
        if (!payload?.ok || !payload.data) {
            mostrarAlerta(payload?.mensaje || "Guía no encontrada.", "error");
            return;
        }
        const g = payload.data;

        let items = [];
        if (Array.isArray(g.items)) {
            items = g.items;
        } else if (typeof g.items === "string") {
            try { items = JSON.parse(g.items); } catch (e) { items = []; }
        }

        const guia = {
            id: g.id ?? id,
            numero:
                g.numero || "",

            fecha_emision:
                g.fecha_emision || "",

            hora_emision:
                g.hora_emision || "",

            fecha_inicio_traslado:
                g.fecha_inicio_traslado || "",
            remitente: {
                ruc: g.remitente_ruc || "-",
                razon_social: g.remitente_nombre || "-"
            },
            destinatario: {
                ruc: g.destinatario_ruc || null,
                nombre: g.destinatario_nombre || "-"
            },
            traslado: {
                motivo: g.motivo || "-",
                peso_total: g.peso_total || "-"
            },
            partida: {
                direccion: g.direccion_partida || ""
            },
            llegada: {
                direccion: g.direccion_llegada || ""
            },
            items: items.map((item, idx) => ({
                linea: item.linea || idx + 1,
                codigo_bien: item.codigo_bien || "-",
                descripcion: item.descripcion || "-",
                cantidad: item.cantidad ?? "-",
                unidad: item.unidad || "-"
            }))
        };

        mostrarGuiaBonita(guia, textoBusqueda);
        registrarReciente(id, guia);
        guiaSeleccionadaId = id;
        actualizarGuiaSeleccionada();
    } finally {
        if (cargaGuiaActual === carga) {
            cargaGuiaActual = null;
            visor.removeAttribute("aria-busy");
        }
    }
}

function actualizarGuiaSeleccionada(raiz = document) {
    for (const control of raiz.querySelectorAll("[data-guia-id], [data-ver-guia]")) {
        const id = Number(control.dataset.guiaId ?? control.dataset.verGuia);
        const activa = id === guiaSeleccionadaId;
        control.classList.toggle("fila-activa", activa);
        if (activa) control.setAttribute("aria-current", "true");
        else control.removeAttribute("aria-current");
    }
}

// ============================================================
// PAGINACIÓN NUMERADA DEL HISTORIAL
// BLOQUES: 1-5, 6-10, 11-15...
// ============================================================
function generarPaginacionHistorial() {

    if (!totalGuiasHistorial) {
        return "";
    }


    const paginaActual =
        pagina + 1;


    const paginasPorBloque =
        5;


    // Ejemplo:
    // página 1 -> bloque 0 -> 1 al 5
    // página 6 -> bloque 1 -> 6 al 10
    const bloqueActual =
        Math.floor(
            (paginaActual - 1) /
            paginasPorBloque
        );


    const inicioBloque =
        bloqueActual *
        paginasPorBloque +
        1;


    const finBloque =
        Math.min(
            inicioBloque +
            paginasPorBloque -
            1,
            totalPaginasHistorial
        );


    let botonesPaginas = "";


    for (
        let numero = inicioBloque;
        numero <= finBloque;
        numero++
    ) {

        botonesPaginas += `

            <button
                type="button"
                class="
                    pagina-btn
                    ${
                        numero === paginaActual
                            ? "activa"
                            : ""
                    }
                "
                data-guia-pagina="${escapeHtml(numero)}"
                aria-label="Ir a la página ${numero}"
                ${
                    numero === paginaActual
                        ? 'aria-current="page"'
                        : ""
                }
            >
                ${numero}
            </button>

        `;

    }

    const cambiaBloqueSiguiente =
        paginaActual === finBloque &&
        finBloque < totalPaginasHistorial;


    const cambiaBloqueAnterior =
        paginaActual === inicioBloque &&
        inicioBloque > 1;

    return `

        <div class="paginacion paginacion-numerada">

            <span class="paginacion-info" role="status">
                <strong class="pagina-escritorio">Página ${paginaActual} de ${totalPaginasHistorial}</strong>
                <span>Guías ${pagina * limite + 1}–${Math.min((pagina + 1) * limite, totalGuiasHistorial)} de ${totalGuiasHistorial}</span>
            </span>


            <div class="paginacion-controls">

                <button
                    type="button"
                    class="
                        btn-icon
                        ${
                            cambiaBloqueAnterior
                                ? "cambio-bloque"
                                : ""
                        }
                    "
                    data-guia-accion="anteriorPagina"
                    aria-label="${
                        cambiaBloqueAnterior
                            ? "Ir al bloque anterior"
                            : "Página anterior"
                    }"
                    ${
                        paginaActual === 1
                            ? "disabled"
                            : ""
                    }
                >
                    ${iconoGuia(cambiaBloqueAnterior ? "anterior-bloque" : "izquierda")}
                </button>


                 ${inicioBloque > 1 ? `<button type="button" class="pagina-btn" data-guia-pagina="${inicioBloque - 1}" aria-label="Bloque anterior">«</button>` : ""}
                <span class="paginacion-movil">Página ${paginaActual} de ${totalPaginasHistorial}</span>
                ${botonesPaginas}
                ${finBloque < totalPaginasHistorial ? `<button type="button" class="pagina-btn" data-guia-pagina="${finBloque + 1}" aria-label="Bloque siguiente">»</button>` : ""}
                ${finBloque < totalPaginasHistorial - 1 ? `<button type="button" class="pagina-btn ultima-pagina" data-guia-pagina="${totalPaginasHistorial}" aria-label="Última página, ${totalPaginasHistorial}">${totalPaginasHistorial}</button>` : ""}


                <button
                    type="button"
                    class="
                        btn-icon
                        ${
                            cambiaBloqueSiguiente
                                ? "cambio-bloque"
                                : ""
                        }
                    "
                    data-guia-accion="siguientePagina"
                    aria-label="${
                        cambiaBloqueSiguiente
                            ? "Ir al siguiente bloque de páginas"
                            : "Página siguiente"
                    }"
                    ${
                        paginaActual ===
                        totalPaginasHistorial
                            ? "disabled"
                            : ""
                    }
                >
                    ${iconoGuia(cambiaBloqueSiguiente ? "siguiente-bloque" : "derecha")}
                </button>

            </div>

        </div>

    `;
}


// ============================================================
// IR DIRECTAMENTE A UNA PÁGINA
// ============================================================
function irPaginaHistorial(numeroPagina) {

    const nuevaPagina =
        Number(numeroPagina) - 1;


    if (
        !Number.isInteger(nuevaPagina) ||
        nuevaPagina < 0 ||
        nuevaPagina >=
            totalPaginasHistorial
    ) {
        return;
    }


    pagina =
        nuevaPagina;


    mostrarHistorial();
}

// ============================================================
// MOSTRAR HISTORIAL - CORREGIDO CON ORDENAMIENTO
// ============================================================
async function mostrarHistorial() {

    const textoBuscador =
        document
            .getElementById("buscador")
            .value
            .trim();

    if (textoBuscador.length >= 2 || (textoBuscador && buscando) || rangoFechaAplicado || busquedaAvanzadaActiva) {
        return;
    }


    buscando = false;


    const contHistorial =
        document.getElementById(
            "historial-lista"
        );


    const contBuscador =
        document.getElementById(
            "historial-busqueda"
        );


    const contPaginacion =
        document.getElementById(
            "paginacion-guias"
        );


    contHistorial.style.display =
        "block";


    contBuscador.style.display =
        "none";


    contBuscador.innerHTML =
        "";


    if (contPaginacion) {

        contPaginacion.hidden = false;
        contPaginacion.innerHTML =
            "";

    }

    const zonaScroll = contHistorial.closest(".results-scroll-area");
    const conservarScroll = pagina === paginaHistorialRenderizada;
    const cambioDePagina = paginaHistorialRenderizada >= 0 && !conservarScroll;
    const scroll = conservarScroll ? zonaScroll.scrollTop : 0;
    if (!conservarScroll || !contHistorial.querySelector("tbody")) {
        contHistorial.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Cargando...</p></div>`;
    }

    const solicitud = ++solicitudHistorial;
    const paginaConsultada = pagina;
    const { data, error } = await fetchJSON(`${API_URL}/guias?limit=${limite}&offset=${paginaConsultada * limite}`);
    if (solicitud !== solicitudHistorial || buscando) return;

    if (error) {
        contHistorial.innerHTML = `<div class="empty-state"><svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#error"></use></svg><p>${escapeHtml(error)}</p></div>`;
        return;
    }

    if (!data || !data.data) {
        contHistorial.innerHTML = `<div class="empty-state"><svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#carpeta"></use></svg><p>No hay guías registradas</p></div>`;

        if (contPaginacion) {
            contPaginacion.innerHTML = "";
        }

        return;
    }

    const guias =
        data.data;


    totalGuiasHistorial =
        Number(
            data.total || 0
        );


    totalPaginasHistorial =
        Math.max(
            1,
            Number(
                data.totalPaginas || 1
            )
        );


    hayMasPaginas =
        pagina + 1 <
        totalPaginasHistorial;

    actualizarResumenHistorial(guias, totalGuiasHistorial, paginaConsultada, data);

    if (guias.length === 0) {
        contHistorial.innerHTML = `<div class="empty-state"><svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#carpeta"></use></svg><p>No hay guías registradas</p></div>`;
        
        if (contPaginacion) {
            contPaginacion.innerHTML = "";
        }
        
        return;
    }

    // 🔥 CORREGIDO: Ordenar por fecha (más reciente primero) y luego por número de guía
    const guiasOrdenadas =
        guias;

    /*const inicio = (pagina * limite) + 1;
    const fin = inicio + guiasOrdenadas.length - 1;*/

    let html = `
    <table class="historial-tabla" role="table">
        <thead role="rowgroup">
            <tr role="row">
                <th scope="col" style="width:35%;">N° Guía</th>
                <th scope="col" style="width:40%;">Cliente</th>
                <th scope="col" style="width:25%;">Traslado</th>
            </tr>
        </thead>
        <tbody role="rowgroup">
    `;

    guiasOrdenadas.forEach(g => {
        const cliente = g.destinatario_nombre || "—";
        html += `
        <tr role="row" data-id="${escapeHtml(g.id)}" data-guia-id="${escapeHtml(g.id)}" tabindex="0">
            <td role="cell"><span class="guia-numero">${iconoGuia('documento')} ${escapeHtml(g.numero)}</span></td>
            <td role="cell"><span class="guia-cliente" title="${escapeHtml(cliente)}">${escapeHtml(cliente)}</span></td>
            <td role="cell">
                <span class="guia-fecha">
                    ${escapeHtml(formatearFecha(obtenerFechaOperativa(g)))}
                </span>
            </td>
        </tr>`;
    });

    html += `
            </tbody>
        </table>
    `;

    contHistorial.innerHTML = html;
    actualizarGuiaSeleccionada(contHistorial);
    paginaHistorialRenderizada = paginaConsultada;
    zonaScroll.scrollTop = scroll;


    /* ============================================================
    PAGINACIÓN INDEPENDIENTE
    ============================================================ */
    if (contPaginacion) {

        contPaginacion.innerHTML =
            generarPaginacionHistorial();
        const activa = contPaginacion.querySelector('[aria-current="page"]');
        if (cambioDePagina) {
            if (activa) marcarPulsacion(activa);
            enfocarPaginaHistorialMovil();
        }

    }
}

// ============================================================
// BUSCADOR
// ============================================================
const cacheBusqueda = new Map();
let busquedaLimitada = false;

function estadoBusqueda(mensaje = "") {
    const estado = document.getElementById("estado-busqueda");
    if (estado) estado.textContent = mensaje;
}

async function filtrarGuias(usarCache = false) {
    clearTimeout(debounceTimer);
    const input = document.getElementById("buscador");
    const texto = input.value.trim();

    const btnLimpiar = document.getElementById("btn-limpiar");
    const contHistorial = document.getElementById("historial-lista");
    const contBuscador = document.getElementById("historial-busqueda");
    const contPaginacion = document.getElementById("paginacion-guias");

    if (btnLimpiar) {
        btnLimpiar.style.display = texto ? "flex" : "none";
    }

    if (!texto) {
        limpiarBusqueda({ enfocar: false });
        return;
    }

    if (rangoFechaAplicado) limpiarFiltroFecha({ recargar: false });
    if (busquedaAvanzadaActiva) limpiarBusquedaAvanzada({ recargar: false });
    contPaginacion.hidden = true;
    mostrarControlesOrdenamiento(false);
    resultadosBusqueda = [];
    buscando = true;

    if (busquedaController) {
        busquedaController.abort();
    }

    busquedaController = new AbortController();
    const signal = busquedaController.signal;
    const token = ++tokenBusqueda;

    const clave = texto.toLowerCase();
    const anterior = usarCache && cacheBusqueda.get(clave);
    let data, error;
    if (anterior && anterior.vence > Date.now()) {
        data = anterior.data;
    } else {
        estadoBusqueda(`Buscando «${texto}»…`);
        ({ data, error } = await fetchJSON(`${API_URL}/buscar?q=${encodeURIComponent(texto)}`, { signal }));
        if (token !== tokenBusqueda || input.value.trim() !== texto || signal.aborted) return;
        if (!error && data?.data) {
            if (cacheBusqueda.size >= 12) cacheBusqueda.delete(cacheBusqueda.keys().next().value);
            cacheBusqueda.set(clave, { data, vence: Date.now() + 30000 });
        }
    }

    estadoBusqueda();
    contHistorial.style.display = "none";
    contBuscador.style.display = "block";
    contBuscador.closest(".results-scroll-area")?.scrollTo(0, 0);
    busquedaLimitada = Boolean(data?.limitado);

    if (error) {
        contBuscador.innerHTML = `<div class="empty-state"><svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#error"></use></svg><p>${escapeHtml(error)}</p></div>`;
        return;
    }

    if (!data || !data.data || data.data.length === 0) {
        contBuscador.innerHTML = `
            <div class="empty-state">
                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#sin-resultados"></use></svg>
                <p>No encontramos resultados para <strong>"${escapeHtml(texto)}"</strong></p>
            </div>
        `;
        return;
    }

    ordenDireccion = "desc";
    renderResultadosBusqueda(ordenarPorFechaBusqueda(data.data), texto);
}

function normalizarBusquedaRapida(valor) {
    return String(valor ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function coincideBien(item, termino) {
    return Boolean(termino) && [item.descripcion, item.codigo_bien]
        .some(valor => normalizarBusquedaRapida(valor).includes(termino));
}

function normalizarTexto(texto) {
    return (texto || "")
        .toString()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\w\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function resaltarTexto(valor, busqueda) {
    const termino = normalizarBusquedaRapida(busqueda);
    const texto = String(valor ?? "");
    const normalizado = normalizarBusquedaRapida(texto);
    if (!termino || !normalizado.includes(termino)) return escapeHtml(texto);

    // Conservar las tildes originales al marcar las coincidencias
    const posiciones = [];
    for (const parte of texto.matchAll(/[\s\S]\p{M}*/gu)) {
        const final = parte.index + parte[0].length;
        for (let i = 0; i < normalizarBusquedaRapida(parte[0]).length; i++) {
            posiciones.push({ inicio: parte.index, final });
        }
    }

    let html = "";
    let anterior = 0;
    let indice = normalizado.indexOf(termino);
    while (indice !== -1) {
        const inicio = posiciones[indice].inicio;
        const final = posiciones[indice + termino.length - 1].final;
        html += `${escapeHtml(texto.slice(anterior, inicio))}<mark>${escapeHtml(texto.slice(inicio, final))}</mark>`;
        anterior = final;
        indice = normalizado.indexOf(termino, indice + termino.length);
    }
    return html + escapeHtml(texto.slice(anterior));
}

function renderResultadosBusqueda(resultados, texto, limiteVisible = 20) {
    resultadosBusqueda = resultados;
    textoBusquedaActual = texto;
    mostrarControlesOrdenamiento(true);
    actualizarBotonesOrden();

    const contenedor = document.getElementById("historial-busqueda");
    const termino = normalizarBusquedaRapida(texto);
    const totalGuias = resultados.length;
    const resumen = busquedaLimitada ? "Primeras 100 guías · Escribe más para precisar"
        : totalGuias === 1 ? "1 guía encontrada" : `${totalGuias} guías encontradas`;

    const tarjetas = resultados.slice(0, limiteVisible).map(g => {
        const roles = [["Remitente", g.remitente_ruc], ["Destinatario", g.destinatario_ruc]]
            .filter(([, ruc]) => ruc && String(ruc).includes(termino));
        const coincidencias = (g.items || []).filter(item => coincideBien(item, termino));
        const totalBienes = g.cantidad_coincidencias ?? coincidencias.length;
        const rutas = [["partida", g.direccion_partida], ["llegada", g.direccion_llegada]]
            .filter(([, direccion]) => normalizarBusquedaRapida(direccion).includes(termino));

        return `
        <div class="search-result-card" role="button" tabindex="0" data-guia-id="${escapeHtml(g.id)}">
            <div class="search-card-header">
                <span class="numero">${iconoGuia("documento")} ${resaltarTexto(g.numero, termino)}</span>
                <span class="fecha">${escapeHtml(formatearFecha(obtenerFechaOperativa(g)))}</span>
            </div>
            <div class="search-client">
                ${iconoGuia("persona")}
                <span>${resaltarTexto(g.destinatario_nombre || "—", termino)}</span>
            </div>
            ${roles.map(([rol, ruc]) => `<div class="guia-ruc">${rol} · RUC ${resaltarTexto(ruc, termino)}</div>`).join("")}
            ${coincidencias.length ? `<div class="search-items">
                <strong>${iconoGuia("caja")} Bienes coincidentes (${totalBienes})</strong>
                ${coincidencias.slice(0, 2).map(item => `
                    <div class="item-match">
                        ${iconoGuia("confirmar")}
                        <span>${normalizarBusquedaRapida(item.codigo_bien).includes(termino)
                            ? `${resaltarTexto(item.codigo_bien, termino)} · ` : ""}
                            ${resaltarTexto(item.descripcion || "Sin descripción", termino)}</span>
                    </div>
                `).join("")}
                ${totalBienes > 2 ? `<div class="item-more">+${totalBienes - 2} al abrir la guía</div>` : ""}
            </div>` : ""}
            ${rutas.length ? `<div class="search-address">${rutas.map(([tipo, direccion]) => `
                <div class="addr">
                    ${iconoGuia(tipo)}
                    <span class="text">${resaltarTexto(direccion, termino)}</span>
                </div>
            `).join("")}</div>` : ""}
        </div>`;
    }).join("");

    contenedor.innerHTML = `<p class="resumen-busqueda-guias" role="status">${resumen}</p>${tarjetas}`;
    if (totalGuias > limiteVisible) {
        const mas = document.createElement("button");
        mas.type = "button";
        mas.className = "btn-orden";
        mas.textContent = `Mostrar más guías (${limiteVisible} de ${totalGuias})`;
        mas.addEventListener("click", () => {
            renderResultadosBusqueda(resultados, texto, limiteVisible + 20);
            contenedor.querySelectorAll(".search-result-card")[limiteVisible]?.focus({ preventScroll: true });
        });
        contenedor.append(mas);
    }
    actualizarGuiaSeleccionada(contenedor);
}

function ordenarPorFechaBusqueda(guias) {
    const direccion = ordenDireccion === "asc" ? 1 : -1;
    return [...guias].sort((a, b) => direccion * (
        obtenerFechaOperativa(a).localeCompare(obtenerFechaOperativa(b)) || (a.id || 0) - (b.id || 0)
    ));
}

function ordenarResultados() {
    if (resultadosBusqueda.length === 0) return;

    ordenDireccion = ordenDireccion === "asc" ? "desc" : "asc";
    renderResultadosBusqueda(ordenarPorFechaBusqueda(resultadosBusqueda), textoBusquedaActual);
}

function actualizarBotonesOrden() {
    // Remover clases de todos los botones
    document.querySelectorAll('.btn-orden').forEach(btn => {
        btn.classList.remove('activo-asc', 'activo-desc');
    });

    // Botón toggle de dirección
    const btnToggle = document.getElementById('orden-toggle-btn');
    if (btnToggle) {
        btnToggle.classList.remove('activo-asc', 'activo-desc');
        btnToggle.classList.add(ordenDireccion === 'asc' ? 'activo-asc' : 'activo-desc');
        btnToggle.innerHTML = `${iconoGuia(ordenDireccion === 'asc' ? 'orden-asc' : 'orden-desc')} ${ordenDireccion === 'asc' ? 'Más antiguas primero' : 'Más recientes primero'}`;
    }
}

function mostrarControlesOrdenamiento(mostrar) {
    const controls = document.getElementById('orden-controls');
    if (controls) {
        controls.style.display = mostrar ? 'flex' : 'none';
    }
}

// ============================================================
// TOGGLE ORDEN DIRECCIÓN
// ============================================================
function toggleOrdenDireccion() {
    if (resultadosBusqueda.length === 0) return;
    ordenarResultados(); // Cambia ASC <-> DESC
}

// ============================================================
// FECHA OPERATIVA DE LA GUÍA
// Prioridad:
// 1. Inicio de traslado
// 2. Fecha de emisión como fallback
// ============================================================
function obtenerFechaOperativa(guia) {

    if (!guia) {
        return "";
    }

    return (
        guia.fecha_inicio_traslado ||
        guia.fecha_emision ||
        ""
    );
}

// ============================================================
// FECHAS
// ============================================================
function formatearFecha(fechaISO) {
    if (!fechaISO) return "";
    const fecha = fechaISO.split("T")[0];
    const [year, month, day] = fecha.split("-");
    return `${day}/${month}/${year}`;
}

// ============================================================
// ACTUALIZAR TARJETA "GUÍA ACTUAL"
// ============================================================

function actualizarBarraGuiaActual(guia = null) {

    const numeroGuia =
        document.getElementById(
            "current-guide-number"
        );

    const textoGuia =
        document.getElementById(
            "current-guide-text"
        );

    const puntoEstado =
        document.querySelector(
            ".action-current .current-guide-dot"
        );


    // ========================================================
    // SIN GUÍA SELECCIONADA
    // ========================================================

    if (!guia) {

        if (numeroGuia) {
            numeroGuia.textContent =
                "Ninguna guía";
        }

        if (textoGuia) {
            textoGuia.innerHTML =
                "";
        }

        if (puntoEstado) {
            puntoEstado.style.background =
                "#b8c4cd";
        }

        return;
    }


    // ========================================================
    // NÚMERO DE GUÍA
    // ========================================================

    if (numeroGuia) {

        numeroGuia.textContent =
            guia.numero ||
            "Sin número";

        numeroGuia.title =
            guia.numero ||
            "Sin número";
    }


    // ========================================================
    // FECHA OPERATIVA
    // Inicio de traslado -> emisión como respaldo
    // ========================================================

    const fecha =
        obtenerFechaOperativa(
            guia
        );


    if (textoGuia) {

        textoGuia.textContent =
            fecha
                ? formatearFecha(fecha)
                : "Sin fecha";
    }


    // ========================================================
    // ESTADO ACTIVO
    // ========================================================

    if (puntoEstado) {

        puntoEstado.style.background =
            "#22c55e";

    }

}

// ============================================================
// PAGINACIÓN
// ============================================================
function siguientePagina() {

    if (
        pagina + 1 >=
        totalPaginasHistorial
    ) {
        return;
    }


    pagina++;

    mostrarHistorial();
}


function anteriorPagina() {

    if (pagina <= 0) {
        return;
    }


    pagina--;

    mostrarHistorial();
}

// ============================================================
// LIMPIAR BÚSQUEDA
// ============================================================
function restaurarListaRapida() {
    if (rangoFechaAplicado || busquedaAvanzadaActiva) {
        document.getElementById("buscador").value = "";
        document.getElementById("btn-limpiar").style.display = "none";
        estadoBusqueda();
        return;
    }
    const lista = document.getElementById("historial-lista");
    const paginaAnterior = paginaHistorialRenderizada;
    limpiarBusqueda({ recargar: false, enfocar: false });
    if (paginaAnterior >= 0 && lista.querySelector("tbody")) {
        pagina = paginaAnterior;
        document.getElementById("paginacion-guias").hidden = false;
        actualizarGuiaSeleccionada(lista);
    } else {
        mostrarHistorial();
    }
}

function limpiarBusqueda({ recargar = true, enfocar = true } = {}) {
    clearTimeout(debounceTimer);
    busquedaController?.abort();
    tokenBusqueda++;
    estadoBusqueda();
    const input = document.getElementById("buscador");
    const btnLimpiar = document.getElementById("btn-limpiar");
    const contBuscador = document.getElementById("historial-busqueda");
    const contHistorial = document.getElementById("historial-lista");

    input.value = "";
    buscando = false;
    pagina = 0;
    resultadosBusqueda = []; // ← AGREGAR ESTA LÍNEA
    textoBusquedaActual = ''; // ← AGREGAR ESTA LÍNEA

    if (btnLimpiar) btnLimpiar.style.display = "none";

    contBuscador.style.display = "none";
    contBuscador.innerHTML = "";
    contHistorial.style.display = "block";
    mostrarControlesOrdenamiento(false); // ← AGREGAR ESTA LÍNEA

    if (recargar) mostrarHistorial();
    if (enfocar) input.focus();
}

// ============================================================
// FILTRO POR FECHA - CORREGIDO CON ORDENAMIENTO
// ============================================================
function restablecerHistorial() {
    limpiarBusqueda({ recargar: false, enfocar: false });
    limpiarFiltroFecha({ recargar: false });
    limpiarBusquedaAvanzada();
}

function actualizarIndicadorFiltroFechas(rango, mensaje = "") {
    const boton = document.getElementById("guias-abrir-fechas");
    const resumen = document.getElementById("resumen-filtro-fechas");
    const activo = Boolean(rango);
    boton.querySelector(".guias-filtro-activo").hidden = !activo;
    boton.classList.toggle("tiene-filtro", activo);
    boton.title = activo ? "Filtrar por fechas · Filtro activo" : "Filtrar por fechas";
    boton.setAttribute("aria-label", boton.title);
    resumen.hidden = !activo;
    if (rango) {
        document.getElementById("rango-filtro-fechas").textContent =
            `Fechas aplicadas · ${formatearFecha(rango.desde)} al ${formatearFecha(rango.hasta)}`;
        document.getElementById("total-filtro-fechas").textContent = mensaje;
    }
}

function filtrarPorFecha() {
    const desde = document.getElementById("fecha-desde").value;
    const hasta = document.getElementById("fecha-hasta").value;
    const aviso = document.getElementById("error-filtro-fechas");
    const mensaje = !desde || !hasta ? "Selecciona ambas fechas."
        : desde > hasta ? "La fecha inicial debe ser anterior o igual a la final." : "";
    aviso.textContent = mensaje;
    aviso.hidden = !mensaje;
    if (mensaje) return;

    limpiarBusqueda({ recargar: false, enfocar: false });
    if (busquedaAvanzadaActiva) limpiarBusquedaAvanzada({ recargar: false });
    rangoFechaAplicado = { desde, hasta };
    document.getElementById("guias-dialog-fechas").close();
    return consultarFiltroFechas();
}

async function consultarFiltroFechas() {
    const { desde, hasta } = rangoFechaAplicado;
    const historial = document.getElementById("historial-lista");
    const resultados = document.getElementById("historial-busqueda");
    document.getElementById("paginacion-guias").hidden = true;
    historial.style.display = "none";
    resultados.style.display = "block";
    buscando = true;
    actualizarIndicadorFiltroFechas(rangoFechaAplicado, "Buscando guías…");
    resultados.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Filtrando guías…</p></div>';
    resultados.closest(".results-scroll-area").scrollTop = 0;

    const token = ++tokenFiltroFecha;
    const params = new URLSearchParams({ desde, hasta });
    const { data, error } = await fetchJSON(`${API_URL}/buscar-por-fecha?${params}`);
    if (token !== tokenFiltroFecha) return;
    if (error || !Array.isArray(data?.data)) {
        actualizarIndicadorFiltroFechas(rangoFechaAplicado, "Error al cargar las guías");
        resultados.innerHTML = `<div class="empty-state">${iconoGuia("error")}
            <p>${escapeHtml(error || "No se pudo aplicar el filtro.")}</p></div>`;
        return;
    }

    const guias = [...data.data].sort((a, b) => obtenerFechaOperativa(b).localeCompare(obtenerFechaOperativa(a)) ||
        String(b.numero ?? "").localeCompare(String(a.numero ?? "")));
    actualizarIndicadorFiltroFechas(rangoFechaAplicado, `${guias.length} ${guias.length === 1 ? "guía" : "guías"} en el rango`);
    if (!guias.length) {
        resultados.innerHTML = `<div class="empty-state">${iconoGuia("fecha")}<p>Sin guías en este rango.</p></div>`;
        return;
    }

    resultados.innerHTML = `
        <table class="historial-tabla" role="table">
            <thead role="rowgroup"><tr role="row">
                <th scope="col" style="width:35%;">N° Guía</th>
                <th scope="col" style="width:40%;">Cliente</th>
                <th scope="col" style="width:25%;">Traslado</th>
            </tr></thead>
            <tbody role="rowgroup">${guias.map(guia => `
                <tr role="row" data-id="${escapeHtml(guia.id)}" data-guia-id="${escapeHtml(guia.id)}" tabindex="0">
                    <td role="cell"><span class="guia-numero">${iconoGuia("documento")} ${escapeHtml(guia.numero)}</span></td>
                    <td role="cell"><span class="guia-cliente">${escapeHtml(guia.destinatario_nombre || "—")}</span></td>
                    <td role="cell"><span class="guia-fecha">${escapeHtml(formatearFecha(obtenerFechaOperativa(guia)))}</span></td>
                </tr>`).join("")}</tbody>
        </table>`;
    actualizarGuiaSeleccionada(resultados);
}

function limpiarFiltroFecha({ recargar = true } = {}) {
    const estabaAplicado = Boolean(rangoFechaAplicado);
    tokenFiltroFecha++;
    rangoFechaAplicado = null;
    document.getElementById("fecha-desde").value = "";
    document.getElementById("fecha-hasta").value = "";
    document.getElementById("error-filtro-fechas").hidden = true;
    actualizarIndicadorFiltroFechas(null);
    if (!recargar) return;

    const dialogo = document.getElementById("guias-dialog-fechas");
    if (dialogo.open) dialogo.close();
    document.getElementById("guias-abrir-fechas").focus();
    if (estabaAplicado) {
        pagina = 0;
        mostrarHistorial();
    }
}

// ============================================================
// BÚSQUEDA AVANZADA - ABRIR / CERRAR PANEL
// ============================================================
function toggleBusquedaAvanzada() {
 const panel=document.getElementById('panel-busqueda-avanzada');
 const boton=document.getElementById('btn-toggle-avanzada');
 if(!panel||!boton)return;
 if(panel.open){panel.close();return;}
 panel.showModal();boton.classList.add('activo');boton.setAttribute('aria-expanded','true');
 document.getElementById('av-producto')?.focus();
}

// ============================================================
// MODO RESULTADOS DE BÚSQUEDA AVANZADA
// ============================================================

function activarModoResultadosAvanzados() {

    const searchPanel =
        document.querySelector(
            ".search-panel"
        );


    const panel =
        document.getElementById(
            "panel-busqueda-avanzada"
        );


    const boton =
        document.getElementById(
            "btn-toggle-avanzada"
        );


    const busquedaRapida =
        document.querySelector(
            ".search-section-basic"
        );


    // Activar diseño compacto
    if (searchPanel) {

        searchPanel.classList.add(
            "modo-resultados-avanzados"
        );

    }


    // Cerrar formulario avanzado
    if (panel) {

        if(panel.open)panel.close();

    }


    // Flecha / estado del botón
    if (boton) {

        boton.classList.remove(
            "activo"
        );

        boton.setAttribute(
            "aria-expanded",
            "false"
        );

    }


    // Ocultar búsqueda rápida
    // para entregar espacio al listado
    if (busquedaRapida) {

        busquedaRapida.style.display =
            "none";

    }

}


// ============================================================
// SALIR DEL MODO RESULTADOS AVANZADOS
// ============================================================

function desactivarModoResultadosAvanzados() {

    const searchPanel =
        document.querySelector(
            ".search-panel"
        );


    const busquedaRapida =
        document.querySelector(
            ".search-section-basic"
        );


    if (searchPanel) {

        searchPanel.classList.remove(
            "modo-resultados-avanzados"
        );

    }


    if (busquedaRapida) {

        busquedaRapida.style.display =
            "block";

    }

}

// ============================================================
// BÚSQUEDA AVANZADA - EJECUTAR
// ============================================================
async function buscarGuiasAvanzado() {

    const producto = document.getElementById("av-producto")?.value.trim() || "";
    const partida  = document.getElementById("av-partida")?.value.trim() || "";
    const llegada  = document.getElementById("av-llegada")?.value.trim() || "";
    const desde    = document.getElementById("av-desde")?.value || "";
    const hasta    = document.getElementById("av-hasta")?.value || "";

    if (
        !producto &&
        !partida &&
        !llegada &&
        !desde &&
        !hasta
    ) {
        mostrarAlerta(
            "Ingresa al menos un criterio de búsqueda",
            "error"
        );
        return;
    }


    // Validar rango de fechas
    if (desde && hasta && desde > hasta) {
        mostrarAlerta(
            "La fecha desde no puede ser mayor que la fecha hasta",
            "error"
        );
        return;
    }


    limpiarBusqueda({ recargar: false, enfocar: false });
    if (rangoFechaAplicado) limpiarFiltroFecha({ recargar: false });
    busquedaAvanzadaActiva = buscando = true;
    filtrosBusquedaAvanzadaActuales = { producto, partida, llegada, desde, hasta };
    resultadosBusquedaAvanzada = [];
    guiasSeleccionadasAvanzadas.clear();
    paginaAvanzada = 0;

    document.getElementById("historial-lista").style.display = "none";
    document.getElementById("paginacion-guias").hidden = true;
    document.getElementById("paginacion-avanzada").hidden = true;
    const listado = document.getElementById("historial-avanzado");
    listado.style.display = "block";
    listado.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Buscando guías…</p></div>';
    listado.closest(".results-scroll-area").scrollTop = 0;
    const desdeDialogo = document.getElementById("panel-busqueda-avanzada").open;
    activarModoResultadosAvanzados();
    actualizarResumenBusquedaAvanzada("Buscando guías…");
    if (desdeDialogo) document.querySelector('#resumen-busqueda-avanzada [data-guia-accion="toggleBusquedaAvanzada"]').focus();
    actualizarBarraSeleccionAvanzada();

    const params = new URLSearchParams(Object.entries(filtrosBusquedaAvanzadaActuales).filter(([, valor]) => valor));
    const token = ++tokenBusquedaAvanzada;
    const { data, error } = await fetchJSON(`${API_URL}/buscar-avanzado?${params}`, { cache: "no-store" });
    if (token !== tokenBusquedaAvanzada || !busquedaAvanzadaActiva) return;
    if (error || !Array.isArray(data?.data)) {
        actualizarResumenBusquedaAvanzada("Error al buscar");
        listado.innerHTML = `<div class="sin-resultados-avanzados">
            ${iconoGuia("error")} <strong>${escapeHtml(error || "No se pudo realizar la búsqueda.")}</strong>
        </div>`;
        return;
    }

    resultadosBusquedaAvanzada = data.data;
    actualizarResumenBusquedaAvanzada();
    renderResultadosBusquedaAvanzada();
    actualizarBarraSeleccionAvanzada();
}

function renderResultadosBusquedaAvanzada() {
    const contenedor = document.getElementById("historial-avanzado");
    const paginacion = document.getElementById("paginacion-avanzada");
    const total = resultadosBusquedaAvanzada.length;
    const inicio = paginaAvanzada * limite;
    const fin = Math.min(inicio + limite, total);
    const numeroPaginas = Math.ceil(total / limite);
    paginacion.hidden = total === 0;

    if (!total) {
        contenedor.innerHTML = `<div class="sin-resultados-avanzados">
            ${iconoGuia("carpeta")} <strong>No se encontraron guías</strong>
            <span>Prueba cambiando alguno de los criterios.</span>
        </div>`;
        return;
    }

    document.getElementById("rango-resultados-avanzados").textContent = `Mostrando ${inicio + 1}–${fin} de ${total}`;
    document.getElementById("pagina-resultados-avanzados").textContent = `Página ${paginaAvanzada + 1} de ${numeroPaginas}`;
    paginacion.querySelector('[data-guia-accion="paginaAvanzadaAnterior"]').disabled = paginaAvanzada === 0;
    paginacion.querySelector('[data-guia-accion="paginaAvanzadaSiguiente"]').disabled = fin === total;

    const { producto, partida, llegada } = filtrosBusquedaAvanzadaActuales;
    contenedor.innerHTML = resultadosBusquedaAvanzada.slice(inicio, fin).map(guia => {
        const seleccionada = guiasSeleccionadasAvanzadas.has(Number(guia.id));
        const coincidencias = producto ? guia.items_coincidentes || [] : [];
        const item = coincidencias[0];
        const rutas = [
            [partida, "partida", guia.direccion_partida],
            [llegada, "llegada", guia.direccion_llegada]
        ].filter(([criterio, , direccion]) => criterio && direccion);
        return `<div class="guia-avanzada-card ${seleccionada ? "seleccionada" : ""}" data-id="${escapeHtml(guia.id)}">
            <div class="guia-avanzada-selector">
                <label class="seleccionar-guia-avanzada">
                    <input type="checkbox" class="checkbox-guia-avanzada" data-id="${escapeHtml(guia.id)}"
                        aria-label="Seleccionar guía ${escapeHtml(guia.numero)}" ${seleccionada ? "checked" : ""}>
                </label>
                <div class="guia-avanzada-contenido" data-ver-guia="${escapeHtml(guia.id)}" role="button" tabindex="0">
                    <div class="guia-avanzada-header">
                        <span class="guia-avanzada-numero">${iconoGuia("documento")} ${escapeHtml(guia.numero || "Sin número")}</span>
                        <span class="guia-avanzada-fecha">${escapeHtml(formatearFecha(obtenerFechaOperativa(guia)))}</span>
                    </div>
                    <div class="search-client">${iconoGuia("persona")} <span>${escapeHtml(guia.destinatario_nombre || "—")}</span></div>
                    ${rutas.length ? `<div class="guia-avanzada-ruta">${rutas.map(([criterio, icono, direccion]) =>
                        `<div class="guia-avanzada-ruta-item">${iconoGuia(icono)} <span>${resaltarTexto(direccion, criterio)}</span></div>`
                    ).join("")}</div>` : ""}
                    ${item ? `<div class="guia-avanzada-vista-previa">
                        <strong>${coincidencias.length} ${coincidencias.length === 1 ? "bien coincide" : "bienes coinciden"}</strong>
                        <span>${resaltarTexto([item.codigo_bien, item.descripcion].filter(Boolean).join(" · "), producto)}</span>
                    </div>` : ""}
                </div>
            </div>
        </div>`;
    }).join("");

    actualizarGuiaSeleccionada(contenedor);
    contenedor.querySelectorAll(".checkbox-guia-avanzada").forEach(checkbox => {
        checkbox.addEventListener("change", () => cambiarSeleccionGuiaAvanzada(checkbox.dataset.id, checkbox.checked));
    });
    contenedor.querySelectorAll("[data-ver-guia]").forEach(elemento => {
        elemento.addEventListener("click", () => verGuiaPorId(Number(elemento.dataset.verGuia), producto));
    });
}

function cambiarPaginaAvanzada(direccion) {
    const siguiente = paginaAvanzada + direccion;
    if (siguiente < 0 || siguiente * limite >= resultadosBusquedaAvanzada.length) return;
    paginaAvanzada = siguiente;
    renderResultadosBusquedaAvanzada();
    const contenedor = document.getElementById("historial-avanzado");
    contenedor.closest(".results-scroll-area").scrollTop = 0;
    if (document.activeElement.disabled) contenedor.querySelector("[data-ver-guia]")?.focus();
    if (typeof enfocarPaginaHistorialMovil === "function") enfocarPaginaHistorialMovil();
}

// ============================================================
// SELECCIONAR / DESELECCIONAR UNA GUÍA
// ============================================================
function cambiarSeleccionGuiaAvanzada(
    id,
    seleccionada
) {

    id = Number(id);


    if (seleccionada) {

        guiasSeleccionadasAvanzadas.add(id);

    } else {

        guiasSeleccionadasAvanzadas.delete(id);

    }


    const card =
        document.querySelector(
            `.guia-avanzada-card[data-id="${id}"]`
        );


    if (card) {

        card.classList.toggle(
            "seleccionada",
            seleccionada
        );

    }


    actualizarBarraSeleccionAvanzada();
}


// ============================================================
// SELECCIONAR TODAS
// ============================================================
function seleccionarTodasGuiasAvanzadas(
    seleccionar
) {

    guiasSeleccionadasAvanzadas.clear();


    if (seleccionar) {

        resultadosBusquedaAvanzada.forEach(g => {

            guiasSeleccionadasAvanzadas.add(
                Number(g.id)
            );

        });

    }


    document
        .querySelectorAll(".checkbox-guia-avanzada")
        .forEach(checkbox => {

            checkbox.checked =
                seleccionar;

        });


    document
        .querySelectorAll(".guia-avanzada-card")
        .forEach(card => {

            card.classList.toggle(
                "seleccionada",
                seleccionar
            );

        });


    actualizarBarraSeleccionAvanzada();
}


// ============================================================
// ACTUALIZAR BARRA DE SELECCIÓN
// ============================================================
function actualizarBarraSeleccionAvanzada() {

    const barra =
        document.getElementById("barra-seleccion-guias");

    const contador =
        document.getElementById("contador-seleccionadas");

    const seleccionarTodas =
        document.getElementById("seleccionar-todas-guias");

    const btnPdf =
        document.getElementById("btn-pdf-seleccionadas");


    const total =
        resultadosBusquedaAvanzada.length;

    const seleccionadas =
        guiasSeleccionadasAvanzadas.size;


    if (barra) {

        barra.style.display =
            total > 0
                ? "block"
                : "none";

    }


    if (contador) {

        contador.textContent =
            `${seleccionadas} ${
                seleccionadas === 1
                    ? "seleccionada"
                    : "seleccionadas"
            }`;

    }


    if (seleccionarTodas) {

        seleccionarTodas.checked =
            total > 0 &&
            seleccionadas === total;


        seleccionarTodas.indeterminate =
            seleccionadas > 0 &&
            seleccionadas < total;

    }


    if (btnPdf) {

        btnPdf.disabled =
            seleccionadas === 0;

    }

}


// ============================================================
// RESUMEN DE BÚSQUEDA AVANZADA
// ============================================================
function actualizarResumenBusquedaAvanzada(mensaje) {

    const resumen =
        document.getElementById("resumen-busqueda-avanzada");

    const total =
        document.getElementById("total-resultados-avanzados");

    const criterios =
        document.getElementById("criterios-busqueda-avanzada");


    if (!resumen || !total || !criterios) {
        return;
    }


    resumen.style.display = "block";


    total.textContent = mensaje ||
        `${resultadosBusquedaAvanzada.length} ${
            resultadosBusquedaAvanzada.length === 1
                ? "guía"
                : "guías"
        }`;


    const filtros =
        filtrosBusquedaAvanzadaActuales;


    const chips = [];


    if (filtros.producto) {

        chips.push(`

            <div class="criterio-avanzado-chip">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#caja"></use></svg>

                <span>
                    ${escapeHtml(filtros.producto)}
                </span>

            </div>

        `);

    }


    if (filtros.partida) {

        chips.push(`

            <div class="criterio-avanzado-chip">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#partida"></use></svg>

                <span>
                    ${escapeHtml(filtros.partida)}
                </span>

            </div>

        `);

    }


    if (filtros.llegada) {

        chips.push(`

            <div class="criterio-avanzado-chip">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#llegada"></use></svg>

                <span>
                    ${escapeHtml(filtros.llegada)}
                </span>

            </div>

        `);

    }


    if (filtros.desde) {

        chips.push(`

            <div class="criterio-avanzado-chip">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#fecha"></use></svg>

                <span>
                    Desde ${escapeHtml(formatearFecha(filtros.desde))}
                </span>

            </div>

        `);

    }


    if (filtros.hasta) {

        chips.push(`

            <div class="criterio-avanzado-chip">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#fecha"></use></svg>

                <span>
                    Hasta ${escapeHtml(formatearFecha(filtros.hasta))}
                </span>

            </div>

        `);

    }


    criterios.innerHTML =
        chips.join("");
}


// ============================================================
// LIMPIAR BÚSQUEDA AVANZADA
// ============================================================
function limpiarBusquedaAvanzada({ recargar = true } = {}) {
    tokenBusquedaAvanzada++;
    document.getElementById("paginacion-avanzada").hidden = true;

    [
        "av-producto",
        "av-partida",
        "av-llegada",
        "av-desde",
        "av-hasta"

    ].forEach(id => {

        const input =
            document.getElementById(id);

        if (input) {
            input.value = "";
        }

    });


    resultadosBusquedaAvanzada = [];

    guiasSeleccionadasAvanzadas.clear();

    filtrosBusquedaAvanzadaActuales = {};

    busquedaAvanzadaActiva = false;

    buscando = false;


    const avanzado =
        document.getElementById("historial-avanzado");

    const resumen =
        document.getElementById("resumen-busqueda-avanzada");

    const barra =
        document.getElementById("barra-seleccion-guias");

    const normal =
        document.getElementById("historial-lista");


    if (avanzado) {

        avanzado.innerHTML = "";
        avanzado.style.display = "none";

    }


    if (resumen) {
        resumen.style.display = "none";
    }


    if (barra) {
        barra.style.display = "none";
    }


    if (normal) {
        normal.style.display = "block";
    }

    const seleccionarTodas =
        document.getElementById(
            "seleccionar-todas-guias"
        );

    if (seleccionarTodas) {

        seleccionarTodas.checked = false;
        seleccionarTodas.indeterminate = false;

    }

    // Restaurar diseño normal
    desactivarModoResultadosAvanzados();


    pagina = 0;

    if (recargar) {
        const panel = document.getElementById("panel-busqueda-avanzada");
        if (panel.open) panel.close();
        document.getElementById("btn-toggle-avanzada").focus();
        if (rangoFechaAplicado) consultarFiltroFechas();
        else if (document.getElementById("buscador").value.trim()) filtrarGuias();
        else mostrarHistorial();
    }
}

// ============================================================
// DIVIDIR ITEMS DE UNA GUÍA EN PÁGINAS
// ============================================================
async function exportarPDFSeleccionadas() {
    if (typeof window.jspdf?.jsPDF !== "function") {
        mostrarAlerta("No se cargaron las librerías locales de PDF.", "error");
        return;
    }


    if (
        guiasSeleccionadasAvanzadas.size === 0
    ) {

        mostrarAlerta(
            "Selecciona al menos una guía",
            "error"
        );

        return;
    }


    const seleccionadas =
        resultadosBusquedaAvanzada.filter(
            guia =>
                guiasSeleccionadasAvanzadas.has(
                    Number(guia.id)
                )
        );


    if (seleccionadas.length === 0) {

        mostrarAlerta(
            "No se encontraron las guías seleccionadas",
            "error"
        );

        return;
    }


    const boton =
        document.getElementById(
            "btn-pdf-seleccionadas"
        );


    const textoOriginal =
        boton?.innerHTML;


    if (boton) {

        boton.disabled = true;

        boton.innerHTML = `
            <svg class="ui-icon ui-icon-gira" aria-hidden="true"><use href="assets/icons/icons.svg#cargando"></use></svg>
            Generando...
        `;
    }


    let exportado = false;
    try {

        const recursos = await cargarRecursosPDF();
        const pdf = crearDocumentoPDFGuia(recursos);

        renderizarResumenLotePDF(pdf, recursos, seleccionadas, filtrosBusquedaAvanzadaActuales);
        for (const guia of seleccionadas) {
            const coincidencias = filtrosBusquedaAvanzadaActuales.producto
                ? new Set((guia.items_coincidentes || []).map(item => String(item.id ?? item.linea)))
                : new Set();
            pdf.addPage();
            generarPDFGuia(guia, recursos, pdf, coincidencias);
        }


        // ====================================================
        // NOMBRE DEL ARCHIVO
        // ====================================================
        const producto =
            normalizarTexto(
                filtrosBusquedaAvanzadaActuales.producto ||
                "busqueda"
            )
                .replace(/\s+/g, "_")
                .slice(0, 35);


        const nombreArchivo =
            `guias_${producto}_${seleccionadas.length}.pdf`;


        pdf.save(
            nombreArchivo
        );
        exportado = true;


        mostrarAlerta(
            `✅ PDF generado con ${seleccionadas.length} guía(s)`,
            "success"
        );


    } catch (error) {

        console.error(
            "❌ Error generando PDF seleccionado:",
            error
        );


        mostrarAlerta(
            "No se pudo generar el PDF",
            "error"
        );

    } finally {

        if (boton) {

            boton.disabled =
                guiasSeleccionadasAvanzadas.size === 0;


            boton.innerHTML =
                textoOriginal;
            if (exportado) animarIcono(boton, "download");

        }
    }
}

// ============================================================
// HTML PARA PDF UNITARIO
// ============================================================
function mostrarAlerta(msg, tipo = "info") {
    const existing = document.querySelector(".toast");
    if (existing) existing.remove();

    const div = document.createElement("div");
    div.className = `toast ${tipo}`;
    const estado = tipo === "success" ? "confirmar" : tipo === "error" || tipo === "warning" ? "error" : "info";
    div.setAttribute("role", tipo === "error" ? "alert" : "status");
    div.innerHTML = iconoGuia(estado);
    div.append(document.createTextNode(msg.replace(/^[✅❌⚠️]+\s*/u, "")));
    document.body.appendChild(div);

    // Trigger animation
    requestAnimationFrame(() => {
        div.classList.add("show");
    });

    setTimeout(() => {
        div.classList.remove("show");
        setTimeout(() => div.remove(), 400);
    }, 4000);
}

// ============================================================
// INIT
// ============================================================
const accionesGuia = new Map([
    ["leerGuia", leerGuia],
    ["mostrarHistorial", () => {
        if (rangoFechaAplicado) return consultarFiltroFechas();
        if (busquedaAvanzadaActiva) return buscarGuiasAvanzado();
        if (document.getElementById("buscador").value.trim()) return filtrarGuias();
        return mostrarHistorial();
    }],
    ["exportarPDF", exportarPDF],
    ["limpiarBusqueda", () => { restaurarListaRapida(); document.getElementById("buscador").focus(); }],
    ["toggleOrdenDireccion", toggleOrdenDireccion],
    ["filtrarPorFecha", filtrarPorFecha],
    ["limpiarFiltroFecha", limpiarFiltroFecha],
    ["toggleBusquedaAvanzada", toggleBusquedaAvanzada],
    ["limpiarBusquedaAvanzada", limpiarBusquedaAvanzada],
    ["paginaAvanzadaAnterior", () => cambiarPaginaAvanzada(-1)],
    ["paginaAvanzadaSiguiente", () => cambiarPaginaAvanzada(1)],
    ["anteriorPagina", anteriorPagina],
    ["siguientePagina", siguientePagina]
]);

document.addEventListener("click", (event) => {
    const elemento = event.target.closest(
        "[data-guia-accion], [data-guia-id], [data-guia-pagina]"
    );
    if (!elemento) return;

    const { guiaAccion, guiaId, guiaPagina } = elemento.dataset;
    if (guiaAccion) {
        if (guiaAccion === "mostrarHistorial") animarIcono(elemento, "refresh");
        if (guiaAccion === "limpiarBusqueda") animarIcono(document.querySelector(".icono-lupa"), "search-to-x");
        accionesGuia.get(guiaAccion)?.();
    } else if (guiaId !== undefined) {
        const id = Number(guiaId);
        const consulta = elemento.matches(".search-result-card") ? textoBusquedaActual : "";
        verGuiaPorId(id, consulta);
    } else {
        const pagina = Number(guiaPagina);
        if (Number.isSafeInteger(pagina) && pagina > 0) irPaginaHistorial(pagina);
    }
});

document.addEventListener("DOMContentLoaded", () => {
    const btnLimpiar = document.getElementById("btn-limpiar");
    const contBuscador = document.getElementById("historial-busqueda");

    if (btnLimpiar) btnLimpiar.style.display = "none";
    if (contBuscador) contBuscador.style.display = "none";

    const inputBuscador = document.getElementById("buscador");
    if (inputBuscador) {
        inputBuscador.addEventListener("input", evento => {
            clearTimeout(debounceTimer);
            busquedaController?.abort();
            tokenBusqueda++;
            const texto = inputBuscador.value.trim();
            document.getElementById("btn-limpiar").style.display = texto ? "flex" : "none";
            if (!texto) return restaurarListaRapida();
            if (evento.isComposing) return;
            if (texto.length === 1) {
                if (buscando && !rangoFechaAplicado && !busquedaAvanzadaActiva) {
                    restaurarListaRapida();
                    inputBuscador.value = texto;
                    document.getElementById("btn-limpiar").style.display = "flex";
                }
                estadoBusqueda("Escribe otro carácter o pulsa Enter para buscar.");
                return;
            }
            estadoBusqueda();
            debounceTimer = setTimeout(() => filtrarGuias(true), 220);
        });
        inputBuscador.addEventListener("keydown", evento => {
            if (evento.isComposing || !inputBuscador.value.trim()) return;
            if (evento.key === "Enter") {
                evento.preventDefault();
                filtrarGuias();
            } else if (evento.key === "Escape") {
                evento.preventDefault();
                restaurarListaRapida();
            }
        });
    }

    if (document.getElementById("importar-xml")) configurarImportacionXML();

    // Mostrar nombre en la vista anterior
    const inputFile = document.getElementById("xmlfile");
    const fileName = document.getElementById("file-name");

    if (inputFile && fileName) {
        inputFile.addEventListener("change", function() {
            const nombre = this.files[0]?.name || "Ningún archivo seleccionado";
            if (fileName) {
                fileName.textContent = nombre;
                fileName.title = nombre;
            }
        });
    }

    // ========================================================
    // BÚSQUEDA AVANZADA
    // ========================================================

    const btnToggleAvanzada =
        document.getElementById("btn-toggle-avanzada");

    const btnBuscarAvanzado =
        document.getElementById("btn-buscar-avanzado");

    const btnLimpiarAvanzado =
        document.getElementById("btn-limpiar-avanzado");

    const seleccionarTodas =
        document.getElementById("seleccionar-todas-guias");

    const btnPdfSeleccionadas =
        document.getElementById("btn-pdf-seleccionadas");

    
    if (seleccionarTodas) {

        seleccionarTodas.addEventListener(
            "change",
            event => {

                seleccionarTodasGuiasAvanzadas(
                    event.currentTarget.checked
                );

            }
        );

    }

    if (btnPdfSeleccionadas) {

        btnPdfSeleccionadas.addEventListener(
            "click",
            exportarPDFSeleccionadas
        );

    }


    if (btnToggleAvanzada) {

        btnToggleAvanzada.addEventListener(
            "click",
            toggleBusquedaAvanzada
        );

    }


    if (btnBuscarAvanzado) {

        btnBuscarAvanzado.addEventListener(
            "click",
            buscarGuiasAvanzado
        );

    }


    if (btnLimpiarAvanzado) {

        btnLimpiarAvanzado.addEventListener(
            "click",
            limpiarBusquedaAvanzada
        );

    }

    // Enter también ejecuta la búsqueda avanzada
    [
        "av-producto",
        "av-partida",
        "av-llegada"

    ].forEach(id => {

        const input =
            document.getElementById(id);

        if (!input) return;


        input.addEventListener(
            "keydown",
            event => {

                if (event.key === "Enter") {

                    event.preventDefault();

                    buscarGuiasAvanzado();

                }

            }
        );

    });

    // ========================================================
    // ESTADO INICIAL DE LA GUÍA ACTUAL
    // ========================================================

    actualizarBarraGuiaActual(
        null
    );


    // ========================================================
    // CARGAR HISTORIAL INICIAL
    // ========================================================

    mostrarHistorial();
});

// ============================================================
// INTELLIALL DESKTOP
// ============================================================

document.addEventListener(
    "DOMContentLoaded",
    () => {


        // ====================================================
        // USUARIO
        // ====================================================

        const usuarioInfo =
            document.getElementById(
                "usuario-info"
            );


        if (
            usuarioInfo &&
            usuarioActual
        ) {

            const nombre =
                [
                    usuarioActual.nombres,
                    usuarioActual.apellidos
                ]
                .filter(Boolean)
                .join(" ");


            const rol =
                usuarioActual.rol?.nombre ||
                usuarioActual.rol?.codigo ||
                "";


            usuarioInfo.textContent =
                `${nombre || usuarioActual.correo} · ${rol}`;

        }


        // ====================================================
        // VOLVER AL DASHBOARD
        // ====================================================

        const btnDashboard =
            document.getElementById(
                "nav-dashboard"
            );


        if (btnDashboard) {

            btnDashboard.addEventListener(
                "click",
                () => {

                    if (
                        window.electronAPI &&
                        window.electronAPI.volverDashboard
                    ) {

                        window
                            .electronAPI
                            .volverDashboard();

                    }

                }
            );

        }


        // ====================================================
        // ABRIR INVENTARIO
        // ====================================================

        const btnInventario =
            document.getElementById(
                "nav-inventario"
            );


        if (btnInventario) {

            btnInventario.addEventListener(
                "click",
                () => {

                    if (
                        window.electronAPI &&
                        window.electronAPI.abrirInventario
                    ) {

                        window
                            .electronAPI
                            .abrirInventario();

                    }

                }
            );

        }

        // ====================================================
        // ABRIR MÓDULO EPP
        // ====================================================

        const btnEPP =
            document.getElementById("nav-epp");

        if (btnEPP) {

            btnEPP.addEventListener("click", () => {

                if (
                    typeof window.electronAPI?.abrirEPP
                    !== "function"
                ) {
                    console.error(
                        "La función abrirEPP no está disponible."
                    );
                    return;
                }

                window.electronAPI.abrirEPP();

            });
        }

    }
);

document.addEventListener('DOMContentLoaded',()=>{
 const panel=document.getElementById('panel-busqueda-avanzada'),boton=document.getElementById('btn-toggle-avanzada');
 document.getElementById('guias-cerrar-avanzada')?.addEventListener('click',()=>panel.close());
 panel?.addEventListener('close',()=>{boton.classList.remove('activo');boton.setAttribute('aria-expanded','false');});
 const fechas=document.getElementById('guias-dialog-fechas'),abrirFechas=document.getElementById('guias-abrir-fechas');
 abrirFechas.addEventListener("click", () => {
     document.getElementById("fecha-desde").value = rangoFechaAplicado?.desde || "";
     document.getElementById("fecha-hasta").value = rangoFechaAplicado?.hasta || "";
     document.getElementById("error-filtro-fechas").hidden = true;
     fechas.querySelector('[data-guia-accion="limpiarFiltroFecha"]').disabled = !rangoFechaAplicado;
     fechas.showModal();
     abrirFechas.setAttribute("aria-expanded", "true");
     document.getElementById("fecha-desde").focus();
 });
 document.getElementById("guias-cerrar-fechas").addEventListener("click", () => fechas.close());
 fechas.addEventListener("close", () => abrirFechas.setAttribute("aria-expanded", "false"));
 fechas.addEventListener("input", () => { document.getElementById("error-filtro-fechas").hidden = true; });
});

