require("dotenv").config();

const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

const express = require("express");
const cors = require("cors");
const mysql = require("mysql2/promise");
const path = require("path");
const { readFile } = require("node:fs/promises");
const { version } = require("./package.json");

const validarGuia = require("./public/validar-guia");
const guardarEnTransaccion = require("./guardar-guia");

const app = express();

app.disable("x-powered-by");
app.use(cors());
app.use(express.json({ limit: "5mb" }));

// Vercel entrega los recursos estáticos de public/ desde el CDN.
if (process.env.VERCEL !== "1") {
    app.use(express.static(path.join(__dirname, "public")));
}

// Si la solicitud de inicio llega a Express, sirve el mismo HTML del CDN.
app.get(["/", "/index.html"], async (_req, res) => {
    const html = await readFile(path.join(__dirname, "public", "index.html"), "utf8");
    res.set("Cache-Control", "public, max-age=0, must-revalidate");
    res.type("html").send(html);
});

// ----------------------
// POOL MYSQL
// Credenciales SOLO por variables de entorno
// ----------------------
const requiredDbEnv = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASS"];
const missingDbEnv = requiredDbEnv.filter((key) => !process.env[key]);

if (missingDbEnv.length) {
    console.warn(`⚠️ Faltan variables de entorno: ${missingDbEnv.join(", ")}`);
}

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASS,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_LIMIT || 5),
    queueLimit: 0,
    connectTimeout: 10000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    ssl: String(process.env.DB_SSL || "false").toLowerCase() === "true"
        ? { rejectUnauthorized: true }
        : undefined,
    typeCast(field, next) {
        if (field.type === "NEWDECIMAL" || field.type === "DECIMAL") {
            const value = field.string();
            return value === null ? null : parseFloat(value);
        }
        return next();
    }
});

// ----------------------
// QUERY HELPER
// ✅ Usa pool.query (no execute) para LIMIT/OFFSET
// ----------------------
async function query(sql, params = []){
    const [rows] = await pool.query(sql, params);
    return rows;
}

// ----------------------
// HEALTH CHECK API
// ----------------------
app.post("/api/auth/login", async (req, res) => {

    try {

        const correo =
            String(req.body.correo || "")
                .trim()
                .toLowerCase();

        const password =
            String(req.body.password || "");


        // ----------------------------------------------------
        // VALIDACIONES BÁSICAS
        // ----------------------------------------------------

        if (!correo || !password) {

            return res.status(400).json({
                ok: false,
                mensaje:
                    "Ingrese correo y contraseña"
            });

        }


        // ----------------------------------------------------
        // BUSCAR USUARIO
        // ----------------------------------------------------

        const usuarios = await query(
            `
            SELECT

                u.id,
                u.correo,
                u.nombres,
                u.apellidos,
                u.cargo,
                u.password_hash,
                u.activo,
                u.requiere_configurar_clave,

                r.id AS rol_id,
                r.codigo AS rol_codigo,
                r.nombre AS rol_nombre,
                r.es_superadmin

            FROM usuarios u

            INNER JOIN roles r
                ON r.id = u.rol_id

            WHERE LOWER(u.correo) = LOWER(?)

            LIMIT 1
            `,
            [
                correo
            ]
        );


        // ----------------------------------------------------
        // USUARIO NO EXISTE
        // ----------------------------------------------------

        if (usuarios.length === 0) {

            return res.status(401).json({
                ok: false,
                mensaje:
                    "Correo o contraseña incorrectos"
            });

        }


        const usuario =
            usuarios[0];


        // ----------------------------------------------------
        // USUARIO DESACTIVADO
        // ----------------------------------------------------

        if (!Number(usuario.activo)) {

            return res.status(403).json({
                ok: false,
                mensaje:
                    "Este usuario está desactivado"
            });

        }


        // ----------------------------------------------------
        // CONTRASEÑA TODAVÍA NO CONFIGURADA
        // ----------------------------------------------------

        if (!usuario.password_hash) {

            return res.status(403).json({
                ok: false,
                mensaje:
                    "El usuario todavía no tiene una contraseña configurada"
            });

        }


        // ----------------------------------------------------
        // VALIDAR CONTRASEÑA CON BCRYPT
        // ----------------------------------------------------

        const passwordCorrecta =
            await bcrypt.compare(
                password,
                usuario.password_hash
            );


        if (!passwordCorrecta) {

            return res.status(401).json({
                ok: false,
                mensaje:
                    "Correo o contraseña incorrectos"
            });

        }


        // ----------------------------------------------------
        // GENERAR TOKEN
        // ----------------------------------------------------

        if (!JWT_SECRET) {

            console.error(
                "❌ JWT_SECRET no configurado"
            );

            return res.status(500).json({
                ok: false,
                mensaje:
                    "El servidor de autenticación no está configurado"
            });

        }


        const token =
            jwt.sign(
                {
                    id:
                        usuario.id,

                    correo:
                        usuario.correo,

                    rol:
                        usuario.rol_codigo,

                    es_superadmin:
                        Boolean(
                            Number(
                                usuario.es_superadmin
                            )
                        )
                },

                JWT_SECRET,

                {
                    expiresIn:
                        JWT_EXPIRES_IN
                }
            );


        // ----------------------------------------------------
        // ACTUALIZAR ÚLTIMO ACCESO
        // ----------------------------------------------------

        await query(
            `
            UPDATE usuarios
            SET ultimo_acceso = NOW()
            WHERE id = ?
            `,
            [
                usuario.id
            ]
        );


        // ----------------------------------------------------
        // RESPUESTA
        // ----------------------------------------------------

        return res.json({

            ok: true,

            mensaje:
                "Inicio de sesión correcto",

            token,

            usuario: {

                id:
                    usuario.id,

                correo:
                    usuario.correo,

                nombres:
                    usuario.nombres,

                apellidos:
                    usuario.apellidos,

                cargo:
                    usuario.cargo,

                rol: {
                    id:
                        usuario.rol_id,

                    codigo:
                        usuario.rol_codigo,

                    nombre:
                        usuario.rol_nombre
                },

                es_superadmin:
                    Boolean(
                        Number(
                            usuario.es_superadmin
                        )
                    )

            }

        });


    } catch (error) {

        console.error(
            "❌ Error /api/auth/login:",
            error
        );

        return res.status(500).json({
            ok: false,
            mensaje:
                "Error al iniciar sesión"
        });

    }

});

