function validarGuia(g) {
    const texto = valor => typeof valor === "string" && valor.trim().length > 0;
    const opcional = valor => valor == null || typeof valor === "string";
    const decimal = valor => (typeof valor === "string" || typeof valor === "number") &&
        /^\d+(\.\d+)?$/.test(valor) && Number.isFinite(Number(valor));
    if (!texto(g?.numero)) return "Falta el número de la guía.";
    if (!texto(g.fecha_emision) || !/^\d{4}-\d{2}-\d{2}$/.test(g.fecha_emision)) return "Revisa la fecha de emisión.";
    const fecha = new Date(g.fecha_emision + "T00:00:00Z");
    if (Number.isNaN(fecha.getTime()) || !fecha.toISOString().startsWith(g.fecha_emision + "T")) return "La fecha de emisión no existe.";
    if (!texto(g.remitente?.ruc) || !/^\d{11}$/.test(g.remitente?.ruc || "")) return "El RUC del remitente debe tener 11 dígitos.";
    if (g.destinatario?.ruc != null && g.destinatario.ruc !== "" &&
        (!texto(g.destinatario.ruc) || !/^\d{11}$/.test(g.destinatario.ruc))) {
        return "El RUC del destinatario debe tener 11 dígitos.";
    }
    if (!texto(g.remitente?.razon_social) || !texto(g.destinatario?.nombre)) return "Falta el nombre del remitente o destinatario.";
    if (![g.hora_emision, g.traslado?.motivo, g.partida?.direccion, g.llegada?.direccion].every(opcional)) return "Revisa los datos del traslado.";
    if (g.fecha_inicio_traslado && (!/^\d{4}-\d{2}-\d{2}$/.test(g.fecha_inicio_traslado) ||
        Number.isNaN(Date.parse(g.fecha_inicio_traslado)) ||
        new Date(g.fecha_inicio_traslado).toISOString().slice(0, 10) !== g.fecha_inicio_traslado)) return "Revisa la fecha de inicio de traslado.";
    const peso = g.traslado?.peso_total;
    if (peso != null && peso !== "" && !decimal(peso)) return "Revisa el peso total.";
    if (!Array.isArray(g.items) || !g.items.length) return "La guía debe incluir al menos una línea de bienes.";
    for (const [indice, item] of g.items.entries()) {
        if (!item || !texto(item.descripcion) || !texto(item.unidad) ||
            !opcional(item.codigo_bien) || !(opcional(item.linea) || Number.isInteger(item.linea)) || !decimal(item.cantidad) || Number(item.cantidad) <= 0) {
            return "Revisa la descripción, cantidad y unidad de la línea " + (indice + 1) + ".";
        }
    }
    return null;
}
if (typeof module !== "undefined") module.exports = validarGuia;
