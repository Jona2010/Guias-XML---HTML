const movimientosDeBotones = new WeakMap();
const preferenciaMovimiento = matchMedia("(prefers-reduced-motion: reduce)");

function marcarPulsacion(control) {
    // Cancel the previous effect when the same control is pressed again.
    movimientosDeBotones.get(control)?.cancel();
    const pulso = "0 0 0 3px rgb(36 93 148 / 26%)";
    const pasos = preferenciaMovimiento.matches
        ? [{ boxShadow: "none" }, { boxShadow: pulso, offset: .32 }, { boxShadow: "none" }]
        : [{ scale: 1 }, { scale: .96, boxShadow: pulso, offset: .25 }, { scale: 1 }];
    const animacion = control.animate(pasos, { duration: 290, easing: "ease-out" });
    movimientosDeBotones.set(control, animacion);
}

function animarIconoLocal(icono, nombre) {
    const movimientos = {
        refresh: ["rotate(0deg)", "rotate(360deg)"],
        "search-to-x": ["scale(1)", "scale(.72) rotate(-20deg)", "scale(1)"],
        download: ["translateY(0)", "translateY(3px)", "translateY(0)"]
    };
    const posiciones = movimientos[nombre];
    if (!posiciones) return;
    movimientosDeBotones.get(icono)?.cancel();
    const animacion = icono.animate(posiciones.map(transform => ({ transform })), {
        duration: nombre === "refresh" ? 530 : 380,
        easing: nombre === "refresh" ? "ease-in-out" : "ease-out"
    });
    movimientosDeBotones.set(icono, animacion);
}

document.addEventListener("click", event => {
    const control = event.target.closest("main button:not(.indicador-cabecera), #importar-xml button");
    if (control && !control.matches(":disabled")) marcarPulsacion(control);
}, { capture: true });

document.addEventListener("toggle", event => {
    const dialogo = event.target;
    if (!(dialogo instanceof HTMLDialogElement) || event.newState !== "open") return;
    movimientosDeBotones.get(dialogo)?.cancel();
    const pasos = preferenciaMovimiento.matches
        ? [{ opacity: .82 }, { opacity: 1 }]
        : [{ opacity: .72, scale: .98 }, { opacity: 1, scale: 1 }];
    movimientosDeBotones.set(dialogo, dialogo.animate(pasos, { duration: 170, easing: "ease-out" }));
}, { capture: true });

let reproductorIconos;
const iconosEnMovimiento = new WeakSet();

async function animarIcono(elemento, nombre) {
    if (!elemento || iconosEnMovimiento.has(elemento)) return;
    const icono = elemento.querySelector(".ui-icon");
    if (!icono) return;
    if (preferenciaMovimiento.matches) {
        animarIconoLocal(icono, nombre);
        return;
    }
    iconosEnMovimiento.add(elemento);
    let iniciado = false;
    try {
        reproductorIconos ??= new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "assets/vendor/lottie_light.min.js";
            script.onload = () => resolve(window.lottie);
            script.onerror = reject;
            document.head.append(script);
        }).catch(error => {
            reproductorIconos = undefined;
            throw error;
        });
        const lottie = await reproductorIconos;
        if (!elemento.isConnected) return;
        const capa = document.createElement("span");
        capa.className = "ui-icon-lottie";
        capa.setAttribute("aria-hidden", "true");
        icono.after(capa);
        const animacion = lottie.loadAnimation({
            container: capa,
            renderer: "svg",
            loop: false,
            autoplay: false,
            path: `assets/animations/${nombre}.json`
        });
        await new Promise(resolve => {
            const limite = setTimeout(resolve, 5000);
            const terminar = () => { clearTimeout(limite); resolve(); };
            animacion.addEventListener("DOMLoaded", () => {
                iniciado = true;
                icono.classList.add("ui-icon-inactivo");
                animacion.setSpeed(nombre === "download" ? 2.5 : 1.6);
                animacion.play();
            });
            ["complete", "data_failed", "error"].forEach(evento => animacion.addEventListener(evento, terminar));
        });
        animacion.destroy();
        capa.remove();
        icono.classList.remove("ui-icon-inactivo");
    } catch (error) {
        elemento.querySelector(".ui-icon-lottie")?.remove();
        icono.classList.remove("ui-icon-inactivo");
        console.debug("No se pudo reproducir el icono:", error);
    } finally {
        if (!iniciado && icono.isConnected) animarIconoLocal(icono, nombre);
        iconosEnMovimiento.delete(elemento);
    }
}