app.get("/api/health", (req, res) => {
    res.json({
        ok: true,
        mensaje: "API de Guías SUNAT operativa",
        entorno: process.env.VERCEL === "1" ? "vercel" : "local"
    });
});

// ----------------------
// PING
// ----------------------
app.get("/ping", async (req, res) => {
    try {
        const rows = await query("SELECT 1 AS ok");
        res.json({ ok: true, mysql: "✅ Conectado", rows });
    } catch(err) {
        res.status(500).json({
            ok:     false,
            mysql:  "❌ Sin conexión",
            error:  err.message,
            codigo: err.code
        });
    }
});

// ----------------------
// CONTAR GUÍAS
// ----------------------
app.get("/contar", async (req, res) => {
    try {
        const rows = await query("SELECT COUNT(*) AS total FROM guias");
        res.json({ ok: true, total: rows[0].total });
    } catch(err) {
        res.status(500).json({ ok: false, error: err.message });
    }
});

// ----------------------
// BUSCAR GUÍAS
// 🔥 BÚSQUEDA COMPLETA + SIN TILDES
// ----------------------
app.get("/buscar", async (req, res) => {
    const q = (req.query.q || "").trim();

    if (!q) {
        return res.json({
            ok: true,
            data: []
        });
    }

    try {

        // Normalizar la búsqueda del usuario
        // Ejemplo:
        // "Multímetro" → "multimetro"
        const termino = q
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim();

        // Un RUC completo puede corresponder a cientos de guías. El detalle
        // de sus bienes se carga al abrirlas, sin limitar el historial a 100.
        if (/^\d{11}$/.test(termino)) {
            const empresas = await query(`
                SELECT id, numero, fecha_emision, fecha_inicio_traslado,
                       remitente_ruc, destinatario_ruc, destinatario_nombre
                FROM guias WHERE remitente_ruc = ? OR destinatario_ruc = ?
                ORDER BY fecha_emision DESC, id DESC`, [termino, termino]);
            if (empresas.length) return res.json({ ok: true, data: empresas });
        }
        const like = `%${termino}%`;

        const guias = await query(`
            SELECT DISTINCT g.*
            FROM guias g

            LEFT JOIN guia_items i
                ON i.guia_id = g.id

            WHERE

                g.remitente_ruc LIKE ? OR g.destinatario_ruc LIKE ? OR

                -- NÚMERO DE GUÍA
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(g.numero),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- REMITENTE
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(g.remitente_nombre),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- DESTINATARIO
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(g.destinatario_nombre),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- DIRECCIÓN DE PARTIDA
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(g.direccion_partida),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- DIRECCIÓN DE LLEGADA
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(g.direccion_llegada),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- DESCRIPCIÓN DEL PRODUCTO
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(i.descripcion),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

                OR

                -- CÓDIGO DEL BIEN
                REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                    LOWER(i.codigo_bien),
                    'á','a'),
                    'é','e'),
                    'í','i'),
                    'ó','o'),
                    'ú','u'
                ) LIKE ?

            ORDER BY
                g.fecha_emision DESC,
                g.id DESC

            LIMIT 100

        `, [
            like, like,
            like,
            like,
            like,
            like,
            like,
            like,
            like
        ]);

        if (guias.length === 0) {
            console.log(`🔎 /buscar "${q}" → 0 resultados`);

            return res.json({
                ok: true,
                data: []
            });
        }

        // IDs encontrados
        const ids = guias.map(g => g.id);

        // Traer todos los items de las guías encontradas
        const items = await query(`
            SELECT
                id,
                guia_id,
                linea,
                codigo_bien,
                descripcion,
                cantidad,
                unidad
            FROM guia_items
            WHERE guia_id IN (${ids.map(() => "?").join(",")})
            ORDER BY
                guia_id,
                CAST(linea AS UNSIGNED)
        `, ids);

        // Agrupar items por guía
        const itemsPorGuia = {};

        items.forEach(i => {

            if (!itemsPorGuia[i.guia_id]) {
                itemsPorGuia[i.guia_id] = [];
            }

            itemsPorGuia[i.guia_id].push(i);
        });

        // Construir resultado final
        const resultado = guias.map(g => ({
            ...g,
            items: itemsPorGuia[g.id] || []
        }));

        console.log(
            `🔎 /buscar "${q}" → ${resultado.length} resultados`
        );

        res.json({
            ok: true,
            data: resultado
        });

    } catch (err) {

        console.error("❌ Error búsqueda:", err.message);

        res.status(500).json({
            ok: false,
            mensaje: err.message
        });
    }
});

