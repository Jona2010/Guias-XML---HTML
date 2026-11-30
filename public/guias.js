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
        const xml = new DOMParser().parseFromString(await file.text(), "text/xml");
        if (xml.querySelector("parsererror")) {
            mostrarAlerta("El archivo XML está malformado.", "error");
            return;
        }


        const raiz = xml.documentElement;
        if (raiz?.localName !== "DespatchAdvice" || raiz.namespaceURI !== "urn:oasis:names:specification:ubl:schema:xsd:DespatchAdvice-2") {
            mostrarAlerta("Selecciona una guía de remisión UBL.", "error"); return;
        }
        let guia = {};

        // ========================================================
        // IDENTIFICACIÓN
        // ========================================================

        guia.numero =
            val(
                xml,
                UBL.cbc,
                "ID"
            );


        guia.fecha_emision =
            val(
                xml,
                UBL.cbc,
                "IssueDate"
            );


        guia.hora_emision =
            val(
                xml,
                UBL.cbc,
                "IssueTime"
            );


        // ========================================================
        // REMITENTE
        // ========================================================

        const remitente =
            first(
                xml,
                UBL.cac,
                "DespatchSupplierParty"
            );


        guia.remitente = {

            ruc:
                val(
                    remitente,
                    UBL.cbc,
                    "ID"
                ),

            razon_social:
                val(
                    remitente,
                    UBL.cbc,
                    "RegistrationName"
                )

        };


        // ========================================================
        // DESTINATARIO
        // ========================================================

        const destinatario =
            first(
                xml,
                UBL.cac,
                "DeliveryCustomerParty"
            );


        guia.destinatario = {

            nombre:
                val(
                    destinatario,
                    UBL.cbc,
                    "RegistrationName"
                )

        };


        // ========================================================
        // TRASLADO
        // ========================================================

        const shipment =
            first(
                xml,
                UBL.cac,
                "Shipment"
            );


        const shipmentStage =
            first(
                shipment,
                UBL.cac,
                "ShipmentStage"
            );


        const transitPeriod =
            first(
                shipmentStage,
                UBL.cac,
                "TransitPeriod"
            );


        guia.fecha_inicio_traslado =
            val(
                transitPeriod,
                UBL.cbc,
                "StartDate"
            ) || null;


        guia.traslado = {

            motivo:
                val(
                    shipment,
                    UBL.cbc,
                    "HandlingInstructions"
                ),

            peso_total:
                val(
                    shipment,
                    UBL.cbc,
                    "GrossWeightMeasure"
                )

        };

        const deliveryAddress = first(xml, UBL.cac, "DeliveryAddress");
        const despatchAddress = first(xml, UBL.cac, "DespatchAddress");
        guia.llegada = { direccion: val(deliveryAddress, UBL.cbc, "Line") };
        guia.partida = { direccion: val(despatchAddress, UBL.cbc, "Line") };

        guia.items = [];
        const lineas = xml.getElementsByTagNameNS(UBL.cac, "DespatchLine");

        for (let i = 0; i < lineas.length; i++) {
            const l = lineas[i];
            const itemNode = first(l, UBL.cac, "Item");

            let codigoBien = "";
            const seller = first(itemNode, UBL.cac, "SellersItemIdentification");
            codigoBien = val(seller, UBL.cbc, "ID");
            if (!codigoBien) {
                const buyer = first(itemNode, UBL.cac, "BuyersItemIdentification");
                codigoBien = val(buyer, UBL.cbc, "ID");
            }
            if (!codigoBien) {
                const standard = first(itemNode, UBL.cac, "StandardItemIdentification");
                codigoBien = val(standard, UBL.cbc, "ID");
            }

            const name = itemNode ? val(itemNode, UBL.cbc, "Name") : "";
            const desc = itemNode ? val(itemNode, UBL.cbc, "Description") : "";

            let descripcion = "";
            if (name && !name.toLowerCase().includes("indicador")) {
                descripcion = name;
            } else if (desc && !desc.toLowerCase().includes("indicador")) {
                descripcion = desc;
            } else {
                descripcion = val(l, UBL.cbc, "Name") || val(l, UBL.cbc, "Description") || "Item sin descripción";
            }

            guia.items.push({
                linea: val(l, UBL.cbc, "ID"),
                codigo_bien: codigoBien || null,
                descripcion: descripcion,
                cantidad: val(l, UBL.cbc, "DeliveredQuantity"),
                unidad: attr(l, UBL.cbc, "DeliveredQuantity", "unitCode")
            });
        }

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
        mostrarAlerta("No se pudo procesar el archivo XML.", "error");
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
function mostrarGuiaBonita(g, textoBusqueda = "") {
    const termino = normalizarBusquedaRapida(textoBusqueda);
    const totalBienes = g.items.length;
    const totalCoincidencias = g.items.filter(item => coincideBien(item, termino)).length;
    const permiteFiltrar = totalCoincidencias > 0 && totalCoincidencias < totalBienes;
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
                <span>${escapeHtml(g.remitente.razon_social)} (${escapeHtml(g.remitente.ruc)})</span>
            </div>
            <div class="guia-meta-item">
                <label>${iconoGuia("persona")} Destinatario</label>
                <span>${escapeHtml(g.destinatario.nombre)}</span>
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

        <div class="guia-items-title">
            ${iconoGuia('caja')} Bienes transportados (${totalBienes})
        </div>
        ${totalCoincidencias ? `
            <div class="guia-bienes-busqueda">
                <span id="guia-bienes-estado" role="status">
                    ${totalCoincidencias} de ${totalBienes} bienes coinciden con «${escapeHtml(textoBusqueda)}»
                </span>
                ${permiteFiltrar ? `<button type="button" class="btn-orden" id="guia-bienes-toggle"
                    aria-controls="guia-tabla-items">Ver todos los bienes</button>` : ""}
            </div>` : ""}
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
            const ocultar = permiteFiltrar && !coincideBien(item, termino);
            html += `
            <tr role="row"${ocultar ? " data-bien-no-coincidente hidden" : ""}>
                <td role="cell" data-campo="Línea" class="guia-item-centrado">${escapeHtml(item.linea ?? idx + 1)}</td>
                <td role="cell" data-campo="Código de bien">
                    <span class="codigo-bien">${resaltarTexto(item.codigo_bien || "-", termino)}</span>
                </td>
                <td role="cell" class="item-descripcion" data-campo="Descripción">${resaltarTexto(item.descripcion || "-", termino)}</td>
                <td role="cell" data-campo="Cantidad" class="guia-item-centrado">${escapeHtml(item.cantidad ?? "-")}</td>
                <td role="cell" data-campo="Unidad" class="guia-item-centrado">${escapeHtml(item.unidad || "-")}</td>
            </tr>`;
        });
    }

    html += `</tbody></table></div>`;
    const salida = document.getElementById("salida");
    salida.innerHTML = html;

    const botonBienes = salida.querySelector("#guia-bienes-toggle");
    if (botonBienes) {
        const estado = salida.querySelector("#guia-bienes-estado");
        const filasRestantes = salida.querySelectorAll("[data-bien-no-coincidente]");
        let soloCoincidencias = true;
        botonBienes.addEventListener("click", () => {
            soloCoincidencias = !soloCoincidencias;
            filasRestantes.forEach(fila => { fila.hidden = soloCoincidencias; });
            estado.textContent = soloCoincidencias
                ? `${totalCoincidencias} de ${totalBienes} bienes coinciden con «${textoBusqueda}»`
                : `Mostrando los ${totalBienes} bienes · ${totalCoincidencias} coinciden con «${textoBusqueda}»`;
            botonBienes.textContent = soloCoincidencias
                ? "Ver todos los bienes"
                : "Ver solo las coincidencias";
        });
    }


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
    const { data, error, status } = await fetchJSON(`${API_URL}/guardar-guia`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(g)
    });

    if (error) { mostrarAlerta(error, "error"); return; }

    if (!data.ok) {
        mostrarAlerta(data.mensaje || `⚠️ La guía ${g.numero} ya fue procesada`, "error");
        return;
    }

    mostrarAlerta(`✅ Guía ${g.numero} guardada correctamente`, "success");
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

            <span class="paginacion-info">

                Mostrando
                ${
                    pagina * limite + 1
                }–${
                    Math.min(
                        (pagina + 1) * limite,
                        totalGuiasHistorial
                    )
                }
                de
                ${totalGuiasHistorial}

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

    if (textoBuscador) {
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
    if (solicitud !== solicitudHistorial || buscando ||
        document.getElementById("buscador").value.trim()) return;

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
async function filtrarGuias() {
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

    contHistorial.style.display = "none";
    contBuscador.style.display = "block";

    contBuscador.innerHTML = `
        <div class="loading-state">
            <div class="spinner"></div>
            <p>Buscando <strong>"${escapeHtml(texto)}"</strong></p>
        </div>
    `;

    const { data, error } = await fetchJSON(`${API_URL}/buscar?q=${encodeURIComponent(texto)}`, { signal });

    if (token !== tokenBusqueda || input.value.trim() !== texto) return;
    if (error === "__ABORTED__") return;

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

function renderResultadosBusqueda(resultados, texto) {
    resultadosBusqueda = resultados;
    textoBusquedaActual = texto;
    mostrarControlesOrdenamiento(true);
    actualizarBotonesOrden();

    const contenedor = document.getElementById("historial-busqueda");
    const termino = normalizarBusquedaRapida(texto);
    const totalGuias = resultados.length;
    const resumen = totalGuias === 100 ? "100 guías mostradas · límite de búsqueda"
        : totalGuias === 1 ? "1 guía encontrada" : `${totalGuias} guías encontradas`;

    const tarjetas = resultados.map(g => {
        const coincidencias = (g.items || []).filter(item => coincideBien(item, termino));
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
            ${coincidencias.length ? `<div class="search-items">
                <strong>${iconoGuia("caja")} Bienes coincidentes (${coincidencias.length})</strong>
                ${coincidencias.slice(0, 2).map(item => `
                    <div class="item-match">
                        ${iconoGuia("confirmar")}
                        <span>${normalizarBusquedaRapida(item.codigo_bien).includes(termino)
                            ? `${resaltarTexto(item.codigo_bien, termino)} · ` : ""}
                            ${resaltarTexto(item.descripcion || "Sin descripción", termino)}</span>
                    </div>
                `).join("")}
                ${coincidencias.length > 2 ? `<div class="item-more">+${coincidencias.length - 2} al abrir la guía</div>` : ""}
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
function limpiarBusqueda({ recargar = true, enfocar = true } = {}) {
    clearTimeout(debounceTimer);
    busquedaController?.abort();
    tokenBusqueda++;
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

async function filtrarPorFecha() {
    const desde = document.getElementById("fecha-desde").value;
    const hasta = document.getElementById("fecha-hasta").value;

    if (!desde || !hasta) {
        mostrarAlerta("Selecciona ambas fechas", "error");
        return;
    }

    const contHistorial = document.getElementById("historial-lista");
    const contBuscador = document.getElementById("historial-busqueda");

    contHistorial.style.display = "none";
    contBuscador.style.display = "block";

    contBuscador.innerHTML = `
        <div class="loading-state">
            <div class="spinner"></div>
            <p>Filtrando desde ${escapeHtml(formatearFecha(desde))} hasta ${escapeHtml(formatearFecha(hasta))}</p>
        </div>
    `;

    const token = ++tokenFiltroFecha;
    const { data, error } = await fetchJSON(`${API_URL}/buscar-por-fecha?desde=${desde}&hasta=${hasta}`);

    if (token !== tokenFiltroFecha) return;
    if (error) {
        contBuscador.innerHTML = `<div class="empty-state"><svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#error"></use></svg><p>${escapeHtml(error)}</p></div>`;
        return;
    }

    if (!data || !data.data || data.data.length === 0) {
        contBuscador.innerHTML = `
            <div class="empty-state">
                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#fecha"></use></svg>
                <p>Sin resultados en ese rango</p>
            </div>
        `;
        return;
    }

    // 🔥 CORREGIDO: Ordenar por fecha (más reciente primero) y luego por número de guía
    const guiasOrdenadas =
        data.data.sort((a, b) => {

            const fechaA =
                obtenerFechaOperativa(a);

            const fechaB =
                obtenerFechaOperativa(b);


            if (fechaA !== fechaB) {

                return fechaB.localeCompare(
                    fechaA
                );

            }


            const numA =
                a.numero || "";

            const numB =
                b.numero || "";


            return numB.localeCompare(
                numA
            );

        });

    // Mostrar resultados en tabla
    let html = `
    <table class="historial-tabla" role="table">
        <thead role="rowgroup">
            <tr role="row">
                <th scope="col" style="width:35%;">N° Guía</th>
                <th scope="col" style="width:40%;">Cliente</th>
                <th scope="col" style="width:25%;">
                    Traslado
                </th>
            </tr>
        </thead>
        <tbody role="rowgroup">
    `;

    guiasOrdenadas.forEach(g => {
        html += `
        <tr role="row" data-id="${escapeHtml(g.id)}" data-guia-id="${escapeHtml(g.id)}" tabindex="0">
            <td role="cell"><span class="guia-numero">${iconoGuia('documento')} ${escapeHtml(g.numero)}</span></td>
            <td role="cell"><span class="guia-cliente">${escapeHtml(g.destinatario_nombre || "—")}</span></td>
            <td role="cell">
                <span class="guia-fecha">
                    ${escapeHtml(formatearFecha(obtenerFechaOperativa(g)))}
                </span>
            </td>
        </tr>`;
    });

    html += `</tbody></table>`;
    contBuscador.innerHTML = html;
    actualizarGuiaSeleccionada(contBuscador);
}

function actualizarIndicadorFiltroFechas() {
    const boton = document.getElementById("guias-abrir-fechas");
    const activo = Boolean(document.getElementById("fecha-desde").value || document.getElementById("fecha-hasta").value);
    boton.querySelector(".guias-filtro-activo").hidden = !activo;
    boton.classList.toggle("tiene-filtro", activo);
    boton.title = activo ? "Filtrar por fechas · Filtro activo" : "Filtrar por fechas";
    boton.setAttribute("aria-label", boton.title);
}

function limpiarFiltroFecha({ recargar = true } = {}) {
    tokenFiltroFecha++;
    document.getElementById("fecha-desde").value = "";
    document.getElementById("fecha-hasta").value = "";
    document.getElementById("historial-busqueda").style.display = "none";
    document.getElementById("historial-lista").style.display = "block";
    actualizarIndicadorFiltroFechas();
    if (recargar) mostrarHistorial();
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


    busquedaAvanzadaActiva = true;
    buscando = true;

    filtrosBusquedaAvanzadaActuales = {
        producto,
        partida,
        llegada,
        desde,
        hasta
    };


    // Limpiar buscador normal visualmente
    const buscadorNormal =
        document.getElementById("buscador");

    if (buscadorNormal) {
        buscadorNormal.value = "";
    }

    const btnLimpiar =
        document.getElementById("btn-limpiar");

    if (btnLimpiar) {
        btnLimpiar.style.display = "none";
    }

    mostrarControlesOrdenamiento(false);


    // Contenedores
    const historialNormal =
        document.getElementById("historial-lista");

    const historialBusqueda =
        document.getElementById("historial-busqueda");

    const historialAvanzado =
        document.getElementById("historial-avanzado");

    const resumen =
        document.getElementById("resumen-busqueda-avanzada");

    const barraSeleccion =
        document.getElementById("barra-seleccion-guias");


    if (historialNormal) {
        historialNormal.style.display = "none";
    }

    if (historialBusqueda) {
        historialBusqueda.style.display = "none";
        historialBusqueda.innerHTML = "";
    }

    if (historialAvanzado) {
        historialAvanzado.style.display = "block";

        historialAvanzado.innerHTML = `
            <div class="loading-state">
                <div class="spinner"></div>
                <p>Buscando guías...</p>
            </div>
        `;
    }

    if (resumen) {
        resumen.style.display = "none";
    }

    if (barraSeleccion) {
        barraSeleccion.style.display = "none";
    }


    // Construir URL
    const params = new URLSearchParams();

    if (producto) params.set("producto", producto);
    if (partida)  params.set("partida", partida);
    if (llegada)  params.set("llegada", llegada);
    if (desde)    params.set("desde", desde);
    if (hasta)    params.set("hasta", hasta);

    const urlBusqueda =
        `${API_URL}/buscar-avanzado?${params.toString()}&_=${Date.now()}`;

    const token = ++tokenBusquedaAvanzada;
    const { data, error } = await fetchJSON(urlBusqueda, { cache: "no-store" });
    if (token !== tokenBusquedaAvanzada || !busquedaAvanzadaActiva) return;
    if (error) {
        historialAvanzado.innerHTML = `<div class="sin-resultados-avanzados">
            ${iconoGuia("error")} <strong>Error en la búsqueda</strong><span>${escapeHtml(error)}</span>
        </div>`;
        return;
    }

    if (
        !data ||
        data.ok !== true ||
        !Array.isArray(data.data)
    ) {

        /*console.error(
            "❌ ESTRUCTURA DE RESPUESTA INCORRECTA:",
            data
        );*/

        historialAvanzado.innerHTML = `
            <div class="sin-resultados-avanzados">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#error"></use></svg>

                <strong>No se pudo realizar la búsqueda</strong>

            </div>
        `;

        return;
    }


    // ========================================================
    // GUARDAR RESULTADOS RECIBIDOS DEL SERVIDOR
    // ========================================================
    resultadosBusquedaAvanzada = data.data;

    // ========================================================
    // ENTREGAR ESPACIO AL LISTADO
    // ========================================================

    activarModoResultadosAvanzados();

    // ========================================================
    // LIMPIAR SELECCIÓN ANTERIOR
    // ========================================================
    guiasSeleccionadasAvanzadas.clear();


    // ========================================================
    // RENDERIZAR RESULTADOS
    // ========================================================
    renderResultadosBusquedaAvanzada(
        resultadosBusquedaAvanzada
    );


    // ========================================================
    // ACTUALIZAR RESUMEN
    // ========================================================
    actualizarResumenBusquedaAvanzada();


    // ========================================================
    // ACTUALIZAR BARRA DE SELECCIÓN
    // ========================================================
    actualizarBarraSeleccionAvanzada();
}


// ============================================================
// RENDER RESULTADOS BÚSQUEDA AVANZADA
// ============================================================
function renderResultadosBusquedaAvanzada(guias) {

    const contenedor =
        document.getElementById("historial-avanzado");

    if (!contenedor) return;


    if (!guias || guias.length === 0) {

        contenedor.innerHTML = `
            <div class="sin-resultados-avanzados">

                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#carpeta"></use></svg>

                <strong>
                    No se encontraron guías
                </strong>

                <span>
                    Prueba cambiando alguno de los criterios.
                </span>

            </div>
        `;

        return;
    }


    const productoBuscado =
        filtrosBusquedaAvanzadaActuales.producto || "";


    let html = "";


    guias.forEach(g => {

        const seleccionada =
            guiasSeleccionadasAvanzadas.has(Number(g.id));


        const coincidencias =
            Array.isArray(g.items_coincidentes)
                ? g.items_coincidentes
                : [];

        const coincidenciasMostrar =
            coincidencias.slice(
                0,
                1
            );


        const coincidenciasRestantes =
            Math.max(
                0,
                coincidencias.length - 1
            );


        html += `

        <div
            class="guia-avanzada-card
                ${seleccionada ? "seleccionada" : ""}"
            data-id="${escapeHtml(g.id)}"
        >

            <div class="guia-avanzada-selector">

                <input
                    type="checkbox"
                    class="checkbox-guia-avanzada"
                    data-id="${escapeHtml(g.id)}"
                    ${seleccionada ? "checked" : ""}
                >


                <div
                    class="guia-avanzada-contenido"
                    data-ver-guia="${escapeHtml(g.id)}" role="button" tabindex="0"
                >

                    <div class="guia-avanzada-header">

                        <span class="guia-avanzada-numero">
                            ${iconoGuia('documento')} ${escapeHtml(g.numero || "Sin número")}
                        </span>

                        <span class="guia-avanzada-fecha">
                            ${escapeHtml(formatearFecha(obtenerFechaOperativa(g)))}
                        </span>

                    </div>


                    <div class="search-client">

                        <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#persona"></use></svg>

                        <span>
                            ${escapeHtml(
                                g.destinatario_nombre || "—"
                            )}
                        </span>

                    </div>


                    <div class="guia-avanzada-ruta">

                        <div class="guia-avanzada-ruta-item">

                            <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#partida"></use></svg>

                            <span>
                                ${escapeHtml(
                                    g.direccion_partida || "—"
                                )}
                            </span>

                        </div>


                        <div class="guia-avanzada-ruta-item">

                            <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#llegada"></use></svg>

                            <span>
                                ${escapeHtml(
                                    g.direccion_llegada || "—"
                                )}
                            </span>

                        </div>

                    </div>


                    ${
                        productoBuscado
                        ? `
                        <div class="coincidencias-avanzadas">

                            <div class="coincidencias-avanzadas-titulo">

                                <svg class="ui-icon" aria-hidden="true"><use href="assets/icons/icons.svg#modificado"></use></svg>

                                Coincidencia${
                                    coincidencias.length !== 1
                                        ? "s"
                                        : ""
                                } (${coincidencias.length})

                            </div>


                            ${
                                coincidencias.length > 0

                                ? coincidenciasMostrar
                                    .map(item => `

                                        <div class="item-coincidente-avanzado">

                                            <strong>
                                                ${
                                                    resaltarPalabrasAvanzado(
                                                        item.descripcion || "—",
                                                        productoBuscado
                                                    )
                                                }
                                            </strong>

                                            <div class="item-coincidente-meta">

                                                <span>
                                                    Cantidad:
                                                    ${
                                                        escapeHtml(
                                                            String(
                                                                item.cantidad ?? "—"
                                                            )
                                                        )
                                                    }
                                                </span>

                                                <span>
                                                    Unidad:
                                                    ${
                                                        escapeHtml(
                                                            String(
                                                                item.unidad || "—"
                                                            )
                                                        )
                                                    }
                                                </span>

                                            </div>

                                        </div>

                                    `)
                                    .join("")

                                + (
                                    coincidenciasRestantes > 0

                                        ? `
                                            <div class="coincidencias-mas">
                                                +${coincidenciasRestantes}
                                                ${
                                                    coincidenciasRestantes === 1
                                                        ? "coincidencia más"
                                                        : "coincidencias más"
                                                }
                                            </div>
                                        `

                                        : ""
                                )

                                : `
                                    <div
                                        style="
                                            color:#94a3b8;
                                            font-size:11px;
                                        "
                                    >
                                        Sin coincidencia de producto
                                    </div>
                                `
                            }

                        </div>
                        `
                        : ""
                    }

                </div>

            </div>

        </div>

        `;
    });


    contenedor.innerHTML = html;
    actualizarGuiaSeleccionada(contenedor);


    // ========================================================
    // EVENTOS DE CHECKBOX
    // ========================================================
    contenedor
        .querySelectorAll(".checkbox-guia-avanzada")
        .forEach(checkbox => {

            checkbox.addEventListener("change", event => {

                event.stopPropagation();

                const id =
                    Number(event.currentTarget.dataset.id);

                cambiarSeleccionGuiaAvanzada(
                    id,
                    event.currentTarget.checked
                );

            });

        });


    // ========================================================
    // CLICK SOBRE INFORMACIÓN DE LA GUÍA
    // Abre la guía en el visor
    // ========================================================
    contenedor
        .querySelectorAll("[data-ver-guia]")
        .forEach(elemento => {

            elemento.addEventListener("click", () => {

                const id =
                    Number(elemento.dataset.verGuia);

                verGuiaPorId(id);

            });

        });
}


// ============================================================
// RESALTAR PALABRAS DE LA BÚSQUEDA
// Ejemplo:
// multimetro mestek
// ============================================================
function resaltarPalabrasAvanzado(texto, busqueda) {

    let resultado =
        escapeHtml(String(texto || ""));


    const palabras =
        normalizarTexto(busqueda)
            .split(" ")
            .filter(Boolean);


    palabras.forEach(palabra => {

        const escapada =
            palabra.replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&"
            );


        const regex =
            new RegExp(
                `(${escapada})`,
                "gi"
            );


        resultado =
            resultado.replace(
                regex,
                "<mark>$1</mark>"
            );

    });


    return resultado;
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
function actualizarResumenBusquedaAvanzada() {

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


    total.textContent =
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
function limpiarBusquedaAvanzada() {
    tokenBusquedaAvanzada++;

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

    mostrarHistorial();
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
    ["mostrarHistorial", mostrarHistorial],
    ["exportarPDF", exportarPDF],
    ["limpiarBusqueda", limpiarBusqueda],
    ["toggleOrdenDireccion", toggleOrdenDireccion],
    ["filtrarPorFecha", filtrarPorFecha],
    ["limpiarFiltroFecha", limpiarFiltroFecha],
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
        inputBuscador.addEventListener("input", () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                filtrarGuias();
            }, 400);
        });
    }

    // Mostrar nombre del archivo seleccionado
    const inputFile = document.getElementById("xmlfile");
    const fileName = document.getElementById("file-name");

    if (inputFile) {
        inputFile.addEventListener("change", function() {
            const nombre = this.files[0]?.name || "Ningún archivo seleccionado";
            if (fileName) {
                fileName.textContent = nombre;
                fileName.title = nombre;
            }
        });
    }

    // Filtro por fecha automático
    const fechaDesde = document.getElementById("fecha-desde");
    const fechaHasta = document.getElementById("fecha-hasta");
    if (fechaDesde) fechaDesde.addEventListener("change", filtrarPorFecha);
    if (fechaHasta) fechaHasta.addEventListener("change", filtrarPorFecha);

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
 abrirFechas.addEventListener('click',()=>{fechas.showModal();abrirFechas.setAttribute('aria-expanded','true');document.getElementById('fecha-desde').focus();});
 document.getElementById('guias-cerrar-fechas').addEventListener('click',()=>fechas.close());
 fechas.addEventListener('close',()=>abrirFechas.setAttribute('aria-expanded','false'));
 document.querySelector('[data-guia-accion="filtrarPorFecha"]').addEventListener('click',()=>{const desde=document.getElementById('fecha-desde').value,hasta=document.getElementById('fecha-hasta').value;if(!desde||!hasta||desde<=hasta)fechas.close();});
 for(const id of ['fecha-desde','fecha-hasta'])document.getElementById(id)?.addEventListener('change',actualizarIndicadorFiltroFechas);

});