let guiasPaginaHistorial = [];
let numeroPaginaDelResumen = 1;

let ultimaGuiaEmitida = null;
let ordenEstadoConexion = 0;

const formatoTotal = new Intl.NumberFormat("es-PE");
let totalAnterior;
let cuadroTotal;

function mostrarTotal(total) {
    const destino = document.getElementById("resumen-total");
    if (total === totalAnterior) return;
    const primero = totalAnterior === undefined;
    totalAnterior = total;
    cancelAnimationFrame(cuadroTotal);
    destino.textContent = formatoTotal.format(total);
    if (!primero || !total || preferenciaMovimiento.matches) return;

    function iniciar() {
        if (totalAnterior !== total || preferenciaMovimiento.matches) return;
        const inicio = performance.now();
        function contar(ahora) {
            const progreso = Math.min(1, Math.max(0, (ahora - inicio) / 650));
            destino.textContent = formatoTotal.format(Math.round(total * (1 - (1 - progreso) ** 3)));
            if (progreso < 1) cuadroTotal = requestAnimationFrame(contar);
        }
        cuadroTotal = requestAnimationFrame(contar);
    }
    const portada = document.getElementById("inicio-sistema");
    if (portada && !portada.hidden) portada.addEventListener("inicio-completo", iniciar, { once: true });
    else iniciar();
}

function actualizarResumenHistorial(guias, total, paginaActual, datos) {
    guiasPaginaHistorial = guias;
    numeroPaginaDelResumen = paginaActual + 1;
    const incluyeUltimaEmision = Object.hasOwn(datos, "ultimaGuia");
    if (incluyeUltimaEmision) ultimaGuiaEmitida = datos.ultimaGuia;
    else if (paginaActual === 0) ultimaGuiaEmitida = guias[0] || null;

    const ultima = document.getElementById("cabecera-ultima");
    ultima.title = incluyeUltimaEmision ? "Abrir la última guía emitida" : "Abrir la primera guía del historial";
    document.getElementById("cabecera-etiqueta-ultima").textContent = incluyeUltimaEmision ? "Última guía" : "Primera del historial";
    document.getElementById("cabecera-etiqueta-emision").textContent = incluyeUltimaEmision ? "Última emisión" : "Su fecha de emisión";
    mostrarTotal(total);
    const numeroPrevio = document.getElementById("resumen-ultima").textContent;
    const fechaPrevia = document.getElementById("cabecera-emision").textContent;
    document.getElementById("resumen-ultima").textContent = ultimaGuiaEmitida?.numero || "—";
    ultima.disabled = !ultimaGuiaEmitida;
    const emision = formatearFecha(ultimaGuiaEmitida?.fecha_emision);
    document.getElementById("cabecera-emision").textContent = emision || "—";
    document.getElementById("emision-movil").textContent = emision;
    if (!preferenciaMovimiento.matches && ultimaGuiaEmitida && numeroPrevio !== "—") {
        if (numeroPrevio !== ultimaGuiaEmitida.numero) {
            ultima.querySelector("svg").animate(
                [{ transform: "translateY(0)" }, { transform: "translateY(-4px)" }, { transform: "translateY(0)" }],
                { duration: 360, easing: "ease-out" }
            );
        }
        if (fechaPrevia !== emision) {
            document.getElementById("cabecera-emision").animate([{ opacity: .35 }, { opacity: 1 }], 350);
        }
    }
    const etiquetaVersion = document.getElementById("cabecera-version");
    etiquetaVersion.hidden = !datos.version;
    etiquetaVersion.textContent = datos.version ? `v${datos.version}` : "";
    const exportar = document.getElementById("resumen-exportar");
    if (exportar) exportar.disabled = !guias.length;
}

let ultimoEstadoBD = "pendiente";
const peticionesBD = new Set();

