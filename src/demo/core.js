// Núcleo del PostgREST/GoTrue de juguete (sirve en Node y en el navegador).
export function crearManejador(db, USUARIOS) {
const ID = /^[a-zA-Z_][a-zA-Z0-9_]*$/
const q = (v) => (v === null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`)
const ident = (s) => { if (!ID.test(s)) throw new Error('ident ' + s); return `"${s}"` }
const b64 = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (sub, email) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.firma`
const subDe = (req) => {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '')
  try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub } catch { return null }
}
const usuarioJson = (u) => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, user_metadata: { full_name: u.nombre }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' })

// ---------- filtros ----------
function cond(col, opval) {
  let neg = false
  let m = opval.match(/^not\.(.*)$/); if (m) { neg = true; opval = m[1] }
  const i = opval.indexOf('.'); const op = opval.slice(0, i); let v = opval.slice(i + 1)
  const c = col.includes('->') ? jsonPath(col) : ident(col)
  let s
  switch (op) {
    case 'eq': s = `${c} = ${q(v)}`; break
    case 'neq': s = `${c} <> ${q(v)}`; break
    case 'gt': s = `${c} > ${q(v)}`; break
    case 'gte': s = `${c} >= ${q(v)}`; break
    case 'lt': s = `${c} < ${q(v)}`; break
    case 'lte': s = `${c} <= ${q(v)}`; break
    case 'like': s = `${c}::text LIKE ${q(v.replace(/\*/g, '%'))}`; break
    case 'ilike': s = `${c}::text ILIKE ${q(v.replace(/\*/g, '%'))}`; break
    case 'is': s = `${c} IS ${v === 'null' ? 'NULL' : v === 'true' ? 'TRUE' : v === 'false' ? 'FALSE' : 'NULL'}`; break
    case 'in': { const items = splitTop(v.replace(/^\(|\)$/g, '')).map((x) => q(x.replace(/^"|"$/g, ''))); s = items.length ? `${c} IN (${items.join(',')})` : 'FALSE'; break }
    case 'cs': s = `${c} @> ${q(v)}`; break
    case 'ov': s = `${c} && ${q(v.replace(/^\(/, '{').replace(/\)$/, '}'))}`; break
    default: throw new Error('op ' + op)
  }
  return neg ? `NOT (${s})` : s
}
function jsonPath(col) {
  const parts = col.split(/(->>?)/)
  let s = ident(parts[0])
  for (let i = 1; i < parts.length; i += 2) s += `${parts[i]}${q(parts[i + 1])}`
  return s
}
function splitTop(s) {
  const out = []; let d = 0, cur = '', inq = false
  for (const ch of s) {
    if (ch === '"') inq = !inq
    if (!inq && ch === '(') d++
    if (!inq && ch === ')') d--
    if (!inq && ch === ',' && d === 0) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur) out.push(cur)
  return out
}
function logico(kind, inner) {
  const partes = splitTop(inner).map((p) => {
    const m = p.match(/^(not\.)?(and|or)\((.*)\)$/)
    if (m) return (m[1] ? 'NOT ' : '') + logico(m[2], m[3])
    const i = p.indexOf('.')
    return cond(p.slice(0, i), p.slice(i + 1))
  })
  return '(' + partes.join(kind === 'or' ? ' OR ' : ' AND ') + ')'
}
const RESERVADAS = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])
function where(params) {
  const w = []
  for (const [k, v] of params) {
    if (RESERVADAS.has(k)) continue
    if (k === 'or' || k === 'and') { w.push(logico(k, v.replace(/^\(|\)$/g, ''))); continue }
    if (k === 'not.or' || k === 'not.and') { w.push('NOT ' + logico(k.slice(4), v.replace(/^\(|\)$/g, ''))); continue }
    w.push(cond(k, v))
  }
  return w.length ? ' WHERE ' + w.join(' AND ') : ''
}

