async function guardarEnTransaccion(pool, g) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const [existentes] = await conn.query("SELECT id FROM guias WHERE numero = ?", [g.numero]);
        if (existentes.length) {
            await conn.rollback();
            return false;
        }
        const [result] = await conn.query(`
            INSERT INTO guias
            (numero, fecha_emision, hora_emision, remitente_ruc,
             remitente_nombre, destinatario_nombre, destinatario_ruc, motivo, peso_total,
             direccion_partida, direccion_llegada, fecha_inicio_traslado)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
        `, [
            g.numero,
            g.fecha_emision,
            g.hora_emision || null,
            g.remitente.ruc,
            g.remitente.razon_social,
            g.destinatario.nombre,
            g.destinatario.ruc || null,
            g.traslado?.motivo,
            g.traslado?.peso_total === "" ? null : g.traslado?.peso_total,
            g.partida?.direccion,
            g.llegada?.direccion,
            g.fecha_inicio_traslado || null
        ]);

        const guiaId = result.insertId;

        for (const item of g.items) {
            await conn.query(`
                INSERT INTO guia_items 
                (guia_id, linea, codigo_bien, descripcion, cantidad, unidad)
                VALUES (?, ?, ?, ?, ?, ?)
            `, [
                guiaId,
                item.linea,
                item.codigo_bien,
                item.descripcion,
                item.cantidad,
                item.unidad
            ]);
        }

        await conn.commit();
        return true;
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
}
module.exports = guardarEnTransaccion;