function pintarEstadoBD() {
    const estado = peticionesBD.size && ["error", "sin-conexion"].includes(ultimoEstadoBD)
        ? "reconectando" : ultimoEstadoBD;
    const indicador = document.getElementById("cabecera-conexion");
    if (indicador.dataset.estado === estado) return;
    const etiquetas = {
        conectada: "Conectada", reconectando: "Reconectando…",
        "sin-conexion": "Sin conexión", error: "No disponible", pendiente: "Comprobando…"
    };
    const icono = estado === "conectada" ? "bd-conectada" :
        estado === "sin-conexion" || estado === "error" ? "bd-error" : "base-datos";
    const grupo = indicador.closest(".indicador-conexion");
    grupo.querySelector("use").setAttribute("href", "assets/icons/icons.svg#" + icono);
    grupo.dataset.estado = indicador.dataset.estado = estado;
    indicador.textContent = etiquetas[estado];
}

function iniciarPeticionBD(orden) {
    peticionesBD.add(orden);
    pintarEstadoBD();
}

function actualizarConexionBD(orden, respuesta) {
    peticionesBD.delete(orden);
    if (orden >= ordenEstadoConexion && respuesta.error !== "__ABORTED__") {
        let estado;
        if (respuesta.ok && respuesta.data?.ok === true) estado = "conectada";
        else if (respuesta.status === 0) estado = "sin-conexion";
        else if (respuesta.status >= 500 || respuesta.status < 300 || respuesta.status === 404 && !respuesta.data) {
            estado = "error";
        }
        if (estado) {
            ordenEstadoConexion = orden;
            ultimoEstadoBD = estado;
            for (const anterior of peticionesBD) if (anterior < orden) peticionesBD.delete(anterior);
        }
    }
    pintarEstadoBD();
}

async function leerXMLParaComparar(archivo, etiqueta) {
    try {
        const guia = await leerArchivoGuiaXML(archivo);
        if (!guia.numero) throw new Error("Falta el número de la guía.");
        return guia;
    } catch (error) {
        throw new Error(`${etiqueta} · ${error.message || "No se pudo leer el XML."}`);
    }
}

function compararBienes(base, destino) {
    const normalizar = valor => String(valor ?? "").trim().toUpperCase();
    const codigo = item => normalizar(item.codigo_bien).replace(/^[-—]+$/, "");
    const descripcion = item => normalizar(item.descripcion);
    const firma = item => JSON.stringify([
        codigo(item), descripcion(item), item.cantidad == null || item.cantidad === "" ? "" : Number(item.cantidad),
        normalizar(item.unidad)
    ]);
    let pendientesBase = [];
    const pendientesDestino = [...destino];
    for (const item of base) {
        const indice = pendientesDestino.findIndex(candidato => firma(candidato) === firma(item));
        if (indice < 0) pendientesBase.push(item);
        else pendientesDestino.splice(indice, 1);
    }

    const modificados = [];
    const mismaLinea = (anterior, nuevo) => {
        const linea = normalizar(anterior.linea);
        return linea && linea === normalizar(nuevo.linea) &&
            base.filter(item => normalizar(item.linea) === linea).length === 1 &&
            destino.filter(item => normalizar(item.linea) === linea).length === 1;
    };
    const criterios = [
        (anterior, nuevo) => codigo(anterior) && codigo(anterior) === codigo(nuevo),
        (anterior, nuevo) => (!codigo(anterior) || !codigo(nuevo)) &&
            descripcion(anterior) && descripcion(anterior) === descripcion(nuevo),
        mismaLinea
    ];
    for (const coincide of criterios) {
        pendientesBase = pendientesBase.filter(anterior => {
            const indice = pendientesDestino.findIndex(nuevo => coincide(anterior, nuevo));
            if (indice < 0) return true;
            modificados.push([anterior, pendientesDestino.splice(indice, 1)[0]]);
            return false;
        });
    }

    return { agregados: pendientesDestino, eliminados: pendientesBase, modificados };
}