// ---------- select con embebidos ----------
const fkCache = new Map()
let CUR = null
async function fk(base, target, hint) {
  const key = `${base}|${target}|${hint}`
  if (fkCache.has(key)) return fkCache.get(key)
  const { rows } = await CUR.query(`
    SELECT a.attname col, af.attname ref, c.conrelid::regclass::text src, c.confrelid::regclass::text dst
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = c.confkey[1]
     WHERE c.contype = 'f' AND ((c.conrelid = $1::regclass AND c.confrelid = $2::regclass) OR (c.conrelid = $2::regclass AND c.confrelid = $1::regclass))`,
    [`public.${base}`, `public.${target}`])
  let r = rows.find((x) => !hint || x.col === hint || x.col === hint) || rows[0]
  if (!r && hint) r = { col: hint, ref: 'id', src: base, dst: target }
  if (!r) throw new Error(`sin FK ${base}->${target}`)
  const muchos = r.src.replace('public.', '') === target && target !== base
  const res = { ...r, muchos }
  fkCache.set(key, res); return res
}
async function columnas(base, alias, sel) {
  const partes = splitTop(sel.replace(/\s+/g, ''))
  const out = []
  for (const p of partes) {
    const m = p.match(/^(?:([a-zA-Z_]\w*):)?([a-zA-Z_]\w*)(?:!([a-zA-Z_]\w*))?(?:!inner)?\((.*)\)$/)
    if (m) {
      const [, as, target, hint, inner] = m
      const f = await fk(base, target, hint)
      const ta = `_${target}_${out.length}`
      const cols = await columnas(target, ta, inner || '*')
      let on
      if (f.muchos) on = `${ta}.${ident(f.col)} = ${alias}.${ident(f.ref)}`
      else on = `${ta}.${ident(f.ref)} = ${alias}.${ident(f.col)}`
      const sub = f.muchos
        ? `(SELECT coalesce(json_agg(_x), '[]') FROM (SELECT ${cols} FROM public.${ident(target)} ${ta} WHERE ${on}) _x)`
        : `(SELECT row_to_json(_x) FROM (SELECT ${cols} FROM public.${ident(target)} ${ta} WHERE ${on} LIMIT 1) _x)`
      out.push(`${sub} AS ${ident(as || target)}`)
    } else if (p === '*') out.push(`${alias}.*`)
    else {
      const mm = p.match(/^(?:([a-zA-Z_]\w*):)?([a-zA-Z_]\w*)(?:::\w+)?$/)
      if (!mm) throw new Error('col ' + p)
      out.push(`${alias}.${ident(mm[2])}${mm[1] ? ' AS ' + ident(mm[1]) : ''}`)
    }
  }
  return out.join(', ')
}
function orden(o) {
  if (!o) return ''
  return ' ORDER BY ' + o.split(',').map((x) => {
    const [c, ...mods] = x.split('.')
    let s = (c.includes('->') ? jsonPath(c) : ident(c))
    if (mods.includes('desc')) s += ' DESC'
    if (mods.includes('nullsfirst')) s += ' NULLS FIRST'
    if (mods.includes('nullslast')) s += ' NULLS LAST'
    return s
  }).join(', ')
}