// ----------------------
// GUARDAR GUÍA
// ----------------------
app.post("/guardar-guia", async (req, res) => {
    const g = req.body;

    const errorValidacion = validarGuia(g);
    if (errorValidacion) return res.status(400).json({ ok: false, mensaje: errorValidacion });

    try {
        if (!await guardarEnTransaccion(pool, g)) {
            return res.status(409).json({ ok: false, mensaje: `La guía ${g.numero} ya fue procesada.` });
        }
        res.json({
            ok:      true,
            mensaje: `✅ La guía ${g.numero} fue guardada correctamente`
        });

    } catch(err) {
        if (err.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ ok: false, mensaje: "La guía ya está registrada." });
        }
        console.error("❌ Error guardando:", err.message);
        res.status(500).json({ ok: false, mensaje: err.message });
    }
});

// ----------------------
// HISTORIAL PAGINADO
// ✅ FIX PRINCIPAL - pool.query + Number()
// ----------------------
app.get("/guias", async (req, res) => {

    const limit  = Number(Math.max(1, parseInt(req.query.limit,  10) || 10));
    const offset = Number(Math.max(0, parseInt(req.query.offset, 10) || 0));

    try {
        const [resumen] = await query(`
            SELECT conteo.total, ultima.id AS ultima_id, ultima.numero AS ultima_numero,
                DATE_FORMAT(ultima.fecha_emision, '%Y-%m-%d') AS ultima_emision
            FROM (SELECT COUNT(*) AS total FROM guias) AS conteo
            LEFT JOIN (
                SELECT id, numero, fecha_emision
                FROM guias
                ORDER BY fecha_emision DESC, hora_emision DESC, id DESC
                LIMIT 1
            ) AS ultima ON TRUE
        `);
        const { total } = resumen;
        const [guias] = await pool.query(
            "SELECT * FROM guias ORDER BY COALESCE(fecha_inicio_traslado, fecha_emision) DESC, numero DESC, id DESC LIMIT ? OFFSET ?",
            [limit + 1, offset]
        );

        console.log(`📋 /guias → ${guias.length} registros (L:${limit} O:${offset})`);
        res.json({
            ok: true,
            data: guias.slice(0, limit),
            hayMas: guias.length > limit,
            total, totalPaginas: Math.max(1, Math.ceil(total / limit)),
            ultimaGuia: resumen.ultima_id == null ? null : {
                id: resumen.ultima_id, numero: resumen.ultima_numero, fecha_emision: resumen.ultima_emision
            },
            version
        });

    } catch(err) {
        console.error("❌ Error guías:", err.message);
        res.status(500).json({ error: err.message });
    }
});