function compararDatosGuia(original, modificada) {
    const campos = [
        ["Número de guía", guia => guia.numero],
        ["Fecha de emisión", guia => guia.fecha_emision],
        ["Hora de emisión", guia => guia.hora_emision],
        ["Remitente", guia => guia.remitente.razon_social],
        ["RUC del remitente", guia => guia.remitente.ruc],
        ["Destinatario", guia => guia.destinatario.nombre],
        ["RUC del destinatario", guia => guia.destinatario.ruc],
        ["Inicio de traslado", guia => guia.fecha_inicio_traslado],
        ["Motivo de traslado", guia => guia.traslado.motivo],
        ["Peso total", guia => {
            const { peso_total, unidad_peso } = guia.traslado;
            if (!peso_total) return "";
            const peso = Number(peso_total);
            return [Number.isFinite(peso) ? peso : peso_total, unidad_peso].filter(valor => valor !== "").join(" ");
        }],
        ["Punto de partida", guia => guia.partida.direccion],
        ["Punto de llegada", guia => guia.llegada.direccion]
    ];

    return campos.map(([campo, obtener]) => [campo, obtener(original) || "", obtener(modificada) || ""])
        .filter(([, antes, despues]) => antes !== despues);
}

function renderizarComparacion(contenedor, original, modificada) {
    const cambios = compararBienes(original.items, modificada.items);
    const datos = compararDatosGuia(original, modificada);
    const filas = [
        ...cambios.modificados.map(([antes, despues]) => ["modificado", "Modificado", antes, despues]),
        ...cambios.agregados.map(item => ["agregado", "Agregado", null, item]),
        ...cambios.eliminados.map(item => ["eliminado", "Eliminado", item, null])
    ];
    const describir = item => item
        ? [item.linea && `Línea ${item.linea}`, item.codigo_bien, item.descripcion,
            [item.cantidad, item.unidad].filter(v => v != null && v !== "").join(" ")].filter(Boolean).join(" · ")
        : "—";
    const etiquetaOriginal = `SUNAT · ${escapeHtml(original.numero)}`;
    const etiquetaModificada = `Modificada · ${escapeHtml(modificada.numero)}`;
    const columnas = `<th scope="col">${etiquetaOriginal}</th><th scope="col">${etiquetaModificada}</th>`;
    const valores = (antes, despues) => `
        <td data-columna="${etiquetaOriginal}">${escapeHtml(antes || "—")}</td>
        <td data-columna="${etiquetaModificada}">${escapeHtml(despues || "—")}</td>`;

    contenedor.innerHTML = `
        <section>
            <h3>Datos de la guía</h3>
            ${datos.length ? `<div class="comparar-tabla-scroll"><table class="comparar-tabla">
                <thead><tr><th scope="col">Campo</th>${columnas}</tr></thead>
                <tbody>${datos.map(([campo, antes, despues]) => `<tr>
                    <th scope="row">${escapeHtml(campo)}</th>${valores(antes, despues)}
                </tr>`).join("")}</tbody>
            </table></div>` : "<p>Los datos de la guía coinciden.</p>"}
        </section>
        <section>
            <h3>Bienes transportados</h3>
            <div class="comparar-resumen">
                <span>${iconoGuia("agregado")} Agregados: ${cambios.agregados.length}</span>
                <span>${iconoGuia("eliminado")} Eliminados: ${cambios.eliminados.length}</span>
                <span>${iconoGuia("modificado")} Modificados: ${cambios.modificados.length}</span>
            </div>
            ${filas.length ? `<div class="comparar-tabla-scroll"><table class="comparar-tabla">
                <thead><tr><th scope="col">Cambio</th>${columnas}</tr></thead>
                <tbody>${filas.map(([icono, etiqueta, antes, despues]) => `<tr>
                    <th scope="row"><span class="comparar-cambio ${icono}">${iconoGuia(icono)} ${etiqueta}</span></th>
                    ${valores(describir(antes), describir(despues))}
                </tr>`).join("")}</tbody>
            </table></div>` : "<p>Los bienes, cantidades y unidades coinciden.</p>"}
        </section>
    `;
}