async function comoUsuario(sub, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${sub ? 'authenticated' : 'anon'}`)
    await tx.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [sub ?? ''])
    CUR = tx
    return fn(tx)
  })
}

async function leerCuerpo(req) { return req.body ? JSON.parse(req.body) : null }
function enviar(res, status, body, headers = {}) {
  res.status = status
  res.headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range', ...headers }
  res.body = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body)
}

async function rest(req, res, url, sub) {
  const tabla = url.pathname.replace('/rest/v1/', '')
  const p = url.searchParams
  const prefer = req.headers.prefer || ''
  const uno = (req.headers.accept || '').includes('vnd.pgrst.object')
  const T = tabla.startsWith("rpc/") ? null : ident(tabla)
  return comoUsuario(sub, async (tx) => {
    if (tabla.startsWith('rpc/')) {
      const fn = tabla.slice(4)
      const args = req.method === 'GET' ? Object.fromEntries(p) : (await leerCuerpo(req)) || {}
      const { rows: info } = await tx.query(`SELECT p.proretset, t.typtype, t.typname FROM pg_proc p JOIN pg_type t ON t.oid = p.prorettype JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname='public' AND p.proname=$1 LIMIT 1`, [fn])
      if (!info.length) return enviar(res, 404, { message: `function ${fn} not found`, code: 'PGRST202' })
      const a = Object.entries(args).map(([k, v]) => `${ident(k)} => ${v === null ? 'NULL' : q(typeof v === 'object' ? JSON.stringify(v) : v)}`).join(', ')
      const { proretset, typtype, typname } = info[0]
      if (proretset || typtype === 'c') {
        const { rows } = await tx.query(`SELECT coalesce(json_agg(_t), '[]') j FROM (SELECT * FROM public.${ident(fn)}(${a})) _t`)
        const j = rows[0].j
        return enviar(res, 200, !proretset ? j[0] ?? null : j)
      }
      if (typname === 'void') { await tx.query(`SELECT public.${ident(fn)}(${a})`); return enviar(res, 200, 'null') }
      const { rows } = await tx.query(`SELECT to_json(public.${ident(fn)}(${a})) j`)
      return enviar(res, 200, JSON.stringify(rows[0].j))
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const cols = await columnas(tabla, '_b', p.get('select') || '*')
      let sql = `SELECT ${cols} FROM public.${T} _b${where(p)}${orden(p.get('order'))}`
      let lim = p.get('limit'), off = p.get('offset')
      const rango = req.headers.range && req.headers.range.match(/(\d+)-(\d+)/)
      if (rango) { off = rango[1]; lim = String(Number(rango[2]) - Number(rango[1]) + 1) }
      const base = sql
      if (lim) sql += ` LIMIT ${Number(lim)}`
      if (off) sql += ` OFFSET ${Number(off)}`
      const { rows } = await tx.query(`SELECT coalesce(json_agg(_t), '[]') j FROM (${sql}) _t`)
      const j = rows[0].j
      const h = {}
      if (/count=(exact|planned|estimated)/.test(prefer)) {
        const { rows: c } = await tx.query(`SELECT count(*)::int n FROM (${base}) _c`)
        h['Content-Range'] = `${off || 0}-${(Number(off || 0) + j.length - 1)}/${c[0].n}`
      }
      if (uno) { if (j.length !== 1) return enviar(res, 406, { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116', details: `The result contains ${j.length} rows` }); return enviar(res, 200, j[0], h) }
      return enviar(res, req.method === 'HEAD' ? 200 : 200, req.method === 'HEAD' ? undefined : j, h)
    }
    const cuerpo = await leerCuerpo(req)
    const ret = prefer.includes('return=representation') ? ` RETURNING ${await columnas(tabla, T, p.get('select') || '*')}` : ''
    let sql
    if (req.method === 'POST') {
      const filas = Array.isArray(cuerpo) ? cuerpo : [cuerpo]
      const keys = [...new Set(filas.flatMap(Object.keys))]
      const vals = filas.map((f) => '(' + keys.map((k) => (k in f ? (f[k] === null ? 'NULL' : q(typeof f[k] === 'object' ? (Array.isArray(f[k]) && f[k].every((x) => typeof x !== 'object') ? '{' + f[k].map((x) => '"' + String(x).replace(/"/g, '\\"') + '"').join(',') + '}' : JSON.stringify(f[k])) : f[k])) : 'DEFAULT')).join(',') + ')')
      sql = `INSERT INTO public.${T} (${keys.map(ident).join(',')}) VALUES ${vals.join(',')}`
      if (prefer.includes('resolution=merge-duplicates')) {
        let oc = p.get('on_conflict')
        if (!oc) { const { rows } = await tx.query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid=$1::regclass AND i.indisprimary`, [`public.${tabla}`]); oc = rows.map((r) => r.attname).join(',') }
        sql += ` ON CONFLICT (${oc.split(',').map(ident).join(',')}) DO UPDATE SET ${keys.map((k) => `${ident(k)} = EXCLUDED.${ident(k)}`).join(',')}`
      } else if (prefer.includes('resolution=ignore-duplicates')) sql += ' ON CONFLICT DO NOTHING'
    } else if (req.method === 'PATCH') {
      sql = `UPDATE public.${T} SET ${Object.entries(cuerpo).map(([k, v]) => `${ident(k)} = ${v === null ? 'NULL' : q(typeof v === 'object' ? (Array.isArray(v) && v.every((x) => typeof x !== 'object') ? '{' + v.map((x) => '"' + String(x).replace(/"/g, '\\"') + '"').join(',') + '}' : JSON.stringify(v)) : v)}`).join(', ')}${where(p).replace(/_b\./g, '')}`
    } else if (req.method === 'DELETE') {
      sql = `DELETE FROM public.${T}${where(p)}`
    }
    const { rows } = await tx.query(`WITH _w AS (${sql}${ret || ' RETURNING 1 AS ok'}) SELECT coalesce(json_agg(_w), '[]') j FROM _w`)
    const j = rows[0].j
    if (!ret) return enviar(res, req.method === 'POST' ? 201 : 204, undefined)
    if (uno) return enviar(res, 200, j[0] ?? null)
    return enviar(res, req.method === 'POST' ? 201 : 200, j)
  })
}


const enviarYres = (res, ...a) => { enviar(res, ...a); return res }
const LLAMADAS = []
  return async function manejar(req) {
  const res = {}
  if (req.method === 'OPTIONS') { enviar(res, 204, undefined, { 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); return res }
  const url = new URL(req.url, 'http://x')
  const sub = subDe(req)
  try {
    if (url.pathname === '/auth/v1/token') {
      const b = await leerCuerpo(req)
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        const u = USUARIOS.find((x) => x.id === b.refresh_token) 
        if (!u) return enviarYres(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' })
        return enviarYres(res, 200, { access_token: jwt(u.id, u.email), token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: u.id, user: usuarioJson(u) })
      }
      const u = USUARIOS.find((x) => x.email === b.email && x.password === b.password)
      if (!u) return enviarYres(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' })
      return enviarYres(res, 200, { access_token: jwt(u.id, u.email), token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: u.id, user: usuarioJson(u) })
    }
    if (url.pathname === '/auth/v1/user') {
      const u = USUARIOS.find((x) => x.id === sub)
      if (!u) return enviarYres(res, 401, { msg: 'no user' })
      if (req.method === 'PUT') { const b = await leerCuerpo(req); if (b.password) u.password = b.password }
      return enviarYres(res, 200, usuarioJson(u))
    }
    if (url.pathname === '/auth/v1/logout') return enviarYres(res, 204, undefined)
    if (url.pathname === '/auth/v1/signup') return enviarYres(res, 400, { msg: 'signup deshabilitado en pruebas' })
    if (url.pathname.startsWith('/functions/v1/')) {
      const b = await leerCuerpo(req).catch(() => null)
      LLAMADAS.push({ fn: url.pathname, b })
      return enviarYres(res, 200, { ok: true, simulado: true })
    }
    if (url.pathname === '/_llamadas') return enviarYres(res, 200, LLAMADAS)
    if (url.pathname.startsWith('/storage/v1/')) return enviarYres(res, 200, { Key: 'x', path: 'x' })
    if (url.pathname.startsWith('/rest/v1/')) { await rest(req, res, url, sub); return res }
    enviar(res, 404, { message: 'no' })
  } catch (e) {
    console.error(req.method, req.url, e.message)
    enviar(res, 400, { message: e.message, code: e.code || 'XX000', details: e.detail || null, hint: null })
  }
  return res
  }
}