// ----------------------
// OBTENER GUÍA POR ID
// 🔥 FIX CRÍTICO
// ----------------------
app.get("/guias/existe", async (req, res) => {
    const numero = typeof req.query.numero === "string" ? req.query.numero.trim() : "";
    res.set("Cache-Control", "no-store");
    if (!numero || numero.length > 50) return res.status(400).json({ ok: false, mensaje: "Número de guía inválido." });
    try {
        const filas = await query("SELECT 1 FROM guias WHERE numero = ? LIMIT 1", [numero]);
        res.json({ ok: true, existe: filas.length > 0 });
    } catch {
        res.status(500).json({ ok: false, mensaje: "No se pudo verificar la guía." });
    }
});

app.get("/guias/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        const filas = await query({
            sql: `
                SELECT g.*, i.id, i.guia_id, i.linea, i.codigo_bien,
                    i.descripcion, i.cantidad, i.unidad
                FROM guias AS g
                LEFT JOIN guia_items AS i ON i.guia_id = g.id
                WHERE g.id = ?
                ORDER BY CAST(i.linea AS UNSIGNED) ASC
            `,
            nestTables: true
        }, [id]);

        if (filas.length === 0) {
            return res.status(404).json({
                ok: false,
                mensaje: "❌ Guía no encontrada"
            });
        }

        const items = filas.map(fila => fila.i).filter(item => item.id !== null);
        res.json({
            ok: true,
            data: {
                ...filas[0].g,
                items
            }
        });

    } catch(err) {
        console.error("❌ Error guía:", err.message);
        res.status(500).json({
            ok: false,
            mensaje: err.message
        });
    }
});

// ----------------------
// BUSCAR POR FECHA
// ----------------------
app.get("/buscar-por-fecha", async (req, res) => {

    const { desde, hasta } = req.query;

    try {

        const [rows] = await pool.query(`
            SELECT *
            FROM guias
            WHERE COALESCE(fecha_inicio_traslado, fecha_emision) >= ?
            AND COALESCE(fecha_inicio_traslado, fecha_emision) < DATE_ADD(?, INTERVAL 1 DAY)
            ORDER BY fecha_emision DESC
        `, [desde, hasta]);

        console.log("🔎 FILTRO:", desde, hasta);
        console.log("📦 RESULTADOS:", rows.length);

        res.json({
            ok: true,
            data: rows
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            ok: false,
            mensaje: "Error en servidor"
        });
    }
});

// ----------------------
// BUSCAR POR DIRECCIÓN
// ----------------------
app.get("/buscar-por-direccion", async (req, res) => {
    const { partida, llegada } = req.query;

    try {
        let sql = `
            SELECT g.*
            FROM guias g
            WHERE 1=1
        `;
        const params = [];

        if (partida && partida.trim()) {
            sql += ` AND LOWER(g.direccion_partida) LIKE LOWER(?)`;
            params.push(`%${partida.trim()}%`);
        }

        if (llegada && llegada.trim()) {
            sql += ` AND LOWER(g.direccion_llegada) LIKE LOWER(?)`;
            params.push(`%${llegada.trim()}%`);
        }

        sql += ` ORDER BY g.fecha_emision DESC, g.hora_emision DESC LIMIT 100`;

        const [rows] = await pool.query(sql, params);

        console.log(`🔎 FILTRO DIRECCIÓN: partida="${partida || '—'}" llegada="${llegada || '—'}"`);
        console.log(`📦 RESULTADOS: ${rows.length}`);

        res.json({
            ok: true,
            data: rows
        });

    } catch (error) {
        console.error("❌ Error en búsqueda por dirección:", error.message);
        res.status(500).json({
            ok: false,
            mensaje: error.message
        });
    }
});