function renderizarDiferenciasPDF(contenedor, original, editado, { retiradas, añadidas }) {
    const titulo = "<h3>Texto de los PDF</h3>";
    const paginasSinTexto = (paginas, nombre) => {
        const numeros = paginas.filter(pagina => !pagina.lineas.length).map(pagina => pagina.numero);
        return numeros.length ? `<p>${nombre} · páginas sin texto extraíble: ${numeros.join(", ")}. Revísalas visualmente.</p>` : "";
    };
    const avisos = paginasSinTexto(original, "Original") + paginasSinTexto(editado, "Editado");
    if (![original, editado].every(paginas => paginas.some(pagina => pagina.lineas.length))) {
        contenedor.innerHTML = titulo + avisos + "<p>Para comparar el texto se necesita texto extraíble en ambos PDF.</p>";
        return;
    }

    const columna = (titulo, lineas) => `
        <div><h4>${titulo} (${lineas.length})</h4>
            ${lineas.length ? `<ul>${lineas.map(({ numero, texto }) =>
                `<li><small>Pág. ${numero}</small> · ${escapeHtml(texto)}</li>`
            ).join("")}</ul>` : "<p>Sin líneas.</p>"}
        </div>`;
    contenedor.innerHTML = titulo + `
        <p>Compara el texto extraído. La maquetación, las imágenes y las firmas se revisan visualmente.</p>
        ${avisos}
        ${retiradas.length || añadidas.length ? `<div class="comparar-pdf-columnas">
            ${columna("Solo en el PDF original", retiradas)}
            ${columna("Solo en el PDF editado", añadidas)}
        </div>` : "<p>El texto extraído coincide.</p>"}`;
}

function renderizarCrucePDF(contenedor, guias, pdfs) {
    const [original, modificada] = guias;
    const textosPDF = pdfs.map(paginas => paginas.map(({ numero, lineas }) =>
        [numero, normalizarTexto(lineas.join(" "))]
    ).filter(([, texto]) => texto));
    const visibles = new Set(["Número de guía", "Remitente", "RUC del remitente", "Destinatario", "RUC del destinatario",
        "Motivo de traslado", "Punto de partida", "Punto de llegada"]);
    const datos = compararDatosGuia(original, modificada).filter(([campo]) => campo !== "Número de guía");
    const filas = [["Número de guía", original.numero, modificada.numero], ...datos];
    const bienes = compararBienes(original.items, modificada.items);
    const pares = [
        ...bienes.modificados,
        ...bienes.agregados.map(item => [null, item]),
        ...bienes.eliminados.map(item => [item, null])
    ];
    for (const [antes, despues] of pares) {
        filas.push([`Bien · línea ${despues?.linea || antes?.linea || "sin número"}`, antes?.descripcion, despues?.descripcion, true]);
    }

    function celda(valor, paginas, buscar, columna) {
        const termino = normalizarTexto(valor);
        const coincidencias = buscar && termino.length >= 4
            ? paginas.filter(([, texto]) => ` ${texto} `.includes(` ${termino} `))
            : [];
        const status = !valor ? "Sin valor en el XML"
            : !buscar || termino.length < 4 ? "Revisión manual"
            : !paginas.length ? "PDF sin texto extraíble"
            : coincidencias.length ? `Localizado en pág. ${coincidencias.map(([numero]) => numero).join(", ")}`
            : "Sin coincidencia textual";
        return `<td data-columna="${columna}">${escapeHtml(valor || "—")}<br><small>${status}</small></td>`;
    }

    contenedor.innerHTML = `
        <h3>Referencias del XML en cada PDF</h3>
        <p>Las páginas indicadas contienen el texto buscado. Revisa la fila en el PDF para confirmar el contexto, la cantidad y la unidad.</p>
        <div class="comparar-tabla-scroll"><table class="comparar-tabla">
            <thead><tr><th scope="col">Campo</th><th scope="col">Original</th><th scope="col">Editado</th></tr></thead>
            <tbody>${filas.map(([campo, antes, despues, bien]) => `
                <tr><th scope="row">${escapeHtml(campo)}</th>
                    ${celda(antes, textosPDF[0], bien || visibles.has(campo), "Original")}
                    ${celda(despues, textosPDF[1], bien || visibles.has(campo), "Editado")}
                </tr>`).join("")}</tbody>
        </table></div>`;
}


function exportarPaginaHistorial() {
    const pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(17);
    pdf.setTextColor(21, 59, 96);
    pdf.text("Historial de guías", 14, 22);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(`Página ${numeroPaginaDelResumen} · ${guiasPaginaHistorial.length} registros`, 14, 30);
    let y = 47;
    for (const guia of guiasPaginaHistorial) {
        const cliente = pdf.splitTextToSize(guia.destinatario_nombre || "—", 106);
        const alto = Math.max(12, cliente.length * 5 + 5);
        if (y + alto > 278) {
            pdf.addPage();
            y = 22;
        }
        pdf.text(String(guia.numero || "—"), 14, y);
        pdf.text(cliente, 53, y);
        pdf.text(formatearFecha(obtenerFechaOperativa(guia)) || "—", 169, y);
        pdf.setDrawColor(217, 226, 237);
        pdf.line(14, y + alto - 5, 196, y + alto - 5);
        y += alto;
    }
    pdf.save(`historial_guias_pagina_${numeroPaginaDelResumen}.pdf`);
    animarIcono(document.getElementById("resumen-exportar"), "download");
}

function registrarReciente(id, guia) {
    const recientes = leerRecientes().filter(item => item.id !== id);
    recientes.unshift({
        id, numero: guia.numero, fecha: guia.fecha_emision,
        destinatario: guia.destinatario.nombre
    });
    try { sessionStorage.setItem("guias.recientes", JSON.stringify(recientes.slice(0, 10))); }
    catch { /* El navegador puede bloquear el almacenamiento. */ }
}

function leerRecientes() {
    try {
        return JSON.parse(sessionStorage.getItem("guias.recientes") || "[]")
            .filter(guia => Number.isSafeInteger(guia.id) && typeof guia.numero === "string");
    } catch { return []; }
}

function abrirRecientes() {
    const dialogo = document.getElementById("guias-recientes");
    const lista = document.getElementById("lista-recientes");
    lista.replaceChildren();
    const plantilla = document.getElementById("fila-reciente");
    for (const {id, numero, fecha, destinatario} of leerRecientes()) {
        // Las sesiones anteriores solo guardaban el número y el identificador.
        const registro = guiasPaginaHistorial.find(item => Number(item.id) === id);
        const emision = fecha || registro?.fecha_emision;
        const cliente = destinatario || registro?.destinatario_nombre;
        const boton = plantilla.content.firstElementChild.cloneNode(true);
        if (id === guiaSeleccionadaId) boton.setAttribute("aria-current", "true");
        boton.querySelector("strong").textContent = numero;
        boton.querySelector(".reciente-cliente").textContent =
            cliente && cliente !== "-" ? cliente : "Destinatario no disponible";
        if (typeof emision === "string" && emision) {
            boton.querySelector(".reciente-fecha").textContent = "Emisión " + formatearFecha(emision);
        }
        boton.addEventListener("click", () => {
            dialogo.close();
            verGuiaPorId(id);
        });
        lista.append(boton);
    }
    if (!lista.childElementCount) lista.textContent = "Aquí aparecerán las guías que abras en esta pestaña.";
    dialogo.showModal();
    lista.scrollTop = 0;
}

const formatoMovil = matchMedia("(max-width: 760px), (max-width: 950px) and (max-height: 520px)");
let posicionHistorialMovil = 0;

function mostrarDetalleMovil() {
    if (!formatoMovil.matches) return;
    const principal = document.querySelector("main");
    if (principal.dataset.vistaMovil !== "guia") posicionHistorialMovil = window.scrollY;
    principal.dataset.vistaMovil = "guia";
    requestAnimationFrame(() => {
        document.getElementById("panel-guia").focus({ preventScroll: true });
        window.scrollTo(0, 0);
    });
}

function enfocarPaginaHistorialMovil() {
    if (!formatoMovil.matches || document.querySelector("main").dataset.vistaMovil === "guia") return;
    const historial = document.getElementById("panel-historial");
    historial.focus({ preventScroll: true });
    historial.scrollIntoView({ block: "start" });
}