app.get("/buscar-avanzado", async (req, res) => {
    const { producto = "", partida = "", llegada = "", desde = "", hasta = "" } = req.query;
    if (![producto, partida, llegada, desde, hasta].every(v => typeof v === "string")) {
        return res.status(400).json({ ok: false, mensaje: "Filtros inválidos." });
    }
    if (![producto, partida, llegada, desde, hasta].some(v => v.trim())) {
        return res.status(400).json({ ok: false, mensaje: "Ingresa al menos un criterio." });
    }
    const fechaValida = v => !v || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)));
    if (!fechaValida(desde) || !fechaValida(hasta) || (desde && hasta && desde > hasta)) {
        return res.status(400).json({ ok: false, mensaje: "Revisa el rango de fechas." });
    }
    const condiciones = [];
    const params = [];
    if (producto.trim()) {
        condiciones.push("EXISTS (SELECT 1 FROM guia_items i WHERE i.guia_id = g.id AND (i.descripcion LIKE ? OR i.codigo_bien LIKE ?))");
        params.push("%" + producto.trim() + "%", "%" + producto.trim() + "%");
    }
    for (const [valor, columna] of [[partida, "direccion_partida"], [llegada, "direccion_llegada"]]) {
        if (valor.trim()) { condiciones.push("g." + columna + " LIKE ?"); params.push("%" + valor.trim() + "%"); }
    }
    if (desde) { condiciones.push("COALESCE(g.fecha_inicio_traslado, g.fecha_emision) >= ?"); params.push(desde); }
    if (hasta) { condiciones.push("COALESCE(g.fecha_inicio_traslado, g.fecha_emision) < DATE_ADD(?, INTERVAL 1 DAY)"); params.push(hasta); }
    try {
        const guias = await query("SELECT g.* FROM guias g WHERE " + condiciones.join(" AND ") +
            " ORDER BY COALESCE(g.fecha_inicio_traslado, g.fecha_emision) DESC, g.id DESC", params);
        if (!guias.length) return res.json({ ok: true, total: 0, data: [] });
        const ids = guias.map(guia => guia.id);
        const productoFiltrado = producto.trim();
        const termino = `%${productoFiltrado}%`;
        const sqlCoincidencia = productoFiltrado ? "(i.descripcion LIKE ? OR i.codigo_bien LIKE ?)" : "1";
        const items = await query(`
            SELECT i.*, ${sqlCoincidencia} AS coincide_producto
            FROM guia_items AS i
            WHERE i.guia_id IN (${ids.map(() => "?").join(",")})
            ORDER BY CAST(i.linea AS UNSIGNED)
        `, productoFiltrado ? [termino, termino, ...ids] : ids);

        const detallePorGuia = new Map(ids.map(id => [id, { items: [], items_coincidentes: [] }]));
        for (const { coincide_producto, ...item } of items) {
            const detalle = detallePorGuia.get(item.guia_id);
            detalle.items.push(item);
            if (coincide_producto) detalle.items_coincidentes.push(item);
        }

        const data = guias.map(guia => {
            const detalle = detallePorGuia.get(guia.id);
            return { ...guia, ...detalle, cantidad_coincidencias: detalle.items_coincidentes.length };
        });
        res.json({ ok: true, total: data.length, data });
    } catch (error) {
        console.error("Búsqueda avanzada:", error);
        res.status(500).json({ ok: false, mensaje: "No se pudo completar la búsqueda." });
    }
});

// ----------------------
// FALLBACK FRONTEND (solo local)
// En Vercel, public/index.html es servido por el CDN.
// ----------------------
if (process.env.VERCEL !== "1") {
    app.use((req, res) => {
        res.sendFile(path.join(__dirname, "public", "index.html"));
    });
}

// Middleware final de errores
app.use((err, req, res, next) => {
    console.error("❌ Error no controlado:", err);
    if (res.headersSent) return next(err);
    res.status(500).json({ ok: false, mensaje: "Error interno del servidor" });
});

// Vercel detecta el export CommonJS automáticamente.
module.exports = app;

// Ejecución local: npm start
if (require.main === module) {
    const PORT = Number(process.env.PORT || 3000);
    app.listen(PORT, () => {
        console.log(`🚀 http://localhost:${PORT}`);
        console.log(`📦 Entorno: ${process.env.NODE_ENV || "development"}`);
    });
}