function volverAlHistorialMovil() {
    const principal = document.querySelector("main");
    delete principal.dataset.vistaMovil;
    requestAnimationFrame(() => {
        const historial = document.getElementById("panel-historial");
        const fila = historial.querySelector(".fila-activa");
        (fila && fila.getClientRects().length ? fila : historial).focus({ preventScroll: true });
        window.scrollTo(0, posicionHistorialMovil);
    });
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("pro-guias").addEventListener("click", restablecerHistorial);
    document.getElementById("pro-buscar").addEventListener("click", () => {
        const campo = document.getElementById("buscador");
        if (campo.getClientRects().length) campo.focus();
        else document.getElementById("btn-toggle-avanzada").click();
    });
    document.getElementById("recientes-movil").addEventListener("click", abrirRecientes);
    document.getElementById("pro-recientes").addEventListener("click", abrirRecientes);
    const plantilla = document.getElementById("tutorial-importacion");
    document.querySelectorAll("[data-tutorial]").forEach(contenedor => {
        contenedor.append(plantilla.content.cloneNode(true));
    });
    const ayuda = document.getElementById("ayuda-importacion");
    document.querySelectorAll("[data-abrir-tutorial]").forEach(boton => {
        boton.addEventListener("click", () => {
            ayuda.querySelector(".tutorial-xml").classList.remove("pausado");
            ayuda.querySelector("[data-pausar-tutorial]").textContent = "Pausar animación";
            ayuda.showModal();
        });
    });
    document.getElementById("cerrar-ayuda-importacion").addEventListener("click", () => ayuda.close());
    document.getElementById("volver-historial").addEventListener("click", volverAlHistorialMovil);
    document.querySelectorAll("[data-pausar-tutorial]").forEach(boton => {
        boton.addEventListener("click", () => {
            const pausado = boton.closest(".tutorial-xml").classList.toggle("pausado");
            boton.textContent = pausado ? "Reanudar animación" : "Pausar animación";
        });
    });

    const dialogo = document.getElementById("comparar-guias");
    const formulario = document.getElementById("comparar-form");
    const estado = document.getElementById("comparar-estado");
    const resultado = document.getElementById("comparar-resultado");
    const ejecutar = formulario.querySelector("[type=submit]");
    const { base, destino, pdfOriginal, pdfEditado, modo, pdfCruce } = formulario.elements;
    const opcionesPDF = formulario.querySelector(".comparar-documentos-pdf");
    let solicitud;

    function actualizarArchivos() {
        solicitud?.abort();
        const xmlListos = base.files.length && destino.files.length;
        const pdfListos = pdfOriginal.files.length && pdfEditado.files.length;
        const mixto = modo.value === "mixto";
        destino.closest("fieldset").hidden = mixto;
        opcionesPDF.hidden = mixto;
        pdfCruce.closest("fieldset").hidden = !mixto;
        ejecutar.disabled = mixto ? !(base.files.length && pdfCruce.files.length) : !xmlListos && !pdfListos;
        resultado.replaceChildren();
        estado.textContent = "";
    }

    formulario.addEventListener("change", actualizarArchivos);
    document.querySelectorAll("[data-abrir-comparacion]").forEach(boton => {
        boton.addEventListener("click", () => {
            formulario.reset();
            opcionesPDF.open = false;
            actualizarArchivos();
            dialogo.showModal();
            base.focus();
        });
    });
    document.getElementById("cerrar-comparacion").addEventListener("click", () => dialogo.close());
    dialogo.addEventListener("close", () => { solicitud?.abort(); });
    formulario.addEventListener("submit", async evento => {
        evento.preventDefault();
        const archivosXML = [base.files[0], destino.files[0]];
        const archivosPDF = [pdfOriginal.files[0], pdfEditado.files[0]];
        const xmlListos = archivosXML.every(Boolean);
        const pdfListos = archivosPDF.every(Boolean);
        const mixto = modo.value === "mixto";
        if (mixto && (!archivosXML[0] || !pdfCruce.files[0])) return;
        if (!mixto && archivosXML.some(Boolean) && !xmlListos) {
            estado.textContent = "Completa la pareja XML con el original y el generado.";
            return;
        }
        if (!mixto && archivosPDF.some(Boolean) && !pdfListos) {
            estado.textContent = "Completa la pareja PDF con el original y el editado.";
            return;
        }
        if (!mixto && !xmlListos && !pdfListos) return;

        const carga = new AbortController();
        solicitud?.abort();
        solicitud = carga;
        resultado.replaceChildren();
        ejecutar.disabled = true;
        estado.textContent = "Leyendo los documentos…";

        try {
            if (mixto) {
                const archivo = pdfCruce.files[0];
                const guia = await leerXMLParaComparar(archivosXML[0], "Guía XML");
                const lector = await import("./comparar-pdf.mjs");
                const cruce = await import("./cruce-guia.mjs");
                carga.signal.throwIfAborted();
                const paginas = await lector.leerTextoPDF(archivo, carga.signal, true);
                if (carga.signal.aborted || !dialogo.open) return;
                const informe = cruce.comparar(guia, paginas);
                cruce.mostrar(resultado, informe);
                estado.textContent = "Comparación de la guía " + guia.numero;
                resultado.scrollIntoView({ block: "start" });
                return;
            }
            const [xml, pdf] = await Promise.allSettled([
                xmlListos ? Promise.all([
                    leerXMLParaComparar(archivosXML[0], "XML original de SUNAT"),
                    leerXMLParaComparar(archivosXML[1], "Guía modificada")
                ]) : null,
                pdfListos ? (async () => {
                    const lector = await import("./comparar-pdf.mjs");
                    const documentos = await Promise.all(archivosPDF.map(async (archivo, posicion) => {
                        try {
                            return await lector.leerTextoPDF(archivo, carga.signal);
                        } catch (error) {
                            const nombre = posicion ? "PDF editado" : "PDF original";
                            const detalle = error.name === "PasswordException" ? "El archivo está protegido con contraseña."
                                : "No se pudo extraer el texto. Verifica que el archivo abra como PDF.";
                            throw new Error(`${nombre} · ${detalle}`);
                        }
                    }));
                    return { documentos, cambios: lector.diferenciasTextoPDF(...documentos) };
                })() : null
            ]);
            if (carga.signal.aborted || !dialogo.open) return;

            const errores = [xml, pdf].filter(respuesta => respuesta.status === "rejected")
                .map(respuesta => respuesta.reason.message);
            const guias = xml.value;
            const lectura = pdf.value;
            if (guias) {
                const contenidoXML = document.createElement("div");
                renderizarComparacion(contenidoXML, ...guias);
                resultado.append(contenidoXML);
            }
            if (lectura) {
                const contenidoPDF = document.createElement("section");
                renderizarDiferenciasPDF(contenidoPDF, ...lectura.documentos, lectura.cambios);
                resultado.append(contenidoPDF);
            }
            if (guias && lectura) {
                const cruce = document.createElement("section");
                renderizarCrucePDF(cruce, guias, lectura.documentos);
                resultado.append(cruce);
            }

            if (guias) {
                const [original, modificada] = guias;
                errores.unshift(original.numero === modificada.numero
                    ? `Comparación de la guía ${original.numero}`
                    : `Los XML tienen números de guía distintos (${original.numero} y ${modificada.numero}).`);
            }
            estado.textContent = errores.join(" · ") || "Comparación de PDF lista.";
        } catch (error) {
            if (carga.signal.aborted) return;
            estado.textContent = error.name === "PasswordException" ? "El PDF está protegido con contraseña."
                : error.name === "InvalidPDFException" ? "El PDF no es válido."
                : error.message || "No se pudo completar la comparación.";
        } finally {
            if (solicitud === carga && !carga.signal.aborted) ejecutar.disabled = false;
        }
    });


    document.getElementById("cabecera-total").addEventListener("click", restablecerHistorial);
    document.getElementById("cabecera-ultima").addEventListener("click", () => {
        if (!ultimaGuiaEmitida) return;
        const id = ultimaGuiaEmitida.id;
        verGuiaPorId(Number(id));
    });
    document.getElementById("resumen-buscar")?.addEventListener("click", () => document.getElementById("btn-toggle-avanzada").click());
    document.getElementById("resumen-exportar")?.addEventListener("click", () => {
        try { exportarPaginaHistorial(); }
        catch (error) {
            console.error("Error al exportar historial:", error);
            mostrarAlerta("No se pudo exportar el historial.", "error");
        }
    });
    document.getElementById("panel-historial").addEventListener("keydown", event => {
        if (event.target.matches("[data-guia-id], [data-ver-guia]") && ["Enter", " "].includes(event.key)) {
            event.preventDefault();
            event.target.click();
        }
    });
});
